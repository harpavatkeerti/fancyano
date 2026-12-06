/**
 * reportServiceAdvanced.test.js
 *
 * Integration & characterization tests covering Cash Ledger, Inventory Utilization,
 * Exchange/Cancellation Analytics, Seasonal Demand, Sub-Category Revenue, P&L,
 * Category Bookings, and Dashboard Rental Trend.
 */

const pool = require('../database/connection');
const reportService = require('./reportService');
const settingsService = require('./settingsService');

describe('ReportService — Advanced Modules & Characterization', () => {
  const TEST_PHONE = '9000000066';
  let userId;
  let catId;
  let prod1Id;
  let prod2Id;
  let booking1Id;
  let booking2Id;
  let bp1Id;
  let bp2Id;
  let origOpeningSetting = null;

  beforeAll(async () => {
    origOpeningSetting = await settingsService.getByKey('cash_opening_balance');

    await pool.query(`DELETE FROM owner_drawings WHERE recorded_by = 'rpt_adv_admin'`);
    await pool.query(`DELETE FROM cash_adjustments WHERE recorded_by = 'rpt_adv_admin'`);
    await pool.query(`DELETE FROM expenses WHERE recorded_by = 'rpt_adv_admin'`);
    await pool.query(`DELETE FROM purchases WHERE recorded_by = 'rpt_adv_admin'`);
    await pool.query(`DELETE FROM payment_transactions WHERE recorded_by = 'rpt_adv_admin'`);
    await pool.query(`DELETE FROM bookings WHERE created_by = 'rpt_adv_admin'`);
    await pool.query(`DELETE FROM products WHERE code LIKE 'RPT-ADV-%'`);
    await pool.query(`DELETE FROM product_categories WHERE name = 'RptAdvCat'`);
    await pool.query(`DELETE FROM users WHERE phone = $1`, [TEST_PHONE]);

    const u = await pool.query(
      `INSERT INTO users (name, phone, phone_country, username, password, role)
       VALUES ('Rpt Adv Customer', $1, 'IN', 'rpt_adv_user', 'hash', 'customer') RETURNING id`,
      [TEST_PHONE]
    );
    userId = u.rows[0].id;

    const c = await pool.query(
      `INSERT INTO product_categories (name, display_order) VALUES ('RptAdvCat', 500) RETURNING id`
    );
    catId = c.rows[0].id;

    const p1 = await pool.query(
      `INSERT INTO products (code, name, rent, security_deposit, category_id, available_sizes, status)
       VALUES ('RPT-ADV-1', 'RptAdvLehenga', 10000, 5000, $1, ARRAY['M', 'L'], 'available') RETURNING id`,
      [catId]
    );
    prod1Id = p1.rows[0].id;

    const p2 = await pool.query(
      `INSERT INTO products (code, name, rent, security_deposit, category_id, status)
       VALUES ('RPT-ADV-2', 'RptAdvSherwani', 8000, 4000, $1, 'available') RETURNING id`,
      [catId]
    );
    prod2Id = p2.rows[0].id;

    // Booking 1: in 2025-09-28..2025-10-05 (spans Sept-Oct 2025)
    const b1 = await pool.query(
      `INSERT INTO bookings (user_id, booking_date, booked_from, booked_to, status, created_by)
       VALUES ($1, CURRENT_DATE, '2025-09-28', '2025-10-05', 'confirmed', 'rpt_adv_admin') RETURNING id`,
      [userId]
    );
    booking1Id = b1.rows[0].id;

    const bp1 = await pool.query(
      `INSERT INTO booking_products (booking_id, product_id, booked_from, booked_to, status, rent, security_deposit, effective_rent, size)
       VALUES ($1, $2, '2025-09-28', '2025-10-05', 'confirmed', 10000, 5000, 10000, 'M') RETURNING id`,
      [booking1Id, prod1Id]
    );
    bp1Id = bp1.rows[0].id;

    await pool.query(
      `INSERT INTO product_charges (booking_product_id, charge_type, due_amount, paid_amount)
       VALUES ($1, 'rent', 10000, 7000)`,
      [bp1Id]
    );

    // Booking 2: in 2026-09-28..2026-10-05 (for YoY seasonal demand) + exchanged product
    const b2 = await pool.query(
      `INSERT INTO bookings (user_id, booking_date, booked_from, booked_to, status, created_by)
       VALUES ($1, CURRENT_DATE, '2026-09-28', '2026-10-05', 'confirmed', 'rpt_adv_admin') RETURNING id`,
      [userId]
    );
    booking2Id = b2.rows[0].id;

    const bp2 = await pool.query(
      `INSERT INTO booking_products (booking_id, product_id, booked_from, booked_to, status, rent, security_deposit, effective_rent)
       VALUES ($1, $2, '2026-09-28', '2026-10-05', 'confirmed', 8000, 4000, 8000) RETURNING id`,
      [booking2Id, prod2Id]
    );
    bp2Id = bp2.rows[0].id;

    // Transactions: one in carry-forward window (2026-04-02), one in range (2026-04-12), one today for dashboard trend
    await pool.query(
      `INSERT INTO payment_transactions (booking_id, amount, type, method, recorded_by, transaction_date, charge_breakdown)
       VALUES
         ($1, 5000, 'payment', 'Cash', 'rpt_adv_admin', '2026-04-02 10:00:00', '{"rent": 4000, "security": 1000}'::jsonb),
         ($1, 2000, 'refund', 'Cash', 'rpt_adv_admin', '2026-04-12 11:00:00', '{"security_refund": 1000}'::jsonb),
         ($2, 3000, 'payment', 'Cash', 'rpt_adv_admin', NOW(), '{"rent": 3000}'::jsonb)`,
      [booking1Id, booking2Id]
    );

    // Expenses, cash adjustments, owner drawings, purchases
    await pool.query(
      `INSERT INTO expenses (category, amount, description, expense_date, recorded_by, approval_status, payment_source)
       VALUES
         ('Misc', 500, 'Carry expense', '2026-04-03', 'rpt_adv_admin', 'approved', 'Shop Cash'),
         ('Rent', 1200, 'Range expense', '2026-04-15', 'rpt_adv_admin', 'approved', 'Shop Cash')`
    );
    await pool.query(
      `INSERT INTO cash_adjustments (amount, reason, adjustment_date, recorded_by, approval_status)
       VALUES
         (300, 'Carry surplus', '2026-04-04', 'rpt_adv_admin', 'approved'),
         (-100, 'Range shortage', '2026-04-16', 'rpt_adv_admin', 'approved')`
    );
    await pool.query(
      `INSERT INTO owner_drawings (amount, description, drawing_date, recorded_by)
       VALUES
         (1000, 'Carry draw', '2026-04-05', 'rpt_adv_admin'),
         (800, 'Range draw', '2026-04-17', 'rpt_adv_admin')`
    );
    await pool.query(
      `INSERT INTO purchases (vendor_name, item_description, amount, purchase_date, recorded_by)
       VALUES ('Adv Vendor', 'Fabric', 2500, '2026-04-14', 'rpt_adv_admin')`
    );
  });

  afterAll(async () => {
    if (origOpeningSetting) {
      await settingsService.update('cash_opening_balance', {
        setting_value: origOpeningSetting.setting_value,
      });
    } else {
      await pool.query("DELETE FROM settings WHERE setting_key = 'cash_opening_balance'");
    }

    await pool.query(`DELETE FROM owner_drawings WHERE recorded_by = 'rpt_adv_admin'`);
    await pool.query(`DELETE FROM cash_adjustments WHERE recorded_by = 'rpt_adv_admin'`);
    await pool.query(`DELETE FROM expenses WHERE recorded_by = 'rpt_adv_admin'`);
    await pool.query(`DELETE FROM purchases WHERE recorded_by = 'rpt_adv_admin'`);
    await pool.query(`DELETE FROM payment_transactions WHERE recorded_by = 'rpt_adv_admin'`);
    await pool.query(`DELETE FROM product_charges WHERE booking_product_id IN ($1, $2)`, [bp1Id, bp2Id]);
    await pool.query(`DELETE FROM booking_products WHERE booking_id IN ($1, $2)`, [booking1Id, booking2Id]);
    await pool.query(`DELETE FROM bookings WHERE id IN ($1, $2)`, [booking1Id, booking2Id]);
    await pool.query(`DELETE FROM products WHERE id IN ($1, $2)`, [prod1Id, prod2Id]);
    await pool.query(`DELETE FROM product_categories WHERE id = $1`, [catId]);
    await pool.query(`DELETE FROM users WHERE id = $1`, [userId]);
  });

  it('getCashLedger computes opening balance, carry-forward, running balances, and closing balance', async () => {
    const obVal = JSON.stringify({ amount: 10000, set_date: '2026-04-01', set_by: 'test' });
    await pool.query(
      `INSERT INTO settings (setting_key, setting_value, setting_type, category)
       VALUES ('cash_opening_balance', $1, 'json', 'financial')
       ON CONFLICT (setting_key) DO UPDATE SET setting_value = $1`,
      [obVal]
    );

    // Carry-forward from 2026-04-01 to 2026-04-10: +5000 (payment) -500 (exp) +300 (adj) -1000 (draw) = +3800 -> 13800
    const ranged = await reportService.getCashLedger({
      start_date: '2026-04-10',
      end_date: '2026-04-20',
    });
    expect(ranged.opening_balance).toBe(13800);
    expect(ranged.opening_balance_date).toBe('2026-04-01');
    expect(ranged.entries.length).toBeGreaterThanOrEqual(4);
    // Running balance check: closing = opening + credits - debits
    expect(ranged.closing_balance).toBe(ranged.opening_balance + ranged.total_credits - ranged.total_debits);

    // Unfiltered (defaults from openingDate)
    const full = await reportService.getCashLedger();
    expect(full.opening_balance).toBe(10000);
    expect(full.closing_balance).toBe(full.opening_balance + full.total_credits - full.total_debits);
  });

  it('getCustomerReport supports date filters', async () => {
    const today = new Date().toISOString().split('T')[0];
    const rows = await reportService.getCustomerReport({
      limit: 10,
      start_date: today,
      end_date: today,
    });
    expect(Array.isArray(rows)).toBe(true);
    expect(rows.some((r) => r.customer_phone === TEST_PHONE)).toBe(true);
  });

  it('getInventoryUtilization returns overall, by_category, and monthly_trend with and without date range', async () => {
    const noDates = await reportService.getInventoryUtilization();
    expect(noDates.overall).toHaveProperty('total_products');
    expect(noDates.overall).toHaveProperty('booked_now');
    expect(noDates.overall).toHaveProperty('available_now');
    expect(noDates.overall).toHaveProperty('utilization_pct');
    expect(Array.isArray(noDates.by_category)).toBe(true);
    expect(Array.isArray(noDates.monthly_trend)).toBe(true);

    const withDates = await reportService.getInventoryUtilization({
      start_date: '2025-09-01',
      end_date: '2025-10-31',
    });
    expect(withDates.overall.booked_now).toBeGreaterThanOrEqual(1);
    expect(withDates.monthly_trend.length).toBe(2);
  });

  it('getExchangeCancellationAnalytics returns overview, monthly, top_exchanged, and exchange_reasons', async () => {
    const all = await reportService.getExchangeCancellationAnalytics();
    expect(all.overview).toHaveProperty('total_bookings');
    expect(all.overview).toHaveProperty('cancellation_rate');
    expect(all.overview).toHaveProperty('exchange_rate');
    expect(Array.isArray(all.monthly)).toBe(true);
    expect(Array.isArray(all.top_exchanged)).toBe(true);
    expect(Array.isArray(all.exchange_reasons)).toBe(true);

    const today = new Date().toISOString().split('T')[0];
    const ranged = await reportService.getExchangeCancellationAnalytics({
      start_date: today,
      end_date: today,
    });
    expect(ranged.overview.total_bookings).toBeGreaterThanOrEqual(2);
  });

  it('getSeasonalDemand expands multi-month bookings and builds YoY growth', async () => {
    const res = await reportService.getSeasonalDemand();
    expect(Array.isArray(res.heatmap)).toBe(true);
    expect(Array.isArray(res.monthly_totals)).toBe(true);
    expect(res.years).toContain(2025);
    expect(res.years).toContain(2026);
    expect(res.stock).toHaveProperty('RptAdvLehenga', 2);
    expect(res.peak_months).toHaveProperty('RptAdvLehenga');
    expect(res.yoy_growth.length).toBeGreaterThanOrEqual(2);
  });

  it('getSubCategoryRevenue aggregates revenue by sub-category with and without dates', async () => {
    const all = await reportService.getSubCategoryRevenue();
    expect(Array.isArray(all.items)).toBe(true);
    expect(all.totals).toHaveProperty('total_charged');
    expect(all.totals).toHaveProperty('total_collected');

    const today = new Date().toISOString().split('T')[0];
    const ranged = await reportService.getSubCategoryRevenue({ start_date: today, end_date: today });
    expect(ranged.items.some((i) => i.sub_category === 'RptAdvLehenga')).toBe(true);
  });

  it('getProfitAndLoss and getProfitAndLossMonthly return expected P&L metrics', async () => {
    const pnlAll = await reportService.getProfitAndLoss();
    expect(pnlAll).toHaveProperty('revenue');
    expect(pnlAll).toHaveProperty('refunds');
    expect(pnlAll).toHaveProperty('net_revenue');
    expect(pnlAll).toHaveProperty('expenses');
    expect(pnlAll).toHaveProperty('purchases');
    expect(pnlAll).toHaveProperty('profit');
    expect(pnlAll).toHaveProperty('profit_margin');
    expect(pnlAll.profit).toBe(pnlAll.net_revenue - pnlAll.expenses - pnlAll.purchases);

    const pnlRanged = await reportService.getProfitAndLoss({
      start_date: '2026-04-01',
      end_date: '2026-04-30',
    });
    expect(pnlRanged.expenses).toBeGreaterThanOrEqual(1700);
    expect(pnlRanged.purchases).toBeGreaterThanOrEqual(2500);
    expect(pnlRanged.security_collected).toBeGreaterThanOrEqual(1000);
    expect(pnlRanged.security_refunded).toBeGreaterThanOrEqual(1000);

    const monthly = await reportService.getProfitAndLossMonthly(2026);
    expect(monthly).toHaveLength(12);
    expect(monthly[0]).toHaveProperty('month_label');
    expect(monthly[0]).toHaveProperty('profit');
  });

  it('getCategoryBookings and getDashboardRentalTrend return widget datasets', async () => {
    const catAll = await reportService.getCategoryBookings({ days: 7 });
    expect(Array.isArray(catAll)).toBe(true);
    expect(catAll.some((r) => r.sub_category === 'RptAdvLehenga')).toBe(true);

    const catFiltered = await reportService.getCategoryBookings({ days: 30, category: 'RptAdvCat' });
    expect(catFiltered.every((r) => r.parent_category === 'RptAdvCat')).toBe(true);

    const trend = await reportService.getDashboardRentalTrend({ days: 7 });
    expect(trend).toHaveLength(7);
    expect(trend[trend.length - 1]).toHaveProperty('date');
    expect(Number(trend[trend.length - 1].amount)).toBeGreaterThanOrEqual(3000);
  });

  it('setCashOpeningBalance validates and upserts setting via settingsService', async () => {
    await expect(reportService.setCashOpeningBalance({ amount: null })).rejects.toMatchObject({ status: 400 });
    await expect(reportService.setCashOpeningBalance({ amount: 'not-a-number' })).rejects.toMatchObject({ status: 400 });

    const saved = await pool.query("SELECT * FROM settings WHERE setting_key = 'cash_opening_balance'");
    try {
      await pool.query("DELETE FROM settings WHERE setting_key = 'cash_opening_balance'");
      const created = await reportService.setCashOpeningBalance({ amount: 1500.4 });
      expect(JSON.parse(created.setting_value)).toMatchObject({ amount: 1500, set_by: 'admin' });

      const updated = await reportService.setCashOpeningBalance({ amount: 3200, setBy: 'Owner' });
      expect(JSON.parse(updated.setting_value)).toMatchObject({ amount: 3200, set_by: 'Owner' });
    } finally {
      if (saved.rows.length > 0) {
        const s = saved.rows[0];
        await pool.query(
          `INSERT INTO settings (setting_key, setting_value, setting_type, description, category)
           VALUES ($1, $2, $3, $4, $5)
           ON CONFLICT (setting_key) DO UPDATE SET setting_value = EXCLUDED.setting_value`,
          [s.setting_key, s.setting_value, s.setting_type, s.description, s.category]
        );
      } else {
        await pool.query("DELETE FROM settings WHERE setting_key = 'cash_opening_balance'");
      }
    }
  });

  it('uses parameterized date filters safely (prevents SQL injection in customer/utilization/analytics/pnl)', async () => {
    const qSpy = jest.spyOn(pool, 'query').mockResolvedValue({ rows: [{ total: 0, booked: 0, total_bookings: 0, exchange_penalties: 0, downgrade_penalties: 0 }] });
    const sqli = "2026-01-01'; DROP TABLE bookings; --";

    try {
      await reportService.getCustomerReport({ limit: 10, start_date: sqli, end_date: '2026-12-31' });
      await reportService.getInventoryUtilization({ start_date: sqli, end_date: '2026-12-31' });
      await reportService.getExchangeCancellationAnalytics({ start_date: sqli, end_date: '2026-12-31' });
      await reportService.getProfitAndLossMonthly("2026'; DROP TABLE bookings; --");

      for (const [sql, params] of qSpy.mock.calls) {
        expect(sql).not.toContain('DROP TABLE');
        if (params && params.length) {
          // Dates passed only as bound parameters
          expect(sql).toMatch(/\$1/);
        }
      }
    } finally {
      qSpy.mockRestore();
    }
  });
});

