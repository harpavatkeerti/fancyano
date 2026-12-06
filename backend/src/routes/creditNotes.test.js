/**
 * creditNotes.test.js
 *
 * Route integration tests for /credit-notes.
 */

const request = require('supertest');
const express = require('express');
const pool = require('../database/connection');
const creditNotesService = require('../services/creditNotesService');

const app = express();
app.use(express.json());
app.use('/credit-notes', require('./creditNotes'));

describe('Credit Notes Routes', () => {
  const TEST_CUSTOMER = 'CN Route Customer';
  const TEST_PHONE = '9000000088';
  const VALID_UNTIL = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString().split('T')[0];

  let userId;
  let bookingId;

  beforeAll(async () => {
    await pool.query('DELETE FROM credit_notes WHERE customer_name = $1', [TEST_CUSTOMER]);
    await pool.query(`DELETE FROM bookings WHERE user_id IN (SELECT id FROM users WHERE phone = $1)`, [TEST_PHONE]);
    await pool.query('DELETE FROM users WHERE phone = $1', [TEST_PHONE]);

    const u = await pool.query(
      `INSERT INTO users (name, phone, phone_country, username, password, role)
       VALUES ($1, $2, 'IN', 'cn_route_user', 'hash', 'customer') RETURNING id`,
      [TEST_CUSTOMER, TEST_PHONE]
    );
    userId = u.rows[0].id;

    const b = await pool.query(
      `INSERT INTO bookings (user_id, booking_date, status)
       VALUES ($1, CURRENT_DATE, 'confirmed') RETURNING id`,
      [userId]
    );
    bookingId = b.rows[0].id;
  });

  afterEach(async () => {
    jest.restoreAllMocks();
    await pool.query('DELETE FROM credit_notes WHERE customer_name = $1', [TEST_CUSTOMER]);
  });

  afterAll(async () => {
    await pool.query('DELETE FROM credit_notes WHERE customer_name = $1', [TEST_CUSTOMER]);
    await pool.query('DELETE FROM bookings WHERE id = $1', [bookingId]);
    await pool.query('DELETE FROM users WHERE id = $1', [userId]);
  });

  it('POST /credit-notes creates a credit note and rejects duplicate for same booking with existing_credit_note_id', async () => {
    const createRes = await request(app)
      .post('/credit-notes')
      .send({
        booking_id: bookingId,
        customer_name: TEST_CUSTOMER,
        customer_phone: TEST_PHONE,
        amount: 600,
        valid_until: VALID_UNTIL,
        issued_by: 'Admin',
      });

    expect(createRes.status).toBe(201);
    expect(createRes.body).toHaveProperty('id');

    const dupRes = await request(app)
      .post('/credit-notes')
      .send({
        booking_id: bookingId,
        customer_name: TEST_CUSTOMER,
        amount: 100,
        valid_until: VALID_UNTIL,
      });

    expect(dupRes.status).toBe(400);
    expect(dupRes.body.existing_credit_note_id).toBe(createRes.body.id);
    expect(dupRes.body.message).toBeDefined();
  });

  it('GET /credit-notes, /customer, /booking/:bookingId, and /:id return notes and errors properly', async () => {
    const created = await creditNotesService.createCreditNote({
      booking_id: bookingId,
      customer_name: TEST_CUSTOMER,
      customer_phone: TEST_PHONE,
      amount: 400,
      valid_until: VALID_UNTIL,
    });

    const listRes = await request(app).get('/credit-notes');
    expect(listRes.status).toBe(200);
    expect(listRes.body.some((n) => n.id === created.id)).toBe(true);

    const custMissingRes = await request(app).get('/credit-notes/customer');
    expect(custMissingRes.status).toBe(400);

    const custRes = await request(app)
      .get('/credit-notes/customer')
      .query({ customer_name: TEST_CUSTOMER, customer_phone: TEST_PHONE });
    expect(custRes.status).toBe(200);
    expect(custRes.body.some((n) => n.id === created.id)).toBe(true);

    const bookingRes = await request(app).get(`/credit-notes/booking/${bookingId}`);
    expect(bookingRes.status).toBe(200);
    expect(bookingRes.body).toHaveLength(1);

    const byIdRes = await request(app).get(`/credit-notes/${created.id}`);
    expect(byIdRes.status).toBe(200);
    expect(byIdRes.body.id).toBe(created.id);

    const missingIdRes = await request(app).get('/credit-notes/9999999');
    expect(missingIdRes.status).toBe(404);
  });

  it('PUT /credit-notes/:id/use deducts balance and returns available on over-use', async () => {
    const created = await creditNotesService.createCreditNote({
      booking_id: bookingId,
      customer_name: TEST_CUSTOMER,
      amount: 500,
      valid_until: VALID_UNTIL,
    });

    const overRes = await request(app)
      .put(`/credit-notes/${created.id}/use`)
      .send({ amount_used: 700 });
    expect(overRes.status).toBe(400);
    expect(overRes.body.available).toBe(500);

    const useRes = await request(app)
      .put(`/credit-notes/${created.id}/use`)
      .send({ amount_used: 200 });
    expect(useRes.status).toBe(200);
    expect(useRes.body.status).toBe('partially_used');
  });

  it('DELETE /credit-notes/:id deletes note and returns 404 when missing', async () => {
    const created = await creditNotesService.createCreditNote({
      booking_id: bookingId,
      customer_name: TEST_CUSTOMER,
      amount: 300,
      valid_until: VALID_UNTIL,
    });

    const delRes = await request(app).delete(`/credit-notes/${created.id}`);
    expect(delRes.status).toBe(200);
    expect(delRes.body.message).toBe('Credit note deleted');
    expect(delRes.body.credit_note.id).toBe(created.id);

    const missingDel = await request(app).delete(`/credit-notes/${created.id}`);
    expect(missingDel.status).toBe(404);
  });

  it('handles unexpected 500 errors across all credit note routes', async () => {
    jest.spyOn(creditNotesService, 'listCreditNotes').mockRejectedValueOnce(new Error('boom'));
    expect((await request(app).get('/credit-notes')).status).toBe(500);

    jest.spyOn(creditNotesService, 'getCreditNotesByCustomer').mockRejectedValueOnce(new Error('boom'));
    expect((await request(app).get('/credit-notes/customer')).status).toBe(500);

    jest.spyOn(creditNotesService, 'getCreditNotesByBookingId').mockRejectedValueOnce(new Error('boom'));
    expect((await request(app).get('/credit-notes/booking/1')).status).toBe(500);

    jest.spyOn(creditNotesService, 'getCreditNoteById').mockRejectedValueOnce(new Error('boom'));
    expect((await request(app).get('/credit-notes/1')).status).toBe(500);

    jest.spyOn(creditNotesService, 'createCreditNote').mockRejectedValueOnce(new Error('boom'));
    expect((await request(app).post('/credit-notes').send({})).status).toBe(500);

    jest.spyOn(creditNotesService, 'useCreditNote').mockRejectedValueOnce(new Error('boom'));
    expect((await request(app).put('/credit-notes/1/use').send({ amount_used: 10 })).status).toBe(500);

    jest.spyOn(creditNotesService, 'deleteCreditNote').mockRejectedValueOnce(new Error('boom'));
    expect((await request(app).delete('/credit-notes/1')).status).toBe(500);
  });
});

