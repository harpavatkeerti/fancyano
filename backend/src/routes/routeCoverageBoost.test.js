const express = require('express');
const request = require('supertest');
const fs = require('fs');
const path = require('path');
const os = require('os');
const jwt = require('jsonwebtoken');

const pool = require('../database/connection');
const availabilityService = require('../services/availabilityService');
const bankAccountService = require('../services/bankAccountService');
const bookingService = require('../services/bookingService');
const bookingCalculationService = require('../services/bookingCalculationService');
const cashAdjustmentService = require('../services/cashAdjustmentService');
const chargeAccountingService = require('../services/chargeAccountingService');
const complaintsService = require('../services/complaintsService');
const creditNotesService = require('../services/creditNotesService');
const customerMeasurementProfilesService = require('../services/customerMeasurementProfilesService');
const expenseService = require('../services/expenseService');
const feedbackService = require('../services/feedbackService');
const invoiceService = require('../services/invoiceService');
const measurementTemplatesService = require('../services/measurementTemplatesService');
const inAppNotificationService = require('../services/inAppNotificationService');
const notificationService = require('../services/notificationService');
const policyService = require('../services/policyService');
const productCategoriesService = require('../services/productCategoriesService');
const productLifecycleService = require('../services/productLifecycleService');
const productService = require('../services/productService');
const productTrackingService = require('../services/productTrackingService');
const purchaseService = require('../services/purchaseService');
const qrCodeService = require('../services/qrCodeService');
const reportExportService = require('../services/reportExportService');
const reportService = require('../services/reportService');
const settingsService = require('../services/settingsService');
const transporterService = require('../services/transporterService');
const usersService = require('../services/usersService');
const vendorService = require('../services/vendorService');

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

