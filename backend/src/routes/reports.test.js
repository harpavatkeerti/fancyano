const request = require('supertest');
const express = require('express');
const pool = require('../database/connection');
const reportService = require('../services/reportService');

const app = express();
app.use(express.json());
// Mock auth: tests run as admin
app.use((req, res, next) => {
  req.user = { role: 'admin', id: 'test-user', name: 'jest_reports_admin' };
  next();
});
app.use('/reports', require('./reports'));

// Salesman app for access control tests
const salesmanApp = express();
salesmanApp.use(express.json());
salesmanApp.use((req, res, next) => {
  req.user = { role: 'salesman', id: 'test-salesman', name: 'jest_reports_salesman' };
  next();
});
salesmanApp.use('/reports', require('./reports'));

describe('Reports Routes', () => {
  // ── Ledger ──
  describe('GET /reports/ledger', () => {
    test('should return ledger entries for admin', async () => {
      const response = await request(app).get('/reports/ledger');
      expect(response.status).toBe(200);
      expect(Array.isArray(response.body)).toBe(true);
    });

    test('should accept filter parameters', async () => {
      const response = await request(app)
        .get('/reports/ledger?method=Cash&type=credit&page=1&limit=10');
      expect(response.status).toBe(200);
      expect(Array.isArray(response.body)).toBe(true);
    });

    test('should return 403 for salesman', async () => {
      const response = await request(salesmanApp).get('/reports/ledger');
      expect(response.status).toBe(403);
    });
  });

  describe('GET /reports/ledger/summary', () => {
    test('should return ledger summary for admin', async () => {
      const response = await request(app).get('/reports/ledger/summary');
      expect(response.status).toBe(200);
      expect(response.body).toHaveProperty('total_credits');
      expect(response.body).toHaveProperty('total_debits');
      expect(response.body).toHaveProperty('net_balance');
      expect(response.body).toHaveProperty('method_breakdown');
    });
  });

  // ── Rental Collection ──
  describe('GET /reports/rental-collection', () => {
    test('should return rental collection summary', async () => {
      const response = await request(app).get('/reports/rental-collection');
      expect(response.status).toBe(200);
      expect(response.body).toHaveProperty('rent_due');
      expect(response.body).toHaveProperty('rent_collected');
      expect(response.body).toHaveProperty('outstanding');
    });
  });

  describe('GET /reports/rental-collection/monthly', () => {
    test('should return monthly breakdown', async () => {
      const response = await request(app)
        .get('/reports/rental-collection/monthly?fy_start_year=2025');
      expect(response.status).toBe(200);
      expect(Array.isArray(response.body)).toBe(true);
    });

    test('should return 400 without fy_start_year', async () => {
      const response = await request(app)
        .get('/reports/rental-collection/monthly');
      expect(response.status).toBe(400);
    });
  });

  describe('GET /reports/rental-collection/bookings', () => {
    test('should return booking-level data', async () => {
      const now = new Date();
      const response = await request(app)
        .get(`/reports/rental-collection/bookings?year=${now.getFullYear()}&month=${now.getMonth() + 1}`);
      expect(response.status).toBe(200);
      expect(Array.isArray(response.body)).toBe(true);
    });

    test('should return 400 without required params', async () => {
      const response = await request(app)
        .get('/reports/rental-collection/bookings');
      expect(response.status).toBe(400);
    });
  });

  // ── Charges & Penalties ──
  describe('GET /reports/charges', () => {
    test('should return charges report', async () => {
      const response = await request(app).get('/reports/charges');
      expect(response.status).toBe(200);
      expect(Array.isArray(response.body)).toBe(true);
    });

    test('should filter by charge_type', async () => {
      const response = await request(app)
        .get('/reports/charges?charge_type=exchange_penalty');
      expect(response.status).toBe(200);
    });
  });

  describe('GET /reports/charges/summary', () => {
    test('should return charges summary', async () => {
      const response = await request(app).get('/reports/charges/summary');
      expect(response.status).toBe(200);
      expect(Array.isArray(response.body)).toBe(true);
    });
  });

  // ── Dead Inventory ──
  describe('GET /reports/dead-inventory', () => {
    test('should return dead inventory report', async () => {
      const response = await request(app).get('/reports/dead-inventory?min_idle_days=0');
      expect(response.status).toBe(200);
      expect(response.body).toHaveProperty('total_products');
      expect(response.body).toHaveProperty('dead_products');
      expect(Array.isArray(response.body.dead_products)).toBe(true);
    });
  });

  // ── Security Deposits ──
  describe('GET /reports/security-deposits', () => {
    test('should return security deposit summary', async () => {
      const response = await request(app).get('/reports/security-deposits');
      expect(response.status).toBe(200);
      expect(Array.isArray(response.body)).toBe(true);
    });
  });

  describe('GET /reports/security-deposits/outstanding', () => {
    test('should return outstanding security deposits for admin', async () => {
      const response = await request(app).get('/reports/security-deposits/outstanding');
      expect(response.status).toBe(200);
      expect(Array.isArray(response.body)).toBe(true);
      if (response.body.length > 0) {
        expect(response.body[0]).toHaveProperty('booking_id');
        expect(response.body[0]).toHaveProperty('customer_name');
        expect(response.body[0]).toHaveProperty('held');
        expect(response.body[0].held).toBeGreaterThan(0);
      }
    });

    test('should return 403 for salesman', async () => {
      const response = await request(salesmanApp).get('/reports/security-deposits/outstanding');
      expect(response.status).toBe(403);
    });
  });

  // ── Customer Report ──
  describe('GET /reports/customers', () => {
    test('should return customer report', async () => {
      const response = await request(app).get('/reports/customers');
      expect(response.status).toBe(200);
      expect(Array.isArray(response.body)).toBe(true);
    });
  });

  describe('GET /reports/customers/outstanding', () => {
    test('should return outstanding dues', async () => {
      const response = await request(app).get('/reports/customers/outstanding');
      expect(response.status).toBe(200);
      expect(Array.isArray(response.body)).toBe(true);
    });
  });

  // ── Salesman Performance ──
  describe('GET /reports/salesman-performance', () => {
    test('should return salesman performance for admin', async () => {
      const response = await request(app).get('/reports/salesman-performance');
      expect(response.status).toBe(200);
      expect(response.body).toHaveProperty('commission_rate');
      expect(Array.isArray(response.body.items)).toBe(true);
    });

    test('should return 403 for salesman when setting is disabled', async () => {
      // Ensure setting is not present (disabled by default)
      await pool.query("DELETE FROM settings WHERE setting_key = 'salesman_reports_enabled'");
      const response = await request(salesmanApp).get('/reports/salesman-performance');
      expect(response.status).toBe(403);
    });

    test('should allow salesman when setting is enabled', async () => {
      // Insert the setting
      await pool.query(
        "INSERT INTO settings (setting_key, setting_value, setting_type, category) VALUES ('salesman_reports_enabled', 'true', 'boolean', 'reports') ON CONFLICT (setting_key) DO UPDATE SET setting_value = 'true'"
      );

      const response = await request(salesmanApp).get('/reports/salesman-performance');
      expect(response.status).toBe(200);

      // Cleanup
      await pool.query("DELETE FROM settings WHERE setting_key = 'salesman_reports_enabled'");
    });
  });

  // ── Product Performance ──
  describe('GET /reports/product-performance', () => {
    test('should return product performance', async () => {
      const response = await request(app).get('/reports/product-performance');
      expect(response.status).toBe(200);
      expect(Array.isArray(response.body)).toBe(true);
    });
  });

  // ── Booking Details ──
  describe('GET /reports/booking-details', () => {
    test('should return booking details for admin', async () => {
      const response = await request(app).get('/reports/booking-details');
      expect(response.status).toBe(200);
      expect(Array.isArray(response.body)).toBe(true);
    });

    test('should accept pickup date filter parameters', async () => {
      const response = await request(app)
        .get('/reports/booking-details?pickup_from=2025-01-01&pickup_to=2025-12-31');
      expect(response.status).toBe(200);
      expect(Array.isArray(response.body)).toBe(true);
    });

    test('should return rows with expected fields when data exists', async () => {
      const response = await request(app).get('/reports/booking-details');
      expect(response.status).toBe(200);
      if (response.body.length > 0) {
        const row = response.body[0];
        expect(row).toHaveProperty('booking_product_id');
        expect(row).toHaveProperty('booking_id');
        expect(row).toHaveProperty('pickup_date');
        expect(row).toHaveProperty('drop_date');
        expect(row).toHaveProperty('product_name');
        expect(row).toHaveProperty('product_code');
        expect(row).toHaveProperty('customer_name');
        expect(row).toHaveProperty('customer_phone');
        expect(row).toHaveProperty('transport_opted');
      }
    });

    test('should return rows sorted by pickup date ascending', async () => {
      const response = await request(app).get('/reports/booking-details');
      expect(response.status).toBe(200);
      if (response.body.length > 1) {
        for (let i = 1; i < response.body.length; i++) {
          const prevDate = new Date(response.body[i - 1].pickup_date);
          const currDate = new Date(response.body[i].pickup_date);
          expect(currDate.getTime()).toBeGreaterThanOrEqual(prevDate.getTime());
        }
      }
    });

    test('should exclude cancelled and discarded products', async () => {
      const response = await request(app).get('/reports/booking-details');
      expect(response.status).toBe(200);
      response.body.forEach((row) => {
        expect(['cancelled', 'discarded']).not.toContain(row.product_status);
      });
    });

    test('should return 403 for salesman', async () => {
      const response = await request(salesmanApp).get('/reports/booking-details');
      expect(response.status).toBe(403);
    });
  });

  // ── Upcoming Operations ──
  describe('GET /reports/upcoming-operations', () => {
    test('should return operations data with correct structure', async () => {
      const response = await request(app).get('/reports/upcoming-operations');
      expect(response.status).toBe(200);
      expect(response.body).toHaveProperty('pickups');
      expect(response.body).toHaveProperty('returns');
      expect(response.body).toHaveProperty('overdue');
      expect(response.body.pickups).toHaveProperty('count');
      expect(response.body.pickups).toHaveProperty('items');
      expect(Array.isArray(response.body.pickups.items)).toBe(true);
    });

    test('should accept date and limit query params', async () => {
      const response = await request(app)
        .get('/reports/upcoming-operations')
        .query({ date: '2025-06-15', limit: 3 });
      expect(response.status).toBe(200);
      expect(response.body.pickups.items.length).toBeLessThanOrEqual(3);
      expect(response.body.returns.items.length).toBeLessThanOrEqual(3);
      expect(response.body.overdue.items.length).toBeLessThanOrEqual(3);
    });

    test('should accept start_date and end_date range params', async () => {
      const response = await request(app)
        .get('/reports/upcoming-operations')
        .query({ start_date: '2025-06-01', end_date: '2025-06-07' });
      expect(response.status).toBe(200);
      expect(response.body).toHaveProperty('pickups');
      expect(response.body).toHaveProperty('returns');
      expect(response.body).toHaveProperty('overdue');
    });
  });

  // ── Outstanding Payments ──
  describe('GET /reports/outstanding-payments', () => {
    test('should return summary and items for admin', async () => {
      const response = await request(app).get('/reports/outstanding-payments');
      expect(response.status).toBe(200);
      expect(response.body).toHaveProperty('summary');
      expect(response.body).toHaveProperty('items');
      expect(response.body.summary).toHaveProperty('total');
      expect(response.body.summary).toHaveProperty('buckets');
    });

    test('should return 403 for salesman', async () => {
      const response = await request(salesmanApp).get('/reports/outstanding-payments');
      expect(response.status).toBe(403);
    });
  });

  // ── Cash Ledger, Opening Balance, Analytics, P&L, Dashboard Widgets & Export/Share ──
  describe('Cash Ledger, Analytics, P&L, Dashboard Widgets & Export/Share', () => {
    const fs = require('fs');
    const path = require('path');
    const notificationService = require('../services/notificationService');
    const settingsService = require('../services/settingsService');

    let origOb = null;

    beforeAll(async () => {
      origOb = await settingsService.getByKey('cash_opening_balance');
    });

    afterEach(() => {
      jest.restoreAllMocks();
    });

    afterAll(async () => {
      if (origOb) {
        await settingsService.update('cash_opening_balance', { setting_value: origOb.setting_value });
      } else {
        await pool.query("DELETE FROM settings WHERE setting_key = 'cash_opening_balance'");
      }
    });

    test('GET /reports/cash-ledger & PUT /reports/cash-ledger/opening-balance (create + update + 400 + 403)', async () => {
      await pool.query("DELETE FROM settings WHERE setting_key = 'cash_opening_balance'");

      expect((await request(salesmanApp).get('/reports/cash-ledger')).status).toBe(403);
      expect((await request(salesmanApp).put('/reports/cash-ledger/opening-balance').send({ amount: 100 })).status).toBe(403);

      expect((await request(app).put('/reports/cash-ledger/opening-balance').send({})).status).toBe(400);
      expect((await request(app).put('/reports/cash-ledger/opening-balance').send({ amount: 'abc' })).status).toBe(400);

      // Create path
      const createRes = await request(app)
        .put('/reports/cash-ledger/opening-balance')
        .send({ amount: 5000.4 });
      expect(createRes.status).toBe(200);
      expect(JSON.parse(createRes.body.setting_value).amount).toBe(5000);

      // Update path
      const updateRes = await request(app)
        .put('/reports/cash-ledger/opening-balance')
        .send({ amount: 7500 });
      expect(updateRes.status).toBe(200);
      expect(JSON.parse(updateRes.body.setting_value).amount).toBe(7500);

      const ledgerRes = await request(app).get('/reports/cash-ledger');
      expect(ledgerRes.status).toBe(200);
      expect(ledgerRes.body).toHaveProperty('opening_balance', 7500);
      expect(ledgerRes.body).toHaveProperty('entries');
      expect(ledgerRes.body).toHaveProperty('closing_balance');
    });

    test('GET /sub-category-revenue, /inventory-utilization, /exchange-cancellation-analytics, /seasonal-demand, /pnl, /pnl/monthly, /category-bookings, /dashboard-rental-trend', async () => {
      const subCat = await request(app).get('/reports/sub-category-revenue');
      expect(subCat.status).toBe(200);
      expect(subCat.body).toHaveProperty('items');
      expect(subCat.body).toHaveProperty('totals');

      const util = await request(app).get('/reports/inventory-utilization');
      expect(util.status).toBe(200);
      expect(util.body).toHaveProperty('overall');

      const exCancel = await request(app).get('/reports/exchange-cancellation-analytics');
      expect(exCancel.status).toBe(200);
      expect(exCancel.body).toHaveProperty('overview');

      const seasonal = await request(app).get('/reports/seasonal-demand');
      expect(seasonal.status).toBe(200);
      expect(seasonal.body).toHaveProperty('heatmap');

      const pnl = await request(app).get('/reports/pnl');
      expect(pnl.status).toBe(200);
      expect(pnl.body).toHaveProperty('net_revenue');

      const pnlMonthly = await request(app).get('/reports/pnl/monthly?fy_start_year=2025');
      expect(pnlMonthly.status).toBe(200);
      expect(pnlMonthly.body).toHaveLength(12);

      const catBookings = await request(app).get('/reports/category-bookings?days=30');
      expect(catBookings.status).toBe(200);
      expect(Array.isArray(catBookings.body)).toBe(true);

      const rentalTrend = await request(app).get('/reports/dashboard-rental-trend?days=7');
      expect(rentalTrend.status).toBe(200);
      expect(rentalTrend.body).toHaveLength(7);
    });

    test('GET /reports/export/:module/csv & /pdf cover all modules and document current dead/salesman characterization', async () => {
      expect((await request(app).get('/reports/export/invalid-mod/csv')).status).toBe(400);
      expect((await request(app).get('/reports/export/invalid-mod/pdf')).status).toBe(400);

      for (const mod of ['ledger', 'rental', 'charges', 'security', 'expenses', 'purchases', 'customers', 'products', 'pnl', 'booking-details']) {
        const csvRes = await request(app).get(`/reports/export/${mod}/csv`);
        expect(csvRes.status).toBe(200);
        expect(csvRes.headers['content-type']).toContain('text/csv');
      }

      // Verify unwrapped dead_products and items exports (CSV + PDF) fixed in PR 2
      jest.spyOn(reportService, 'getDeadInventory').mockResolvedValueOnce({
        total_products: 1,
        dead_products: [{ name: 'Kurta Dead', category: 'Men', rental_price: 2000, total_bookings: 0, last_booked_date: null, idle_days: 60 }],
      });
      const deadCsv = await request(app).get('/reports/export/dead/csv');
      expect(deadCsv.status).toBe(200);
      expect(deadCsv.text).toContain('Kurta Dead');

      jest.spyOn(reportService, 'getDeadInventory').mockResolvedValueOnce({
        total_products: 1,
        dead_products: [{ name: 'Kurta Dead', category: 'Men', rental_price: 2000, total_bookings: 0, last_booked_date: null, idle_days: 60 }],
      });
      const deadPdf = await request(app).get('/reports/export/dead/pdf');
      expect(deadPdf.status).toBe(200);

      jest.spyOn(reportService, 'getSalesmanPerformance').mockResolvedValueOnce({
        commission_rate: 5,
        items: [{ salesman: 'Raj', total_bookings: 3, total_revenue: 9000, total_collected: 7000, collection_rate: 78 }],
      });
      const salesmanCsv = await request(app).get('/reports/export/salesman/csv');
      expect(salesmanCsv.status).toBe(200);
      expect(salesmanCsv.text).toContain('Raj');

      jest.spyOn(reportService, 'getSalesmanPerformance').mockResolvedValueOnce({
        commission_rate: 5,
        items: [{ salesman: 'Raj', total_bookings: 3, total_revenue: 9000, total_collected: 7000, collection_rate: 78 }],
      });
      const salesmanPdf = await request(app).get('/reports/export/salesman/pdf');
      expect(salesmanPdf.status).toBe(200);

      // Clean DB fallback when empty/undefined
      jest.restoreAllMocks();
      expect((await request(app).get('/reports/export/dead/csv')).status).toBe(200);
      expect((await request(app).get('/reports/export/salesman/csv')).status).toBe(200);

      const pdfRes = await request(app).get('/reports/export/pnl/pdf');
      expect(pdfRes.status).toBe(200);
      expect(pdfRes.headers['content-type']).toContain('application/pdf');
    });

    test('POST /reports/share/email & /share/whatsapp validate, mock notificationService, and clean up', async () => {
      expect((await request(app).post('/reports/share/email').send({ module: 'pnl' })).status).toBe(400);

      jest.spyOn(notificationService, 'isEmailConfigured').mockReturnValueOnce({
        configured: false,
        error: 'SMTP disabled',
      });
      expect((await request(app).post('/reports/share/email').send({ module: 'pnl', email: 'a@b.com' })).status).toBe(400);

      jest.spyOn(notificationService, 'isEmailConfigured').mockReturnValueOnce({ configured: true });
      expect((await request(app).post('/reports/share/email').send({ module: 'nope', email: 'a@b.com' })).status).toBe(400);

      jest.spyOn(notificationService, 'isEmailConfigured').mockReturnValueOnce({ configured: true });
      jest.spyOn(notificationService, 'sendReportEmail').mockResolvedValueOnce({ success: true, messageId: 'mock-id' });
      const mailOk = await request(app).post('/reports/share/email').send({
        module: 'pnl',
        email: 'a@b.com',
        start_date: '2026-04-01',
        end_date: '2026-04-30',
      });
      expect(mailOk.status).toBe(200);
      expect(mailOk.body.success).toBe(true);

      expect((await request(app).post('/reports/share/whatsapp').send({})).status).toBe(400);
      expect((await request(app).post('/reports/share/whatsapp').send({ module: 'nope' })).status).toBe(400);

      const waOk = await request(app).post('/reports/share/whatsapp').send({
        module: 'pnl',
        start_date: '2026-04-01',
        end_date: '2026-04-30',
      });
      expect(waOk.status).toBe(200);
      expect(waOk.body.success).toBe(true);
      expect(waOk.body.url).toContain('/uploads/');

      const persistentFile = path.join(__dirname, '../../storage/uploads', waOk.body.fileName);
      if (fs.existsSync(persistentFile)) {
        fs.unlinkSync(persistentFile);
      }
    });
  });
});
