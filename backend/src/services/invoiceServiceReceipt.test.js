/**
 * invoiceServiceReceipt.test.js
 *
 * Additional integration tests for InvoiceService:
 * getAllTransactions, getChargesSummary, and generateReceiptPdf.
 */

const fs = require('fs');
const path = require('path');
const pool = require('../database/connection');
const invoiceService = require('./invoiceService');
const InvoiceGenerator = require('../utils/invoiceGenerator');

describe('InvoiceService — Transactions, Charges & Receipt PDF', () => {
  let testProductId;
  let testBookingId;
  const createdFiles = [];

  beforeAll(async () => {
    const productResult = await pool.query(
      `INSERT INTO products (code, name, rent, security_deposit)
       VALUES ($1, $2, $3, $4) RETURNING id`,
      ['TEST-INV-REC-001', 'Test Invoice Receipt Product', 50000, 20000]
    );
    testProductId = productResult.rows[0].id;
  });

  beforeEach(async () => {
    const bookingResult = await pool.query(
      `INSERT INTO bookings (user_id, booking_date, booked_from, booked_to, status, transport_charge)
       VALUES (1, '2024-01-01', '2024-02-01', '2024-02-05', 'confirmed', 5000) RETURNING id`
    );
    testBookingId = bookingResult.rows[0].id;

    await pool.query(
      `INSERT INTO booking_products (booking_id, product_id, booked_from, booked_to, status, rent, security_deposit)
       VALUES ($1, $2, '2024-02-01', '2024-02-05', 'confirmed', 50000, 20000)`,
      [testBookingId, testProductId]
    );
  });

  afterEach(async () => {
    jest.restoreAllMocks();
    while (createdFiles.length > 0) {
      const f = createdFiles.pop();
      if (fs.existsSync(f)) fs.unlinkSync(f);
    }
    if (testBookingId) {
      await pool.query('DELETE FROM product_charges WHERE booking_product_id IN (SELECT id FROM booking_products WHERE booking_id = $1)', [testBookingId]);
      await pool.query('DELETE FROM payment_transactions WHERE booking_id = $1', [testBookingId]);
      await pool.query('DELETE FROM booking_products WHERE booking_id = $1', [testBookingId]);
      await pool.query('DELETE FROM bookings WHERE id = $1', [testBookingId]);
      testBookingId = null;
    }
  });

  afterAll(async () => {
    await pool.query('DELETE FROM products WHERE id = $1', [testProductId]);
  });

  it('getAllTransactions returns transactions ordered by transaction_date DESC', async () => {
    await pool.query(
      `INSERT INTO payment_transactions (booking_id, amount, type, method, recorded_by)
       VALUES ($1, 1500, 'payment', 'Cash', 'test-user')`,
      [testBookingId]
    );
    const all = await invoiceService.getAllTransactions();
    expect(Array.isArray(all)).toBe(true);
    expect(all.some((t) => t.booking_id === testBookingId)).toBe(true);
  });

  it('getChargesSummary aggregates charges and total_refunded', async () => {
    const bpRes = await pool.query('SELECT id FROM booking_products WHERE booking_id = $1', [testBookingId]);
    const bpId = bpRes.rows[0].id;

    await pool.query(
      `INSERT INTO product_charges (booking_product_id, charge_type, due_amount, paid_amount)
       VALUES ($1, 'security', 20000, 15000), ($1, 'late_fee', 500, 0)`,
      [bpId]
    );
    await pool.query(
      `INSERT INTO payment_transactions (booking_id, amount, type, method, recorded_by)
       VALUES ($1, 2000, 'refund', 'Cash', 'test-user')`,
      [testBookingId]
    );

    const summary = await invoiceService.getChargesSummary(testBookingId);
    expect(summary.security).toEqual({ due: 20000, paid: 15000 });
    expect(summary.late_fee).toEqual({ due: 500, paid: 0 });
    expect(summary.total_refunded).toBe(2000);
  });

  it('generateReceiptPdf generates temporary and persistent receipt PDFs and handles errors', async () => {
    jest.spyOn(InvoiceGenerator, 'generateTransactionReceipt').mockImplementation(async (_b, _t, outPath) => {
      fs.writeFileSync(outPath, '%PDF-mock');
      return outPath;
    });

    const txRes = await pool.query(
      `INSERT INTO payment_transactions (booking_id, amount, type, method, recorded_by)
       VALUES ($1, 3000, 'payment', 'UPI', 'test-user') RETURNING id`,
      [testBookingId]
    );
    const txId = txRes.rows[0].id;

    const tempRes = await invoiceService.generateReceiptPdf(testBookingId, txId);
    createdFiles.push(tempRes.outputPath);
    expect(tempRes.outputPath).toContain(path.join('uploads'));
    expect(tempRes.fileName).toBe(`Receipt_${testBookingId}_${txId}.pdf`);

    const persistRes = await invoiceService.generateReceiptPdf(testBookingId, txId, {
      persistent: true,
      protocol: 'http',
      host: 'localhost:3101',
    });
    createdFiles.push(persistRes.outputPath);
    expect(persistRes.outputPath).toContain(path.join('storage', 'uploads'));
    expect(persistRes.publicUrl).toContain('/uploads/Receipt_');
    expect(persistRes.fullUrl).toContain('http://localhost:3101');

    await expect(invoiceService.generateReceiptPdf(testBookingId, 9999999)).rejects.toThrow('Transaction not found');
    await expect(invoiceService.generateReceiptPdf(9999999, txId)).rejects.toThrow('Booking not found');
  });
});