describe('Route Layer Comprehensive Error & Branch Coverage Boost', () => {
  beforeEach(() => {
    jest.spyOn(console, 'error').mockImplementation(() => {});
    jest.spyOn(console, 'log').mockImplementation(() => {});
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  test('routes/auth handles name login, no-password user, DB 500, and verify branches', async () => {
    const app = makeApp('/api/auth', './auth', null);

    jest.spyOn(pool, 'query').mockRejectedValueOnce(new Error('db fail'));
    expect((await request(app).post('/api/auth/login').send({ username: 'admin', password: 'pw' })).status).toBe(500);

    // Login by `name` where account has no password set -> lines 29-32 & 45
    jest.spyOn(pool, 'query').mockResolvedValueOnce({ rows: [{ id: 2, name: 'NoPass', password: null }] });
    expect((await request(app).post('/api/auth/login').send({ name: 'NoPass', password: 'pw' })).status).toBe(401);

    // Non-Bearer auth header & user missing on /verify -> line 88 & 401
    expect((await request(app).post('/api/auth/verify').set('Authorization', 'Basic xyz')).status).toBe(401);
    const tok = jwt.sign({ userId: 9999, role: 'admin', name: 'Ghost' }, process.env.JWT_SECRET || 'dev-jwt-secret-do-not-use-in-production');
    jest.spyOn(pool, 'query').mockResolvedValueOnce({ rows: [] });
    expect((await request(app).post('/api/auth/verify').set('Authorization', `Bearer ${tok}`)).status).toBe(401);
  });

  test('routes/availability covers 500 catch blocks and tight-schedule params', async () => {
    const app = makeApp('/api/availability', './availability');
    jest.spyOn(availabilityService, 'checkProductAvailability').mockRejectedValueOnce(new Error('db fail'));
    expect((await request(app).post('/api/availability/check').send({ product_id: 1, date_from: '2026-06-01', date_to: '2026-06-02' })).status).toBe(500);

    jest.spyOn(availabilityService, 'checkBulkAvailability').mockRejectedValueOnce(new Error('db fail'));
    expect((await request(app).post('/api/availability/check-bulk').send({ products: [{ product_id: 1, date_from: '2026-06-01', date_to: '2026-06-02' }] })).status).toBe(500);

    jest.spyOn(availabilityService, 'checkTightScheduleForBooking').mockRejectedValueOnce(new Error('db fail'));
    expect((await request(app).get('/api/availability/urgent/1')).status).toBe(500);
    jest.spyOn(availabilityService, 'checkTightScheduleForProducts').mockRejectedValueOnce(new Error('db fail'));
    expect((await request(app).post('/api/availability/check-tight-schedule').send({ products: [{ product_id: 1, booked_from: '2026-06-01', booked_to: '2026-06-02' }] })).status).toBe(500);
    jest.spyOn(availabilityService, 'checkTightScheduleBulk').mockRejectedValueOnce(new Error('db fail'));
    expect((await request(app).post('/api/availability/urgent-bulk').send({ booking_ids: [1] })).status).toBe(500);
  });

  test('routes/bankAccounts covers 500, 404, 400 error branches', async () => {
    const app = makeApp('/api/bank-accounts', './bankAccounts');
    jest.spyOn(bankAccountService, 'list').mockRejectedValueOnce(new Error('fail'));
    expect((await request(app).get('/api/bank-accounts')).status).toBe(500);

    jest.spyOn(bankAccountService, 'getById').mockRejectedValueOnce(new Error('unexpected'));
    expect((await request(app).get('/api/bank-accounts/1')).status).toBe(500);
    jest.spyOn(bankAccountService, 'getById').mockRejectedValueOnce(Object.assign(new Error('Not found'), { status: 404 }));
    expect((await request(app).get('/api/bank-accounts/1')).status).toBe(404);

    jest.spyOn(bankAccountService, 'create').mockRejectedValueOnce(new Error('fail'));
    expect((await request(app).post('/api/bank-accounts').send({})).status).toBe(500);
    jest.spyOn(bankAccountService, 'create').mockRejectedValueOnce(Object.assign(new Error('Bad'), { status: 400 }));
    expect((await request(app).post('/api/bank-accounts').send({})).status).toBe(400);

    jest.spyOn(bankAccountService, 'update').mockRejectedValueOnce(Object.assign(new Error('Not found'), { status: 404 }));
    expect((await request(app).put('/api/bank-accounts/1').send({})).status).toBe(404);
    jest.spyOn(bankAccountService, 'update').mockRejectedValueOnce(new Error('fail'));
    expect((await request(app).put('/api/bank-accounts/1').send({})).status).toBe(500);

    jest.spyOn(bankAccountService, 'delete').mockRejectedValueOnce(Object.assign(new Error('Bad'), { status: 400 }));
    expect((await request(app).delete('/api/bank-accounts/1')).status).toBe(400);
    jest.spyOn(bankAccountService, 'delete').mockRejectedValueOnce(Object.assign(new Error('Not found'), { status: 404 }));
    expect((await request(app).delete('/api/bank-accounts/1')).status).toBe(404);
    jest.spyOn(bankAccountService, 'delete').mockRejectedValueOnce(new Error('fail'));
    expect((await request(app).delete('/api/bank-accounts/1')).status).toBe(500);
  });

  test('routes/bookingCancellation & bookingDiscard cover error and settlement-warning branches', async () => {
    const cancelApp = makeApp('/api/booking-cancellation', './bookingCancellation');
    jest.spyOn(productLifecycleService, 'calculateCancellationPreview').mockRejectedValueOnce(new Error('Booking not found'));
    expect((await request(cancelApp).get('/api/booking-cancellation/preview/1')).status).toBe(404);
    jest.spyOn(productLifecycleService, 'calculateCancellationPreview').mockRejectedValueOnce(new Error('boom'));
    expect((await request(cancelApp).get('/api/booking-cancellation/preview/1')).status).toBe(500);

    jest.spyOn(productLifecycleService, 'calculateCancellationSummary').mockRejectedValueOnce(new Error('Booking not found'));
    expect((await request(cancelApp).post('/api/booking-cancellation/calculate-summary').send({ booking_id: 1, selected_product_ids: [1] })).status).toBe(404);
    jest.spyOn(productLifecycleService, 'calculateCancellationSummary').mockRejectedValueOnce(new Error('boom'));
    expect((await request(cancelApp).post('/api/booking-cancellation/calculate-summary').send({ booking_id: 1, selected_product_ids: [1] })).status).toBe(500);

    jest.spyOn(productLifecycleService, 'validateCancellationEligibility').mockRejectedValueOnce(new Error('boom'));
    expect((await request(cancelApp).get('/api/booking-cancellation/info/1')).status).toBe(500);

    jest.spyOn(bookingService, 'getBookingIdByBookingProductId').mockResolvedValueOnce(null);
    expect((await request(cancelApp).post('/api/booking-cancellation').send({
      booking_product_ids: [1],
      cancelled_by: 'admin',
    })).status).toBe(404);

    jest.spyOn(bookingService, 'getBookingIdByBookingProductId').mockResolvedValueOnce(1);
    jest.spyOn(productLifecycleService, 'cancelProducts').mockResolvedValueOnce({ cancelled: [] });
    jest.spyOn(chargeAccountingService, 'recordRefund').mockRejectedValueOnce(new Error('settlement warn'));
    jest.spyOn(bookingService, 'getBookingById').mockResolvedValueOnce({ id: 1 });
    jest.spyOn(chargeAccountingService, 'getPaymentSummary').mockResolvedValueOnce({});
    const cancelWarn = await request(cancelApp).post('/api/booking-cancellation').send({
      booking_id: 1,
      booking_product_ids: [1],
      cancelled_by: 'admin',
      settlement_action: 'refund',
      settlement_amount: 100,
    });
    expect(cancelWarn.status).toBe(200);

    jest.spyOn(bookingService, 'getBookingIdByBookingProductId').mockResolvedValueOnce(1);
    jest.spyOn(productLifecycleService, 'cancelProducts').mockRejectedValueOnce(new Error('Cannot cancel item'));
    expect((await request(cancelApp).post('/api/booking-cancellation').send({ booking_id: 1, booking_product_ids: [1], cancelled_by: 'admin' })).status).toBe(400);
    jest.spyOn(bookingService, 'getBookingIdByBookingProductId').mockResolvedValueOnce(1);
    jest.spyOn(productLifecycleService, 'cancelProducts').mockRejectedValueOnce(new Error('boom'));
    expect((await request(cancelApp).post('/api/booking-cancellation').send({ booking_id: 1, booking_product_ids: [1], cancelled_by: 'admin' })).status).toBe(500);

    jest.spyOn(productLifecycleService, 'getCancellationPenaltySuggestion').mockRejectedValueOnce(new Error('Booking product not found'));
    expect((await request(cancelApp).get('/api/booking-cancellation/penalty-suggestion/1')).status).toBe(404);
    jest.spyOn(productLifecycleService, 'getCancellationPenaltySuggestion').mockRejectedValueOnce(new Error('boom'));
    expect((await request(cancelApp).get('/api/booking-cancellation/penalty-suggestion/1')).status).toBe(500);

    const discardApp = makeApp('/api/booking-discard', './bookingDiscard');
    jest.spyOn(productLifecycleService, 'discardBooking').mockRejectedValueOnce(new Error('boom'));
    expect((await request(discardApp).post('/api/booking-discard/1').send({ discarded_by: 'admin' })).status).toBe(500);
  });

  test('routes/bookings covers validation, 404, 400, and 500 branches', async () => {
    const app = makeApp('/api/bookings', './bookings');

    jest.spyOn(bookingService, 'getBookingsList').mockRejectedValueOnce(new Error('fail'));
    expect((await request(app).get('/api/bookings?limit=10&offset=0')).status).toBe(500);

    jest.spyOn(bookingService, 'getBookingsByProductId').mockResolvedValueOnce([]);
    expect((await request(app).get('/api/bookings/by-product/1?size=M')).status).toBe(200);
    jest.spyOn(bookingService, 'getBookingsByProductId').mockRejectedValueOnce(new Error('fail'));
    expect((await request(app).get('/api/bookings/by-product/1')).status).toBe(500);

    jest.spyOn(bookingService, 'getDelayedBookings').mockRejectedValueOnce(new Error('fail'));
    expect((await request(app).get('/api/bookings/delayed')).status).toBe(500);

    jest.spyOn(bookingService, 'getBookingById').mockRejectedValueOnce(new Error('fail'));
    expect((await request(app).get('/api/bookings/1')).status).toBe(500);

    expect((await request(app).post('/api/bookings').send({
      user_id: 1,
      booking_date: '2026-06-01',
      products: [
        { id: 5, size: 'M', booked_from: '2026-06-10', booked_to: '2026-06-12' },
        { id: 5, size: 'M', booked_from: '2026-06-10', booked_to: '2026-06-12' },
      ],
    })).status).toBe(400);
    expect((await request(app).post('/api/bookings').send({
      user_id: 1,
      booking_date: '2026-06-01',
      products: [
        { product_id: 5, booked_from: '2026-06-10', booked_to: '2026-06-12' },
        { product_id: 5, booked_from: '2026-06-10', booked_to: '2026-06-12' },
      ],
    })).status).toBe(400);

    jest.spyOn(bookingCalculationService, 'fetchProductDetails').mockResolvedValueOnce({});
    expect((await request(app).post('/api/bookings').send({
      user_id: 1,
      booking_date: '2026-06-01',
      products: [{ id: 99, booked_from: '2026-06-10', booked_to: '2026-06-12' }],
    })).status).toBe(404);

    jest.spyOn(bookingCalculationService, 'fetchProductDetails').mockRejectedValueOnce(new Error('unexpected'));
    expect((await request(app).post('/api/bookings').send({
      user_id: 1,
      booking_date: '2026-06-01',
      products: [{ id: 99, booked_from: '2026-06-10', booked_to: '2026-06-12' }],
    })).status).toBe(500);

    jest.spyOn(bookingService, 'updateBooking').mockRejectedValueOnce(new Error('Booking not found'));
    expect((await request(app).put('/api/bookings/1').send({})).status).toBe(404);
    jest.spyOn(bookingService, 'updateBooking').mockRejectedValueOnce(new Error('Invalid status value'));
    expect((await request(app).put('/api/bookings/1').send({})).status).toBe(400);
    jest.spyOn(bookingService, 'updateBooking').mockRejectedValueOnce(new Error('unexpected'));
    expect((await request(app).put('/api/bookings/1').send({})).status).toBe(500);

    jest.spyOn(bookingService, 'confirmBooking').mockRejectedValueOnce(new Error('unexpected'));
    expect((await request(app).put('/api/bookings/1/confirm').send({})).status).toBe(500);
    jest.spyOn(bookingService, 'applyFinalSettlementDiscount').mockRejectedValueOnce(new Error('unexpected'));
    expect((await request(app).post('/api/bookings/1/final-discount').send({ discount_amount: 100 })).status).toBe(500);
    jest.spyOn(bookingService, 'finalizeBooking').mockRejectedValueOnce(new Error('unexpected'));
    expect((await request(app).post('/api/bookings/1/finalize').send({})).status).toBe(500);

    jest.spyOn(bookingService, 'updateBookingStatus').mockRejectedValueOnce(new Error('Booking not found'));
    expect((await request(app).put('/api/bookings/1/status')).status).toBe(404);
    jest.spyOn(bookingService, 'updateBookingStatus').mockRejectedValueOnce(new Error('unexpected'));
    expect((await request(app).put('/api/bookings/1/status')).status).toBe(500);

    jest.spyOn(bookingService, 'previewBookingsByDateRange').mockRejectedValueOnce(new Error('unexpected'));
    expect((await request(app).get('/api/bookings/by-date-range/preview?start_date=2026-01-01&end_date=2026-01-31')).status).toBe(500);
    jest.spyOn(bookingService, 'deleteBookingsByDateRange').mockRejectedValueOnce(new Error('unexpected'));
    expect((await request(app).delete('/api/bookings/by-date-range?start_date=2026-01-01&end_date=2026-01-31')).status).toBe(500);
    jest.spyOn(bookingService, 'deleteBookingsByIds').mockRejectedValueOnce(new Error('unexpected'));
    expect((await request(app).post('/api/bookings/by-ids/delete').send({ ids: [1] })).status).toBe(500);
    jest.spyOn(bookingService, 'deleteBookingsByUserId').mockRejectedValueOnce(new Error('unexpected'));
    expect((await request(app).delete('/api/bookings/by-user/1')).status).toBe(500);
    jest.spyOn(bookingService, 'deleteBooking').mockRejectedValueOnce(new Error('unexpected'));
    expect((await request(app).delete('/api/bookings/1')).status).toBe(500);
    jest.spyOn(bookingService, 'getActivityLog').mockRejectedValueOnce(new Error('unexpected'));
    expect((await request(app).get('/api/bookings/1/activity-log')).status).toBe(500);
  });

  test('routes/cashAdjustments, complaints, creditNotes, feedback, customerMeasurementProfiles cover error branches', async () => {
    const caApp = makeApp('/api/cash-adjustments', './cashAdjustments');
    jest.spyOn(cashAdjustmentService, 'list').mockRejectedValueOnce(new Error('fail'));
    expect((await request(caApp).get('/api/cash-adjustments')).status).toBe(500);
    jest.spyOn(cashAdjustmentService, 'getPendingCount').mockRejectedValueOnce(new Error('fail'));
    expect((await request(caApp).get('/api/cash-adjustments/pending-count')).status).toBe(500);
    jest.spyOn(cashAdjustmentService, 'getSummary').mockRejectedValueOnce(new Error('fail'));
    expect((await request(caApp).get('/api/cash-adjustments/summary')).status).toBe(500);

    jest.spyOn(cashAdjustmentService, 'getById').mockRejectedValueOnce(Object.assign(new Error('missing'), { status: 404 }));
    expect((await request(caApp).get('/api/cash-adjustments/1')).status).toBe(404);
    jest.spyOn(cashAdjustmentService, 'getById').mockRejectedValueOnce(new Error('fail'));
    expect((await request(caApp).get('/api/cash-adjustments/1')).status).toBe(500);

    jest.spyOn(cashAdjustmentService, 'create').mockRejectedValueOnce(new Error('fail'));
    expect((await request(caApp).post('/api/cash-adjustments').send({})).status).toBe(500);

    for (const ep of ['approve', 'reject']) {
      jest.spyOn(cashAdjustmentService, ep).mockRejectedValueOnce(Object.assign(new Error('Bad'), { status: 400 }));
      expect((await request(caApp).put(`/api/cash-adjustments/1/${ep}`)).status).toBe(400);
      jest.spyOn(cashAdjustmentService, ep).mockRejectedValueOnce(Object.assign(new Error('Missing'), { status: 404 }));
      expect((await request(caApp).put(`/api/cash-adjustments/1/${ep}`)).status).toBe(404);
      jest.spyOn(cashAdjustmentService, ep).mockRejectedValueOnce(new Error('fail'));
      expect((await request(caApp).put(`/api/cash-adjustments/1/${ep}`)).status).toBe(500);
    }

    const compApp = makeApp('/api/complaints', './complaints');
    for (const [m, verb, url] of [
      ['listComplaints', 'get', '/api/complaints'],
      ['getComplaintById', 'get', '/api/complaints/1'],
      ['createComplaint', 'post', '/api/complaints'],
      ['updateComplaint', 'put', '/api/complaints/1'],
      ['getComplaintNotes', 'get', '/api/complaints/1/notes'],
      ['addComplaintNote', 'post', '/api/complaints/1/notes'],
    ]) {
      jest.spyOn(complaintsService, m).mockRejectedValueOnce(Object.assign(new Error(''), {}));
      expect((await request(compApp)[verb](url).send({})).status).toBe(500);
      jest.spyOn(complaintsService, m).mockRejectedValueOnce(Object.assign(new Error('Custom'), { status: 400 }));
      expect((await request(compApp)[verb](url).send({})).status).toBe(400);
    }

    const cnApp = makeApp('/api/credit-notes', './creditNotes');
    for (const [m, verb, url] of [
      ['listCreditNotes', 'get', '/api/credit-notes'],
      ['getCreditNotesByCustomer', 'get', '/api/credit-notes/customer?phone=9876543210'],
      ['getCreditNotesByBookingId', 'get', '/api/credit-notes/booking/1'],
      ['createCreditNote', 'post', '/api/credit-notes'],
      ['useCreditNote', 'put', '/api/credit-notes/1/use'],
      ['getCreditNoteById', 'get', '/api/credit-notes/1'],
      ['deleteCreditNote', 'delete', '/api/credit-notes/1'],
    ]) {
      jest.spyOn(creditNotesService, m).mockRejectedValueOnce(Object.assign(new Error(''), {}));
      expect((await request(cnApp)[verb](url).send({})).status).toBe(500);
    }

    const fbApp = makeApp('/api/feedback', './feedback');
    for (const [m, verb, url] of [
      ['listFeedback', 'get', '/api/feedback'],
      ['getFeedbackById', 'get', '/api/feedback/1'],
      ['createFeedback', 'post', '/api/feedback'],
      ['deleteFeedback', 'delete', '/api/feedback/1'],
    ]) {
      jest.spyOn(feedbackService, m).mockRejectedValueOnce(Object.assign(new Error(''), {}));
      expect((await request(fbApp)[verb](url).send({})).status).toBe(500);
      jest.spyOn(feedbackService, m).mockRejectedValueOnce(Object.assign(new Error('Bad'), { status: 400 }));
      expect((await request(fbApp)[verb](url).send({})).status).toBe(400);
    }

    const cmpApp = makeApp('/api/customer-measurement-profiles', './customerMeasurementProfiles');
    jest.spyOn(customerMeasurementProfilesService, 'getByUserId').mockRejectedValueOnce(Object.assign(new Error('Bad'), { status: 400 }));
    expect((await request(cmpApp).get('/api/customer-measurement-profiles/1')).status).toBe(400);
    jest.spyOn(customerMeasurementProfilesService, 'getByUserId').mockRejectedValueOnce(new Error('fail'));
    expect((await request(cmpApp).get('/api/customer-measurement-profiles/1')).status).toBe(500);
  });

  test('routes/expenses covers all catch (400/404/500) blocks across regular and recurring endpoints', async () => {
    const app = makeApp('/api/expenses', './expenses');
    for (const [m, verb, url, errs] of [
      ['list', 'get', '/api/expenses', [500]],
      ['getPendingCount', 'get', '/api/expenses/pending-count', [500]],
      ['getSummaryByCategory', 'get', '/api/expenses/summary', [500]],
      ['getDailyTotals', 'get', '/api/expenses/daily', [500]],
      ['listRecurring', 'get', '/api/expenses/recurring', [500]],
      ['createRecurring', 'post', '/api/expenses/recurring', [400, 500]],
      ['processDueRecurring', 'post', '/api/expenses/recurring/process', [500]],
      ['activateRecurring', 'put', '/api/expenses/recurring/1/activate', [404, 500]],
      ['deactivateRecurring', 'put', '/api/expenses/recurring/1/deactivate', [404, 500]],
      ['approveRecurring', 'put', '/api/expenses/recurring/1/approve', [400, 404, 500]],
      ['rejectRecurring', 'put', '/api/expenses/recurring/1/reject', [400, 404, 500]],
      ['deleteRecurring', 'delete', '/api/expenses/recurring/1', [404, 500]],
      ['getById', 'get', '/api/expenses/1', [404, 500]],
      ['create', 'post', '/api/expenses', [400, 500]],
      ['approve', 'put', '/api/expenses/1/approve', [400, 404, 500]],
      ['reject', 'put', '/api/expenses/1/reject', [400, 404, 500]],
      ['update', 'put', '/api/expenses/1', [404, 500]],
      ['delete', 'delete', '/api/expenses/1', [404, 500]],
    ]) {
      for (const code of errs) {
        jest.spyOn(expenseService, m).mockRejectedValueOnce(
          code === 500 ? new Error('db fail') : Object.assign(new Error(`err-${code}`), { status: code })
        );
        expect((await request(app)[verb](url).send({})).status).toBe(code);
      }
    }
  });

  test('routes/invoices, measurementTemplates, notifications, policies, productCategories cover errors', async () => {
    const invApp = makeApp('/api/invoices', './invoices');
    const tmpPdf = path.join(os.tmpdir(), `route-boost-${Date.now()}.pdf`);
    fs.writeFileSync(tmpPdf, '%PDF-1.4\n%EOF');
    jest.spyOn(invoiceService, 'generatePdf').mockResolvedValueOnce({ outputPath: tmpPdf, fileName: 'est.pdf' });
    jest.spyOn(invoiceService, 'generatePdf').mockRejectedValueOnce(new Error('pdf err'));
    expect((await request(invApp).post('/api/invoices/estimate/1')).status).toBe(200);
    expect((await request(invApp).post('/api/invoices/estimate/1')).status).toBe(500);

    jest.spyOn(invoiceService, 'generatePdf').mockRejectedValueOnce(new Error('pdf err'));
    expect((await request(invApp).post('/api/invoices/invoice/1')).status).toBe(500);
    jest.spyOn(invoiceService, 'generatePdf').mockRejectedValueOnce(new Error('pdf err'));
    expect((await request(invApp).post('/api/invoices/tax-invoice/1')).status).toBe(500);
    jest.spyOn(invoiceService, 'generateReceiptPdf').mockRejectedValueOnce(new Error('pdf err'));
    expect((await request(invApp).post('/api/invoices/receipt/1/2')).status).toBe(500);

    const mtApp = makeApp('/api/measurement-templates', './measurementTemplates');
    for (const [m, verb, url, errs] of [
      ['getAll', 'get', '/api/measurement-templates', [500]],
      ['getById', 'get', '/api/measurement-templates/1', [404, 500]],
      ['create', 'post', '/api/measurement-templates', [400, 409, 500]],
      ['update', 'put', '/api/measurement-templates/1', [404, 409, 500]],
      ['delete', 'delete', '/api/measurement-templates/1', [404, 500]],
    ]) {
      for (const code of errs) {
        const err = code === 409
          ? Object.assign(new Error('dup'), { code: '23505' })
          : code === 500
            ? new Error('fail')
            : Object.assign(new Error(`err-${code}`), { status: code });
        jest.spyOn(measurementTemplatesService, m).mockRejectedValueOnce(err);
        expect((await request(mtApp)[verb](url).send({ name: 'T', fields: [] })).status).toBe(code);
      }
    }

    const notifApp = makeApp('/api/notifications', './notifications');
    jest.spyOn(inAppNotificationService, 'list').mockRejectedValueOnce(new Error('fail'));
    expect((await request(notifApp).get('/api/notifications')).status).toBe(500);
    jest.spyOn(inAppNotificationService, 'getUnreadCount').mockRejectedValueOnce(new Error('fail'));
    expect((await request(notifApp).get('/api/notifications/unread-count')).status).toBe(500);
    jest.spyOn(inAppNotificationService, 'markAsRead').mockRejectedValueOnce(Object.assign(new Error('not found'), { status: 404 }));
    expect((await request(notifApp).put('/api/notifications/1/read')).status).toBe(404);
    jest.spyOn(inAppNotificationService, 'markAsRead').mockRejectedValueOnce(new Error('fail'));
    expect((await request(notifApp).put('/api/notifications/1/read')).status).toBe(500);
    jest.spyOn(inAppNotificationService, 'markAllAsRead').mockRejectedValueOnce(new Error('fail'));
    expect((await request(notifApp).put('/api/notifications/read-all')).status).toBe(500);

    const polApp = makeApp('/api/policies', './policies');
    jest.spyOn(policyService, 'getAllPolicies').mockRejectedValueOnce(new Error('fail'));
    expect((await request(polApp).get('/api/policies')).status).toBe(500);
    jest.spyOn(policyService, 'getApplicablePolicyForBookingProduct').mockRejectedValueOnce(new Error('fail'));
    expect((await request(polApp).get('/api/policies/applicable?booking_product_id=1&policy_type=cancellation_penalty')).status).toBe(500);
    jest.spyOn(policyService, 'replacePoliciesForType').mockRejectedValueOnce(new Error('fail'));
    expect((await request(polApp).put('/api/policies/batch/exchange_penalty').send({ tiers: [{ policy_name: 'L', days_from_booking_min: 0, value_type: 'percentage', value: 10 }] })).status).toBe(500);
    jest.spyOn(policyService, 'upsertPolicy').mockRejectedValueOnce(new Error('Policy range overlaps existing'));
    expect((await request(polApp).post('/api/policies').send({ policy_key: 'k', policy_name: 'n', policy_type: 'late_fee', value_type: 'fixed', value: 10 })).status).toBe(409);
    jest.spyOn(policyService, 'upsertPolicy').mockRejectedValueOnce(new Error('fail'));
    expect((await request(polApp).post('/api/policies').send({ policy_key: 'k', policy_name: 'n', policy_type: 'late_fee', value_type: 'fixed', value: 10 })).status).toBe(500);
    jest.spyOn(policyService, 'updatePolicy').mockRejectedValueOnce(new Error('fail'));
    expect((await request(polApp).put('/api/policies/1').send({ value: 5 })).status).toBe(500);

    const catApp = makeApp('/api/product-categories', './productCategories');
    jest.spyOn(productCategoriesService, 'addType').mockRejectedValueOnce(Object.assign(new Error('bad'), { status: 400 }));
    expect((await request(catApp).post('/api/product-categories/1/types').send({ name: 'T' })).status).toBe(400);
    jest.spyOn(productCategoriesService, 'addType').mockRejectedValueOnce(new Error('fail'));
    expect((await request(catApp).post('/api/product-categories/1/types').send({ name: 'T' })).status).toBe(500);
    jest.spyOn(productCategoriesService, 'addNeutralType').mockRejectedValueOnce(Object.assign(new Error('bad'), { status: 400 }));
    expect((await request(catApp).post('/api/product-categories/neutral-types').send({ name: 'T' })).status).toBe(400);
    jest.spyOn(productCategoriesService, 'addNeutralType').mockRejectedValueOnce(new Error('fail'));
    expect((await request(catApp).post('/api/product-categories/neutral-types').send({ name: 'T' })).status).toBe(500);
    jest.spyOn(productCategoriesService, 'updateType').mockRejectedValueOnce(Object.assign(new Error('bad'), { status: 400 }));
    expect((await request(catApp).put('/api/product-categories/types/1').send({ name: 'T' })).status).toBe(400);
    jest.spyOn(productCategoriesService, 'updateType').mockRejectedValueOnce(new Error('fail'));
    expect((await request(catApp).put('/api/product-categories/types/1').send({ name: 'T' })).status).toBe(500);
  });

  test('routes/paymentTransactions, productExchanges, productLifecycle, productTracking, products cover error branches', async () => {
    const ptApp = makeApp('/api/payment-transactions', './paymentTransactions');
    jest.spyOn(invoiceService, 'getAllTransactions').mockResolvedValueOnce([]);
    expect((await request(ptApp).get('/api/payment-transactions')).status).toBe(200);
    jest.spyOn(invoiceService, 'getAllTransactions').mockRejectedValueOnce(new Error('fail'));
    expect((await request(ptApp).get('/api/payment-transactions')).status).toBe(500);

    jest.spyOn(chargeAccountingService, 'getPaymentSummary').mockRejectedValueOnce(new Error('boom'));
    expect((await request(ptApp).get('/api/payment-transactions/summary/1')).status).toBe(500);

    jest.spyOn(invoiceService, 'getPaymentTransactions').mockResolvedValueOnce([]);
    expect((await request(ptApp).get('/api/payment-transactions/booking/1')).status).toBe(200);
    jest.spyOn(invoiceService, 'getPaymentTransactions').mockRejectedValueOnce(new Error('fail'));
    expect((await request(ptApp).get('/api/payment-transactions/booking/1')).status).toBe(500);

    const postBody = { booking_id: 1, amount: 100, payment_method: 'Cash', recorded_by: 'admin', type: 'payment' };
    for (const msg of ['Payment amount must be greater than 0', 'First payment must be at least 50% required', 'unexpected crash']) {
      jest.spyOn(chargeAccountingService, 'applyPayment').mockRejectedValueOnce(new Error(msg));
      const r = await request(ptApp).post('/api/payment-transactions').send(postBody);
      expect(r.status).toBe(msg === 'unexpected crash' ? 500 : 400);
    }

    const adjBody = { booking_id: 1, adjustment_amount: 100, payment_method: 'Adjustment', adjusted_by: 'admin' };
    for (const msg of ['Amount must be greater than 0', 'Amount exceeds outstanding balance', 'unexpected crash']) {
      jest.spyOn(chargeAccountingService, 'applyAdjustment').mockRejectedValueOnce(new Error(msg));
      const r = await request(ptApp).post('/api/payment-transactions/adjustment').send(adjBody);
      expect(r.status).toBe(msg === 'unexpected crash' ? 500 : 400);
    }

    const exApp = makeApp('/api/product-exchanges', './productExchanges');
    jest.spyOn(productLifecycleService, 'validateExchangeEligibility').mockRejectedValueOnce(new Error('fail'));
    expect((await request(exApp).get('/api/product-exchanges/eligibility/1')).status).toBe(500);
    jest.spyOn(productLifecycleService, 'calculateExchangePreview').mockRejectedValueOnce(new Error('Booking product not found'));
    expect((await request(exApp).get('/api/product-exchanges/preview/1?new_product_id=2&additional_product_sizes=bad-json')).status).toBe(500);
    expect((await request(exApp).post('/api/product-exchanges').send({
      old_booking_product_id: 1, new_product_ids: [{ product_id: 2 }],
    })).status).toBe(400);
    jest.spyOn(bookingCalculationService, 'fetchProductDetails').mockResolvedValueOnce({});
    expect((await request(exApp).post('/api/product-exchanges').send({
      old_booking_product_id: 1, new_product_ids: [{ product_id: 2, booked_from: '2026-06-01', booked_to: '2026-06-02' }],
    })).status).toBe(500);
    jest.spyOn(bookingCalculationService, 'fetchProductDetails').mockResolvedValueOnce({
      2: { id: 2, rent: 500, security_deposit: 200, size_dependent_rent: null },
    });
    jest.spyOn(productLifecycleService, 'exchangeProduct').mockRejectedValueOnce(new Error('boom'));
    expect((await request(exApp).post('/api/product-exchanges').send({
      old_booking_product_id: 1,
      new_product_ids: [{ product_id: 2, booked_from: '2026-06-01', booked_to: '2026-06-02' }],
      exchanged_by: 'admin',
    })).status).toBe(500);
    jest.spyOn(productLifecycleService, 'getExchangePenaltySuggestion').mockRejectedValueOnce(new Error('Booking product not found'));
    expect((await request(exApp).get('/api/product-exchanges/penalty-suggestion/1?new_product_rent=500')).status).toBe(404);
    jest.spyOn(productLifecycleService, 'getExchangePenaltySuggestion').mockRejectedValueOnce(new Error('fail'));
    expect((await request(exApp).get('/api/product-exchanges/penalty-suggestion/1?new_product_rent=500')).status).toBe(500);

    const lcApp = makeApp('/api/bookings', './productLifecycle');
    jest.spyOn(productLifecycleService, 'validatePickupEligibility').mockResolvedValueOnce({ eligible: true });
    jest.spyOn(productLifecycleService, 'pickupProducts').mockRejectedValueOnce(new Error('boom'));
    expect((await request(lcApp).post('/api/bookings/1/products/pickup').send({ booking_product_ids: [1] })).status).toBe(500);

    jest.spyOn(productLifecycleService, 'getPickupEligibleProducts').mockResolvedValueOnce({ eligible: [] });
    expect((await request(lcApp).get('/api/bookings/1/products/pickup-eligibility')).status).toBe(200);
    jest.spyOn(productLifecycleService, 'getPickupEligibleProducts').mockRejectedValueOnce(new Error('boom'));
    expect((await request(lcApp).get('/api/bookings/1/products/pickup-eligibility')).status).toBe(500);

    jest.spyOn(productLifecycleService, 'returnProducts').mockRejectedValueOnce(new Error('not found or not in in_progress status'));
    expect((await request(lcApp).post('/api/bookings/1/products/return').send({ returns: [{ booking_product_id: 1 }] })).status).toBe(400);
    jest.spyOn(productLifecycleService, 'returnProducts').mockRejectedValueOnce(new Error('boom'));
    expect((await request(lcApp).post('/api/bookings/1/products/return').send({ returns: [{ booking_product_id: 1 }] })).status).toBe(500);

    jest.spyOn(productLifecycleService, 'calculateSecurityReturn').mockRejectedValueOnce(new Error('Booking product not found'));
    expect((await request(lcApp).get('/api/bookings/1/products/1/security-refund/calculate')).status).toBe(400);
    jest.spyOn(productLifecycleService, 'calculateSecurityReturn').mockRejectedValueOnce(new Error('boom'));
    expect((await request(lcApp).get('/api/bookings/1/products/1/security-refund/calculate')).status).toBe(500);

    jest.spyOn(productLifecycleService, 'processSecurityReturn').mockRejectedValueOnce(new Error('boom'));
    expect((await request(lcApp).post('/api/bookings/1/products/1/security-refund/process').send({ recorded_by: 'admin' })).status).toBe(500);

    const trkApp = makeApp('/api/product-tracking', './productTracking');
    jest.spyOn(productTrackingService, 'listTrackingRecords').mockResolvedValueOnce([]);
    expect((await request(trkApp).get('/api/product-tracking')).status).toBe(200);
    jest.spyOn(productTrackingService, 'getCurrentTrackingForProduct').mockRejectedValueOnce(new Error('boom'));
    expect((await request(trkApp).get('/api/product-tracking/current/1')).status).toBe(500);
    jest.spyOn(productTrackingService, 'getTrackingHistoryByProductId').mockRejectedValueOnce(new Error('boom'));
    expect((await request(trkApp).get('/api/product-tracking/product/1')).status).toBe(500);
    jest.spyOn(productTrackingService, 'getTrackingHistoryByProductCode').mockResolvedValueOnce([]);
    expect((await request(trkApp).get('/api/product-tracking/code/ABC')).status).toBe(200);
    jest.spyOn(productTrackingService, 'getTrackingHistoryByProductCode').mockRejectedValueOnce(new Error('boom'));
    expect((await request(trkApp).get('/api/product-tracking/code/ABC')).status).toBe(500);
    jest.spyOn(productTrackingService, 'listActiveTrackingRecords').mockRejectedValueOnce(new Error('boom'));
    expect((await request(trkApp).get('/api/product-tracking/active')).status).toBe(500);
    for (const [m, verb, url] of [
      ['listTrackingRecords', 'get', '/api/product-tracking'],
      ['createTrackingRecord', 'post', '/api/product-tracking'],
      ['returnTrackingRecord', 'patch', '/api/product-tracking/1/return'],
      ['deleteTrackingRecord', 'delete', '/api/product-tracking/1'],
    ]) {
      jest.spyOn(productTrackingService, m).mockRejectedValueOnce(Object.assign(new Error(''), {}));
      expect((await request(trkApp)[verb](url).send({})).status).toBe(500);
      jest.spyOn(productTrackingService, m).mockRejectedValueOnce(Object.assign(new Error('Bad'), { status: 400 }));
      expect((await request(trkApp)[verb](url).send({})).status).toBe(400);
    }

    const prdApp = makeApp('/api/products', './products');
    jest.spyOn(productService, 'getProducts').mockRejectedValueOnce(new Error('fail'));
    expect((await request(prdApp).get('/api/products')).status).toBe(500);
    jest.spyOn(productService, 'getProductById').mockRejectedValueOnce(new Error('fail'));
    expect((await request(prdApp).get('/api/products/1')).status).toBe(500);
    jest.spyOn(productService, 'createProduct').mockRejectedValueOnce(Object.assign(new Error('dup'), { code: '23505' }));
    expect((await request(prdApp).post('/api/products').send({ name: 'A', code: 'C', rent: 100, security_deposit: 50 })).status).toBe(409);
    jest.spyOn(productService, 'createProduct').mockRejectedValueOnce(new Error('fail'));
    expect((await request(prdApp).post('/api/products').send({ name: 'A', code: 'C', rent: 100, security_deposit: 50 })).status).toBe(500);

    jest.spyOn(productService, 'updateProduct').mockRejectedValueOnce(Object.assign(new Error('dup'), { code: 'DUPLICATE_CODE' }));
    expect((await request(prdApp).put('/api/products/1').send({})).status).toBe(409);
    jest.spyOn(productService, 'updateProduct').mockRejectedValueOnce(Object.assign(new Error('dup'), { code: '23505' }));
    expect((await request(prdApp).put('/api/products/1').send({})).status).toBe(409);
    jest.spyOn(productService, 'updateProduct').mockRejectedValueOnce(new Error('fail'));
    expect((await request(prdApp).put('/api/products/1').send({})).status).toBe(500);

    jest.spyOn(productService, 'updateRent').mockRejectedValueOnce(new Error('fail'));
    expect((await request(prdApp).patch('/api/products/1/rent').send({ rent: 500 })).status).toBe(500);
    jest.spyOn(productService, 'updateRent').mockRejectedValueOnce(Object.assign(new Error('Bad rent'), { status: 400 }));
    expect((await request(prdApp).patch('/api/products/1/rent').send({ rent: 0 })).status).toBe(400);

    jest.spyOn(productService, 'archiveProduct').mockRejectedValueOnce(new Error('Cannot archive this product: active bookings'));
    expect((await request(prdApp).patch('/api/products/1/archive')).status).toBe(409);
    jest.spyOn(productService, 'archiveProduct').mockRejectedValueOnce(new Error('fail'));
    expect((await request(prdApp).patch('/api/products/1/archive')).status).toBe(500);

    jest.spyOn(productService, 'restoreProduct').mockRejectedValueOnce(new Error('fail'));
    expect((await request(prdApp).patch('/api/products/1/restore')).status).toBe(500);
  });

  test('routes/purchases, qrCodes, settings, transporters, users, vendors cover error branches', async () => {
    for (const [mount, rPath, svc, calls] of [
      ['/api/purchases', './purchases', purchaseService, [
        ['list', 'get', '/api/purchases', [500]],
        ['getSummaryByVendor', 'get', '/api/purchases/summary', [500]],
        ['getById', 'get', '/api/purchases/1', [404, 500]],
        ['create', 'post', '/api/purchases', [400, 500]],
        ['update', 'put', '/api/purchases/1', [404, 500]],
        ['delete', 'delete', '/api/purchases/1', [404, 500]],
      ]],
      ['/api/qr-codes', './qrCodes', qrCodeService, [
        ['getActive', 'get', '/api/qr-codes/active/upi', [500]],
        ['list', 'get', '/api/qr-codes', [500]],
        ['create', 'post', '/api/qr-codes', [400, 500]],
        ['activate', 'put', '/api/qr-codes/1/activate', [404, 500]],
        ['deactivate', 'put', '/api/qr-codes/1/deactivate', [404, 500]],
        ['delete', 'delete', '/api/qr-codes/1', [400, 404, 500]],
      ]],
      ['/api/transporters', './transporters', transporterService, [
        ['listTransporters', 'get', '/api/transporters', [500]],
        ['searchTransporters', 'get', '/api/transporters/search?q=abc', [500]],
        ['getTransporterById', 'get', '/api/transporters/1', [404, 500]],
        ['createTransporter', 'post', '/api/transporters', [400, 500]],
        ['updateTransporter', 'put', '/api/transporters/1', [404, 500]],
        ['deleteTransporter', 'delete', '/api/transporters/1', [400, 404, 500]],
      ]],
      ['/api/users', './users', usersService, [
        ['listUsers', 'get', '/api/users', [500]],
        ['searchUsers', 'get', '/api/users/search?phone=9876', [500]],
        ['getUserById', 'get', '/api/users/1', [404, 500]],
        ['createUser', 'post', '/api/users', [400, 500]],
        ['updateUser', 'put', '/api/users/1', [404, 500]],
        ['deleteUser', 'delete', '/api/users/1', [404, 500]],
      ]],
      ['/api/vendors', './vendors', vendorService, [
        ['listVendors', 'get', '/api/vendors', [500]],
        ['searchVendors', 'get', '/api/vendors/search?q=abc', [500]],
        ['getVendorById', 'get', '/api/vendors/1', [404, 500]],
        ['createVendor', 'post', '/api/vendors', [400, 500]],
        ['updateVendor', 'put', '/api/vendors/1', [404, 500]],
        ['deleteVendor', 'delete', '/api/vendors/1', [400, 404, 500]],
      ]],
    ]) {
      const app = makeApp(mount, rPath);
      for (const [method, verb, url, codes] of calls) {
        for (const code of codes) {
          const err = code === 500 ? new Error('db fail') : Object.assign(new Error(`err-${code}`), { status: code });
          jest.spyOn(svc, method).mockRejectedValueOnce(err);
          expect((await request(app)[verb](url).send({})).status).toBe(code);
        }
      }
    }

    const userApp = makeApp('/api/users', './users');
    jest.spyOn(usersService, 'createUser').mockRejectedValueOnce(Object.assign(new Error('dup'), { code: '23505', status: 409 }));
    expect((await request(userApp).post('/api/users').send({})).status).toBe(409);

    const setApp = makeApp('/api/settings', './settings');
    jest.spyOn(settingsService, 'getAll').mockRejectedValueOnce(new Error('fail'));
    expect((await request(setApp).get('/api/settings')).status).toBe(500);
    jest.spyOn(settingsService, 'getByKey').mockRejectedValueOnce(new Error('fail'));
    expect((await request(setApp).get('/api/settings/abc')).status).toBe(500);
    jest.spyOn(settingsService, 'getByCategory').mockResolvedValueOnce([]);
    expect((await request(setApp).get('/api/settings/category/general')).status).toBe(200);
    jest.spyOn(settingsService, 'getByCategory').mockRejectedValueOnce(new Error('fail'));
    expect((await request(setApp).get('/api/settings/category/general')).status).toBe(500);
    jest.spyOn(settingsService, 'update').mockRejectedValueOnce(new Error('fail'));
    expect((await request(setApp).put('/api/settings/abc').send({ setting_value: '1' })).status).toBe(500);
    jest.spyOn(settingsService, 'create').mockRejectedValueOnce(new Error('fail'));
    expect((await request(setApp).post('/api/settings').send({ setting_key: 'k' })).status).toBe(500);
    jest.spyOn(settingsService, 'delete').mockRejectedValueOnce(new Error('fail'));
    expect((await request(setApp).delete('/api/settings/abc')).status).toBe(500);
  });

  test('routes/reports covers every GET/PUT 500 catch and export/share switch + error branches', async () => {
    const app = makeApp('/api/reports', './reports', { role: 'admin', name: undefined, id: undefined });

    jest.spyOn(reportService, 'setCashOpeningBalance').mockResolvedValueOnce({ setting_key: 'cash_opening_balance' });
    expect((await request(app).put('/api/reports/cash-ledger/opening-balance').send({ amount: 500 })).status).toBe(200);
    jest.spyOn(reportService, 'setCashOpeningBalance').mockRejectedValueOnce(Object.assign(new Error('amount is required'), { status: 400 }));
    expect((await request(app).put('/api/reports/cash-ledger/opening-balance').send({})).status).toBe(400);
    jest.spyOn(reportService, 'setCashOpeningBalance').mockRejectedValueOnce(new Error('db fail'));
    expect((await request(app).put('/api/reports/cash-ledger/opening-balance').send({ amount: 500 })).status).toBe(500);

    const serviceGetMap = [
      ['getLedger', '/api/reports/ledger'],
      ['getLedgerSummary', '/api/reports/ledger/summary'],
      ['getCashLedger', '/api/reports/cash-ledger'],
      ['getRentalCollectionSummary', '/api/reports/rental-collection'],
      ['getRentalCollectionMonthly', '/api/reports/rental-collection/monthly?fy_start_year=2026'],
      ['getRentalCollectionByBooking', '/api/reports/rental-collection/bookings?year=2026&month=4'],
      ['getChargesReport', '/api/reports/charges'],
      ['getChargesSummary', '/api/reports/charges/summary'],
      ['getSecurityDepositSummary', '/api/reports/security-deposits'],
      ['getSecurityDepositOutstanding', '/api/reports/security-deposits/outstanding'],
      ['getOutstandingPaymentsSummary', '/api/reports/outstanding-payments'],
      ['getCustomerOutstanding', '/api/reports/customers/outstanding'],
      ['getSubCategoryRevenue', '/api/reports/sub-category-revenue'],
      ['getDeadInventory', '/api/reports/dead-inventory'],
      ['getInventoryUtilization', '/api/reports/inventory-utilization'],
      ['getCustomerReport', '/api/reports/customers'],
      ['getSalesmanPerformance', '/api/reports/salesman-performance'],
      ['getExchangeCancellationAnalytics', '/api/reports/exchange-cancellation-analytics'],
      ['getSeasonalDemand', '/api/reports/seasonal-demand'],
      ['getProductPerformance', '/api/reports/product-performance'],
      ['getBookingDetails', '/api/reports/booking-details'],
      ['getUpcomingOperations', '/api/reports/upcoming-operations'],
      ['getProfitAndLoss', '/api/reports/pnl'],
      ['getProfitAndLossMonthly', '/api/reports/pnl/monthly'],
      ['getCategoryBookings', '/api/reports/category-bookings'],
      ['getDashboardRentalTrend', '/api/reports/dashboard-rental-trend'],
    ];
    for (const [method, url] of serviceGetMap) {
      jest.spyOn(reportService, method).mockRejectedValueOnce(new Error('report fail'));
      const res = await request(app).get(url);
      expect(res.status).toBe(500);
    }

    jest.spyOn(reportExportService, 'isSupported').mockReturnValueOnce(true);
    expect((await request(app).get('/api/reports/export/unknown-mod/pdf')).status).toBe(400);
    jest.spyOn(reportExportService, 'isSupported').mockReturnValueOnce(true);
    expect((await request(app).get('/api/reports/export/unknown-mod/csv')).status).toBe(400);
    jest.spyOn(reportExportService, 'isSupported').mockReturnValueOnce(true);
    expect((await request(app).post('/api/reports/share/whatsapp').send({ module: 'unknown-mod' })).status).toBe(400);

    expect((await request(app).get('/api/reports/export/bad-mod/pdf')).status).toBe(400);
    expect((await request(app).get('/api/reports/export/bad-mod/csv')).status).toBe(400);
    expect((await request(app).post('/api/reports/share/whatsapp').send({ module: 'bad-mod' })).status).toBe(400);

    jest.spyOn(reportService, 'getProfitAndLoss').mockResolvedValueOnce({ net_profit: 100 });
    jest.spyOn(reportExportService, 'generatePdf').mockRejectedValueOnce(new Error('pdf crash'));
    expect((await request(app).get('/api/reports/export/pnl/pdf')).status).toBe(500);

    jest.spyOn(reportService, 'getProfitAndLoss').mockResolvedValueOnce({ net_profit: 100 });
    jest.spyOn(reportExportService, 'generateCsv').mockImplementationOnce(() => { throw new Error('csv crash'); });
    expect((await request(app).get('/api/reports/export/pnl/csv')).status).toBe(500);

    const tmpEmailPdf = path.join(os.tmpdir(), `share-email-${Date.now()}.pdf`);
    fs.writeFileSync(tmpEmailPdf, '%PDF-1.4\n%EOF');
    jest.spyOn(notificationService, 'isEmailConfigured').mockReturnValueOnce({ configured: true });
    jest.spyOn(reportService, 'getProfitAndLoss').mockResolvedValueOnce({ net_profit: 100 });
    jest.spyOn(reportExportService, 'generatePdf').mockResolvedValueOnce({ outputPath: tmpEmailPdf, fileName: 'pnl.pdf' });
    jest.spyOn(notificationService, 'sendReportEmail').mockRejectedValueOnce(new Error('smtp boom'));
    expect((await request(app).post('/api/reports/share/email').send({ module: 'pnl', email: 'a@b.com', start_date: '2026-04-01', end_date: '2026-04-30' })).status).toBe(500);
    try { fs.unlinkSync(tmpEmailPdf); } catch {}

    jest.spyOn(reportService, 'getRentalCollectionMonthly').mockResolvedValueOnce([]);
    jest.spyOn(reportExportService, 'generatePdf').mockRejectedValueOnce(new Error('wa crash'));
    expect((await request(app).post('/api/reports/share/whatsapp').send({ module: 'rental' })).status).toBe(500);
  });
});
