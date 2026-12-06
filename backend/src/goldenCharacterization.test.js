/**
 * goldenCharacterization.test.js
 *
 * Golden / characterization API contract tests locking down exact JSON
 * response shapes and values on `refactor` BEFORE any refactoring PRs (PR 2+).
 */

const express = require('express');
const bodyParser = require('body-parser');
const request = require('supertest');
const pool = require('./database/connection');
const { verifyToken, generateToken } = require('./middleware/auth');
const requireRole = require('./middleware/requireRole');
const routePermissions = require('./middleware/routePermissions');

function buildFullApiApp() {
  const app = express();
  app.use(bodyParser.json({ limit: '10mb' }));
  app.use('/api/health', require('./routes/health'));
  app.use('/api/auth', require('./routes/auth'));
  app.use('/api', verifyToken);

  for (const [routePath, roles] of Object.entries(routePermissions.routes)) {
    app.use(routePath, requireRole(...roles), require(`./routes/${routePermissions.files[routePath]}`));
  }
  const sharedPaths = Object.keys(routePermissions.files).filter((p) => !routePermissions.routes[p]);
  for (const routePath of sharedPaths) {
    app.use(routePath, require(`./routes/${routePermissions.files[routePath]}`));
  }
  return app;
}

describe('Golden API Characterization Suite (PR 1 Baseline)', () => {
  const app = buildFullApiApp();
  const adminToken = generateToken({ id: 1, role: 'admin', name: 'Golden Admin' }).token;
  const salesmanToken = generateToken({ id: 2, role: 'salesman', name: 'Golden Salesman' }).token;

  let userId;
  let catId;
  let templateId;
  let typeId;
  let prod1Id;
  let prod2Id;
  let bookingId;
  let bp1Id;
  let origObSetting;

  beforeAll(async () => {
    const ob = await pool.query("SELECT setting_value FROM settings WHERE setting_key = 'cash_opening_balance'");
    origObSetting = ob.rows[0]?.setting_value ?? null;

    await pool.query("DELETE FROM customer_measurement_profiles WHERE user_id = $1", [userId]);
    await pool.query("DELETE FROM owner_drawings WHERE recorded_by = 'golden_admin'");
    await pool.query("DELETE FROM expenses WHERE recorded_by = 'golden_admin'");
    await pool.query("DELETE FROM payment_transactions WHERE recorded_by = 'golden_admin'");
    await pool.query("DELETE FROM bookings WHERE created_by = 'golden_admin'");
    await pool.query("DELETE FROM products WHERE code LIKE 'GOLD-%'");
    await pool.query("DELETE FROM product_types WHERE name LIKE 'GoldenType%'");
    await pool.query("DELETE FROM product_categories WHERE name = 'GoldenCat'");
    await pool.query("DELETE FROM measurement_templates WHERE name = 'GoldenTemplate'");
    await pool.query("DELETE FROM users WHERE phone = '9000000055'");

    const u = await pool.query(
      `INSERT INTO users (name, phone, phone_country, username, password, role)
       VALUES ('Golden Customer', '9000000055', 'IN', 'golden_cust', 'hash', 'customer') RETURNING id`
    );
    userId = u.rows[0].id;

    const mt = await pool.query(
      `INSERT INTO measurement_templates (name, fields)
       VALUES ('GoldenTemplate', $1::jsonb) RETURNING id`,
      [JSON.stringify([{ key: 'chest', label: 'Chest', group: 'Upper' }])]
    );
    templateId = mt.rows[0].id;

    const cat = await pool.query(
      `INSERT INTO product_categories (name, display_order) VALUES ('GoldenCat', 777) RETURNING id`
    );
    catId = cat.rows[0].id;

    const pt = await pool.query(
      `INSERT INTO product_types (name, category_id, size_type, measurement_template_id, code_prefix, display_order)
       VALUES ('GoldenType', $1, 'standard', $2, 'GOLD', 1) RETURNING id`,
      [catId, templateId]
    );
    typeId = pt.rows[0].id;

    const p1 = await pool.query(
      `INSERT INTO products (code, name, rent, security_deposit, category, category_id, available_sizes, rent_overrides, status)
       VALUES ('GOLD-000001', 'GoldenType', 10000, 5000, 'GoldenCat', $1, ARRAY['M', 'L'], '{"L": 12000}'::jsonb, 'available')
       RETURNING id`,
      [catId]
    );
    prod1Id = p1.rows[0].id;

    const p2 = await pool.query(
      `INSERT INTO products (code, name, rent, security_deposit, category, category_id, status)
       VALUES ('GOLD-000002', 'GoldenType', 15000, 6000, 'GoldenCat', $1, 'available')
       RETURNING id`,
      [catId]
    );
    prod2Id = p2.rows[0].id;

    const b = await pool.query(
      `INSERT INTO bookings (user_id, booking_date, booked_from, booked_to, status, transport_charge, special_requirements, created_by)
       VALUES ($1, '2026-04-05', '2026-05-10', '2026-05-13', 'confirmed', 500, 'Golden note', 'golden_admin')
       RETURNING id`,
      [userId]
    );
    bookingId = b.rows[0].id;

    const bp = await pool.query(
      `INSERT INTO booking_products (booking_id, product_id, booked_from, booked_to, status, rent, security_deposit, effective_rent, size, measurements, special_requirements)
       VALUES ($1, $2, '2026-05-10', '2026-05-13', 'confirmed', 10000, 5000, 10000, 'M', '{"chest":"40"}'::jsonb, 'Slim fit')
       RETURNING id`,
      [bookingId, prod1Id]
    );
    bp1Id = bp.rows[0].id;

    await pool.query(
      `INSERT INTO product_charges (booking_product_id, charge_type, due_amount, paid_amount)
       VALUES ($1, 'rent', 10000, 6000), ($1, 'security', 5000, 0)`,
      [bp1Id]
    );

    await pool.query(
      `INSERT INTO payment_transactions (booking_id, amount, type, method, recorded_by, transaction_date, charge_breakdown)
       VALUES ($1, 6000, 'payment', 'Cash', 'golden_admin', '2026-04-05 12:00:00', '{"rent": 6000}'::jsonb)`,
      [bookingId]
    );
  });

  afterAll(async () => {
    if (origObSetting !== null) {
      await pool.query(
        `INSERT INTO settings (setting_key, setting_value, setting_type, category)
         VALUES ('cash_opening_balance', $1, 'json', 'financial')
         ON CONFLICT (setting_key) DO UPDATE SET setting_value = $1`,
        [origObSetting]
      );
    } else {
      await pool.query("DELETE FROM settings WHERE setting_key = 'cash_opening_balance'");
    }

    await pool.query("DELETE FROM customer_measurement_profiles WHERE user_id = $1", [userId]);
    await pool.query("DELETE FROM owner_drawings WHERE recorded_by = 'golden_admin'");
    await pool.query("DELETE FROM expenses WHERE recorded_by = 'golden_admin'");
    await pool.query("DELETE FROM payment_transactions WHERE recorded_by = 'golden_admin'");
    await pool.query("DELETE FROM product_charges WHERE booking_product_id IN (SELECT id FROM booking_products WHERE booking_id IN (SELECT id FROM bookings WHERE id = $1 OR user_id = $2))", [bookingId, userId]);
    await pool.query("DELETE FROM booking_products WHERE booking_id IN (SELECT id FROM bookings WHERE id = $1 OR user_id = $2)", [bookingId, userId]);
    await pool.query("DELETE FROM bookings WHERE id = $1 OR user_id = $2", [bookingId, userId]);
    await pool.query("DELETE FROM products WHERE id IN ($1, $2)", [prod1Id, prod2Id]);
    await pool.query("DELETE FROM product_types WHERE id = $1", [typeId]);
    await pool.query("DELETE FROM product_categories WHERE id = $1", [catId]);
    await pool.query("DELETE FROM measurement_templates WHERE id = $1", [templateId]);
    await pool.query("DELETE FROM users WHERE id = $1", [userId]);
  });

  test('Golden: GET /api/products & PATCH /api/products/:id/rent current behavior', async () => {
    const listRes = await request(app)
      .get('/api/products?search=GOLD-000001')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(listRes.status).toBe(200);
    expect(listRes.body).toHaveLength(1);
    expect(listRes.body[0]).toMatchObject({
      id: prod1Id,
      code: 'GOLD-000001',
      name: 'GoldenType',
      rent: 10000,
      security_deposit: 5000,
      rents_by_size: { M: 10000, L: 12000 },
    });
    expect(listRes.body[0].rent_overrides).toBeUndefined();

    // PR 2 enforces admin-only role on PATCH /:id/rent
    const salesPatch = await request(app)
      .patch(`/api/products/${prod2Id}/rent`)
      .set('Authorization', `Bearer ${salesmanToken}`)
      .send({ rent: 14000 });
    expect(salesPatch.status).toBe(403);

    const adminPatch = await request(app)
      .patch(`/api/products/${prod2Id}/rent`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ rent: 14000 });
    expect(adminPatch.status).toBe(200);
    expect(adminPatch.body.rent).toBe(14000);

    // Restore rent
    await request(app)
      .patch(`/api/products/${prod2Id}/rent`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ rent: 15000 });
  });

  test('Golden: GET /api/product-categories and /next-code exact shape', async () => {
    const catRes = await request(app)
      .get('/api/product-categories')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(catRes.status).toBe(200);
    const goldCat = catRes.body.categories.find((c) => c.id === catId);
    expect(goldCat).toBeDefined();
    expect(goldCat.types[0]).toMatchObject({
      id: typeId,
      name: 'GoldenType',
      size_type: 'standard',
      code_prefix: 'GOLD',
      measurement_template_id: templateId,
    });

    const nextCodeRes = await request(app)
      .get(`/api/product-categories/next-code?type_id=${typeId}`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(nextCodeRes.status).toBe(200);
    expect(nextCodeRes.body).toEqual({
      suggested_code: 'GOLD-000003',
      prefix: 'GOLD-',
      next_number: 3,
      default_prefix: null,
    });
  });

  test('Golden: GET /api/bookings, /api/bookings/:id, and POST /api/booking-preview/preview', async () => {
    const listRes = await request(app)
      .get('/api/bookings?search=Golden%20Customer')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(listRes.status).toBe(200);
    expect(listRes.body).toHaveLength(1);
    expect(listRes.body[0]).toMatchObject({
      id: bookingId,
      status: 'confirmed',
      special_requirements: 'Golden note',
      user: expect.objectContaining({ id: userId, name: 'Golden Customer', phone: '9000000055' }),
    });
    expect(Array.isArray(listRes.body[0].products)).toBe(true);

    const detailRes = await request(app)
      .get(`/api/bookings/${bookingId}`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(detailRes.status).toBe(200);
    expect(detailRes.body).toHaveProperty('payment_summary');
    expect(detailRes.body.payment_summary.totals).toMatchObject({
      total_due: 15500,
      total_paid: 6000,
      total_refunded: 0,
      balance: 9500,
    });
    expect(detailRes.body.payment_summary.charge_breakdown.rent).toMatchObject({ due: 10000, paid: 6000 });
    expect(detailRes.body.payment_summary.charge_breakdown.transport).toMatchObject({ due: 500, paid: 0 });
    expect(detailRes.body.payment_summary.charge_breakdown.security).toMatchObject({ due: 5000, paid: 0 });

    const previewRes = await request(app)
      .post('/api/booking-preview/preview')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        products: [{ id: prod1Id, discountType: 'fixed', discountValue: 1000 }],
        transport_charge: 500,
      });
    expect(previewRes.status).toBe(200);
    expect(previewRes.body).toMatchObject({
      subtotal: 9000,
      transport_charge: 500,
      total: 9500,
    });
  });

  test('Golden: GET /api/customer-measurement-profiles/:userId & /api/product-exchanges/preview/:bpId', async () => {
    const mKey = `${bp1Id}_2026-05-10_2026-05-13`;
    const putRes = await request(app)
      .put(`/api/bookings/${bookingId}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        measurements: { [mKey]: { chest: '40' } },
        special_requirements: JSON.stringify({ [mKey]: 'Slim fit' }),
      });
    expect(putRes.status).toBe(200);

    const profRes = await request(app)
      .get(`/api/customer-measurement-profiles/${userId}`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(profRes.status).toBe(200);
    expect(profRes.body).toHaveProperty('profiles');
    expect(Array.isArray(profRes.body.profiles.GoldenType)).toBe(true);
    expect(profRes.body.profiles.GoldenType[0]).toMatchObject({
      measurementTemplateId: templateId,
      measurements: { chest: '40' },
      sourceProductCode: 'GOLD-000001',
    });

    const exPrevRes = await request(app)
      .get(`/api/product-exchanges/preview/${bp1Id}?new_product_id=${prod2Id}`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(exPrevRes.status).toBe(200);
    expect(exPrevRes.body).toHaveProperty('calculations');
    expect(exPrevRes.body.calculations).toHaveProperty('exchange_penalty');
    expect(exPrevRes.body.calculations).toHaveProperty('total_payment_due');
  });

  test('Golden: Reports endpoints & PUT /api/reports/cash-ledger/opening-balance', async () => {
    const obRes = await request(app)
      .put('/api/reports/cash-ledger/opening-balance')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ amount: 2500 });
    expect(obRes.status).toBe(200);
    expect(obRes.body.setting_key).toBe('cash_opening_balance');
    expect(JSON.parse(obRes.body.setting_value).amount).toBe(2500);

    const endpoints = [
      '/api/reports/ledger',
      '/api/reports/ledger/summary',
      '/api/reports/cash-ledger',
      '/api/reports/rental-collection',
      '/api/reports/rental-collection/monthly?fy_start_year=2026',
      '/api/reports/charges',
      '/api/reports/charges/summary',
      '/api/reports/dead-inventory',
      '/api/reports/security-deposits',
      '/api/reports/security-deposits/outstanding',
      '/api/reports/customers',
      '/api/reports/customers/outstanding',
      '/api/reports/outstanding-payments',
      '/api/reports/sub-category-revenue',
      '/api/reports/salesman-performance',
      '/api/reports/inventory-utilization',
      '/api/reports/exchange-cancellation-analytics',
      '/api/reports/seasonal-demand',
      '/api/reports/product-performance',
      '/api/reports/booking-details',
      '/api/reports/upcoming-operations',
      '/api/reports/pnl',
      '/api/reports/pnl/monthly?fy_start_year=2026',
      '/api/reports/category-bookings?days=7',
      '/api/reports/dashboard-rental-trend?days=7',
    ];

    for (const ep of endpoints) {
      const res = await request(app)
        .get(ep)
        .set('Authorization', `Bearer ${adminToken}`);
      expect(res.status).toBe(200);
      expect(res.body).toBeDefined();
    }
  });

  test('Golden: bulk-delete preview & deleteBookingsByIds routes (admin only)', async () => {
    const bDel = await pool.query(
      `INSERT INTO bookings (user_id, booking_date, booked_from, booked_to, status, created_by)
       VALUES ($1, '2026-04-06', '2026-05-15', '2026-05-16', 'cancelled', 'golden_admin')
       RETURNING id`,
      [userId]
    );
    const delBookingId = bDel.rows[0].id;

    expect((await request(app).get('/api/bookings/by-date-range/preview').set('Authorization', `Bearer ${salesmanToken}`)).status).toBe(403);
    expect((await request(app).get('/api/bookings/by-date-range/preview').set('Authorization', `Bearer ${adminToken}`)).status).toBe(400);

    const prevRes = await request(app)
      .get('/api/bookings/by-date-range/preview?start_date=2026-04-01&end_date=2026-04-30&status=cancelled')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(prevRes.status).toBe(200);
    expect(prevRes.body.count).toBeGreaterThanOrEqual(1);
    expect(Array.isArray(prevRes.body.bookings)).toBe(true);

    expect((await request(app).post('/api/bookings/by-ids/delete').set('Authorization', `Bearer ${adminToken}`).send({ ids: [] })).status).toBe(400);
    expect((await request(app).post('/api/bookings/by-ids/delete').set('Authorization', `Bearer ${adminToken}`).send({ ids: ['abc'] })).status).toBe(400);

    const delRes = await request(app)
      .post('/api/bookings/by-ids/delete')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ ids: [delBookingId] });
    expect(delRes.status).toBe(200);
    expect(delRes.body.deleted_count).toBe(1);
  });
});
