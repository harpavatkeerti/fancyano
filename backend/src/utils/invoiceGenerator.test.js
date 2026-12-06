/**
 * invoiceGenerator.test.js
 *
 * Tests for PDF generation in InvoiceGenerator (estimate, invoice, tax invoice, transaction receipt).
 */

const fs = require('fs');
const os = require('os');
const path = require('path');
const InvoiceGenerator = require('./invoiceGenerator');

describe('InvoiceGenerator', () => {
  const tempFiles = [];

  function makeTempPdf(name) {
    const p = path.join(os.tmpdir(), `inv-gen-${Date.now()}-${Math.random().toString(36).slice(2)}-${name}.pdf`);
    tempFiles.push(p);
    return p;
  }

  afterEach(() => {
    while (tempFiles.length > 0) {
      const f = tempFiles.pop();
      if (fs.existsSync(f)) {
        fs.unlinkSync(f);
      }
    }
  });

  const baseBooking = {
    id: 42,
    booking_date: '2026-03-01',
    booked_from: '2026-03-10',
    booked_to: '2026-03-12',
    customer_name: 'Riya Sharma',
    customer_phone: '9876543210',
    alternate_phone: '9123456789',
    customer_address: '12 Lake Palace Road, Udaipur',
    transport_charge: 500,
  };

  const baseProducts = [
    {
      name: 'Bridal Lehenga',
      code: 'BL-001',
      size: 'M',
      quantity: 1,
      rent: 10000,
      discount_amount: 1000,
      effective_rent: 9000,
      security_deposit: 5000,
      booked_from: '2026-03-10',
      booked_to: '2026-03-12',
    },
    {
      name: 'Dupatta',
      code: 'DP-002',
      quantity: 2,
      rent: 1500,
      discount_amount: 0,
      security_deposit: 1000,
    },
  ];

  it('generates an estimate PDF with discounts, transport, chargesSummary, and full transaction types', async () => {
    const out = makeTempPdf('estimate-full');
    const manyTransactions = [
      { created_at: '2026-03-01T10:00:00Z', type: 'payment', method: 'Cash', amount: 5000, notes: 'Advance payment with a very long note over twenty five chars' },
      { created_at: '2026-03-02T10:00:00Z', type: 'refund', method: 'UPI', amount: 500, notes: 'Partial refund' },
      { created_at: '2026-03-03T10:00:00Z', type: 'adjustment', method: 'Cash', amount: 200 },
      { created_at: '2026-03-04T10:00:00Z', type: 'payment', transaction_type: 'exchange_upgrade', method: 'Card', amount: 1000, notes: 'Upgrade' },
      { created_at: '2026-03-05T10:00:00Z', type: 'payment', transaction_type: 'exchange_penalty', method: 'Cash', amount: 300, notes: 'Ex pen' },
      { created_at: '2026-03-06T10:00:00Z', type: 'payment', transaction_type: 'downgrade_penalty', method: 'Cash', amount: 250, notes: 'Dg pen' },
      { created_at: '2026-03-07T10:00:00Z', type: 'payment', transaction_type: 'cancellation_penalty', amount: 400, notes: 'Cancel fee' },
    ];
    // Add extra rows to exercise page-break threshold (currentY > 750)
    for (let i = 0; i < 30; i++) {
      manyTransactions.push({
        created_at: '2026-03-08T10:00:00Z',
        type: 'payment',
        method: 'Cash',
        amount: 10,
        notes: `Line ${i}`,
      });
    }

    const paymentSummary = {
      totals: {
        rent_due: 5000,
        rent_paid: 4500,
        security_due: 1000,
        security_paid: 4000,
        total_paid: 8500,
      },
      total_refunds: 500,
      total_adjustments: 200,
    };

    const chargesSummary = {
      security: { due: 1000, paid: 4000 },
      damage_fee: { due: 300, paid: 0 },
      lost_fee: { due: 0, paid: 0 },
      late_fee: { due: 200, paid: 0 },
      total_refunded: 0,
    };

    const resultPath = await InvoiceGenerator.generateEstimate(
      baseBooking,
      baseProducts,
      manyTransactions,
      paymentSummary,
      out,
      chargesSummary
    );

    expect(resultPath).toBe(out);
    const buf = fs.readFileSync(out);
    expect(buf.slice(0, 4).toString()).toBe('%PDF');
    expect(buf.length).toBeGreaterThan(1000);
  });

  it('generates estimate, invoice, and tax-invoice with minimal booking/product fields', async () => {
    const minimalBooking = {
      id: 43,
      booking_date: '2026-03-05',
      customer_name: 'Walk-in Guest',
      transport_charge: 0,
    };
    const minimalProducts = [
      {
        name: 'Sherwani',
        rent: 4000,
        security_deposit: 2000,
      },
    ];

    const estPath = makeTempPdf('minimal-est');
    const invPath = makeTempPdf('minimal-inv');
    const taxPath = makeTempPdf('minimal-tax');

    await InvoiceGenerator.generateEstimate(
      minimalBooking,
      minimalProducts,
      [],
      { totals: { total_paid: 2000 } },
      estPath,
      { security: { paid: 2000 }, total_refunded: 1500 }
    );
    await InvoiceGenerator.generateEstimate(
      { id: 44, booking_date: '2026-03-05' },
      [{ name: 'Belt', rent: 500 }],
      undefined,
      undefined,
      estPath
    );
    await InvoiceGenerator.generateEstimate(
      { id: 45, booking_date: '2026-03-05' },
      [{ name: 'Sash', rent: 300, effective_rent: 200 }],
      [{ type: 'payment', method: undefined, amount: 'not-a-num', created_at: '2026-03-05T10:00:00Z' }],
      { totals: { rent_due: 0, security_due: 0 } },
      estPath
    );
    await InvoiceGenerator.generateInvoice(minimalBooking, minimalProducts, undefined, undefined, invPath);
    await InvoiceGenerator.generateTaxInvoice(minimalBooking, minimalProducts, undefined, undefined, taxPath);
    await InvoiceGenerator.generateTransactionReceipt({ id: 46 }, { amount: 50 }, makeTempPdf('receipt-default'));

    for (const p of [estPath, invPath, taxPath]) {
      const buf = fs.readFileSync(p);
      expect(buf.slice(0, 4).toString()).toBe('%PDF');
    }
  });

  it('generates transaction receipt PDFs across all transaction_type labels and optional fields', async () => {
    const types = [
      { type: 'refund' },
      { type: 'adjustment' },
      { type: 'payment', transaction_type: 'exchange_upgrade' },
      { type: 'payment', transaction_type: 'exchange_penalty' },
      { type: 'payment', transaction_type: 'downgrade_penalty' },
      { type: 'payment', transaction_type: 'exchange_downgrade' },
      { type: 'payment', transaction_type: 'exchange_lapsed' },
      { type: 'payment', transaction_type: 'delayed_charges' },
      { type: 'payment', transaction_type: 'cancellation_penalty' },
      { type: 'payment', notes: 'Full settlement note', recorded_by: 'Admin', created_at: '2026-03-10T12:00:00Z' },
    ];

    for (let i = 0; i < types.length; i++) {
      const out = makeTempPdf(`receipt-${i}`);
      const booking = i === 0 ? baseBooking : { id: 99 };
      const tx = {
        amount: 1200,
        method: i === 0 ? 'UPI' : undefined,
        ...types[i],
      };
      const res = await InvoiceGenerator.generateTransactionReceipt(booking, tx, out);
      expect(res).toBe(out);
      expect(fs.readFileSync(out).slice(0, 4).toString()).toBe('%PDF');
    }
  });
});

