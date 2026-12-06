#!/usr/bin/env node
/**
 * twinDbReplay.js — Twin-DB Differential Replay Harness
 *
 * Runs BOTH baseline (`main` in /mnt/c/Users/User/Documents/app) against `rental_db_baseline`
 * AND refactor (`refactor` in /mnt/c/Users/User/Documents/app-refactor) against `rental_db_refactor`
 * on isolated ports (3201 and 3202).
 *
 * Part A: Replays all GET endpoints + read-only POST /availability/urgent-bulk against real
 *         prod-clone data and asserts deep JSON equality.
 * Part B: Replays a deterministic multi-step write mutation workflow against both servers,
 *         then diffs every PostgreSQL table row-by-row (normalizing volatile timestamps).
 *         Restores both scratch DBs from the Step 0 dump before and after Part B.
 *
 * NEVER connects to or modifies live `rental_db` or `/mnt/c/Users/User/Documents/app`.
 */

const path = require('path');
const { spawn, execFileSync } = require('child_process');
const assert = require('assert');
require('dotenv').config({ path: path.join(__dirname, '../.env') });

const { Client } = require('pg');
const jwt = require('jsonwebtoken');
const { runInvarianceChecks } = require('./checkInvarianceGuard');

const BASELINE_DIR = '/mnt/c/Users/User/Documents/app/backend';
const REFACTOR_DIR = path.resolve(__dirname, '..');
const DUMP_PATH = '/mnt/c/Users/User/Documents/db_backups/rental_db_20261205_125235.dump';

const BASELINE_DB = 'rental_db_baseline';
const REFACTOR_DB = 'rental_db_refactor';
const BASELINE_PORT = 3201;
const REFACTOR_PORT = 3202;

if (BASELINE_DB === 'rental_db' || REFACTOR_DB === 'rental_db') {
  throw new Error('SAFETY ABORT: Twin-DB replay must never touch rental_db!');
}

const PG_HOST = process.env.DB_HOST || 'localhost';
const PG_PORT = process.env.DB_PORT || '5432';
const PG_USER = process.env.DB_USER || 'postgres';
const PG_PASSWORD = process.env.DB_PASSWORD || '1234';
const JWT_SECRET = process.env.JWT_SECRET || 'fancyano-jwt-secret-change-in-production';

function pgEnv() {
  return { ...process.env, PGPASSWORD: PG_PASSWORD };
}

async function restoreDbFromDump(dbName) {
  if (dbName === 'rental_db') throw new Error('Refusing to restore into rental_db');
  const admin = new Client({ host: PG_HOST, port: Number(PG_PORT), user: PG_USER, password: PG_PASSWORD, database: 'postgres' });
  await admin.connect();
  try {
    await admin.query(
      `SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = $1 AND pid <> pg_backend_pid()`,
      [dbName]
    );
    await admin.query(`DROP DATABASE IF EXISTS "${dbName}"`);
    await admin.query(`CREATE DATABASE "${dbName}"`);
  } finally {
    await admin.end();
  }
  execFileSync(
    'pg_restore',
    ['-h', PG_HOST, '-p', String(PG_PORT), '-U', PG_USER, '-d', dbName, '--no-owner', '--no-privileges', DUMP_PATH],
    { env: pgEnv(), stdio: 'pipe' }
  );
}

