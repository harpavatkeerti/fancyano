/**
 * autoCancelService.test.js
 *
 * Tests for checkAndCancelExpiredBookings.
 */

const pool = require('../database/connection');
const { checkAndCancelExpiredBookings } = require('./autoCancelService');

describe('autoCancelService', () => {
  const TEST_PHONE = '9000000077';
  let userId;
  const createdBookingIds = [];

  beforeAll(async () => {
    await pool.query(`DELETE FROM bookings WHERE user_id IN (SELECT id FROM users WHERE phone = $1)`, [TEST_PHONE]);
    await pool.query('DELETE FROM users WHERE phone = $1', [TEST_PHONE]);

    const u = await pool.query(
      `INSERT INTO users (name, phone, phone_country, username, password, role)
       VALUES ('AutoCancel Customer', $1, 'IN', 'autocancel_user', 'hash', 'customer') RETURNING id`,
      [TEST_PHONE]
    );
    userId = u.rows[0].id;
  });

  afterEach(async () => {
    jest.restoreAllMocks();
    if (createdBookingIds.length > 0) {
      await pool.query('DELETE FROM bookings WHERE id = ANY($1)', [createdBookingIds]);
      createdBookingIds.length = 0;
    }
  });

  afterAll(async () => {
    await pool.query(`DELETE FROM bookings WHERE user_id = $1`, [userId]);
    await pool.query('DELETE FROM users WHERE id = $1', [userId]);
  });

  it('cancels expired pending bookings and keeps fresh pending and confirmed bookings', async () => {
    const expired = await pool.query(
      `INSERT INTO bookings (user_id, booking_date, status, created_at)
       VALUES ($1, CURRENT_DATE, 'pending', NOW() - INTERVAL '30 minutes') RETURNING id`,
      [userId]
    );
    const freshPending = await pool.query(
      `INSERT INTO bookings (user_id, booking_date, status, created_at)
       VALUES ($1, CURRENT_DATE, 'pending', NOW()) RETURNING id`,
      [userId]
    );
    const oldConfirmed = await pool.query(
      `INSERT INTO bookings (user_id, booking_date, status, created_at)
       VALUES ($1, CURRENT_DATE, 'confirmed', NOW() - INTERVAL '30 minutes') RETURNING id`,
      [userId]
    );
    createdBookingIds.push(expired.rows[0].id, freshPending.rows[0].id, oldConfirmed.rows[0].id);

    const res = await checkAndCancelExpiredBookings();
    const cancelledIds = res.cancelled.map((b) => b.id);

    expect(cancelledIds).toContain(expired.rows[0].id);
    expect(cancelledIds).not.toContain(freshPending.rows[0].id);
    expect(cancelledIds).not.toContain(oldConfirmed.rows[0].id);

    const remaining = await pool.query('SELECT id FROM bookings WHERE id = ANY($1)', [
      [expired.rows[0].id, freshPending.rows[0].id, oldConfirmed.rows[0].id],
    ]);
    const remainingIds = remaining.rows.map((r) => r.id);
    expect(remainingIds).not.toContain(expired.rows[0].id);
    expect(remainingIds).toContain(freshPending.rows[0].id);
    expect(remainingIds).toContain(oldConfirmed.rows[0].id);
  });

  it('returns empty cancelled array when PENDING_BOOKING_TIMEOUT_MINUTES < 0', async () => {
    jest.resetModules();
    jest.doMock('../constants/timerConstants', () => ({
      CART_TIMEOUT_MINUTES: 5,
      PENDING_BOOKING_TIMEOUT_MINUTES: -1,
    }));
    const { checkAndCancelExpiredBookings: checkDisabled } = require('./autoCancelService');
    const result = await checkDisabled();
    expect(result).toEqual({ cancelled: [] });
    jest.dontMock('../constants/timerConstants');
    jest.resetModules();
  });

  it('rolls back transaction and rethrows when query fails', async () => {
    const mockClient = {
      query: jest.fn()
        .mockResolvedValueOnce({}) // BEGIN
        .mockRejectedValueOnce(new Error('Query failure')) // SELECT
        .mockResolvedValueOnce({}), // ROLLBACK
      release: jest.fn(),
    };
    jest.spyOn(pool, 'connect').mockResolvedValueOnce(mockClient);

    await expect(checkAndCancelExpiredBookings()).rejects.toThrow('Query failure');
    expect(mockClient.query).toHaveBeenCalledWith('ROLLBACK');
    expect(mockClient.release).toHaveBeenCalled();
  });
});

