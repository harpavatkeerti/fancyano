const pool = require('../database/connection');
const reportService = require('./reportService');
const chargeAccountingService = require('./chargeAccountingService');
const productService = require('./productService');
const productLifecycleService = require('./productLifecycleService');
const expenseService = require('./expenseService');
const usersService = require('./usersService');
const imageStorage = require('./imageStorage');
const inAppNotificationService = require('./inAppNotificationService');
const policyService = require('./policyService');
const reportExportService = require('./reportExportService');
const fs = require('fs');

describe('Service Layer Large-Module Coverage Boost', () => {
  beforeEach(() => {
    jest.spyOn(console, 'error').mockImplementation(() => {});
    jest.spyOn(console, 'log').mockImplementation(() => {});
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  test('reportService covers ledger filters, dead inventory intervals, outstanding buckets, and salesman filters', async () => {
    const qSpy = jest.spyOn(pool, 'query').mockResolvedValue({ rows: [] });

    // getLedger with booking_id + all filters
    await reportService.getLedger({ booking_id: 10, method: 'UPI', type: 'credit', start_date: '2026-04-01', end_date: '2026-04-30' });
    await reportService.getLedger({ booking_id: 10, type: 'debit' });
    await reportService.getLedger({ booking_id: 10, type: 'adjustment' });

    // getLedger without booking_id: type credit / adjustment
    await reportService.getLedger({ method: 'Cash', type: 'credit', start_date: '2026-04-01', end_date: '2026-04-30' });
    await reportService.getLedger({ type: 'adjustment' });

    // getLedger UNION: method != 'Shop Cash' & != 'Cash', debit, all, dates
    await reportService.getLedger({ method: 'UPI', type: 'debit', start_date: '2026-04-01', end_date: '2026-04-30' });
    await reportService.getLedger({ method: 'Shop Cash', type: '' });

    // getLedgerSummary & rental/charges/security date filters
    qSpy
      .mockResolvedValueOnce({ rows: [{ total_credits: 100, total_debits: 20 }] })
      .mockResolvedValueOnce({ rows: [] });
    await reportService.getLedgerSummary({ method: 'UPI', start_date: '2026-04-01', end_date: '2026-04-30' });
    qSpy.mockResolvedValue({ rows: [] });
    qSpy.mockResolvedValueOnce({ rows: [{ rent_due: 0, rent_collected: 0, outstanding: 0 }] });
    const zeroRental = await reportService.getRentalCollectionSummary({ start_date: '2026-04-01', end_date: '2026-04-30' });
    expect(zeroRental.collection_pct).toBe(0);

    await reportService.getChargesReport({ charge_type: 'late_fee', start_date: '2026-04-01', end_date: '2026-04-30' });
    await reportService.getChargesSummary({ start_date: '2026-04-01', end_date: '2026-04-30' });
    await reportService.getSecurityDepositSummary({ start_date: '2026-04-01', end_date: '2026-04-30' });

    // getDeadInventory greedy interval scheduling + tie-sort
    qSpy.mockResolvedValueOnce({ rows: [{ total_products: 2 }] });
    qSpy.mockResolvedValueOnce({
      rows: [
        {
          id: 1, name: 'A', code: 'A1', rent_per_day: 100, days_idle: 40,
          similar_booking_dates: [
            { from: '2026-04-10', to: '2026-04-12' },
            { from: '2026-04-01', to: '2026-04-05' },
            { from: '2026-04-03', to: '2026-04-06' }, // overlaps 1st -> skipped
          ],
        },
        {
          id: 2, name: 'B', code: 'B1', rent_per_day: 100, days_idle: 60,
          similar_booking_dates: [
            { from: '2026-04-01', to: '2026-04-02' },
            { from: '2026-04-05', to: '2026-04-06' },
          ],
        },
      ],
    });
    const deadRes = await reportService.getDeadInventory({});
    expect(deadRes.dead_products[0].missed_bookings).toBe(2);

    // getOutstandingPaymentsSummary across all bucket filters and aging rows
    for (const bucket of ['recent', 'medium', 'old']) {
      qSpy.mockResolvedValueOnce({
        rows: [
          { booking_id: 1, outstanding_amount: 100, days_until_pickup: 45 },
          { booking_id: 2, outstanding_amount: 200, days_until_pickup: 15 },
          { booking_id: 3, outstanding_amount: 300, days_until_pickup: 3 },
        ],
      });
      const outRes = await reportService.getOutstandingPaymentsSummary({
        start_date: '2026-04-01', end_date: '2026-06-01', bucket,
      });
      expect(outRes.summary.total).toBe(600);
    }

    // getSalesmanPerformance filters + settings error fallback
    qSpy
      .mockRejectedValueOnce(new Error('settings error'))
      .mockResolvedValueOnce({ rows: [{ salesman: 'Alice', total_bookings: 1, total_value: 1000, cancelled_count: 0 }] })
      .mockResolvedValueOnce({ rows: [{ salesman: 'Alice', commissionable_rent: 1000, in_progress_count: 1, completed_count: 0 }] });
    const smRes = await reportService.getSalesmanPerformance({
      salesman_name: 'Alice', start_date: '2026-04-01', end_date: '2026-04-30',
    });
    expect(Array.isArray(smRes.items)).toBe(true);
  });

  test('chargeAccountingService covers applyBookingDiscount, global discount revocations, rent/transport edges, and reversals', async () => {
    const mockClient = {
      query: jest.fn(),
      release: jest.fn(),
    };
    jest.spyOn(pool, 'connect').mockResolvedValue(mockClient);

    // 1) applyBookingDiscount: no active products -> rollback & throw
    mockClient.query
      .mockResolvedValueOnce({}) // BEGIN
      .mockResolvedValueOnce({ rows: [] }) // products empty
      .mockResolvedValueOnce({}); // ROLLBACK
    await expect(chargeAccountingService.applyBookingDiscount(1, 100, 'Admin', 'n')).rejects.toThrow('No active products');

    // 2) applyBookingDiscount success with ownClient + product updates
    mockClient.query.mockReset();
    mockClient.query
      .mockResolvedValueOnce({}) // BEGIN
      .mockResolvedValueOnce({ rows: [{ id: 11, rent: 1000, discount_amount: 0, global_discount_share: 0 }] })
      .mockResolvedValueOnce({}) // UPDATE bp
      .mockResolvedValueOnce({}) // UPDATE pc
      .mockResolvedValueOnce({}) // INSERT log
      .mockResolvedValueOnce({}); // COMMIT
    const discRes = await chargeAccountingService.applyBookingDiscount(1, 100, 'Admin', 'note');
    expect(discRes.discount_amount).toBe(100);

    // 3) revokeGlobalDiscountForExchange: zero share (noop) & positive share
    mockClient.query.mockReset();
    mockClient.query.mockResolvedValue({});
    await chargeAccountingService.revokeGlobalDiscountForExchange(1, 0, mockClient);
    expect(mockClient.query).not.toHaveBeenCalled();
    await chargeAccountingService.revokeGlobalDiscountForExchange(1, 150, mockClient);
    expect(mockClient.query).toHaveBeenCalledTimes(2);

    // 4) revokeGlobalDiscountForCancellation: zero globalDiscount -> { discountReverted: 0 }
    mockClient.query.mockReset();
    mockClient.query.mockResolvedValueOnce({ rows: [{ final_discount: 0 }] });
    expect(await chargeAccountingService.revokeGlobalDiscountForCancellation(1, mockClient, 11)).toEqual({ discountReverted: 0 });

    // revokeGlobalDiscountForCancellation with cancellingProductId = null and mixed active shares
    mockClient.query.mockReset();
    mockClient.query
      .mockResolvedValueOnce({ rows: [{ final_discount: 200 }] }) // getGlobalDiscount
      .mockResolvedValueOnce({
        rows: [
          { id: 21, rent: 1000, discount_amount: 100, global_discount_share: 100 },
          { id: 22, rent: 500, discount_amount: 0, global_discount_share: 0 }, // share<=0 skipped
        ],
      })
      .mockResolvedValueOnce({ rows: [{ active_share: 100 }] }) // getActiveGlobalDiscountShare
      .mockResolvedValue({});
    const revRes = await chargeAccountingService.revokeGlobalDiscountForCancellation(1, mockClient, null);
    expect(revRes.discountReverted).toBe(100);

    // 5) _applyToRent: amount >= totalOutstanding with an outstanding<=0 row + partial rent
    mockClient.query.mockReset();
    mockClient.query
      .mockResolvedValueOnce({
        rows: [
          { charge_id: 1, booking_product_id: 1, due_amount: 500, paid_amount: 500 },
          { charge_id: 2, booking_product_id: 2, due_amount: 500, paid_amount: 200 },
        ],
      })
      .mockResolvedValue({});
    const remRent = await chargeAccountingService._applyToRent(1, 400, { applications: [] }, mockClient, null);
    expect(remRent).toBe(100);

    // 6) _applyToTransport: booking missing / due <= 0
    mockClient.query.mockReset();
    mockClient.query.mockResolvedValueOnce({ rows: [] });
    expect(await chargeAccountingService._applyToTransport(1, 100, { applications: [] }, mockClient)).toBe(100);
    mockClient.query.mockResolvedValueOnce({ rows: [{ transport_charge: 100, transport_paid: 100 }] });
    expect(await chargeAccountingService._applyToTransport(1, 100, { applications: [] }, mockClient)).toBe(100);

    // 7) validatePayment: remainingBalance <= 0, amount > remainingBalance, adjustment <= 0
    mockClient.query.mockReset();
    mockClient.query
      .mockResolvedValueOnce({ rows: [{ status: 'confirmed' }] })
      .mockResolvedValueOnce({ rows: [{ total_charge_due: 500, total_charge_paid: 500 }] })
      .mockResolvedValueOnce({ rows: [{ transport_charge: 0, transport_paid: 0 }] });
    await expect(chargeAccountingService.validatePayment(1, 50, 'payment', mockClient)).rejects.toThrow('all charges are already fully paid');

    mockClient.query.mockResolvedValueOnce({ rows: [{ status: 'confirmed' }] });
    await expect(chargeAccountingService._validatePaymentChecks(1, 0, 'adjustment', mockClient)).rejects.toThrow('Adjustment amount must be greater than 0');

    // 8) _reversePaymentInternal + _reverseFromChargeType + _reverseFromTransport
    expect(await chargeAccountingService._reverseFromChargeType(1, 100, mockClient, 'invalid_cat')).toBe(100);
    mockClient.query.mockReset();
    mockClient.query.mockResolvedValueOnce({ rows: [] });
    expect(await chargeAccountingService._reverseFromTransport(1, 50, mockClient)).toBe(50);
    mockClient.query.mockResolvedValueOnce({ rows: [{ transport_paid: 0 }] });
    expect(await chargeAccountingService._reverseFromTransport(1, 50, mockClient)).toBe(50);

    // Drain through all 5 tiers until remaining hits 0
    mockClient.query.mockReset();
    mockClient.query
      .mockResolvedValueOnce({ rows: [{ id: 1, paid_amount: 10 }] }) // security
      .mockResolvedValueOnce({}) // UPDATE pc
      .mockResolvedValueOnce({ rows: [{ id: 2, paid_amount: 10 }] }) // fee
      .mockResolvedValueOnce({}) // UPDATE pc
      .mockResolvedValueOnce({ rows: [{ id: 3, paid_amount: 10 }] }) // penalty
      .mockResolvedValueOnce({}) // UPDATE pc
      .mockResolvedValueOnce({ rows: [{ transport_paid: 10 }] }) // transport
      .mockResolvedValueOnce({}) // UPDATE bookings
      .mockResolvedValueOnce({ rows: [{ id: 4, paid_amount: 50 }] }) // rent
      .mockResolvedValueOnce({}); // UPDATE pc
    await chargeAccountingService._reversePaymentInternal(1, 60, mockClient);
  });

  test('productService covers updateProduct image pruning, _parseProductImages, _processImages, and _deleteOldImages', async () => {
    const delImgSpy = jest.spyOn(imageStorage, 'deleteImage').mockResolvedValue();
    const saveImgSpy = jest.spyOn(imageStorage, 'saveImage').mockResolvedValue('/uploads/products/new.jpg');
    const qSpy = jest.spyOn(pool, 'query');

    // _parseProductImages edge cases
    expect(productService._parseProductImages({ image: '["/uploads/a.jpg"]' }).image).toEqual(['/uploads/a.jpg']);
    expect(productService._parseProductImages({ image: '{"a":1}' }).image).toBe('{"a":1}');
    expect(productService._parseProductImages({ image: '[not-json' }).image).toBe('[not-json');

    // _processImages multiple data URLs + server URL normalization + single image paths
    const multiOut = await productService._processImages(
      ['data:image/png;base64,AAA', 'data:image/png;base64,BBB', 'http://localhost:3101/uploads/products/keep.jpg'],
      null,
      'P-1'
    );
    expect(JSON.parse(multiOut)).toEqual(['/uploads/products/new.jpg', '/uploads/products/new.jpg', '/uploads/products/keep.jpg']);
    expect(saveImgSpy).toHaveBeenCalledTimes(2);

    expect(await productService._processImages(null, 'data:image/png;base64,CCC', 'P-2')).toBe('/uploads/products/new.jpg');
    expect(await productService._processImages(null, 'http://localhost:3101/uploads/products/old.jpg', 'P-3')).toBe('/uploads/products/old.jpg');

    // _deleteOldImages variants
    await productService._deleteOldImages(null);
    await productService._deleteOldImages(JSON.stringify(['/uploads/products/x.jpg', 'https://other/x']));
    await productService._deleteOldImages('"/uploads/products/scalar.jpg"');
    await productService._deleteOldImages('/uploads/products/plain.jpg');
    expect(delImgSpy).toHaveBeenCalled();

    // updateProduct keeping one /uploads/ path, deleting dropped /uploads/ path, duplicate code error
    qSpy
      .mockResolvedValueOnce({ rows: [{ image: JSON.stringify(['/uploads/products/keep.jpg', '/uploads/products/drop.jpg']) }] })
      .mockResolvedValueOnce({ rows: [{ id: 99 }] }); // dupCheck hits!
    await expect(
      productService.updateProduct(1, {
        name: 'K', code: 'DUP', rent: 500, security_deposit: 200,
        images: ['http://localhost:3101/uploads/products/keep.jpg'],
      })
    ).rejects.toMatchObject({ code: 'DUPLICATE_CODE' });
    expect(delImgSpy).toHaveBeenCalledWith('/uploads/products/drop.jpg');
  });

  test('productLifecycleService covers cancellation adjust_security, pickup eligibility, and security return validation/branches', async () => {
    const mockClient = { query: jest.fn(), release: jest.fn() };
    jest.spyOn(pool, 'connect').mockResolvedValue(mockClient);

    // 1) processCancellationSettlement adjust_security validation + full adjust & remainder
    mockClient.query.mockResolvedValueOnce({}); // BEGIN
    mockClient.query.mockResolvedValueOnce({}); // ROLLBACK
    await expect(
      productLifecycleService.processCancellationSettlement(1, 500, 'adjust_security', 'Cash', 'Admin', 'n', null, [1], [])
    ).rejects.toThrow('security_product_ids is required');

    mockClient.query.mockReset();
    mockClient.query
      .mockResolvedValueOnce({ rows: [{ remaining: 100 }] }) // nonSecDues
      .mockResolvedValueOnce({ rows: [{ transport_remaining: 50 }] }) // transport_remaining -> autoAdjust = 150
      .mockResolvedValueOnce({}) // INSERT pt adjust
      .mockResolvedValueOnce({}) // INSERT log
      .mockResolvedValueOnce({ rows: [{ capacity: 100 }] }) // secCapacity -> adjustAmount = 100, refundRemainder = 250
      .mockResolvedValueOnce({}) // INSERT pt sec adj
      .mockResolvedValueOnce({}) // INSERT log
      .mockResolvedValueOnce({}); // INSERT pt refund remainder
    jest.spyOn(chargeAccountingService, '_applyPaymentInternal').mockResolvedValue({});
    const settleRes = await productLifecycleService.processCancellationSettlement(
      1, 500, 'adjust_security', 'UPI', 'Admin', '', mockClient, [1], [2]
    );
    expect(settleRes.settlement_action).toBe('adjust_security');

    // 2) getPickupEligibleProducts & validatePickupEligibility
    jest.spyOn(pool, 'query').mockResolvedValueOnce({ rows: [{ id: 10 }, { id: 11 }] });
    mockClient.query.mockReset();
    mockClient.query
      // bp 10: eligible
      .mockResolvedValueOnce({ rows: [{ id: 10, status: 'confirmed' }] })
      .mockResolvedValueOnce({ rows: [{ due_amount: 500, paid_amount: 500 }] })
      // bp 11: pending security
      .mockResolvedValueOnce({ rows: [{ id: 11, status: 'confirmed' }] })
      .mockResolvedValueOnce({ rows: [{ due_amount: 500, paid_amount: 100 }] });
    const eligRes = await productLifecycleService.getPickupEligibleProducts(1);
    expect(eligRes.eligible_product_ids).toEqual([10]);

    // Missing bp + non-confirmed status
    mockClient.query.mockResolvedValueOnce({ rows: [] });
    expect((await productLifecycleService.validatePickupEligibility(999)).eligible).toBe(false);
    mockClient.query.mockResolvedValueOnce({ rows: [{ id: 12, status: 'pending' }] });
    expect((await productLifecycleService.validatePickupEligibility(12)).eligible).toBe(false);

    // 3) processSecurityReturn validation errors + full branches (adjust_non_security + adjust_security_amount + refund)
    mockClient.query.mockReset();
    mockClient.query.mockResolvedValueOnce({}).mockResolvedValueOnce({ rows: [] }).mockResolvedValueOnce({});
    await expect(productLifecycleService.processSecurityReturn(1, { recorded_by: 'A' })).rejects.toThrow('Booking product not found');

    mockClient.query.mockReset();
    mockClient.query
      .mockResolvedValueOnce({})
      .mockResolvedValueOnce({ rows: [{ booking_id: 1, status: 'confirmed' }] })
      .mockResolvedValueOnce({});
    await expect(productLifecycleService.processSecurityReturn(1, { recorded_by: 'A' })).rejects.toThrow("requires product status 'completed'");

    mockClient.query.mockReset();
    mockClient.query
      .mockResolvedValueOnce({})
      .mockResolvedValueOnce({ rows: [{ booking_id: 1, status: 'completed' }] })
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({});
    await expect(productLifecycleService.processSecurityReturn(1, { recorded_by: 'A' })).rejects.toThrow('No security charge found');

    mockClient.query.mockReset();
    mockClient.query
      .mockResolvedValueOnce({})
      .mockResolvedValueOnce({ rows: [{ booking_id: 1, status: 'completed' }] })
      .mockResolvedValueOnce({ rows: [{ paid_amount: 1000 }] })
      .mockResolvedValueOnce({});
    await expect(
      productLifecycleService.processSecurityReturn(1, { late_fee: 100, damage_fee: 0, adjust_non_security: 0, adjust_security_amount: 200, security_product_ids: [], refund_amount: 700, recorded_by: 'A' })
    ).rejects.toThrow('security_product_ids is required');

    // Happy path with all 5 buckets non-zero
    mockClient.query.mockReset();
    mockClient.query
      .mockResolvedValueOnce({}) // BEGIN
      .mockResolvedValueOnce({ rows: [{ booking_id: 1, status: 'completed' }] })
      .mockResolvedValueOnce({ rows: [{ paid_amount: 1000 }] })
      .mockResolvedValue({});
    jest.spyOn(chargeAccountingService, 'addCharge').mockResolvedValue({});
    const secRet = await productLifecycleService.processSecurityReturn(1, {
      late_fee: 100, damage_fee: 100, adjust_non_security: 200, adjust_security_amount: 200,
      security_product_ids: [2], refund_amount: 400, payment_method: 'Cash', recorded_by: 'Admin', notes: 'ok',
    });
    expect(secRet.refund_amount).toBe(400);

    // 4) cancelProducts invalid extra_refund bounds
    jest.spyOn(productLifecycleService, 'calculateCancellationPreview').mockResolvedValueOnce({ products_to_cancel: [{ product_id: 1, penalty_amount: 0 }] });
    jest.spyOn(productLifecycleService, 'cancelProduct').mockResolvedValueOnce({
      diff_amount: 100, cancellation_penalty: 0, discount_reverted: 0, rent_paid: 100, security_paid: 0,
    });
    mockClient.query.mockReset();
    mockClient.query.mockResolvedValue({});
    await expect(
      productLifecycleService.cancelProducts({ bookingId: 1, bookingProductIds: [1], extraRefund: -200 })
    ).rejects.toThrow('Invalid extra_refund: edited refund would be negative');

    // validateCancellationEligibility error catch
    jest.spyOn(pool, 'query').mockRejectedValueOnce(new Error('db crash'));
    await expect(productLifecycleService.validateCancellationEligibility(1)).rejects.toThrow('db crash');
  });

  test('expenseService, usersService, and reportExportService cover remaining branches', async () => {
    const qSpy = jest.spyOn(pool, 'query').mockResolvedValue({ rows: [{ id: 1, category: 'Rent', amount: 500 }] });

    // expenseService validation & notification failure catch
    await expect(expenseService.create({ category: 'Rent', amount: 100, recorded_by: '' })).rejects.toMatchObject({ status: 400 });
    jest.spyOn(inAppNotificationService, 'create').mockRejectedValueOnce(new Error('notif fail'));
    await expenseService.create({ category: 'Rent', amount: 100, recorded_by: 'Bob', user_role: 'salesman', payment_source: 'BadSource' });
    await expenseService.list({ category: 'Rent', start_date: '2026-04-01', end_date: '2026-04-30', recorded_by: 'Bob' });
    await expenseService.getSummaryByCategory({ start_date: '2026-04-01', end_date: '2026-04-30' });
    await expenseService.getDailyTotals({ start_date: '2026-04-01', end_date: '2026-04-30' });

    await expect(expenseService.createRecurring({ category: '', amount: 100, created_by: 'A' })).rejects.toMatchObject({ status: 400 });
    await expect(expenseService.createRecurring({ category: 'Rent', amount: 0, created_by: 'A' })).rejects.toMatchObject({ status: 400 });
    await expect(expenseService.createRecurring({ category: 'Rent', amount: 100, created_by: '' })).rejects.toMatchObject({ status: 400 });
    await expenseService.createRecurring({ category: 'Rent', amount: 100, created_by: 'Bob', user_role: 'salesman' });

    // usersService constraint & update branches
    await expect(usersService.createUser({ phone: '9876543210' })).rejects.toMatchObject({ status: 400 });
    qSpy.mockRejectedValueOnce(Object.assign(new Error('dup'), { code: '23505', constraint: 'users_username_key' }));
    await expect(usersService.createUser({ name: 'U', phone: '9876543210', alternate_phone: '9876543211' })).rejects.toMatchObject({ status: 409, message: 'Username already exists.' });
    qSpy.mockRejectedValueOnce(Object.assign(new Error('dup'), { code: '23505', constraint: 'other_unique' }));
    await expect(usersService.createUser({ name: 'U', phone: '9876543210', alternate_phone: '9876543211' })).rejects.toMatchObject({ status: 409, message: 'Duplicate entry.' });
    qSpy.mockRejectedValueOnce(new Error('generic db error'));
    await expect(usersService.createUser({ name: 'U', phone: '9876543210', alternate_phone: '9876543211' })).rejects.toThrow('generic db error');

    await expect(usersService.updateUser(1, {})).rejects.toMatchObject({ status: 400 });
    await expect(usersService.updateUser(1, { alternate_phone: '123' })).rejects.toMatchObject({ status: 400 });
    qSpy.mockResolvedValueOnce({ rows: [{ id: 1, name: 'U', password: 'secret' }] });
    const updatedUser = await usersService.updateUser(1, {
      email: 'e@b.com', address: 'Addr', role: 'admin', username: 'u1', is_deleted: false, password: 'newPassword123',
    });
    expect(updatedUser.password).toBeUndefined();
    qSpy.mockRejectedValueOnce(Object.assign(new Error('dup'), { code: '23505', constraint: 'users_username_key' }));
    await expect(usersService.updateUser(1, { name: 'U' })).rejects.toMatchObject({ status: 409 });
    qSpy.mockRejectedValueOnce(Object.assign(new Error('dup'), { code: '23505', constraint: 'other' }));
    await expect(usersService.updateUser(1, { name: 'U' })).rejects.toMatchObject({ status: 409 });

    // reportExportService writeSection page break + rental empty summary + ledger no summaryData
    const { outputPath } = await reportExportService.generatePdf('rental', [], { start_date: null, end_date: null });
    try { fs.unlinkSync(outputPath); } catch {}
    const { outputPath: out2 } = await reportExportService.generatePdf(
      'ledger',
      Array.from({ length: 45 }, (_, i) => ({
        transaction_date: '2026-04-01', booking_id: i + 1, customer_name: 'C',
        transaction_type: 'payment', payment_method: 'Cash', amount: 100, charge_breakdown: null, recorded_by: 'A',
      })),
      { summaryData: null }
    );
    try { fs.unlinkSync(out2); } catch {}
  });
});
