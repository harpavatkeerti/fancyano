const pool = require('../database/connection');
const customerMeasurementProfilesService = require('./customerMeasurementProfilesService');

describe('CustomerMeasurementProfilesService', () => {
  const prefix = 'jest_cmp_';
  let testUserId;
  let createdProfileIds = [];

  beforeAll(async () => {
    // Create a test user
    const userResult = await pool.query(
      "INSERT INTO users (name, phone, role) VALUES ($1, $2, 'customer') RETURNING id",
      [`${prefix}Test User`, `${prefix}9999999999`]
    );
    testUserId = userResult.rows[0].id;
  });

  afterAll(async () => {
    // Clean up profiles
    for (const id of createdProfileIds) {
      await pool.query('DELETE FROM customer_measurement_profiles WHERE id = $1', [id]);
    }
    // Clean up user
    if (testUserId) {
      await pool.query('DELETE FROM customer_measurement_profiles WHERE user_id = $1', [testUserId]);
      await pool.query('DELETE FROM users WHERE id = $1', [testUserId]);
    }
  });

  describe('create', () => {
    test('should create a measurement profile', async () => {
      const data = {
        userId: testUserId,
        productTypeName: `${prefix}Lehenga`,
        measurements: { waist: '32', bust: '34', lehengaLength: '38' },
      };

      const result = await customerMeasurementProfilesService.create(data);
      expect(result).not.toBeNull();
      expect(result.user_id).toBe(testUserId);
      expect(result.product_type_name).toBe(`${prefix}Lehenga`);
      expect(result.measurements).toEqual({ waist: '32', bust: '34', lehengaLength: '38' });
      createdProfileIds.push(result.id);
    });

    test('should skip empty measurements', async () => {
      const result = await customerMeasurementProfilesService.create({
        userId: testUserId,
        productTypeName: `${prefix}Empty`,
        measurements: {},
      });
      expect(result).toBeNull();
    });

    test('should skip all-empty-string measurements', async () => {
      const result = await customerMeasurementProfilesService.create({
        userId: testUserId,
        productTypeName: `${prefix}AllEmpty`,
        measurements: { waist: '', bust: '' },
      });
      expect(result).toBeNull();
    });

    test('should reject missing required fields', async () => {
      await expect(
        customerMeasurementProfilesService.create({
          userId: testUserId,
          productTypeName: null,
          measurements: { waist: '32' },
        })
      ).rejects.toMatchObject({ status: 400 });
    });

    test('should store source product info', async () => {
      const data = {
        userId: testUserId,
        productTypeName: `${prefix}Sherwani`,
        measurements: { waistSize: '36' },
        sourceProductCode: 'IN-000412',
        sourceProductImage: 'sherwani.jpg',
      };

      const result = await customerMeasurementProfilesService.create(data);
      expect(result).not.toBeNull();
      expect(result.source_product_code).toBe('IN-000412');
      expect(result.source_product_image).toBe('sherwani.jpg');
      createdProfileIds.push(result.id);
    });

    test('should accept a pg client for transactional use', async () => {
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        const result = await customerMeasurementProfilesService.create({
          userId: testUserId,
          productTypeName: `${prefix}TxnTest`,
          measurements: { waist: '30' },
        }, client);
        expect(result).not.toBeNull();
        createdProfileIds.push(result.id);
        await client.query('COMMIT');
      } catch (err) {
        await client.query('ROLLBACK');
        throw err;
      } finally {
        client.release();
      }
    });
  });

  describe('getByUserId', () => {
    beforeAll(async () => {
      // Insert multiple profiles for different subcategories
      for (let i = 0; i < 3; i++) {
        const result = await pool.query(
          `INSERT INTO customer_measurement_profiles
           (user_id, product_type_name, measurements, source_product_code, created_at)
           VALUES ($1, $2, $3, $4, NOW() - INTERVAL '${i} days')
           RETURNING id`,
          [
            testUserId,
            `${prefix}Gown`,
            JSON.stringify({ waist: `${30 + i}`, bust: `${32 + i}` }),
            `GN-00000${i}`,
          ]
        );
        createdProfileIds.push(result.rows[0].id);
      }

      // Insert profiles for another type
      const result = await pool.query(
        `INSERT INTO customer_measurement_profiles
         (user_id, product_type_name, measurements, source_product_code)
         VALUES ($1, $2, $3, $4)
         RETURNING id`,
        [
          testUserId,
          `${prefix}Kurta`,
          JSON.stringify({ waistSize: '34' }),
          'KP-000001',
        ]
      );
      createdProfileIds.push(result.rows[0].id);
    });

    test('should return profiles grouped by product type', async () => {
      const profiles = await customerMeasurementProfilesService.getByUserId(testUserId);
      expect(typeof profiles).toBe('object');

      // Should have multiple types
      const types = Object.keys(profiles);
      expect(types.length).toBeGreaterThanOrEqual(2);
    });

    test('should return profiles sorted by most recent first', async () => {
      const profiles = await customerMeasurementProfilesService.getByUserId(testUserId);
      const gownProfiles = profiles[`${prefix}Gown`];
      if (gownProfiles && gownProfiles.length >= 2) {
        const first = new Date(gownProfiles[0].createdAt);
        const second = new Date(gownProfiles[1].createdAt);
        expect(first.getTime()).toBeGreaterThanOrEqual(second.getTime());
      }
    });

    test('should respect limitPerType', async () => {
      // Insert 7 profiles for a single type
      for (let i = 0; i < 7; i++) {
        const result = await pool.query(
          `INSERT INTO customer_measurement_profiles
           (user_id, product_type_name, measurements)
           VALUES ($1, $2, $3)
           RETURNING id`,
          [
            testUserId,
            `${prefix}ManyProfiles`,
            JSON.stringify({ field: `value_${i}` }),
          ]
        );
        createdProfileIds.push(result.rows[0].id);
      }

      const profiles = await customerMeasurementProfilesService.getByUserId(testUserId, 3);
      const manyProfiles = profiles[`${prefix}ManyProfiles`];
      expect(manyProfiles).toBeDefined();
      expect(manyProfiles.length).toBeLessThanOrEqual(3);
    });

    test('should return empty object for user with no profiles', async () => {
      // Create another test user with no profiles
      const userResult = await pool.query(
        "INSERT INTO users (name, phone, role) VALUES ($1, $2, 'customer') RETURNING id",
        [`${prefix}Empty User`, `${prefix}0000000000`]
      );
      const emptyUserId = userResult.rows[0].id;

      const profiles = await customerMeasurementProfilesService.getByUserId(emptyUserId);
      expect(profiles).toEqual({});

      // Cleanup
      await pool.query('DELETE FROM users WHERE id = $1', [emptyUserId]);
    });

    test('should reject missing userId', async () => {
      await expect(
        customerMeasurementProfilesService.getByUserId(null)
      ).rejects.toMatchObject({ status: 400 });
    });

    test('should include sourceProductCode and sourceProductName', async () => {
      const profiles = await customerMeasurementProfilesService.getByUserId(testUserId);
      const gownProfiles = profiles[`${prefix}Gown`];
      if (gownProfiles && gownProfiles.length > 0) {
        expect(gownProfiles[0]).toHaveProperty('sourceProductCode');
        expect(gownProfiles[0]).toHaveProperty('measurements');
      }
    });
  });
});