function startBackendServer(serverPath, port, dbName) {
  const child = spawn('node', [serverPath], {
    cwd: REFACTOR_DIR, // Uses refactor .env (SMTP disabled) while env vars below override PORT/DB_NAME/APP_URL
    env: {
      ...process.env,
      PORT: String(port),
      DB_NAME: dbName,
      APP_URL: `http://localhost:${port}`,
      SMTP_HOST: '',
      SMTP_USER: '',
      SMTP_PASS: '',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  return child;
}

async function waitForHealth(baseUrl, child, label) {
  const deadline = Date.now() + 20000;
  let lastErr;
  while (Date.now() < deadline) {
    if (child.exitCode !== null) {
      throw new Error(`${label} server exited prematurely with code ${child.exitCode}`);
    }
    try {
      const res = await fetch(`${baseUrl}/api/health`);
      if (res.ok) return;
    } catch (e) {
      lastErr = e;
    }
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error(`Timed out waiting for ${label} health (${lastErr?.message})`);
}

async function apiReq(baseUrl, token, method, urlPath, body) {
  const opts = {
    method,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
  };
  if (body !== undefined) opts.body = JSON.stringify(body);
  const res = await fetch(`${baseUrl}${urlPath}`, opts);
  const text = await res.text();
  let json;
  try {
    json = JSON.parse(text);
  } catch {
    json = text;
  }
  return { status: res.status, body: json };
}

const VOLATILE_KEYS = new Set([
  'timestamp',
  'created_at',
  'updated_at',
  'recorded_at',
  'transaction_date',
  'picked_up_at',
  'returned_at',
  'cancelled_at',
  'exchange_date',
  'activated_at',
  'deactivated_at',
  'approved_at',
  'finalized_at',
]);

function normalizeJsonForDiff(val, keyName = '') {
  if (val === null || val === undefined) return val;
  if (Array.isArray(val)) return val.map((item) => normalizeJsonForDiff(item, keyName));
  if (typeof val === 'object') {
    const out = {};
    for (const k of Object.keys(val).sort()) {
      if (VOLATILE_KEYS.has(k)) {
        out[k] = '<VOLATILE_TS>';
      } else {
        out[k] = normalizeJsonForDiff(val[k], k);
      }
    }
    return out;
  }
  return val;
}

function findFirstDiff(a, b, pathStr = '$') {
  if (a === b) return null;
  if (typeof a !== typeof b || a === null || b === null) {
    return `${pathStr}: ${JSON.stringify(a)} !== ${JSON.stringify(b)}`;
  }
  if (Array.isArray(a) !== Array.isArray(b)) {
    return `${pathStr}: array mismatch`;
  }
  if (Array.isArray(a)) {
    if (a.length !== b.length) {
      return `${pathStr}.length: ${a.length} !== ${b.length}`;
    }
    for (let i = 0; i < a.length; i++) {
      const d = findFirstDiff(a[i], b[i], `${pathStr}[${i}]`);
      if (d) return d;
    }
    return null;
  }
  if (typeof a === 'object') {
    const keysA = Object.keys(a).sort();
    const keysB = Object.keys(b).sort();
    if (JSON.stringify(keysA) !== JSON.stringify(keysB)) {
      return `${pathStr} keys differ: ${keysA.join(',')} vs ${keysB.join(',')}`;
    }
    for (const k of keysA) {
      const d = findFirstDiff(a[k], b[k], `${pathStr}.${k}`);
      if (d) return d;
    }
    return null;
  }
  return `${pathStr}: ${JSON.stringify(a)} !== ${JSON.stringify(b)}`;
}

async function getDbFixtures(dbName) {
  const client = new Client({ host: PG_HOST, port: Number(PG_PORT), user: PG_USER, password: PG_PASSWORD, database: dbName });
  await client.connect();
  try {
    const admin = (await client.query(`SELECT id, role, name FROM users WHERE role = 'admin' AND is_deleted = FALSE ORDER BY id LIMIT 1`)).rows[0];
    const salesman = (await client.query(`SELECT id, role, name FROM users WHERE role = 'salesman' AND is_deleted = FALSE ORDER BY id LIMIT 1`)).rows[0];
    const cust = (await client.query(`SELECT id, name, phone FROM users WHERE role = 'customer' AND is_deleted = FALSE ORDER BY id LIMIT 1`)).rows[0];
    const sampleBookings = (await client.query(`SELECT id, status FROM bookings ORDER BY id DESC LIMIT 10`)).rows;
    const activeBookingIds = (await client.query(`SELECT id FROM bookings WHERE status NOT IN ('cancelled', 'completed', 'discarded') ORDER BY id DESC LIMIT 25`)).rows.map((r) => r.id);
    const sampleProduct = (await client.query(`SELECT id, code, name, rent, security_deposit, available_sizes FROM products WHERE status = 'available' AND (available_sizes IS NULL OR array_length(available_sizes, 1) IS NULL) ORDER BY id LIMIT 2`)).rows;
    const repeatCustomer = (await client.query(`SELECT user_id FROM customer_measurement_profiles GROUP BY user_id ORDER BY user_id LIMIT 1`)).rows[0];
    const sampleBp = (await client.query(`SELECT bp.id, bp.booking_id, bp.product_id FROM booking_products bp JOIN bookings b ON bp.booking_id = b.id WHERE bp.status = 'confirmed' AND b.status = 'confirmed' ORDER BY bp.id DESC LIMIT 1`)).rows[0];
    const sampleCatType = (await client.query(`SELECT id, name FROM product_types WHERE is_active = true ORDER BY id LIMIT 1`)).rows[0];
    return { admin, salesman, cust, sampleBookings, activeBookingIds, sampleProduct, repeatCustomer, sampleBp, sampleCatType };
  } finally {
    await client.end();
  }
}

function canonicalizeTieOrder(ep, body) {
  // Some SQL queries (e.g., ORDER BY MIN(bp.booked_from) ASC) have no deterministic
  // tie-breaker in baseline; break ties by id/booking_id without altering primary sort order.
  if (ep.startsWith('/api/reports/outstanding-payments') && Array.isArray(body?.items)) {
    return {
      ...body,
      items: [...body.items].sort((a, b) => {
        const cmp = String(a.pickup_date).localeCompare(String(b.pickup_date));
        return cmp !== 0 ? cmp : (a.booking_id - b.booking_id);
      }),
    };
  }
  if (ep.startsWith('/api/reports/upcoming-operations') && body?.pickups?.items) {
    const sortByKey = (arr, dateKey) => [...arr].sort((a, b) => {
      const cmp = String(a[dateKey]).localeCompare(String(b[dateKey]));
      return cmp !== 0 ? cmp : (a.booking_product_id - b.booking_product_id);
    });
    return {
      pickups: { ...body.pickups, items: sortByKey(body.pickups.items, 'pickup_date') },
      returns: { ...body.returns, items: sortByKey(body.returns.items, 'drop_date') },
      overdue: { ...body.overdue, items: sortByKey(body.overdue.items, 'drop_date') },
    };
  }
  if (ep === '/api/bookings/delayed' && Array.isArray(body)) {
    return body
      .map((row) => ({
        ...row,
        delayed_products: Array.isArray(row.delayed_products)
          ? [...row.delayed_products].sort((a, b) =>
              `${a.code}_${a.size || ''}_${a.booked_to}`.localeCompare(`${b.code}_${b.size || ''}_${b.booked_to}`)
            )
          : row.delayed_products,
      }))
      .sort((a, b) => a.booking_id - b.booking_id);
  }
  return body;
}

async function runPartA(baseUrlA, baseUrlB, token, fixtures) {
  console.log('\n── Part A: 100% Real-Data Read Replay ──');

  const getEndpoints = [
    '/api/health',
    '/api/products',
    '/api/products?includeArchived=true',
    '/api/product-categories',
    ...(fixtures.sampleCatType ? [`/api/product-categories/next-code?type_id=${fixtures.sampleCatType.id}`] : []),
    '/api/bookings',
    '/api/bookings/delayed',
    ...fixtures.sampleBookings.map((b) => `/api/bookings/${b.id}`),
    ...(fixtures.sampleProduct[0] ? [`/api/bookings/by-product/${fixtures.sampleProduct[0].id}`] : []),
    '/api/policies',
    '/api/credit-notes',
    '/api/expenses',
    '/api/expenses/summary',
    '/api/expenses/daily',
    '/api/expenses/recurring',
    '/api/expenses/pending-count',
    '/api/purchases',
    '/api/purchases/summary',
    '/api/cash-adjustments',
    '/api/cash-adjustments/summary',
    '/api/cash-adjustments/pending-count',
    '/api/owner-drawings',
    '/api/owner-drawings/summary',
    '/api/bank-accounts',
    '/api/qr-codes',
    '/api/transporters',
    '/api/vendors',
    '/api/measurement-templates',
    '/api/settings',
    ...(fixtures.repeatCustomer ? [`/api/customer-measurement-profiles/${fixtures.repeatCustomer.user_id}`] : []),
    '/api/reports/ledger?limit=200',
    '/api/reports/ledger/summary',
    '/api/reports/cash-ledger',
    '/api/reports/rental-collection',
    '/api/reports/rental-collection/monthly?fy_start_year=2025',
    '/api/reports/rental-collection/monthly?fy_start_year=2026',
    '/api/reports/rental-collection/bookings?year=2026&month=4',
    '/api/reports/charges',
    '/api/reports/charges/summary',
    '/api/reports/dead-inventory?min_idle_days=30',
    '/api/reports/security-deposits',
    '/api/reports/security-deposits/outstanding',
    '/api/reports/customers?limit=100',
    '/api/reports/customers/outstanding',
    '/api/reports/outstanding-payments',
    '/api/reports/sub-category-revenue',
    '/api/reports/salesman-performance',
    '/api/reports/inventory-utilization',
    '/api/reports/exchange-cancellation-analytics',
    '/api/reports/seasonal-demand',
    '/api/reports/product-performance?limit=100',
    '/api/reports/booking-details',
    '/api/reports/upcoming-operations?date=2026-12-05',
    '/api/reports/pnl',
    '/api/reports/pnl/monthly?fy_start_year=2025',
    '/api/reports/pnl/monthly?fy_start_year=2026',
    '/api/reports/category-bookings?days=30',
    '/api/reports/dashboard-rental-trend?days=30',
  ];

  let passed = 0;
  for (const ep of getEndpoints) {
    const [resA, resB] = await Promise.all([
      apiReq(baseUrlA, token, 'GET', ep),
      apiReq(baseUrlB, token, 'GET', ep),
    ]);
    assert.strictEqual(resA.status, resB.status, `Status mismatch on GET ${ep}: ${resA.status} vs ${resB.status}`);
    const normA = canonicalizeTieOrder(ep, ep === '/api/health' ? normalizeJsonForDiff(resA.body) : resA.body);
    const normB = canonicalizeTieOrder(ep, ep === '/api/health' ? normalizeJsonForDiff(resB.body) : resB.body);
    const diff = findFirstDiff(normA, normB, `GET ${ep}`);
    if (diff) {
      throw new Error(`Part A Read Replay mismatch at ${diff}`);
    }
    passed++;
  }

  if (fixtures.activeBookingIds.length > 0) {
    const [uA, uB] = await Promise.all([
      apiReq(baseUrlA, token, 'POST', '/api/availability/urgent-bulk', { booking_ids: fixtures.activeBookingIds }),
      apiReq(baseUrlB, token, 'POST', '/api/availability/urgent-bulk', { booking_ids: fixtures.activeBookingIds }),
    ]);
    assert.strictEqual(uA.status, uB.status, 'Status mismatch on POST /api/availability/urgent-bulk');
    const diff = findFirstDiff(uA.body, uB.body, 'POST /api/availability/urgent-bulk');
    if (diff) throw new Error(`Part A Read Replay mismatch at ${diff}`);
    passed++;
  }

  console.log(`✅ Part A passed: ${passed}/${passed} real-data endpoints matched with 0 diff.`);
}

async function runRoleParityCheck(baseUrlA, baseUrlB, adminToken, salesmanToken, fixtures) {
  console.log('\n── Part A2: Multi-Role Permission & Response Parity (unauth / salesman / admin) ──');
  const p1 = fixtures.sampleProduct[0];
  assert(p1, 'Need at least 1 product for role parity check');

  const roles = [
    { name: 'unauth', token: null },
    { name: 'salesman', token: salesmanToken },
    { name: 'admin', token: adminToken },
  ];

  const probes = [
    ['GET', '/api/products'],
    ['GET', '/api/reports/ledger'],
    ['GET', '/api/reports/booking-details'],
    ['GET', '/api/reports/salesman-performance'],
    ['GET', '/api/expenses'],
    ['GET', '/api/users'],
    ['GET', '/api/owner-drawings'],
    ['GET', '/api/purchases'],
    ['PUT', '/api/reports/cash-ledger/opening-balance', {}],
    ['PATCH', `/api/products/${p1.id}/rent`, { rent: -1 }],
  ];

  let checks = 0;
  for (const [method, ep, body] of probes) {
    for (const r of roles) {
      const [resA, resB] = await Promise.all([
        apiReq(baseUrlA, r.token, method, ep, body),
        apiReq(baseUrlB, r.token, method, ep, body),
      ]);
      assert.strictEqual(
        resA.status,
        resB.status,
        `Role parity status mismatch [${r.name}] ${method} ${ep}: ${resA.status} vs ${resB.status} | A=${JSON.stringify(resA.body)} | B=${JSON.stringify(resB.body)}`
      );
      const normA = canonicalizeTieOrder(ep, normalizeJsonForDiff(resA.body));
      const normB = canonicalizeTieOrder(ep, normalizeJsonForDiff(resB.body));
      const diff = findFirstDiff(normA, normB, `[${r.name}] ${method} ${ep}`);
      if (diff) {
        throw new Error(`Role parity payload diff at ${diff}`);
      }
      checks++;
    }
  }
  console.log(`✅ Part A2 passed: ${checks}/${checks} role parity checks matched with 0 diff.`);
}

async function runPartB(baseUrlA, baseUrlB, adminToken, salesmanToken, fixtures) {
  console.log('\n── Part B: Deterministic Write Replay + Full PostgreSQL Row Diff ──');

  async function both(method, urlPath, body, overrideToken = null) {
    const authToken = overrideToken || adminToken;
    const [resA, resB] = await Promise.all([
      apiReq(baseUrlA, authToken, method, urlPath, body),
      apiReq(baseUrlB, authToken, method, urlPath, body),
    ]);
    assert.strictEqual(resA.status, resB.status, `Status mismatch on ${method} ${urlPath}: ${resA.status} vs ${resB.status} | A=${JSON.stringify(resA.body)} | B=${JSON.stringify(resB.body)}`);
    assert(resA.status < 400, `Unexpected error status ${resA.status} on ${method} ${urlPath}: ${JSON.stringify(resA.body)}`);
    const diff = findFirstDiff(normalizeJsonForDiff(resA.body), normalizeJsonForDiff(resB.body), `${method} ${urlPath}`);
    if (diff) {
      throw new Error(`Part B API response mismatch at ${diff}`);
    }
    return resA.body;
  }

  // Pick two available sizeless products without bookings in 2030
  const p1 = fixtures.sampleProduct[0];
  const p2 = fixtures.sampleProduct[1] || fixtures.sampleProduct[0];
  assert(p1, 'Need at least 1 available sizeless product in prod clone');

  // 1. Booking preview
  await both('POST', '/api/booking-preview/preview', {
    products: [{ id: p1.id, discountType: 'fixed', discountValue: 100 }],
    transport_charge: 200,
  });

  // 2. Create booking 1 (far future dates 2030-06-10..2030-06-12 to avoid prod conflicts)
  const b1 = await both('POST', '/api/bookings', {
    user_id: fixtures.cust.id,
    booking_date: '2030-05-01',
    products: [
      {
        id: p1.id,
        booked_from: '2030-06-10',
        booked_to: '2030-06-12',
        discountType: 'fixed',
        discountValue: 100,
      },
    ],
    transport_charge: 200,
    special_notes: 'Twin-DB replay note',
    created_by: 'TwinReplayAdmin',
  });

  // 3. Payment on booking 1 (50%+) & confirm
  const firstPay = Math.ceil((p1.rent - 100 + 200) * 0.6);
  await both('POST', '/api/payment-transactions', {
    booking_id: b1.id,
    amount: firstPay,
    type: 'payment',
    method: 'Cash',
    recorded_by: 'TwinReplayAdmin',
    notes: 'Twin replay advance',
  });
  await both('PUT', `/api/bookings/${b1.id}/confirm`, { confirmed_by: 'TwinReplayAdmin' });

  // 4. Save measurements on booking 1
  const bp1 = b1.products[0];
  const mKey = `${bp1.id}_2030-06-10_2030-06-12`;
  await both('PUT', `/api/bookings/${b1.id}`, {
    measurements: { [mKey]: { chest: '40', waist: '34' } },
    special_requirements: JSON.stringify({ [mKey]: 'Twin fit' }),
  });

  // 4b. Product exchange on booking 1 (bp1 -> p2)
  const exPreview = await both('GET', `/api/product-exchanges/preview/${bp1.id}?new_product_id=${p2.id}`);
  const exResult = await both('POST', '/api/product-exchanges', {
    old_booking_product_id: bp1.id,
    new_product_ids: [{ product_id: p2.id, booked_from: '2030-06-10', booked_to: '2030-06-12' }],
    exchange_reason: 'Twin replay exchange',
    exchanged_by: 'TwinReplayAdmin',
    payment_amount: exPreview.calculations?.total_payment_due || 0,
    payment_method: 'Cash',
    payment_recorded_by: 'TwinReplayAdmin',
  });
  assert(exResult, 'Expected exchange result');
  const b1AfterEx = await both('GET', `/api/bookings/${b1.id}`);
  const activeBp1Id = b1AfterEx.products.find((p) => p.status === 'confirmed').id;

  // 5. Create booking 2 for full lifecycle (pickup -> return with late_fee -> security refund -> finalize)
  const b2 = await both('POST', '/api/bookings', {
    user_id: fixtures.cust.id,
    booking_date: '2030-05-02',
    products: [
      {
        id: p1.id,
        booked_from: '2030-07-01',
        booked_to: '2030-07-03',
      },
    ],
    transport_charge: 0,
    created_by: 'TwinReplayAdmin',
  });
  const totalPayB2 = p1.rent + p1.security_deposit;
  await both('POST', '/api/payment-transactions', {
    booking_id: b2.id,
    amount: totalPayB2,
    type: 'payment',
    method: 'UPI',
    recorded_by: 'TwinReplayAdmin',
    notes: 'Full payment for lifecycle replay',
  });
  await both('PUT', `/api/bookings/${b2.id}/confirm`, { confirmed_by: 'TwinReplayAdmin' });
  const bp2 = b2.products[0];
  await both('POST', `/api/lifecycle/${b2.id}/products/pickup`, {
    booking_product_ids: [bp2.id],
    picked_up_by: 'TwinReplayAdmin',
  });
  await both('POST', `/api/lifecycle/${b2.id}/products/return`, {
    returns: [{ booking_product_id: bp2.id }],
    returned_by: 'TwinReplayAdmin',
  });
  const secCalc = await both(
    'GET',
    `/api/lifecycle/${b2.id}/products/${bp2.id}/security-refund/calculate?late_fee=100&damage_fee=0`
  );
  const calc = secCalc.security_calculation;
  await both('POST', `/api/lifecycle/${b2.id}/products/${bp2.id}/security-refund/process`, {
    late_fee: 100,
    damage_fee: 0,
    adjust_non_security: calc?.auto_adjust?.non_security || 0,
    adjust_security_amount: 0,
    security_product_ids: [],
    refund_amount: calc?.remainder ?? Math.max(0, p1.security_deposit - 100),
    payment_method: 'Cash',
    recorded_by: 'TwinReplayAdmin',
    notes: 'Twin security refund',
  });
  await both('POST', `/api/bookings/${b2.id}/finalize`, {
    final_discount: 0,
    finalized_by: 'TwinReplayAdmin',
  });

  // 6. Cancel active product on booking 1 with settlement
  await both('POST', '/api/booking-cancellation', {
    booking_product_ids: [activeBp1Id],
    cancellation_reason: 'Twin replay cancel',
    cancelled_by: 'TwinReplayAdmin',
    settlement_action: 'refund',
    payment_method: 'Cash',
  });

  // 7. Expenses, owner drawings, cash adjustments, opening balance
  await both('POST', '/api/expenses', {
    category: 'TwinTest',
    amount: 350,
    description: 'Replay expense',
    expense_date: '2030-05-05',
    payment_source: 'Shop Cash',
  });
  await both('POST', '/api/owner-drawings', {
    amount: 500,
    description: 'Replay drawing',
    drawing_date: '2030-05-05',
  });
  await both('POST', '/api/cash-adjustments', {
    amount: 150,
    reason: 'Replay surplus',
    adjustment_date: '2030-05-05',
  });
  await both('PUT', '/api/reports/cash-ledger/opening-balance', { amount: 12000 });

  // 7b. Salesman role write parity on PATCH /api/products/:id/rent (must match baseline)
  const originalRent = Number(p1.rent);
  await both('PATCH', `/api/products/${p1.id}/rent`, { rent: originalRent + 100 }, salesmanToken);
  await both('PATCH', `/api/products/${p1.id}/rent`, { rent: originalRent }, adminToken);

  // 8. Bulk delete preview & delete booking 1 (now cancelled)
  await both('GET', '/api/bookings/by-date-range/preview?start_date=2030-05-01&end_date=2030-05-03&status=cancelled,completed');
  await both('POST', '/api/bookings/by-ids/delete', { ids: [b1.id] });

  // 9. Table-by-table full PostgreSQL row diff
  await diffAllPostgresTables();
  console.log('✅ Part B passed: Full write replay & PostgreSQL table-by-table diff matched with 0 diff.');
}

const VOLATILE_COLUMNS = new Set([
  'created_at',
  'updated_at',
  'transaction_date',
  'picked_up_at',
  'returned_at',
  'cancelled_at',
  'exchange_date',
  'activated_at',
  'deactivated_at',
  'approved_at',
  'finalized_at',
  'timestamp',
]);

function normalizeDbRow(tableName, row) {
  const out = {};
  for (const [col, val] of Object.entries(row)) {
    if (VOLATILE_COLUMNS.has(col)) {
      out[col] = '<VOLATILE_TS>';
    } else if (tableName === 'settings' && row.setting_key === 'cash_opening_balance' && col === 'setting_value') {
      try {
        const parsed = JSON.parse(val);
        parsed.set_date = '<TODAY>';
        out[col] = JSON.stringify(parsed);
      } catch {
        out[col] = val;
      }
    } else if (val instanceof Date) {
      out[col] = val.toISOString();
    } else {
      out[col] = val;
    }
  }
  return out;
}

async function diffAllPostgresTables() {
  const clientA = new Client({ host: PG_HOST, port: Number(PG_PORT), user: PG_USER, password: PG_PASSWORD, database: BASELINE_DB });
  const clientB = new Client({ host: PG_HOST, port: Number(PG_PORT), user: PG_USER, password: PG_PASSWORD, database: REFACTOR_DB });
  await clientA.connect();
  await clientB.connect();

  try {
    const tablesRes = await clientA.query(
      `SELECT tablename FROM pg_tables WHERE schemaname = 'public' ORDER BY tablename`
    );
    for (const { tablename } of tablesRes.rows) {
      const colsRes = await clientA.query(
        `SELECT column_name FROM information_schema.columns WHERE table_schema = 'public' AND table_name = $1 ORDER BY ordinal_position`,
        [tablename]
      );
      const hasId = colsRes.rows.some((c) => c.column_name === 'id');
      const orderBy = hasId ? 'ORDER BY id ASC' : `ORDER BY 1 ASC`;

      const [rowsA, rowsB] = await Promise.all([
        clientA.query(`SELECT * FROM "${tablename}" ${orderBy}`),
        clientB.query(`SELECT * FROM "${tablename}" ${orderBy}`),
      ]);

      assert.strictEqual(
        rowsA.rows.length,
        rowsB.rows.length,
        `Table ${tablename} row count mismatch: ${rowsA.rows.length} vs ${rowsB.rows.length}`
      );

      for (let i = 0; i < rowsA.rows.length; i++) {
        const normA = normalizeDbRow(tablename, rowsA.rows[i]);
        const normB = normalizeDbRow(tablename, rowsB.rows[i]);
        const diff = findFirstDiff(normA, normB, `${tablename}[${i}]`);
        if (diff) {
          throw new Error(`PostgreSQL table row diff in ${diff}`);
        }
      }
    }
  } finally {
    await clientA.end();
    await clientB.end();
  }
}

async function main() {
  runInvarianceChecks();
  console.log('🛡️  Invariance guard passed (frozen golden checksum + layer + migration + .env checks).');

  const skipRestore = process.argv.includes('--skip-restore');

  if (!skipRestore) {
    console.log('🔄 Resetting rental_db_baseline and rental_db_refactor from Step 0 prod dump...');
    await restoreDbFromDump(BASELINE_DB);
    await restoreDbFromDump(REFACTOR_DB);
  }

  const fixtures = await getDbFixtures(BASELINE_DB);
  assert(fixtures.admin, 'No admin user found in baseline DB');
  assert(fixtures.salesman, 'No salesman user found in baseline DB');

  const adminToken = jwt.sign(
    { userId: fixtures.admin.id, role: fixtures.admin.role, name: fixtures.admin.name },
    JWT_SECRET,
    { expiresIn: '1h' }
  );
  const salesmanToken = jwt.sign(
    { userId: fixtures.salesman.id, role: fixtures.salesman.role, name: fixtures.salesman.name },
    JWT_SECRET,
    { expiresIn: '1h' }
  );

  const baseUrlA = `http://localhost:${BASELINE_PORT}`;
  const baseUrlB = `http://localhost:${REFACTOR_PORT}`;

  console.log(`🚀 Starting baseline (${BASELINE_PORT} -> ${BASELINE_DB}) and refactor (${REFACTOR_PORT} -> ${REFACTOR_DB})...`);
  const childA = startBackendServer(path.join(BASELINE_DIR, 'src/server.js'), BASELINE_PORT, BASELINE_DB);
  const childB = startBackendServer(path.join(REFACTOR_DIR, 'src/server.js'), REFACTOR_PORT, REFACTOR_DB);

  try {
    await Promise.all([
      waitForHealth(baseUrlA, childA, 'baseline'),
      waitForHealth(baseUrlB, childB, 'refactor'),
    ]);

    await runPartA(baseUrlA, baseUrlB, adminToken, fixtures);
    await runRoleParityCheck(baseUrlA, baseUrlB, adminToken, salesmanToken, fixtures);
    await runPartB(baseUrlA, baseUrlB, adminToken, salesmanToken, fixtures);

    console.log('\n🎉 TWIN-DB DIFFERENTIAL REPLAY PASSED WITH ZERO DIFF!');
  } finally {
    childA.kill('SIGTERM');
    childB.kill('SIGTERM');
    if (!skipRestore) {
      console.log('🧹 Restoring rental_db_baseline and rental_db_refactor to clean Step 0 prod state...');
      await restoreDbFromDump(BASELINE_DB);
      await restoreDbFromDump(REFACTOR_DB);
    }
  }
}

main().catch((err) => {
  console.error('\n❌ Twin-DB Differential Replay FAILED:', err);
  process.exit(1);
});
