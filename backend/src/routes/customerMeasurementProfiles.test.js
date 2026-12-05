const request = require('supertest');
const express = require('express');
const pool = require('../database/connection');

const app = express();
app.use(express.json());
app.use((req, res, next) => {
  req.user = { role: 'admin', id: 'test-admin', name: 'jest_cmp_route_admin' };
  next();
});
app.use('/customer-measurement-profiles', require('./customerMeasurementProfiles'));

describe('Customer Measurement Profiles Routes', () => {
  const prefix = 'jest_cmpr_';
  let testUserId;
  let createdProfileIds = [];

  beforeAll(async () => {
    // Create a test user
    const userResult = await pool.query(
      "INSERT INTO users (name, phone, role) VALUES ($1, $2, 'customer') RETURNING id",
      [`${prefix}Test User`, `${prefix}9999999999`]
    );
    testUserId = userResult.rows[0].id;

    // Insert some profiles for this user
    for (let i = 0; i < 3; i++) {
      const result = await pool.query(
        `INSERT INTO customer_measurement_profiles
         (user_id, product_type_name, measurements, source_product_code)
         VALUES ($1, $2, $3, $4)
         RETURNING id`,
        [
          testUserId,
          `${prefix}Lehenga`,
          JSON.stringify({ waist: `${30 + i}`, bust: `${32 + i}` }),
          `LH-00000${i}`,
        ]
      );
      createdProfileIds.push(result.rows[0].id);
    }

    // Insert a profile for a different type
    const result = await pool.query(
      `INSERT INTO customer_measurement_profiles
       (user_id, product_type_name, measurements, source_product_code)
       VALUES ($1, $2, $3, $4)
       RETURNING id`,
      [
        testUserId,
        `${prefix}Sherwani`,
        JSON.stringify({ waistSize: '36', sideTight: '14' }),
        'SW-000001',
      ]
    );
    createdProfileIds.push(result.rows[0].id);
  });

  afterAll(async () => {
    // Clean up profiles
    for (const id of createdProfileIds) {
      await pool.query('DELETE FROM customer_measurement_profiles WHERE id = $1', [id]);
    }
    // Clean up user
    if (testUserId) {
      await pool.query('DELETE FROM customer_measurement_profiles WHERE user_id = $1', [testUserId]);
      await pool.query('DELETE FROM users WHERE id = $1', [testUserId]);
    }
  });

  describe('GET /customer-measurement-profiles/:userId', () => {
    test('should return profiles grouped by product type', async () => {
      const response = await request(app)
        .get(`/customer-measurement-profiles/${testUserId}`);

      expect(response.status).toBe(200);
      expect(response.body).toHaveProperty('profiles');
      expect(typeof response.body.profiles).toBe('object');

      // Should have our test types
      expect(response.body.profiles[`${prefix}Lehenga`]).toBeDefined();
      expect(response.body.profiles[`${prefix}Sherwani`]).toBeDefined();
    });

    test('should return correct number of profiles per type', async () => {
      const response = await request(app)
        .get(`/customer-measurement-profiles/${testUserId}`);

      expect(response.status).toBe(200);
      expect(response.body.profiles[`${prefix}Lehenga`].length).toBe(3);
      expect(response.body.profiles[`${prefix}Sherwani`].length).toBe(1);
    });

    test('should include measurement data in profiles', async () => {
      const response = await request(app)
        .get(`/customer-measurement-profiles/${testUserId}`);

      const lehengaProfiles = response.body.profiles[`${prefix}Lehenga`];
      expect(lehengaProfiles[0]).toHaveProperty('measurements');
      expect(lehengaProfiles[0]).toHaveProperty('sourceProductCode');
      expect(lehengaProfiles[0]).toHaveProperty('createdAt');
    });

    test('should return empty profiles for user with no data', async () => {
      // Create a user with no profiles
      const userResult = await pool.query(
        "INSERT INTO users (name, phone, role) VALUES ($1, $2, 'customer') RETURNING id",
        [`${prefix}NoProfiles`, `${prefix}0000000000`]
      );
      const emptyUserId = userResult.rows[0].id;

      const response = await request(app)
        .get(`/customer-measurement-profiles/${emptyUserId}`);

      expect(response.status).toBe(200);
      expect(response.body.profiles).toEqual({});

      // Cleanup
      await pool.query('DELETE FROM users WHERE id = $1', [emptyUserId]);
    });

    test('should return 400 for invalid userId', async () => {
      const response = await request(app)
        .get('/customer-measurement-profiles/abc');

      expect(response.status).toBe(400);
      expect(response.body).toHaveProperty('error');
    });
  });
});
