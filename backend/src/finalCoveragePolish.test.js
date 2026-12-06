const express = require('express');
const request = require('supertest');
const fs = require('fs');
const path = require('path');
const os = require('os');

const pool = require('./database/connection');
const cashAdjustmentService = require('./services/cashAdjustmentService');
const chargeAccountingService = require('./services/chargeAccountingService');
const complaintsService = require('./services/complaintsService');
const expenseService = require('./services/expenseService');
const imageStorage = require('./services/imageStorage');
const inAppNotificationService = require('./services/inAppNotificationService');
const invoiceService = require('./services/invoiceService');
const policyService = require('./services/policyService');
const productLifecycleService = require('./services/productLifecycleService');
const productService = require('./services/productService');
const qrCodeService = require('./services/qrCodeService');
const reportExportService = require('./services/reportExportService');
const reportService = require('./services/reportService');
const usersService = require('./services/usersService');
const bookingService = require('./services/bookingService');

function makeApp(mountPath, routerPath, user = { userId: 1, id: 1, role: 'admin', name: 'Admin' }) {
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    if (user) req.user = user;
    next();
  });
  app.use(mountPath, require(routerPath));
  return app;
}

describe('Final Coverage Polish (All Remaining Reachable Statements)', () => {
  beforeEach(() => {
    jest.spyOn(console, 'error').mockImplementation(() => {});
    jest.spyOn(console, 'log').mockImplementation(() => {});
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  test('Remaining route statements: cashAdjustments, complaints, invoices, policies, productLifecycle, users', async () => {
    // cashAdjustments GET /:id success (line 55)
    const caApp = makeApp('/api/cash-adjustments', './routes/cashAdjustments');
    jest.spyOn(cashAdjustmentService, 'getById').mockResolvedValueOnce({ id: 1 });
    expect((await request(caApp).get('/api/cash-adjustments/1')).status).toBe(200);

    // complaints POST /:id/notes success (line 64)
    const compApp = makeApp('/api/complaints', './routes/complaints');
    jest.spyOn(complaintsService, 'addComplaintNote').mockResolvedValueOnce({ id: 1, note: 'ok' });
    expect((await request(compApp).post('/api/complaints/1/notes').send({ note: 'ok' })).status).toBe(201);

    // policies POST invalid value_type (line 105)
    const polApp = makeApp('/api/policies', './routes/policies');
    expect((await request(polApp).post('/api/policies').send({
      policy_key: 'k', policy_name: 'n', policy_type: 'late_fee', value_type: 'bogus', value: 10,
    })).status).toBe(400);

    // productLifecycle POST return entry missing booking_product_id (line 82)
    const lcApp = makeApp('/api/bookings', './routes/productLifecycle');
    expect((await request(lcApp).post('/api/bookings/1/products/return').send({ returns: [{}] })).status).toBe(400);

    // users PUT /:id as salesman strips role/username/password (lines 82-84)
    const salesUsersApp = makeApp('/api/users', './routes/users', { userId: 2, id: 2, role: 'salesman', name: 'Sam' });
    const updSpy = jest.spyOn(usersService, 'updateUser').mockResolvedValueOnce({ id: 3, name: 'Cust' });
    expect((await request(salesUsersApp).put('/api/users/3').send({ name: 'Cust', role: 'admin', username: 'x', password: 'y' })).status).toBe(200);
    expect(updSpy).toHaveBeenCalledWith('3', { name: 'Cust' });

    // invoices res.download error callback (lines 26, 48, 70, 224)
    const invApp = express();
    invApp.use(express.json());
    invApp.use((_req, res, next) => {
      res.download = (_p, _f, cb) => {
        cb(new Error('send err'));
        if (!res.headersSent) res.status(200).end();
      };
      next();
    });
    invApp.use('/api/invoices', require('./routes/invoices'));
    jest.spyOn(fs, 'unlinkSync').mockImplementation(() => {});
    const fakePdf = path.join(os.tmpdir(), `fake-${Date.now()}.pdf`);
    for (const ep of ['/api/invoices/estimate/1', '/api/invoices/invoice/1', '/api/invoices/tax-invoice/1']) {
      jest.spyOn(invoiceService, 'generatePdf').mockResolvedValueOnce({ outputPath: fakePdf, fileName: 'x.pdf' });
      expect((await request(invApp).post(ep)).status).toBe(200);
    }
    jest.spyOn(invoiceService, 'generateReceiptPdf').mockResolvedValueOnce({ outputPath: fakePdf, fileName: 'r.pdf' });
    expect((await request(invApp).post('/api/invoices/receipt/1/2')).status).toBe(200);
  });

  test('Remaining service statements: chargeAccountingService, expenseService, qrCodeService, productService, usersService', async () => {
    const mockClient = { query: jest.fn(), release: jest.fn() };
    jest.spyOn(pool, 'connect').mockResolvedValue(mockClient);

    // chargeAccountingService lines 1157, 1178, 1208/1210/1212/1214
    mockClient.query.mockResolvedValueOnce({ rows: [{ due_amount: 100, paid_amount: 100 }] });
    expect(await chargeAccountingService._paySpecificCharge(1, 'rent', 50, mockClient)).toBe(50);

    expect(chargeAccountingService._distributeProportionally([{ rent: 0 }], 100)).toEqual([]);

    // Early returns at each tier in _reversePaymentInternal (lines 1208, 1210, 1212, 1214)
    for (const idx of [0, 1, 2, 3]) {
      jest.spyOn(chargeAccountingService, '_reverseFromChargeType').mockImplementation(async (_b, rem, _c, cat) => {
        if (idx === 0 && cat === 'security') return 0;
        if (idx === 1 && cat === 'fee') return 0;
        if (idx === 2 && cat === 'penalty') return 0;
        return rem;
      });
      jest.spyOn(chargeAccountingService, '_reverseFromTransport').mockImplementation(async (_b, rem) => (idx === 3 ? 0 : rem));
      await chargeAccountingService._reversePaymentInternal(1, 50, mockClient);
    }
    jest.restoreAllMocks();
    jest.spyOn(console, 'error').mockImplementation(() => {});
    jest.spyOn(console, 'log').mockImplementation(() => {});
    jest.spyOn(pool, 'connect').mockResolvedValue(mockClient);

    // expenseService lines 195-197, 334, 489
    const qSpy = jest.spyOn(pool, 'query').mockResolvedValue({ rows: [] });
    qSpy.mockResolvedValueOnce({ rows: [{ id: 1, approval_status: 'approved' }] });
    await expect(expenseService.reject(1, 'Admin')).rejects.toMatchObject({ status: 400 });

    qSpy.mockResolvedValueOnce({ rows: [{ id: 2 }] });
    jest.spyOn(inAppNotificationService, 'create').mockRejectedValueOnce(new Error('notif crash'));
    await expenseService.createRecurring({ category: 'Rent', amount: 100, created_by: 'Sam', user_role: 'salesman' });

    qSpy.mockResolvedValueOnce({ rows: [] });
    await expect(expenseService.deleteRecurring(999)).rejects.toMatchObject({ status: 404 });

    // qrCodeService lines 28-35
    await expect(qrCodeService.create({ qr_type: 'rent', name: 'Shop', qr_image: 'img' })).rejects.toMatchObject({ status: 400 });
    await expect(qrCodeService.create({ qr_type: 'rent', name: 'Shop', bank_account_id: 1 })).rejects.toMatchObject({ status: 400 });

    // productService lines 212, 219, 421, 475
    const delImgSpy = jest.spyOn(imageStorage, 'deleteImage').mockResolvedValue();
    qSpy
      .mockResolvedValueOnce({ rows: [{ image: '/uploads/products/plain-old.jpg' }] }) // line 212 non-JSON string
      .mockResolvedValueOnce({ rows: [] }) // dup check
      .mockResolvedValueOnce({ rows: [{ id: 1, image: '["/uploads/products/keep.jpg"]' }] }); // UPDATE
    await productService.updateProduct(1, {
      name: 'N', code: 'C1', rent: 500, security_deposit: 200,
      images: [null, '/uploads/products/keep.jpg'], // line 219 & 421
    });
    expect(delImgSpy).toHaveBeenCalledWith('/uploads/products/plain-old.jpg');
    expect(await productService._processImages([null, '/uploads/products/a.jpg'], null, 'C')).toBe('["/uploads/products/a.jpg"]');
    await productService._deleteOldImages('"/uploads/products/json-str.jpg"'); // line 475
  });

  test('Remaining service statements: productLifecycleService, reportService, reportExportService', async () => {
    const mockClient = { query: jest.fn(), release: jest.fn() };
    jest.spyOn(pool, 'connect').mockResolvedValue(mockClient);
    const qSpy = jest.spyOn(pool, 'query').mockResolvedValue({ rows: [] });

    // productLifecycleService lines 62, 74, 151, 161, 246, 377, 934-935, 1183, 1214, 1580-1581, 1751-1752
    mockClient.query.mockResolvedValueOnce({}).mockResolvedValueOnce({ rows: [] }).mockResolvedValueOnce({});
    await expect(productLifecycleService.exchangeProduct(1, [], 'r', 'A')).rejects.toThrow('Booking product not found');

    mockClient.query.mockReset();
    mockClient.query
      .mockResolvedValueOnce({})
      .mockResolvedValueOnce({ rows: [{ id: 1, booking_id: 1, status: 'confirmed', effective_rent: 1000 }] })
      .mockResolvedValueOnce({});
    await expect(productLifecycleService.exchangeProduct(1, [{ productId: 2 }], 'r', 'A')).rejects.toThrow('missing booked_from or booked_to');

    jest.spyOn(policyService, 'calculateExchangePenalty').mockResolvedValue({ amount: 0, policy: null });
    jest.spyOn(productLifecycleService, '_getSecurityPaidAmount').mockResolvedValue(0);
    // line 151 new product not found & line 161 invalid size
    mockClient.query.mockReset();
    mockClient.query.mockImplementation((sql) => {
      if (sql.includes('FROM booking_products WHERE id')) return Promise.resolve({ rows: [{ id: 1, booking_id: 1, status: 'confirmed', effective_rent: 1000 }] });
      if (sql.includes('SELECT DISTINCT product_id')) return Promise.resolve({ rows: [] });
      if (sql.includes('FROM products WHERE id')) return Promise.resolve({ rows: [] });
      return Promise.resolve({ rows: [] });
    });
    await expect(
      productLifecycleService.exchangeProduct(1, [{ productId: 99, rent: 500, bookedFrom: '2026-06-01', bookedTo: '2026-06-02' }], 'r', 'A')
    ).rejects.toThrow('Product 99 not found');

    mockClient.query.mockImplementation((sql) => {
      if (sql.includes('FROM booking_products WHERE id')) return Promise.resolve({ rows: [{ id: 1, booking_id: 1, status: 'confirmed', effective_rent: 1000 }] });
      if (sql.includes('SELECT DISTINCT product_id')) return Promise.resolve({ rows: [] });
      if (sql.includes('FROM products WHERE id')) return Promise.resolve({ rows: [{ name: 'Kurta', code: 'K', status: 'available', available_sizes: ['S'] }] });
      return Promise.resolve({ rows: [] });
    });
    await expect(
      productLifecycleService.exchangeProduct(1, [{ productId: 2, rent: 500, bookedFrom: '2026-06-01', bookedTo: '2026-06-02', size: 'XL' }], 'r', 'A')
    ).rejects.toThrow('Invalid size "XL"');

    // line 246 revokeGlobalDiscountForExchange inside exchangeProduct
    jest.spyOn(chargeAccountingService, 'settleExchange').mockResolvedValue({});
    jest.spyOn(chargeAccountingService, 'revokeGlobalDiscountForExchange').mockResolvedValue({});
    jest.spyOn(bookingService, 'updateBookingStatus').mockResolvedValue({});
    mockClient.query.mockImplementation((sql) => {
      if (sql.includes('FROM booking_products WHERE id')) {
        return Promise.resolve({ rows: [{ id: 1, booking_id: 1, status: 'confirmed', effective_rent: 1000, global_discount_share: 100, security_deposit: 0 }] });
      }
      if (sql.includes('SELECT DISTINCT product_id')) return Promise.resolve({ rows: [] });
      if (sql.includes('FROM products WHERE id')) return Promise.resolve({ rows: [{ name: 'Kurta', code: 'K', status: 'available', available_sizes: null }] });
      if (sql.includes('has_conflict')) return Promise.resolve({ rows: [{ has_conflict: false }] });
      if (sql.includes('min_from')) return Promise.resolve({ rows: [{ min_from: null, max_to: null }] });
      if (sql.includes('INSERT INTO booking_products')) return Promise.resolve({ rows: [{ id: 22 }] });
      if (sql.includes('INSERT INTO booking_exchange_history')) return Promise.resolve({ rows: [{ id: 33 }] });
      return Promise.resolve({ rows: [] });
    });
    await productLifecycleService.exchangeProduct(
      1,
      [{ productId: 2, rent: 1000, securityDeposit: 0, bookedFrom: '2026-06-01', bookedTo: '2026-06-02' }],
      'Upgrade',
      'Admin'
    );
    expect(chargeAccountingService.revokeGlobalDiscountForExchange).toHaveBeenCalledWith(1, 100, mockClient);

    // line 377 cancelProduct missing bp
    mockClient.query.mockReset();
    mockClient.query.mockResolvedValueOnce({ rows: [] });
    await expect(productLifecycleService.cancelProduct(999, 0, 'r', 'A', mockClient)).rejects.toThrow('Booking product not found');

    // lines 934-935 validatePickupEligibility catch & 1580-1581 validateExchangeEligibility catch
    jest.spyOn(pool, 'connect').mockRejectedValueOnce(new Error('connect err'));
    await expect(productLifecycleService.validatePickupEligibility(1)).rejects.toThrow('connect err');
    qSpy.mockRejectedValueOnce(new Error('ex query err'));
    await expect(productLifecycleService.validateExchangeEligibility(1)).rejects.toThrow('ex query err');

    // lines 1183 & 1214 calculateSecurityReturn missing bp & missing sec charge
    qSpy.mockResolvedValueOnce({ rows: [] });
    await expect(productLifecycleService.calculateSecurityReturn(999)).rejects.toThrow('Booking product not found');
    qSpy.mockResolvedValueOnce({ rows: [{ booking_id: 1, booked_to: null }] }).mockResolvedValueOnce({ rows: [] });
    await expect(productLifecycleService.calculateSecurityReturn(1)).rejects.toThrow('No security charge found');

    // lines 1751-1752 calculateCancellationPreview paymentAction = 'blocked'
    qSpy
      .mockResolvedValueOnce({ rows: [{ id: 1, booking_date: '2026-06-01', final_discount: 200, transport_charge: 0, transport_paid: 0 }] })
      .mockResolvedValueOnce({
        rows: [{
          id: 10, product_id: 2, status: 'confirmed', effective_rent: 1000, security_deposit: 0,
          booked_from: '2026-06-10', booked_to: '2026-06-12', product_name: 'K', product_code: 'K1',
          rent_paid: 50, security_paid: 0,
        }],
      });
    jest.spyOn(policyService, 'calculateCancellationPenalty').mockResolvedValueOnce({
      amount: 50, policy: { value: 5 },
    });
    const prevBlocked = await productLifecycleService.calculateCancellationPreview(1);
    expect(prevBlocked.payment_action).toBe('blocked');
  });

  test('Remaining service statements: reportService & reportExportService', async () => {
    const qSpy = jest.spyOn(pool, 'query').mockResolvedValue({ rows: [] });

    // reportService lines 261-262, 276-277, 1149, 1226, 1257
    qSpy
      .mockResolvedValueOnce({ rows: [{ total_credits: 50, total_debits: 10 }] })
      .mockResolvedValueOnce({ rows: [{ total: 5 }] })
      .mockResolvedValueOnce({ rows: [{ total: 3 }] })
      .mockResolvedValueOnce({ rows: [] });
    await reportService.getLedgerSummary({ start_date: '2026-04-01', end_date: '2026-04-30' });

    qSpy
      .mockResolvedValueOnce({ rows: [{ setting_value: '10' }] }) // line 1149
      .mockResolvedValueOnce({
        rows: [
          { salesman: 'A', total_bookings: 1, total_value: 100, cancelled_count: 0 },
          { salesman: 'B', total_bookings: 2, total_value: 200, cancelled_count: 0 },
        ],
      })
      .mockResolvedValueOnce({
        rows: [
          { salesman: 'A', in_progress_count: 1, completed_count: 0, effective_rent_sum: 100, commissionable_revenue: 100 },
          { salesman: 'B', in_progress_count: 1, completed_count: 1, effective_rent_sum: 200, commissionable_revenue: 200 },
        ],
      });
    const smRes = await reportService.getSalesmanPerformance({});
    expect(smRes.commission_rate).toBe(10);

    // reportExportService lines 24, 49-50, 68, 201-207, 256, 532, 604
    expect(reportExportService.generateCsv('ledger', [
      { transaction_date: '2026-04-01', charge_breakdown: { rent: 500, extra_fee: 50 } },
      { transaction_date: '2026-04-01', charge_breakdown: {} },
    ])).toContain('rent: 500');
    expect(reportExportService.generateCsv('rental', 'not-an-array')).toContain('Month');

    const { ReportPdfBuilder } = reportExportService;
    if (ReportPdfBuilder) {
      const b = new ReportPdfBuilder('Test', {});
      b.y = 760;
      b.writeSection('Near Bottom');
      b.doc.end();
    }

    const p1 = await reportExportService.generatePdf('ledger', [], { summaryData: null });
    const p2 = await reportExportService.generatePdf('pnl', { rent_revenue: 0, net_profit: 0 }, { summaryData: null });
    try { fs.unlinkSync(p1.outputPath); } catch {}
    try { fs.unlinkSync(p2.outputPath); } catch {}
  });
});
