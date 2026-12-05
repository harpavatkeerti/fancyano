const request = require('supertest');
const express = require('express');
const pool = require('../database/connection');
const bookingService = require('../services/bookingService');
const chargeAccountingService = require('../services/chargeAccountingService');

// Create express app for testing
const app = express();
app.use(express.json());
// Inject mock req.user so requireRole middleware passes
app.use((req, res, next) => { req.user = { role: 'admin', id: 'test-user' }; next(); });
app.use('/bookings', require('./bookings'));

describe('Bookings Routes', () => {
  let testBookingId;
  let testProductId;

  beforeAll(async () => {
    // Create test product
    const productResult = await pool.query(
      `INSERT INTO products (code, name, rent, security_deposit, category)
       VALUES ($1, $2, $3, $4, $5)
       RETURNING id`,
      ['TEST-BOOK-001', 'Test Booking Product', 50000, 20000, 'test']
    );
    testProductId = productResult.rows[0].id;
  });

  afterAll(async () => {
    // Cleanup
    await pool.query(`DELETE FROM booking_activity_log WHERE booking_id = $1`, [testBookingId]);
    await pool.query(`DELETE FROM product_charges WHERE booking_product_id IN (SELECT id FROM booking_products WHERE booking_id = $1)`, [testBookingId]);
    await pool.query(`DELETE FROM payment_transactions WHERE booking_id = $1`, [testBookingId]);
    await pool.query(`DELETE FROM booking_products WHERE booking_id = $1`, [testBookingId]);
    await pool.query(`DELETE FROM bookings WHERE id = $1`, [testBookingId]);
    await pool.query(`DELETE FROM products WHERE code = 'TEST-BOOK-001'`);
  });

  afterEach(async () => {
    // Cleanup after each test - use booking ID-based cleanup where available
    if (testBookingId) {
      await pool.query(`DELETE FROM booking_activity_log WHERE booking_id = $1`, [testBookingId]);
      await pool.query(`DELETE FROM product_charges WHERE booking_product_id IN (SELECT id FROM booking_products WHERE booking_id = $1)`, [testBookingId]);
      await pool.query(`DELETE FROM payment_transactions WHERE booking_id = $1`, [testBookingId]);
      await pool.query(`DELETE FROM booking_products WHERE booking_id = $1`, [testBookingId]);
      await pool.query(`DELETE FROM bookings WHERE id = $1`, [testBookingId]);
      testBookingId = null;
    }
  });

  describe('POST /bookings', () => {
    it('should create a new booking', async () => {
      const response = await request(app)
        .post('/bookings')
        .send({
          user_id: 1,
          booking_date: '2027-01-01',
          products: [
            {
              id: testProductId,
              booked_from: '2027-02-01',
              booked_to: '2027-02-05',
              rent: 50000,
              security_deposit: 20000
            }
          ],
          transport_charge: 5000,
          created_by: 'test-user'
        });

      expect(response.status).toBe(201);
      expect(response.body).toHaveProperty('id');
      expect(response.body).toHaveProperty('user');
      expect(response.body.products).toHaveLength(1);

      testBookingId = response.body.id;
    });

    it('should create booking with per-product percentage discount', async () => {
      const response = await request(app)
        .post('/bookings')
        .send({
          user_id: 1,
          booking_date: '2027-01-01',
          products: [
            {
              id: testProductId,
              booked_from: '2027-03-01',
              booked_to: '2027-03-05',
              discountType: 'percentage',
              discountValue: 10
            }
          ],
          transport_charge: 0,
          created_by: 'test-user'
        });

      expect(response.status).toBe(201);
      expect(response.body).toHaveProperty('id');
      expect(response.body.products).toHaveLength(1);
      expect(response.body.products[0].discount_type).toBe('percentage');
      expect(response.body.products[0].discount_amount).toBeGreaterThan(0);
      expect(response.body.products[0].effective_rent).toBeLessThan(response.body.products[0].rent);
    });

    it('should create booking with per-product fixed discount', async () => {
      const response = await request(app)
        .post('/bookings')
        .send({
          user_id: 1,
          booking_date: '2027-01-01',
          products: [
            {
              id: testProductId,
              booked_from: '2027-04-01',
              booked_to: '2027-04-05',
              discountType: 'fixed',
              discountValue: 5000
            }
          ],
          transport_charge: 0,
          created_by: 'test-user'
        });

      expect(response.status).toBe(201);
      expect(response.body).toHaveProperty('id');
      expect(response.body.products[0].discount_type).toBe('fixed');
      expect(response.body.products[0].discount_amount).toBe(5000);
    });

    it('should fetch product details from database when rent/security not provided', async () => {
      const response = await request(app)
        .post('/bookings')
        .send({
          user_id: 1,
          booking_date: '2027-01-01',
          products: [
            {
              id: testProductId,
              booked_from: '2027-05-01',
              booked_to: '2027-05-05'
            }
          ],
          transport_charge: 0,
          created_by: 'test-user'
        });

      expect(response.status).toBe(201);
      expect(response.body.products[0].rent).toBeGreaterThan(0);
      expect(response.body.products[0].security_deposit).toBeGreaterThan(0);
    });

    it('should return 404 if product not found', async () => {
      const response = await request(app)
        .post('/bookings')
        .send({
          user_id: 1,
          booking_date: '2027-01-01',
          products: [
            {
              id: 999999,
              booked_from: '2027-02-01',
              booked_to: '2027-02-05'
            }
          ],
          transport_charge: 0,
          created_by: 'test-user'
        });

      expect(response.status).toBe(404);
      expect(response.body.error).toContain('not found');
    });

    it('should return 400 if required fields are missing', async () => {
      const response = await request(app)
        .post('/bookings')
        .send({
          // Missing required fields userId, bookingDate, products
        });

      expect(response.status).toBe(400);
      expect(response.body).toHaveProperty('error');
    });

    it('should reject duplicate product-size combinations', async () => {
      const response = await request(app)
        .post('/bookings')
        .send({
          user_id: 1,
          booking_date: '2027-01-01',
          products: [
            {
              id: testProductId,
              size: 'M',
              booked_from: '2027-06-01',
              booked_to: '2027-06-05'
            },
            {
              id: testProductId,
              size: 'M',
              booked_from: '2027-06-10',
              booked_to: '2027-06-15'
            }
          ],
          transport_charge: 0,
          created_by: 'test-user'
        });

      expect(response.status).toBe(400);
      expect(response.body.error).toContain('Duplicate product-size combination');
      expect(response.body.error).toContain('size: M');
    });

    it('should reject duplicate product without size', async () => {
      const response = await request(app)
        .post('/bookings')
        .send({
          user_id: 1,
          booking_date: '2027-01-01',
          products: [
            {
              id: testProductId,
              booked_from: '2027-06-01',
              booked_to: '2027-06-05'
            },
            {
              id: testProductId,
              booked_from: '2027-06-10',
              booked_to: '2027-06-15'
            }
          ],
          transport_charge: 0,
          created_by: 'test-user'
        });

      expect(response.status).toBe(400);
      expect(response.body.error).toContain('Duplicate product-size combination');
    });

    it('should allow same product with different sizes', async () => {
      const response = await request(app)
        .post('/bookings')
        .send({
          user_id: 1,
          booking_date: '2027-01-01',
          products: [
            {
              id: testProductId,
              size: 'S',
              booked_from: '2027-11-01',
              booked_to: '2027-11-05'
            },
            {
              id: testProductId,
              size: 'M',
              booked_from: '2027-11-01',
              booked_to: '2027-11-05'
            }
          ],
          transport_charge: 0,
          created_by: 'test-user'
        });

      expect(response.status).toBe(201);
      expect(response.body.products).toHaveLength(2);
    });
  });

  describe('GET /bookings', () => {
    beforeEach(async () => {
      // Create a test booking
      const result = await bookingService.createBooking({
        userId: 1,
        bookingDate: '2027-01-01',
        products: [
          {
            productId: testProductId,
            bookedFrom: '2027-02-01',
            bookedTo: '2027-02-05',
            rent: 50000,
            securityDeposit: 20000
          }
        ],
        transportCharge: 5000,
        createdBy: 'test-user'
      });
      testBookingId = result.booking_id;
    });

    it('should return list of bookings', async () => {
      const response = await request(app).get('/bookings');

      expect(response.status).toBe(200);
      expect(Array.isArray(response.body)).toBe(true);
      expect(response.body.length).toBeGreaterThan(0);
    });

    it('should filter bookings by status', async () => {
      const response = await request(app).get('/bookings?status=pending');

      expect(response.status).toBe(200);
      expect(Array.isArray(response.body)).toBe(true);
    });

    it('should filter bookings by search term', async () => {
      const response = await request(app).get('/bookings?search=Test+Admin');

      expect(response.status).toBe(200);
      expect(Array.isArray(response.body)).toBe(true);
      expect(response.body.length).toBeGreaterThan(0);
      // user.name matches the search
    });
  });

  describe('GET /bookings/:id', () => {
    beforeEach(async () => {
      const result = await bookingService.createBooking({
        userId: 1,
        bookingDate: '2027-01-01',
        products: [
          {
            productId: testProductId,
            bookedFrom: '2027-02-01',
            bookedTo: '2027-02-05',
            rent: 50000,
            securityDeposit: 20000
          }
        ],
        transportCharge: 5000,
        createdBy: 'test-user'
      });
      testBookingId = result.booking_id;
    });

    it('should return booking by id with payment summary', async () => {
      const response = await request(app).get(`/bookings/${testBookingId}`);

      expect(response.status).toBe(200);
      expect(response.body).toHaveProperty('id', testBookingId);
      expect(response.body).toHaveProperty('payment_summary');
      expect(response.body.payment_summary.totals).toHaveProperty('total_due');
      expect(response.body.payment_summary.totals).toHaveProperty('total_paid');
    });

    it('should return 404 for non-existent booking', async () => {
      const response = await request(app).get('/bookings/999999');

      expect(response.status).toBe(404);
      expect(response.body).toHaveProperty('error');
    });
  });

  describe('PUT /bookings/:id/confirm', () => {
    beforeEach(async () => {
      const result = await bookingService.createBooking({
        userId: 1,
        bookingDate: '2027-01-01',
        products: [
          {
            productId: testProductId,
            bookedFrom: '2027-02-01',
            bookedTo: '2027-02-05',
            rent: 50000,
            securityDeposit: 20000
          }
        ],
        transportCharge: 5000,
        createdBy: 'test-user'
      });
      testBookingId = result.booking_id;
    });

    it('should confirm a pending booking', async () => {
      const response = await request(app)
        .put(`/bookings/${testBookingId}/confirm`)
        .send({
          confirmed_by: 'test-user'
        });

      expect(response.status).toBe(200);
      expect(response.body).toHaveProperty('booking_id', testBookingId);
      expect(response.body).toHaveProperty('status', 'confirmed');
    });

    it('should return 404 for non-existent booking', async () => {
      const response = await request(app)
        .put('/bookings/999999/confirm')
        .send({
          confirmed_by: 'test-user'
        });

      expect(response.status).toBe(404);
    });
  });

  describe('PUT /bookings/:id/status', () => {
    beforeEach(async () => {
      const result = await bookingService.createBooking({
        userId: 1,
        bookingDate: '2027-01-01',
        products: [
          {
            productId: testProductId,
            bookedFrom: '2027-02-01',
            bookedTo: '2027-02-05',
            rent: 50000,
            securityDeposit: 20000
          }
        ],
        transportCharge: 5000,
        createdBy: 'test-user'
      });
      testBookingId = result.booking_id;
    });

    it('should update booking status', async () => {
      const response = await request(app).put(`/bookings/${testBookingId}/status`);

      expect(response.status).toBe(200);
      expect(response.body).toHaveProperty('booking_id', testBookingId);
      expect(response.body).toHaveProperty('status');
    });
  });

  describe('DELETE /bookings/:id', () => {
    beforeEach(async () => {
      const result = await bookingService.createBooking({
        userId: 1,
        bookingDate: '2027-01-01',
        products: [
          {
            productId: testProductId,
            bookedFrom: '2027-02-01',
            bookedTo: '2027-02-05',
            rent: 50000,
            securityDeposit: 20000
          }
        ],
        transportCharge: 5000,
        createdBy: 'test-user'
      });
      testBookingId = result.booking_id;
    });

    it('should delete a booking', async () => {
      const response = await request(app).delete(`/bookings/${testBookingId}`);

      expect(response.status).toBe(200);
      expect(response.body).toHaveProperty('message');

      // Verify booking is deleted
      const checkResponse = await request(app).get(`/bookings/${testBookingId}`);
      expect(checkResponse.status).toBe(404);
    });

    it('should return 404 for non-existent booking', async () => {
      const response = await request(app).delete('/bookings/999999');

      expect(response.status).toBe(404);
    });
  });

  describe('POST /bookings/:id/final-discount', () => {
    beforeEach(async () => {
      const result = await bookingService.createBooking({
        userId: 1,
        bookingDate: '2027-01-01',
        products: [
          {
            productId: testProductId,
            bookedFrom: '2027-07-01',
            bookedTo: '2027-07-05',
            rent: 50000,
            securityDeposit: 20000
          }
        ],
        transportCharge: 5000,
        createdBy: 'test-user'
      });
      testBookingId = result.booking_id;

      await bookingService.confirmBooking(testBookingId, 'test-user');
    });

    it('should apply final settlement discount', async () => {
      const response = await request(app)
        .post(`/bookings/${testBookingId}/final-discount`)
        .send({
          discount_amount: 5000,
          reason: 'Goodwill discount',
          applied_by: 'test-user'
        });

      expect(response.status).toBe(200);
      expect(response.body).toHaveProperty('message');
      expect(response.body.discount_details).toHaveProperty('booking_id', testBookingId);
      expect(response.body.discount_details).toHaveProperty('discount_amount', 5000);

      // Verify discount is reflected in booking
      const booking = await pool.query('SELECT final_discount FROM bookings WHERE id = $1', [testBookingId]);
      expect(booking.rows[0].final_discount).toBe(5000);
    });

    it('should return 400 if discount already applied', async () => {
      // Apply discount first time
      await request(app)
        .post(`/bookings/${testBookingId}/final-discount`)
        .send({
          discount_amount: 5000,
          applied_by: 'test-user'
        });

      // Try to apply again
      const response = await request(app)
        .post(`/bookings/${testBookingId}/final-discount`)
        .send({
          discount_amount: 3000,
          applied_by: 'test-user'
        });

      expect(response.status).toBe(400);
      expect(response.body.error).toContain('already has');
    });

    it('should return 400 if required fields are missing', async () => {
      const response = await request(app)
        .post(`/bookings/${testBookingId}/final-discount`)
        .send({
          // Missing discount_amount
          applied_by: 'test-user'
        });

      expect(response.status).toBe(400);
      expect(response.body).toHaveProperty('error');
    });

    it('should return 404 for non-existent booking', async () => {
      const response = await request(app)
        .post('/bookings/999999/final-discount')
        .send({
          discount_amount: 5000,
          applied_by: 'test-user'
        });

      expect(response.status).toBe(404);
    });
  });

  describe('POST /bookings/:id/finalize', () => {
    let finalizeTestBookingId;
    let finalizeTestProductId;

    beforeEach(async () => {
      // Use dates far in the future and non-overlapping with other test ranges
      const futureFrom = new Date(Date.now() + 60 * 24 * 60 * 60 * 1000).toISOString().split('T')[0];
      const futureTo   = new Date(Date.now() + 65 * 24 * 60 * 60 * 1000).toISOString().split('T')[0];

      const booking = await bookingService.createBooking({
        userId: 1,
        customerEmail: 'finalize@test.com',
        bookingDate: new Date().toISOString().split('T')[0],
        products: [{
          productId: testProductId,
          bookedFrom: futureFrom,
          bookedTo: futureTo,
          rent: 50000,
          securityDeposit: 20000
        }],
        transportCharge: 5000,
        createdBy: 'test-user'
      });
      finalizeTestBookingId = booking.booking_id;

      // Confirm booking
      await bookingService.confirmBooking(finalizeTestBookingId, 'test-user');

      // Get booking product ID
      const bpResult = await pool.query(
        'SELECT id FROM booking_products WHERE booking_id = $1',
        [finalizeTestBookingId]
      );
      finalizeTestProductId = bpResult.rows[0].id;

      // Complete all products
      await pool.query(
        'UPDATE booking_products SET status = $1 WHERE booking_id = $2',
        ['completed', finalizeTestBookingId]
      );
    });

    afterEach(async () => {
      if (finalizeTestBookingId) {
        await pool.query(`DELETE FROM booking_activity_log WHERE booking_id = $1`, [finalizeTestBookingId]);
        await pool.query(`DELETE FROM product_charges WHERE booking_product_id IN (SELECT id FROM booking_products WHERE booking_id = $1)`, [finalizeTestBookingId]);
        await pool.query(`DELETE FROM payment_transactions WHERE booking_id = $1`, [finalizeTestBookingId]);
        await pool.query(`DELETE FROM booking_products WHERE booking_id = $1`, [finalizeTestBookingId]);
        await pool.query(`DELETE FROM bookings WHERE id = $1`, [finalizeTestBookingId]);
        finalizeTestBookingId = null;
      }
    });

    // Test: Finalize with balance due (customer owes money)
    // Note: security is EXCLUDED from total_due for 'completed' products
    // (handled separately via processSecurityReturn). So:
    // total_due = rent(50000) + transport(5000) = 55000
    it('should finalize booking with balance due (collect scenario)', async () => {
      // Pay 25000 (= 50% minimum of rent 50000), leaving 30000 unpaid (out of 55000 total due)
      await chargeAccountingService.applyPayment(
        finalizeTestBookingId,
        25000,
        'Cash',
        'test-user',
        'Partial payment'
      );

      const response = await request(app)
        .post(`/bookings/${finalizeTestBookingId}/finalize`)
        .send({
          final_discount: 5000,
          finalized_by: 'test-user'
        });

      expect(response.status).toBe(200);
      expect(response.body.success).toBe(true);
      expect(response.body.settlement.action).toBe('collect');
      expect(response.body.settlement.final_discount).toBe(5000);
      // rawBalance = 55000 - 25000 = 30000; finalAmount = 30000 - 5000 = 25000
      expect(response.body.settlement.amount).toBe(25000);

      // Verify booking status updated to completed
      const bookingCheck = await pool.query(
        'SELECT status, final_discount FROM bookings WHERE id = $1',
        [finalizeTestBookingId]
      );
      expect(bookingCheck.rows[0].status).toBe('completed');
      expect(bookingCheck.rows[0].final_discount).toBe(5000);
    });

    // Test: Finalize with discount creating a refund (customer overpaid)
    it('should finalize booking with discount creating refund scenario', async () => {
      // Overpay: pay 60000 when only 55000 is due (rent+transport, security excluded)
      await chargeAccountingService.applyPayment(
        finalizeTestBookingId,
        60000,
        'Cash',
        'test-user',
        'Overpayment'
      );

      const response = await request(app)
        .post(`/bookings/${finalizeTestBookingId}/finalize`)
        .send({
          final_discount: 8000,
          finalized_by: 'test-user'
        });

      expect(response.status).toBe(200);
      expect(response.body.success).toBe(true);
      expect(response.body.settlement.action).toBe('refund');
      expect(response.body.settlement.final_discount).toBe(8000);
      // rawBalance = 55000 - 60000 = -5000; finalAmount = -5000 - 8000 = -13000 → refund 13000
      expect(response.body.settlement.amount).toBe(13000);
    });

    // Test: Finalize with perfect balance (none scenario)
    it('should finalize booking with perfect balance', async () => {
      // Pay exactly total_due = rent(50000) + transport(5000) = 55000 (security excluded for completed)
      await chargeAccountingService.applyPayment(
        finalizeTestBookingId,
        55000,
        'Cash',
        'test-user',
        'Exact payment'
      );

      const response = await request(app)
        .post(`/bookings/${finalizeTestBookingId}/finalize`)
        .send({
          final_discount: 0,
          finalized_by: 'test-user'
        });

      expect(response.status).toBe(200);
      expect(response.body.success).toBe(true);
      // rawBalance = 55000 - 55000 = 0; finalAmount = 0 - 0 = 0 → none
      expect(response.body.settlement.action).toBe('none');
      expect(response.body.settlement.amount).toBe(0);
    });

    // Test: Finalize with discount turning zero balance into refund
    it('should finalize with discount converting balance due to refund', async () => {
      // Pay exact amount (55000 = rent + transport, security excluded)
      await chargeAccountingService.applyPayment(
        finalizeTestBookingId,
        55000,
        'Cash',
        'test-user',
        'Exact payment'
      );

      // Apply discount on top of zero balance → refund
      const response = await request(app)
        .post(`/bookings/${finalizeTestBookingId}/finalize`)
        .send({
          final_discount: 5000,
          finalized_by: 'test-user'
        });

      expect(response.status).toBe(200);
      // rawBalance = 55000 - 55000 = 0; finalAmount = 0 - 5000 = -5000 → refund 5000
      expect(response.body.settlement.action).toBe('refund');
      expect(response.body.settlement.amount).toBe(5000);
    });

    // Test: Cannot finalize if products still active
    it('should return 400 if products not all completed/cancelled', async () => {
      // Set product back to in_progress
      await pool.query(
        'UPDATE booking_products SET status = $1 WHERE booking_id = $2',
        ['in_progress', finalizeTestBookingId]
      );

      const response = await request(app)
        .post(`/bookings/${finalizeTestBookingId}/finalize`)
        .send({
          final_discount: 0,
          finalized_by: 'test-user'
        });

      expect(response.status).toBe(400);
      expect(response.body.error).toContain('still active');
    });

    // Test: Returns 400 if negative discount
    it('should return 400 if final_discount is negative', async () => {
      const response = await request(app)
        .post(`/bookings/${finalizeTestBookingId}/finalize`)
        .send({
          final_discount: -1000,
          finalized_by: 'test-user'
        });

      expect(response.status).toBe(400);
      expect(response.body.error).toContain('must be >= 0');
    });

    // Test: Returns 404 if booking not found
    it('should return 404 if booking does not exist', async () => {
      const response = await request(app)
        .post('/bookings/999999/finalize')
        .send({
          final_discount: 0,
          finalized_by: 'test-user'
        });

      expect(response.status).toBe(404);
    });
  });

  // Test suite: GET /bookings/:id/activity-log
  describe('GET /bookings/:id/activity-log', () => {
    let activityLogTestBookingId;
    let activityLogProductId;

    beforeEach(async () => {
      // Create a booking using the service (which properly initializes charges)
      const booking = await bookingService.createBooking({
        userId: 1,
        customerEmail: 'activitylog@test.com',
        bookingDate: new Date().toISOString().split('T')[0],
        products: [{
          productId: testProductId,
          bookedFrom: '2027-09-01',
          bookedTo: '2027-09-05',
          rent: 10000,
          securityDeposit: 5000
        }],
        transportCharge: 0,
        createdBy: 'test-user'
      });
      activityLogTestBookingId = booking.booking_id;

      // Get booking_product_id
      const bpResult = await pool.query(
        'SELECT id FROM booking_products WHERE booking_id = $1',
        [activityLogTestBookingId]
      );
      activityLogProductId = bpResult.rows[0].id;

      // Confirm the booking
      await bookingService.confirmBooking(activityLogTestBookingId, 'test-user');

      // Create some activity log entries
      await pool.query(
        `INSERT INTO booking_activity_log (booking_id, event_type, details, performed_by)
         VALUES 
         ($1, 'payment_applied', $2, 'test-user'),
         ($1, 'product_picked_up', $3, 'test-user')`,
        [
          activityLogTestBookingId,
          JSON.stringify({ amount: 5000, method: 'Cash' }),
          JSON.stringify({ booking_product_id: activityLogProductId })
        ]
      );
    });

    afterEach(async () => {
      if (activityLogTestBookingId) {
        await pool.query(`DELETE FROM booking_activity_log WHERE booking_id = $1`, [activityLogTestBookingId]);
        await pool.query(`DELETE FROM product_charges WHERE booking_product_id IN (SELECT id FROM booking_products WHERE booking_id = $1)`, [activityLogTestBookingId]);
        await pool.query(`DELETE FROM payment_transactions WHERE booking_id = $1`, [activityLogTestBookingId]);
        await pool.query(`DELETE FROM booking_products WHERE booking_id = $1`, [activityLogTestBookingId]);
        await pool.query(`DELETE FROM bookings WHERE id = $1`, [activityLogTestBookingId]);
        activityLogTestBookingId = null;
      }
    });

    // Test: Retrieve activity log successfully
    it('should return activity log for a booking', async () => {
      const response = await request(app)
        .get(`/bookings/${activityLogTestBookingId}/activity-log`);

      expect(response.status).toBe(200);
      expect(response.body.success).toBe(true);
      expect(response.body.booking_id).toBe(activityLogTestBookingId);
      expect(response.body.activities).toBeInstanceOf(Array);
      expect(response.body.activities.length).toBeGreaterThanOrEqual(2); // At least 2 entries created in beforeEach
      expect(response.body.count).toBeGreaterThanOrEqual(2);

      // Check first activity entry structure
      const firstActivity = response.body.activities[0];
      expect(firstActivity).toHaveProperty('id');
      expect(firstActivity).toHaveProperty('booking_id');
      expect(firstActivity).toHaveProperty('event_type');
      expect(firstActivity).toHaveProperty('details');
      expect(firstActivity).toHaveProperty('performed_by');
      expect(firstActivity).toHaveProperty('created_at');

      // Verify at least one of our manual entries exists
      const eventTypes = response.body.activities.map(a => a.event_type);
      expect(eventTypes).toContain('payment_applied');
      expect(eventTypes).toContain('product_picked_up');
    });

    // Test: Returns 404 for non-existent booking
    it('should return 404 for non-existent booking', async () => {
      const response = await request(app)
        .get('/bookings/999999/activity-log');

      expect(response.status).toBe(404);
      expect(response.body.error).toBe('Booking not found');
    });

    // Test: Returns empty array for booking with no activities
    it('should return empty array for booking with no activity log', async () => {
      // Create a booking without any activity log entries
      const emptyBookingResult = await pool.query(
        `INSERT INTO bookings (user_id, booking_date, status, created_by)
         VALUES (1, CURRENT_DATE, 'pending', 'test-user')
         RETURNING id`
      );
      const emptyBookingId = emptyBookingResult.rows[0].id;

      const response = await request(app)
        .get(`/bookings/${emptyBookingId}/activity-log`);

      expect(response.status).toBe(200);
      expect(response.body.success).toBe(true);
      expect(response.body.activities).toBeInstanceOf(Array);
      expect(response.body.activities.length).toBe(0);
      expect(response.body.count).toBe(0);
      // Cleanup handled by afterEach (TEST-ROUTE phone)
    });
  });

  describe('GET /bookings/delayed', () => {
    let delayedBookingId;

    afterEach(async () => {
      if (delayedBookingId) {
        await pool.query('DELETE FROM booking_activity_log WHERE booking_id = $1', [delayedBookingId]);
        await pool.query('DELETE FROM product_charges WHERE booking_product_id IN (SELECT id FROM booking_products WHERE booking_id = $1)', [delayedBookingId]);
        await pool.query('DELETE FROM payment_transactions WHERE booking_id = $1', [delayedBookingId]);
        await pool.query('DELETE FROM booking_products WHERE booking_id = $1', [delayedBookingId]);
        await pool.query('DELETE FROM bookings WHERE id = $1', [delayedBookingId]);
        delayedBookingId = null;
      }
    });

    it('should return 200 with an array', async () => {
      const response = await request(app).get('/bookings/delayed');

      expect(response.status).toBe(200);
      expect(Array.isArray(response.body)).toBe(true);
    });

    it('should include a delayed booking (picked up, not returned, past due)', async () => {
      // Create and confirm a booking with a past return date
      const createRes = await request(app)
        .post('/bookings')
        .send({
          user_id: 1,
          booking_date: '2024-01-01',
          products: [{
            id: testProductId,
            booked_from: '2024-01-10',
            booked_to: '2024-01-15',
          }],
          created_by: 'test-user',
        });
      delayedBookingId = createRes.body.id;

      // Confirm and mark as picked up
      await request(app).put(`/bookings/${delayedBookingId}/confirm`).send({ confirmed_by: 'test' });
      await pool.query(
        'UPDATE booking_products SET picked_up_at = $1 WHERE booking_id = $2',
        [new Date('2024-01-10'), delayedBookingId]
      );

      const response = await request(app).get('/bookings/delayed');

      expect(response.status).toBe(200);
      const match = response.body.find(r => r.booking_id === delayedBookingId);
      expect(match).toBeDefined();
      expect(match.delayed_products).toHaveLength(1);
      expect(match.delayed_products[0].code).toBe('TEST-BOOK-001');
      expect(match.delayed_products[0].days_delayed).toBeGreaterThan(0);
    });

    it('should NOT include a booking where product was never picked up', async () => {
      // Create and confirm a booking but do NOT mark as picked up
      const createRes = await request(app)
        .post('/bookings')
        .send({
          user_id: 1,
          booking_date: '2024-01-01',
          products: [{
            id: testProductId,
            booked_from: '2024-01-10',
            booked_to: '2024-01-15',
          }],
          created_by: 'test-user',
        });
      delayedBookingId = createRes.body.id;

      await request(app).put(`/bookings/${delayedBookingId}/confirm`).send({ confirmed_by: 'test' });

      const response = await request(app).get('/bookings/delayed');

      expect(response.status).toBe(200);
      const match = response.body.find(r => r.booking_id === delayedBookingId);
      expect(match).toBeUndefined();
    });
  });

  describe('GET /bookings/by-date-range/preview', () => {
    let dateRangeUserId;

    beforeAll(async () => {
      const userRes = await pool.query(
        `INSERT INTO users (name, phone, phone_country, role)
         VALUES ('ROUTE DATE RANGE TEST USER', '4444440001', 'IN', 'customer') RETURNING id`
      );
      dateRangeUserId = userRes.rows[0].id;
    });

    afterAll(async () => {
      await pool.query('DELETE FROM bookings WHERE user_id = $1', [dateRangeUserId]);
      await pool.query('DELETE FROM users WHERE id = $1', [dateRangeUserId]);
    });

    afterEach(async () => {
      await pool.query('DELETE FROM bookings WHERE user_id = $1', [dateRangeUserId]);
    });

    it('should return 400 if dates are missing', async () => {
      const response = await request(app).get('/bookings/by-date-range/preview');
      expect(response.status).toBe(400);
      expect(response.body.error).toContain('required');
    });

    it('should return matching bookings with terminal statuses', async () => {
      const createRes = await request(app).post('/bookings').send({
        user_id: dateRangeUserId,
        booking_date: '2025-09-15',
        products: [{ id: testProductId, booked_from: '2025-09-20', booked_to: '2025-09-25' }],
        created_by: 'test-user'
      });
      const bookingId = createRes.body.id;
      await pool.query(`UPDATE bookings SET status = 'completed' WHERE id = $1`, [bookingId]);

      const response = await request(app)
        .get('/bookings/by-date-range/preview')
        .query({ start_date: '2025-09-01', end_date: '2025-09-30' });

      expect(response.status).toBe(200);
      expect(response.body.count).toBeGreaterThanOrEqual(1);
      const found = response.body.bookings.find(b => b.id === bookingId);
      expect(found).toBeDefined();
    });

    it('should exclude non-terminal status bookings', async () => {
      const createRes = await request(app).post('/bookings').send({
        user_id: dateRangeUserId,
        booking_date: '2025-10-15',
        products: [{ id: testProductId, booked_from: '2025-10-20', booked_to: '2025-10-25' }],
        created_by: 'test-user'
      });
      const bookingId = createRes.body.id;
      // Leave as pending

      const response = await request(app)
        .get('/bookings/by-date-range/preview')
        .query({ start_date: '2025-10-01', end_date: '2025-10-31' });

      expect(response.status).toBe(200);
      const found = response.body.bookings.find(b => b.id === bookingId);
      expect(found).toBeUndefined();
    });
  });

  describe('DELETE /bookings/by-date-range', () => {
    let dateRangeDeleteUserId;

    beforeAll(async () => {
      const userRes = await pool.query(
        `INSERT INTO users (name, phone, phone_country, role)
         VALUES ('ROUTE DATE RANGE DELETE TEST', '4444440002', 'IN', 'customer') RETURNING id`
      );
      dateRangeDeleteUserId = userRes.rows[0].id;
    });

    afterAll(async () => {
      await pool.query('DELETE FROM bookings WHERE user_id = $1', [dateRangeDeleteUserId]);
      await pool.query('DELETE FROM users WHERE id = $1', [dateRangeDeleteUserId]);
    });

    afterEach(async () => {
      await pool.query('DELETE FROM bookings WHERE user_id = $1', [dateRangeDeleteUserId]);
    });

    it('should return 400 if dates are missing', async () => {
      const response = await request(app).delete('/bookings/by-date-range');
      expect(response.status).toBe(400);
      expect(response.body.error).toContain('required');
    });

    it('should delete completed bookings in date range', async () => {
      const createRes = await request(app).post('/bookings').send({
        user_id: dateRangeDeleteUserId,
        booking_date: '2025-11-15',
        products: [{ id: testProductId, booked_from: '2025-11-20', booked_to: '2025-11-25' }],
        created_by: 'test-user'
      });
      const bookingId = createRes.body.id;
      await pool.query(`UPDATE bookings SET status = 'completed' WHERE id = $1`, [bookingId]);

      const response = await request(app)
        .delete('/bookings/by-date-range')
        .query({ start_date: '2025-11-01', end_date: '2025-11-30' });

      expect(response.status).toBe(200);
      expect(response.body.deleted_count).toBeGreaterThanOrEqual(1);

      // Verify deletion
      const check = await pool.query('SELECT id FROM bookings WHERE id = $1', [bookingId]);
      expect(check.rows.length).toBe(0);
    });

    it('should not delete active bookings', async () => {
      const createRes = await request(app).post('/bookings').send({
        user_id: dateRangeDeleteUserId,
        booking_date: '2025-12-15',
        products: [{ id: testProductId, booked_from: '2025-12-20', booked_to: '2025-12-25' }],
        created_by: 'test-user'
      });
      const bookingId = createRes.body.id;
      // Leave as pending

      const response = await request(app)
        .delete('/bookings/by-date-range')
        .query({ start_date: '2025-12-01', end_date: '2025-12-31' });

      expect(response.status).toBe(200);
      // Booking should still exist
      const check = await pool.query('SELECT id FROM bookings WHERE id = $1', [bookingId]);
      expect(check.rows.length).toBe(1);
    });
  });

  describe('DELETE /bookings/by-user/:userId', () => {
    let deleteTestUserId;

    beforeAll(async () => {
      // Create a separate test user for these tests
      const userResult = await pool.query(
        `INSERT INTO users (name, phone, phone_country, role)
         VALUES ('Route Delete Test User', '2222222222', 'IN', 'customer')
         RETURNING id`
      );
      deleteTestUserId = userResult.rows[0].id;
    });

    afterAll(async () => {
      await pool.query('DELETE FROM bookings WHERE user_id = $1', [deleteTestUserId]);
      await pool.query('DELETE FROM users WHERE id = $1', [deleteTestUserId]);
    });

    afterEach(async () => {
      await pool.query('DELETE FROM bookings WHERE user_id = $1', [deleteTestUserId]);
    });

    it('should delete all bookings for a user and return count', async () => {
      // Create two bookings for the test user
      await request(app)
        .post('/bookings')
        .send({
          user_id: deleteTestUserId,
          booking_date: '2027-08-01',
          products: [{
            id: testProductId,
            booked_from: '2027-08-10',
            booked_to: '2027-08-15'
          }],
          created_by: 'test-user'
        });

      await request(app)
        .post('/bookings')
        .send({
          user_id: deleteTestUserId,
          booking_date: '2027-09-01',
          products: [{
            id: testProductId,
            booked_from: '2027-09-10',
            booked_to: '2027-09-15'
          }],
          created_by: 'test-user'
        });

      // Verify 2 bookings exist
      const before = await pool.query('SELECT id FROM bookings WHERE user_id = $1', [deleteTestUserId]);
      expect(before.rows.length).toBe(2);

      // Delete all bookings for the user
      const response = await request(app)
        .delete(`/bookings/by-user/${deleteTestUserId}`);

      expect(response.status).toBe(200);
      expect(response.body.deleted_count).toBe(2);
      expect(response.body.message).toContain('Deleted 2 booking(s)');

      // Verify no bookings remain
      const after = await pool.query('SELECT id FROM bookings WHERE user_id = $1', [deleteTestUserId]);
      expect(after.rows.length).toBe(0);
    });

    it('should return 200 with 0 count when user has no bookings', async () => {
      const response = await request(app)
        .delete(`/bookings/by-user/${deleteTestUserId}`);

      expect(response.status).toBe(200);
      expect(response.body.deleted_count).toBe(0);
    });

    it('should return 404 for non-existent user', async () => {
      const response = await request(app)
        .delete('/bookings/by-user/999999');

      expect(response.status).toBe(404);
      expect(response.body.error).toBe('User not found');
    });

    it('should cascade delete booking_products and child records', async () => {
      // Create a booking
      const createRes = await request(app)
        .post('/bookings')
        .send({
          user_id: deleteTestUserId,
          booking_date: '2027-10-01',
          products: [{
            id: testProductId,
            booked_from: '2027-10-10',
            booked_to: '2027-10-15'
          }],
          created_by: 'test-user'
        });

      const bookingId = createRes.body.id;

      // Verify booking_products exist
      const beforeBP = await pool.query(
        'SELECT id FROM booking_products WHERE booking_id = $1', [bookingId]
      );
      expect(beforeBP.rows.length).toBeGreaterThan(0);

      // Delete all bookings for user
      await request(app).delete(`/bookings/by-user/${deleteTestUserId}`);

      // Verify cascade: no booking_products remain
      const afterBP = await pool.query(
        'SELECT id FROM booking_products WHERE booking_id = $1', [bookingId]
      );
      expect(afterBP.rows.length).toBe(0);

      // Verify cascade: no product_charges remain
      const afterCharges = await pool.query(
        `SELECT id FROM product_charges WHERE booking_product_id IN
         (SELECT id FROM booking_products WHERE booking_id = $1)`, [bookingId]
      );
      expect(afterCharges.rows.length).toBe(0);
    });
  });
});
