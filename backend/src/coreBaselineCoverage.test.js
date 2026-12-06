const fs = require('fs');

describe('Core Baseline Coverage (constants, middleware fallback, utils, database)', () => {
  afterEach(() => {
    jest.restoreAllMocks();
    jest.resetModules();
  });

  test('constants/productConstants exposes expected size lists', () => {
    const productConstants = require('./constants/productConstants');
    expect(productConstants.MALE_NUMERIC_SIZES).toEqual(['34', '36', '38', '40', '42', '44', '46']);
    expect(productConstants.STANDARD_SIZES.length).toBeGreaterThan(0);
    expect(productConstants.FANCY_COSTUME_SIZES).toContain('Adult Size');
  });

  test('middleware/auth uses default JWT_SECRET and JWT_EXPIRY_HOURS when env vars missing', () => {
    const origSecret = process.env.JWT_SECRET;
    const origExpiry = process.env.JWT_EXPIRY_HOURS;
    delete process.env.JWT_SECRET;
    delete process.env.JWT_EXPIRY_HOURS;

    try {
      jest.isolateModules(() => {
        const auth = require('./middleware/auth');
        const generated = auth.generateToken({ id: 9, role: 'admin', name: 'Test' });
        expect(typeof generated.token).toBe('string');
        expect(generated.expiresAt).toBeGreaterThan(Date.now());
      });
    } finally {
      if (origSecret !== undefined) process.env.JWT_SECRET = origSecret;
      if (origExpiry !== undefined) process.env.JWT_EXPIRY_HOURS = origExpiry;
    }
  });

  test('utils/phoneUtils validates phone lengths, fallback country, and bus numbers', () => {
    const { validatePhoneLength, validateBusNumber } = require('./utils/phoneUtils');

    expect(validatePhoneLength('', 'IN')).toBeNull();
    expect(validatePhoneLength(null, 'IN')).toBeNull();
    expect(validatePhoneLength('9876543210', 'IN')).toBeNull();
    expect(validatePhoneLength('98765', 'IN')).toContain('must be 10 digits (got 5)');
    // Range min !== max (e.g. DE 10-11)
    expect(validatePhoneLength('12345', 'DE')).toContain('10–11 digits');
    // Fallback ITU country not in PHONE_LENGTH_MAP
    expect(validatePhoneLength('12345678', 'ZZ')).toBeNull();
    expect(validatePhoneLength('123', 'ZZ')).toContain('7–15 digits');

    expect(validateBusNumber('')).toBeNull();
    expect(validateBusNumber(null)).toBeNull();
    expect(validateBusNumber('RJ27 CD-6709')).toBeNull();
    expect(validateBusNumber('INVALID-BUS')).toContain('Invalid vehicle number');
  });

  test('database/connection handles default config, empty password, and pool error listener', () => {
    const exitSpy = jest.spyOn(process, 'exit').mockImplementation(() => {});
    const errSpy = jest.spyOn(console, 'error').mockImplementation(() => {});
    const logSpy = jest.spyOn(console, 'log').mockImplementation(() => {});

    const saved = {
      DB_HOST: process.env.DB_HOST,
      DB_PORT: process.env.DB_PORT,
      DB_NAME: process.env.DB_NAME,
      DB_USER: process.env.DB_USER,
      DB_PASSWORD: process.env.DB_PASSWORD,
    };

    try {
      delete process.env.DB_HOST;
      delete process.env.DB_PORT;
      delete process.env.DB_NAME;
      delete process.env.DB_USER;
      process.env.DB_PASSWORD = '   ';

      jest.isolateModules(() => {
        const handlers = {};
        jest.doMock('pg', () => ({
          Pool: jest.fn(() => ({
            on: (ev, fn) => { handlers[ev] = fn; },
          })),
        }));
        require('./database/connection');
        handlers.connect();
        handlers.error(new Error('idle failure'));
        expect(exitSpy).toHaveBeenCalledWith(-1);
        expect(errSpy).toHaveBeenCalled();
        expect(logSpy).toHaveBeenCalled();
      });
    } finally {
      for (const [k, v] of Object.entries(saved)) {
        if (v === undefined) delete process.env[k];
        else process.env[k] = v;
      }
    }
  });

  test('database CLI migration runner scripts execute success, skip, and error paths cleanly (mocked pool/fs)', async () => {
    const flushPromises = () => new Promise((r) => setTimeout(r, 15));
    const origExists = fs.existsSync.bind(fs);
    const origReadFile = fs.readFileSync.bind(fs);
    jest.spyOn(console, 'log').mockImplementation(() => {});
    jest.spyOn(console, 'error').mockImplementation(() => {});
    jest.spyOn(process, 'exit').mockImplementation(() => {});

    let sqlExistsFlag = true;
    jest.spyOn(fs, 'existsSync').mockImplementation((p) => {
      if (String(p).endsWith('.sql')) return sqlExistsFlag;
      return origExists(p);
    });
    jest.spyOn(fs, 'readFileSync').mockImplementation((p, ...rest) => {
      if (String(p).endsWith('.sql')) return '-- SQL';
      return origReadFile(p, ...rest);
    });

    const runnerFiles = [
      './database/migrate',
      './database/run-migration',
      './database/run-bookings-security-migration',
      './database/run-security-deposit-migration',
      './database/run_backfill_timestamps',
      './database/run_payment_migration',
      './database/run_payment_transactions_migration',
      './database/run_step1_users_migration',
      './database/run_user_migration',
    ];

    // 1) Success paths (plus existsSync=true and existsSync=false for .sql)
    for (const modPath of runnerFiles) {
      for (const existsVal of modPath.includes('run-migration') || modPath.includes('bookings-security') || modPath.includes('security-deposit') ? [true, false] : [true]) {
        sqlExistsFlag = existsVal;
        jest.isolateModules(() => {
          const mockClient = { query: jest.fn().mockResolvedValue({ rows: [] }), release: jest.fn() };
          jest.doMock('./database/connection', () => ({
            query: jest.fn().mockResolvedValue({ rows: [] }),
            connect: jest.fn().mockResolvedValue(mockClient),
          }));
          require(modPath);
        });
        await flushPromises();
      }
    }

    // 2) Failure paths
    sqlExistsFlag = true;
    for (const modPath of runnerFiles) {
      jest.isolateModules(() => {
        const mockClient = { query: jest.fn().mockRejectedValue(new Error('sql fail')), release: jest.fn() };
        jest.doMock('./database/connection', () => ({
          query: jest.fn().mockRejectedValue(new Error('sql fail')),
          connect: jest.fn().mockResolvedValue(mockClient),
        }));
        require(modPath);
      });
      await flushPromises();
    }

    // 3) Exported runMigration helper in database/run_migration.js (success + rollback)
    let exported;
    jest.isolateModules(() => {
      const okClient = { query: jest.fn().mockResolvedValue({ rows: [] }), release: jest.fn() };
      jest.doMock('./database/connection', () => ({ connect: jest.fn().mockResolvedValue(okClient) }));
      exported = require('./database/run_migration');
    });
    await exported.runMigration();

    let exportedFail;
    jest.isolateModules(() => {
      const failClient = {
        query: jest.fn().mockImplementation((sql) => (sql.includes('ALTER') ? Promise.reject(new Error('alter fail')) : Promise.resolve({}))),
        release: jest.fn(),
      };
      jest.doMock('./database/connection', () => ({ connect: jest.fn().mockResolvedValue(failClient) }));
      exportedFail = require('./database/run_migration');
    });
    await expect(exportedFail.runMigration()).rejects.toThrow('alter fail');
  });
});
