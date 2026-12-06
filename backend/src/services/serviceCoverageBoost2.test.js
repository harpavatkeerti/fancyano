const fs = require('fs');
const nodemailer = require('nodemailer');
const pool = require('../database/connection');

const availabilityService = require('./availabilityService');
const bankAccountService = require('./bankAccountService');
const bookingCalculationService = require('./bookingCalculationService');
const bookingService = require('./bookingService');
const cashAdjustmentService = require('./cashAdjustmentService');
const chargeAccountingService = require('./chargeAccountingService');
const complaintsService = require('./complaintsService');
const customerMeasurementProfilesService = require('./customerMeasurementProfilesService');
const imageStorage = require('./imageStorage');
const inAppNotificationService = require('./inAppNotificationService');
const invoiceService = require('./invoiceService');
const measurementTemplatesService = require('./measurementTemplatesService');
const notificationService = require('./notificationService');
const policyService = require('./policyService');
const productCategoriesService = require('./productCategoriesService');
const productTrackingService = require('./productTrackingService');
const purchaseService = require('./purchaseService');
const qrCodeService = require('./qrCodeService');
const transporterService = require('./transporterService');
const vendorService = require('./vendorService');

describe('Service Layer Remaining Small Gaps Coverage Boost', () => {
  beforeEach(() => {
    jest.spyOn(console, 'error').mockImplementation(() => {});
    jest.spyOn(console, 'log').mockImplementation(() => {});
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  test('bookingService covers validation, discount, transport phone, updateBooking, delete, and error branches', async () => {
    const mockClient = { query: jest.fn(), release: jest.fn() };
    jest.spyOn(pool, 'connect').mockResolvedValue(mockClient);

    // createBooking: missing user
    mockClient.query.mockResolvedValueOnce({}).mockResolvedValueOnce({ rows: [] }).mockResolvedValueOnce({});
    await expect(bookingService.createBooking({
      userId: 999,
      bookingDate: '2026-06-01',
      products: [{ productId: 10, bookedFrom: '2026-06-10', bookedTo: '2026-06-11', rent: 500, securityDeposit: 200 }],
    })).rejects.toThrow('User with id 999 not found');

    // createBooking: invalid size
    mockClient.query.mockReset();
    mockClient.query
      .mockResolvedValueOnce({}) // BEGIN
      .mockResolvedValueOnce({ rows: [{ id: 1, name: 'U' }] }) // userCheck
      .mockResolvedValueOnce({ rows: [{ id: 1 }] }) // INSERT bookings
      .mockResolvedValueOnce({ rows: [{ name: 'Kurta', code: 'K1', status: 'available', available_sizes: ['S', 'M'] }] }) // productInfo
      .mockResolvedValueOnce({}); // ROLLBACK
    await expect(
      bookingService.createBooking({
        userId: 1,
        bookingDate: '2026-06-01',
        products: [{ productId: 10, bookedFrom: '2026-06-10', bookedTo: '2026-06-11', rent: 500, securityDeposit: 200, size: 'XL' }],
      })
    ).rejects.toThrow('Invalid size "XL"');

    // createBooking with discountAmount > 0 -> applies final_discount + booking discount
    mockClient.query.mockReset();
    mockClient.query.mockImplementation((sql) => {
      if (sql.includes('has_conflict')) return Promise.resolve({ rows: [{ has_conflict: false }] });
      if (sql.includes('FROM users')) return Promise.resolve({ rows: [{ id: 1, name: 'U' }] });
      if (sql.includes('INSERT INTO bookings')) return Promise.resolve({ rows: [{ id: 55 }] });
      if (sql.includes('FROM products')) return Promise.resolve({ rows: [{ name: 'Kurta', code: 'K1', status: 'available', available_sizes: null }] });
      if (sql.includes('INSERT INTO booking_products')) return Promise.resolve({ rows: [{ id: 101 }] });
      return Promise.resolve({ rows: [] });
    });
    jest.spyOn(availabilityService, 'checkProductAvailability').mockResolvedValueOnce({ available: true });
    jest.spyOn(chargeAccountingService, 'initializeProductCharges').mockResolvedValueOnce({});
    jest.spyOn(chargeAccountingService, 'applyBookingDiscount').mockResolvedValueOnce({});
    await bookingService.createBooking({
      userId: 1,
      bookingDate: '2026-06-01',
      products: [{ productId: 10, bookedFrom: '2026-06-10', bookedTo: '2026-06-11', rent: 500, securityDeposit: 200 }],
      discountAmount: 200,
    });
    expect(chargeAccountingService.applyBookingDiscount).toHaveBeenCalledWith(55, 200, 'system', 'Booking discount of ₹200 applied at creation', mockClient);

    // updateBooking: invalid status, unknown bpId measurement skip, invalid transport phones
    mockClient.query.mockReset();
    mockClient.query
      .mockResolvedValueOnce({}) // BEGIN
      .mockResolvedValueOnce({ rows: [{ id: 1, status: 'pending', user_id: 2 }] }) // existing
      .mockResolvedValueOnce({}); // ROLLBACK
    await expect(bookingService.updateBooking(1, { status: 'invalid_state' })).rejects.toThrow('Invalid status');

    // invalid transport phone & unknown bpId skip & specialReqs-only templateId branch
    mockClient.query.mockReset();
    mockClient.query.mockImplementation((sql) => {
      if (sql.includes('FROM bookings')) return Promise.resolve({ rows: [{ id: 1, status: 'pending', user_id: 2 }] });
      if (sql.includes('FROM booking_products')) return Promise.resolve({ rows: [{ id: 10, product_id: 5 }] });
      if (sql.includes('measurement_templates')) return Promise.resolve({ rows: [{ template_id: 3, fields: [{ key: 'chest' }] }] });
      return Promise.resolve({ rows: [] });
    });
    await expect(
      bookingService.updateBooking(1, {
        measurements: { '999_2026-06-01_2026-06-02': { chest: '38' }, '10_2026-06-01_2026-06-02': { chest: '40', extra: 'ignore' } },
        special_requirements: JSON.stringify({ '11_2026-06-01_2026-06-02': 'note' }),
        transport_details: { '10': { phone: '123' } },
      })
    ).rejects.toMatchObject({ status: 400 });

    // invalid destination_phone + templateInfo else-if branch (special_requirements without measurements)
    await expect(
      bookingService.updateBooking(1, {
        special_requirements: JSON.stringify({ '10_2026-06-01_2026-06-02': 'Hem 1 in' }),
        transport_details: { '10': { destination_phone: '123' } },
      })
    ).rejects.toMatchObject({ status: 400 });

    // updateBookingStatus with 0 products
    mockClient.query.mockReset();
    mockClient.query
      .mockResolvedValueOnce({}) // BEGIN
      .mockResolvedValueOnce({ rows: [{ status: 'pending' }] })
      .mockResolvedValueOnce({ rows: [] }) // products = []
      .mockResolvedValueOnce({}); // COMMIT
    const stRes = await bookingService.updateBookingStatus(1);
    expect(stRes.updated).toBe(false);

    // applyFinalSettlementDiscount with <= 0
    mockClient.query.mockReset();
    mockClient.query
      .mockResolvedValueOnce({})
      .mockResolvedValueOnce({ rows: [{ id: 1, final_discount: 0 }] })
      .mockResolvedValueOnce({});
    await expect(bookingService.applyFinalSettlementDiscount(1, 0, 'r', 'A')).rejects.toThrow('Discount amount must be greater than 0');

    // getBookingsByProductId with size & DB catch
    jest.spyOn(pool, 'query').mockResolvedValueOnce({ rows: [{ id: 1 }] });
    expect(await bookingService.getBookingsByProductId(1, 'M')).toEqual([{ id: 1 }]);
    jest.spyOn(pool, 'query').mockRejectedValueOnce(new Error('query boom'));
    await expect(bookingService.getBookingsByProductId(1)).rejects.toThrow('query boom');

    // deleteBookingsByDateRange rollback + deleteBookingsByIds empty + rollback
    mockClient.query.mockReset();
    mockClient.query.mockResolvedValueOnce({}).mockRejectedValueOnce(new Error('del fail')).mockResolvedValueOnce({});
    await expect(bookingService.deleteBookingsByDateRange('2026-01-01', '2026-01-02')).rejects.toThrow('del fail');

    expect(await bookingService.deleteBookingsByIds([])).toEqual({ deleted_count: 0 });
    mockClient.query.mockReset();
    mockClient.query.mockResolvedValueOnce({}).mockRejectedValueOnce(new Error('ids del fail')).mockResolvedValueOnce({});
    await expect(bookingService.deleteBookingsByIds([1, 2])).rejects.toThrow('ids del fail');
  });

  test('policyService, cashAdjustmentService, measurementTemplatesService, purchaseService, qrCodeService, transporterService, vendorService cover gaps', async () => {
    const qSpy = jest.spyOn(pool, 'query');

    // policyService error catches + no-policy null fallback
    for (const call of [
      () => policyService.getApplicablePolicy('exchange_penalty', 10),
      () => policyService.calculateExchangePenalty(100, '2026-01-01', 100),
      () => policyService.calculateCancellationPenalty(100, '2026-01-01'),
      () => policyService.getLateFee(),
      () => policyService.getTransportFee(),
      () => policyService.getAllPolicies(),
      () => policyService.deactivatePolicy(1),
    ]) {
      qSpy.mockRejectedValueOnce(new Error('policy err'));
      await expect(call()).rejects.toThrow('policy err');
    }
    qSpy
      .mockResolvedValueOnce({ rows: [{ effective_rent: 1000, booking_date: '2026-01-01' }] })
      .mockResolvedValueOnce({ rows: [] });
    const noPol = await policyService.getApplicablePolicyForBookingProduct(1, 'cancellation_penalty');
    expect(noPol.policy).toBeNull();

    // cashAdjustmentService
    qSpy.mockResolvedValueOnce({ rows: [{ id: 1 }] });
    jest.spyOn(inAppNotificationService, 'create').mockRejectedValueOnce(new Error('notif fail'));
    await cashAdjustmentService.create({ amount: 100, reason: 'Adj', recorded_by: 'Bob', user_role: 'salesman' });
    qSpy.mockResolvedValue({ rows: [] });
    await cashAdjustmentService.list({ start_date: '2026-01-01', end_date: '2026-01-31' });
    qSpy.mockResolvedValueOnce({ rows: [{ total_count: 0, total_surplus: 0, total_shortage: 0, net_adjustment: 0 }] });
    await cashAdjustmentService.getSummary({ start_date: '2026-01-01', end_date: '2026-01-31' });

    // measurementTemplatesService update fields validation + display_order
    await expect(measurementTemplatesService.update(1, { fields: 'not-array' })).rejects.toMatchObject({ status: 400 });
    await expect(measurementTemplatesService.update(1, { fields: [{ label: 'MissingKey' }] })).rejects.toMatchObject({ status: 400 });
    qSpy.mockResolvedValueOnce({ rows: [{ id: 1, display_order: 5 }] });
    expect((await measurementTemplatesService.update(1, { display_order: 5 })).display_order).toBe(5);

    // purchaseService validations + date filters
    await expect(purchaseService.create({ vendor_name: 'V', item_description: '', amount: 100, recorded_by: 'A' })).rejects.toMatchObject({ status: 400 });
    await expect(purchaseService.create({ vendor_name: 'V', item_description: 'Silk', amount: 100 })).rejects.toMatchObject({ status: 400 });
    qSpy.mockResolvedValue({ rows: [] });
    await purchaseService.list({ start_date: '2026-01-01', end_date: '2026-01-31' });

    // qrCodeService validations + active_only + linked tx delete block
    await expect(qrCodeService.create({ qr_type: 'upi', qr_image: 'x' })).rejects.toMatchObject({ status: 400 });
    await expect(qrCodeService.create({ qr_type: 'upi', bank_account_id: 1 })).rejects.toMatchObject({ status: 400 });
    qSpy.mockResolvedValueOnce({ rows: [] });
    await qrCodeService.list({ active_only: true });
    qSpy.mockResolvedValueOnce({ rows: [{ count: 2 }] });
    await expect(qrCodeService.delete(1)).rejects.toMatchObject({ status: 400 });

    // transporterService
    await expect(transporterService.updateTransporter(1, { notes: 'x'.repeat(260) })).rejects.toMatchObject({ status: 400 });
    qSpy.mockResolvedValueOnce({ rows: [{ id: 1, phone_country: 'IN' }] });
    await expect(transporterService.updateTransporter(1, { bus_no: 'BAD' })).rejects.toMatchObject({ status: 400 });
    qSpy.mockResolvedValueOnce({ rows: [{ id: 1, phone_country: 'IN' }] }).mockResolvedValueOnce({ rows: [{ id: 1 }] });
    await transporterService.updateTransporter(1, { phone_country: 'IN', bus_no: '', notes: '' });

    // vendorService phone validation on create & update
    await expect(vendorService.createVendor({ name: 'V', phone: '123' })).rejects.toMatchObject({ status: 400 });
    qSpy.mockResolvedValueOnce({ rows: [{ id: 1, phone_country: 'IN' }] });
    await expect(vendorService.updateVendor(1, { phone: '123' })).rejects.toMatchObject({ status: 400 });
  });

  test('availabilityService, bankAccountService, complaints, tracking, imageStorage, invoice, notifications, categories, bookingCalc, profiles cover remaining lines', async () => {
    const qSpy = jest.spyOn(pool, 'query');

    // availabilityService
    jest.spyOn(availabilityService, 'checkProductAvailability').mockRejectedValueOnce(new Error('item err'));
    const bulkRes = await availabilityService.checkBulkAvailability([{ product_id: 1, date_from: '2026-06-01', date_to: '2026-06-02' }]);
    expect(bulkRes.results[0].available).toBe(false);

    const tsSkip = await availabilityService.checkTightScheduleForProducts([{ product_id: 1 }]);
    expect(tsSkip.has_tight_schedule).toBe(false);

    qSpy.mockResolvedValueOnce({
      rows: [
        { booked_from: '2026-06-11', booked_to: '2026-06-12', booking_id: 1 }, // gap_after = 1 (between 2026-06-10 and 2026-06-11)
        { booked_from: '2026-06-25', booked_to: '2026-06-26', booking_id: 2 }, // far -> returns null
      ],
    });
    const nearby = await availabilityService._findNearbyBookings(1, null, '2026-06-08', '2026-06-10');
    expect(nearby).toHaveLength(1);
    expect(nearby[0].direction).toBe('after');

    // bankAccountService active_only
    qSpy.mockResolvedValueOnce({ rows: [] });
    await bankAccountService.list({ active_only: true });

    // complaintsService startup .catch() + full updateComplaint fields
    jest.isolateModules(() => {
      jest.doMock('../database/connection', () => ({ query: jest.fn().mockRejectedValue(new Error('exists')) }));
      require('./complaintsService');
    });
    await new Promise((r) => setTimeout(r, 15));
    qSpy.mockResolvedValueOnce({ rows: [{ id: 1 }] });
    await complaintsService.updateComplaint(1, { status: 'open', assigned_to: 2, title: 'T', description: 'D' });

    // productTrackingService
    qSpy.mockResolvedValueOnce({ rows: [] }).mockResolvedValueOnce({ rows: [] });
    await productTrackingService.listTrackingRecords();
    await productTrackingService.getTrackingHistoryByProductCode('P-1');

    // imageStorage startup mkdir + deleteImage catch
    const origExists = fs.existsSync.bind(fs);
    jest.spyOn(fs, 'existsSync').mockImplementation((p) => (String(p).includes('uploads/products') ? false : origExists(p)));
    const mkdirSpy = jest.spyOn(fs, 'mkdirSync').mockImplementation(() => {});
    jest.isolateModules(() => { require('./imageStorage'); });
    expect(mkdirSpy).toHaveBeenCalled();

    jest.spyOn(fs, 'existsSync').mockImplementation(() => { throw new Error('fs err'); });
    expect(await imageStorage.deleteImage('/uploads/products/test.jpg')).toBe(false);

    // invoiceService _ensureUploadsDir
    jest.spyOn(fs, 'existsSync').mockReturnValueOnce(false);
    invoiceService._ensureUploadsDir('/tmp/fake-dir-boost');
    expect(mkdirSpy).toHaveBeenCalledWith('/tmp/fake-dir-boost', { recursive: true });

    // inAppNotificationService defaults
    qSpy.mockResolvedValueOnce({ rows: [] }).mockResolvedValueOnce({ rows: [{ count: 0 }] }).mockResolvedValueOnce({ rowCount: 0 });
    await inAppNotificationService.list();
    await inAppNotificationService.getUnreadCount();
    await inAppNotificationService.markAllAsRead();

    // notificationService fallback env + invoice email + sendReportEmail no dateRange
    const savedEnv = { SMTP_PORT: process.env.SMTP_PORT, APP_URL: process.env.APP_URL, SMTP_HOST: process.env.SMTP_HOST, SMTP_USER: process.env.SMTP_USER, SMTP_PASS: process.env.SMTP_PASS };
    try {
      delete process.env.SMTP_PORT;
      delete process.env.APP_URL;
      process.env.SMTP_HOST = 'smtp.test';
      process.env.SMTP_USER = 'u';
      process.env.SMTP_PASS = 'p';
      const sendMailMock = jest.fn().mockResolvedValue({ messageId: 'm1' });
      jest.spyOn(nodemailer, 'createTransport').mockReturnValue({ sendMail: sendMailMock });

      expect(notificationService.generateWhatsAppUrl({ phoneNumber: '919999999999', bookingId: 1, documentType: 'invoice' })).toContain('localhost%3A3001');
      await notificationService.sendInvoiceEmail({ customerEmail: 'c@b.com', customerName: 'C', bookingId: 1, documentType: 'invoice', pdfPath: '/tmp/x.pdf' });
      await notificationService.sendReportEmail({ email: 'c@b.com', title: 'P&L', pdfPath: '/tmp/x.pdf', fileName: 'p.pdf' });
      expect(sendMailMock).toHaveBeenCalledTimes(2);
    } finally {
      for (const [k, v] of Object.entries(savedEnv)) {
        if (v === undefined) delete process.env[k];
        else process.env[k] = v;
      }
    }

    // productCategoriesService getNextCode without trailing dash (both saved prefix & auto-detected)
    qSpy
      .mockResolvedValueOnce({ rows: [{ code_prefix: 'LEH', name: 'Lehenga' }] })
      .mockResolvedValueOnce({ rows: [{ code: 'LEH-0005' }] });
    const nextCodeRes = await productCategoriesService.getNextCode(1, 'Lehenga');
    expect(nextCodeRes.suggested_code).toBe('LEH-0006');

    qSpy
      .mockResolvedValueOnce({ rows: [{ code: 'LEH0005' }] })
      .mockResolvedValueOnce({ rows: [{ code: 'LEH-0005' }] });
    const autoCodeRes = await productCategoriesService.getNextCode(null, 'Lehenga');
    expect(autoCodeRes.suggested_code).toBe('LEH-0006');

    // bookingCalculationService
    jest.spyOn(bookingCalculationService, 'fetchProductDetails').mockResolvedValueOnce({
      1: { id: 1, rent: 500, security_deposit: undefined, rent_overrides: null },
    });
    const calcRes = await bookingCalculationService.calculateBookingPreview({
      products: [{ id: 1 }],
      transport_charge: null,
      booking_discount_type: 'other',
      booking_discount_value: 10,
    });
    expect(calcRes.products[0].security_deposit).toBe(0);
    expect(calcRes.transport_charge).toBe(0);

    // customerMeasurementProfilesService object (already parsed)
    qSpy.mockResolvedValueOnce({
      rows: [{ id: 1, product_type_name: 'Suit', measurement_template_id: 2, measurements: { chest: 40 }, updated_at: new Date() }],
    });
    const profRes = await customerMeasurementProfilesService.getByUserId(1);
    expect(profRes.Suit[0].measurements).toEqual({ chest: 40 });
  });
});
