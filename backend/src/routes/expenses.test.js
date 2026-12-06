const request = require('supertest');
const express = require('express');
const pool = require('../database/connection');

const app = express();
app.use(express.json());
app.use((req, res, next) => {
  req.user = { role: 'admin', id: 'test-admin', name: 'jest_exp_route_admin' };
  next();
});
app.use('/expenses', require('./expenses'));

// Salesman app
const salesmanApp = express();
salesmanApp.use(express.json());
salesmanApp.use((req, res, next) => {
  req.user = { role: 'salesman', id: 'test-salesman', name: 'jest_exp_route_salesman' };
  next();
});
salesmanApp.use('/expenses', require('./expenses'));

describe('Expenses Routes', () => {
  const prefix = 'jest_exp_route';

  afterAll(async () => {
    await pool.query("DELETE FROM expenses WHERE recorded_by LIKE $1", [`${prefix}%`]);
  });

  beforeEach(async () => {
    await pool.query("DELETE FROM expenses WHERE recorded_by LIKE $1", [`${prefix}%`]);
  });

  describe('POST /expenses', () => {
    test('should create an expense as admin (auto-approved)', async () => {
      const response = await request(app)
        .post('/expenses')
        .send({ category: 'Electricity', amount: 3000, description: 'Monthly bill' });

      expect(response.status).toBe(201);
      expect(response.body.category).toBe('Electricity');
      expect(response.body.amount).toBe(3000);
      expect(response.body.approval_status).toBe('approved');
      expect(response.body.recorded_by).toBe(`${prefix}_admin`);
    });

    test('should create an expense as salesman (pending)', async () => {
      const response = await request(salesmanApp)
        .post('/expenses')
        .send({ category: 'Transport', amount: 500 });

      expect(response.status).toBe(201);
      expect(response.body.approval_status).toBe('pending');
      expect(response.body.recorded_by).toBe(`${prefix}_salesman`);
    });

    test('should return 400 for missing category', async () => {
      const response = await request(app)
        .post('/expenses')
        .send({ amount: 100 });

      expect(response.status).toBe(400);
    });

    test('should return 400 for zero amount', async () => {
      const response = await request(app)
        .post('/expenses')
        .send({ category: 'Test', amount: 0 });

      expect(response.status).toBe(400);
    });
  });

  describe('POST /expenses — payment_source', () => {
    test('should accept payment_source in create', async () => {
      const response = await request(app)
        .post('/expenses')
        .send({ category: 'Internet', amount: 1200, payment_source: 'Online' });

      expect(response.status).toBe(201);
      expect(response.body.payment_source).toBe('Online');
    });

    test('should default to Shop Cash when payment_source omitted', async () => {
      const response = await request(app)
        .post('/expenses')
        .send({ category: 'Rent', amount: 5000 });

      expect(response.status).toBe(201);
      expect(response.body.payment_source).toBe('Shop Cash');
    });

    test('should fall back to Shop Cash for invalid payment_source', async () => {
      const response = await request(app)
        .post('/expenses')
        .send({ category: 'Misc', amount: 100, payment_source: 'Bitcoin' });

      expect(response.status).toBe(201);
      expect(response.body.payment_source).toBe('Shop Cash');
    });
  });

  describe('PUT /expenses/:id — payment_source', () => {
    test('should update payment_source', async () => {
      const createRes = await request(app)
        .post('/expenses')
        .send({ category: 'Fuel', amount: 500 });

      const response = await request(app)
        .put(`/expenses/${createRes.body.id}`)
        .send({ payment_source: 'Personal' });

      expect(response.status).toBe(200);
      expect(response.body.payment_source).toBe('Personal');
    });
  });

  describe('GET /expenses', () => {
    test('should list all expenses for admin', async () => {
      await request(app).post('/expenses').send({ category: 'Rent', amount: 5000 });
      await request(app).post('/expenses').send({ category: 'Water', amount: 500 });

      const response = await request(app).get('/expenses');
      expect(response.status).toBe(200);
      expect(Array.isArray(response.body)).toBe(true);
      const ours = response.body.filter(e => e.recorded_by.startsWith(prefix));
      expect(ours.length).toBe(2);
    });

    test('salesman should only see own expenses', async () => {
      await request(app).post('/expenses').send({ category: 'Rent', amount: 5000 });
      await request(salesmanApp).post('/expenses').send({ category: 'Transport', amount: 300 });

      const response = await request(salesmanApp).get('/expenses');
      expect(response.status).toBe(200);
      const ours = response.body.filter(e => e.recorded_by.startsWith(prefix));
      expect(ours.length).toBe(1);
      expect(ours[0].recorded_by).toBe(`${prefix}_salesman`);
    });
  });

  describe('GET /expenses/pending-count', () => {
    test('should return pending count for admin', async () => {
      await request(salesmanApp).post('/expenses').send({ category: 'Fuel', amount: 200 });

      const response = await request(app).get('/expenses/pending-count');
      expect(response.status).toBe(200);
      expect(response.body.count).toBeGreaterThanOrEqual(1);
    });

    test('should return 403 for salesman', async () => {
      const response = await request(salesmanApp).get('/expenses/pending-count');
      expect(response.status).toBe(403);
    });
  });

  describe('GET /expenses/summary', () => {
    test('should return category summary', async () => {
      await request(app).post('/expenses').send({ category: 'Rent', amount: 5000 });

      const response = await request(app).get('/expenses/summary');
      expect(response.status).toBe(200);
      expect(Array.isArray(response.body)).toBe(true);
    });
  });

  describe('GET /expenses/:id', () => {
    test('should return expense by id', async () => {
      const createRes = await request(app)
        .post('/expenses')
        .send({ category: 'Phone', amount: 800 });

      const response = await request(app).get(`/expenses/${createRes.body.id}`);
      expect(response.status).toBe(200);
      expect(response.body.amount).toBe(800);
    });

    test('should return 404 for non-existent id', async () => {
      const response = await request(app).get('/expenses/999999');
      expect(response.status).toBe(404);
    });
  });

  describe('PUT /expenses/:id/approve', () => {
    test('should approve a pending expense', async () => {
      const createRes = await request(salesmanApp)
        .post('/expenses')
        .send({ category: 'Fuel', amount: 300 });

      const response = await request(app)
        .put(`/expenses/${createRes.body.id}/approve`);

      expect(response.status).toBe(200);
      expect(response.body.approval_status).toBe('approved');
      expect(response.body.approved_by).toBe(`${prefix}_admin`);
    });

    test('should return 400 for already approved', async () => {
      const createRes = await request(app)
        .post('/expenses')
        .send({ category: 'Rent', amount: 5000 });

      const response = await request(app)
        .put(`/expenses/${createRes.body.id}/approve`);

      expect(response.status).toBe(400);
    });

    test('should return 403 for salesman', async () => {
      const createRes = await request(salesmanApp)
        .post('/expenses')
        .send({ category: 'Fuel', amount: 200 });

      const response = await request(salesmanApp)
        .put(`/expenses/${createRes.body.id}/approve`);

      expect(response.status).toBe(403);
    });
  });

  describe('PUT /expenses/:id/reject', () => {
    test('should reject a pending expense', async () => {
      const createRes = await request(salesmanApp)
        .post('/expenses')
        .send({ category: 'Fuel', amount: 300 });

      const response = await request(app)
        .put(`/expenses/${createRes.body.id}/reject`);

      expect(response.status).toBe(200);
      expect(response.body.approval_status).toBe('rejected');
    });
  });

  describe('DELETE /expenses/:id', () => {
    test('should delete expense', async () => {
      const createRes = await request(app)
        .post('/expenses')
        .send({ category: 'Misc', amount: 100 });

      const response = await request(app).delete(`/expenses/${createRes.body.id}`);
      expect(response.status).toBe(200);
      expect(response.body.id).toBe(createRes.body.id);
    });

    test('should return 404 when updating or deleting non-existent expense', async () => {
      expect((await request(app).put('/expenses/9999999').send({ amount: 200 })).status).toBe(404);
      expect((await request(app).delete('/expenses/9999999')).status).toBe(404);
    });
  });

  describe('GET /expenses/daily & /recurring routes', () => {
    afterEach(async () => {
      await pool.query("DELETE FROM recurring_expenses WHERE created_by LIKE $1", [`${prefix}%`]);
    });

    test('GET /expenses/daily returns daily totals', async () => {
      await request(app).post('/expenses').send({ category: 'DailyTest', amount: 400, expense_date: '2026-04-01' });
      const res = await request(app).get('/expenses/daily').query({ start_date: '2026-04-01', end_date: '2026-04-30' });
      expect(res.status).toBe(200);
      expect(Array.isArray(res.body)).toBe(true);
    });

    test('recurring CRUD, activate, deactivate, approve, reject, process, and delete', async () => {
      const createSalesman = await request(salesmanApp)
        .post('/expenses/recurring')
        .send({ category: 'WiFi', amount: 800, description: 'Fiber', next_due_date: '2026-04-01' });
      expect(createSalesman.status).toBe(201);
      expect(createSalesman.body.approval_status).toBe('pending');
      const recId = createSalesman.body.id;

      // Salesman cannot approve or reject
      expect((await request(salesmanApp).put(`/expenses/recurring/${recId}/approve`)).status).toBe(403);
      expect((await request(salesmanApp).put(`/expenses/recurring/${recId}/reject`)).status).toBe(403);

      // Admin approves
      const approveRes = await request(app).put(`/expenses/recurring/${recId}/approve`);
      expect(approveRes.status).toBe(200);
      expect(approveRes.body.approval_status).toBe('approved');

      // Double-approve returns 400
      expect((await request(app).put(`/expenses/recurring/${recId}/approve`)).status).toBe(400);

      // List recurring
      const listRes = await request(app).get('/expenses/recurring');
      expect(listRes.status).toBe(200);
      expect(listRes.body.some((r) => r.id === recId)).toBe(true);

      // Deactivate and activate
      const deactRes = await request(app).put(`/expenses/recurring/${recId}/deactivate`);
      expect(deactRes.status).toBe(200);
      expect(deactRes.body.is_active).toBe(false);

      const actRes = await request(app).put(`/expenses/recurring/${recId}/activate`);
      expect(actRes.status).toBe(200);
      expect(actRes.body.is_active).toBe(true);

      // Process due recurring
      const procRes = await request(app).post('/expenses/recurring/process');
      expect(procRes.status).toBe(200);
      expect(procRes.body).toHaveProperty('processed');

      // Create another pending recurring to test reject
      const create2 = await request(salesmanApp)
        .post('/expenses/recurring')
        .send({ category: 'Cleaning', amount: 500 });
      const rejectRes = await request(app).put(`/expenses/recurring/${create2.body.id}/reject`);
      expect(rejectRes.status).toBe(200);
      expect(rejectRes.body.approval_status).toBe('rejected');

      // Delete recurring
      const delRes = await request(app).delete(`/expenses/recurring/${recId}`);
      expect(delRes.status).toBe(200);
      expect((await request(app).delete(`/expenses/recurring/${recId}`)).status).toBe(404);
      expect((await request(app).put(`/expenses/recurring/9999999/activate`)).status).toBe(404);
      expect((await request(app).put(`/expenses/recurring/9999999/deactivate`)).status).toBe(404);
    });
  });
});
