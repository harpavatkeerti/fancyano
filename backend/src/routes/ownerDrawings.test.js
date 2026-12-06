/**
 * ownerDrawings.test.js
 *
 * Route tests for /owner-drawings (admin-only).
 */

const request = require('supertest');
const express = require('express');
const pool = require('../database/connection');
const ownerDrawingService = require('../services/ownerDrawingService');

function buildApp(role = 'admin', name = 'Route Admin') {
  const app = express();
  app.use(express.json());
  app.use((req, res, next) => {
    req.user = { id: 1, role, name };
    next();
  });
  app.use('/owner-drawings', require('./ownerDrawings'));
  return app;
}

describe('Owner Drawings Routes', () => {
  const adminApp = buildApp('admin', 'Route Admin');
  const salesmanApp = buildApp('salesman', 'Route Salesman');
  const createdIds = [];

  afterEach(async () => {
    jest.restoreAllMocks();
    if (createdIds.length > 0) {
      await pool.query('DELETE FROM owner_drawings WHERE id = ANY($1)', [createdIds]);
      createdIds.length = 0;
    }
  });

  describe('Role enforcement', () => {
    it('should return 403 for non-admin on all owner-drawing endpoints', async () => {
      const r1 = await request(salesmanApp).get('/owner-drawings');
      const r2 = await request(salesmanApp).get('/owner-drawings/summary');
      const r3 = await request(salesmanApp).get('/owner-drawings/1');
      const r4 = await request(salesmanApp).post('/owner-drawings').send({ amount: 100 });
      const r5 = await request(salesmanApp).delete('/owner-drawings/1');

      expect(r1.status).toBe(403);
      expect(r2.status).toBe(403);
      expect(r3.status).toBe(403);
      expect(r4.status).toBe(403);
      expect(r5.status).toBe(403);
    });
  });

  describe('POST /owner-drawings', () => {
    it('should create a drawing for admin and return 201', async () => {
      const res = await request(adminApp)
        .post('/owner-drawings')
        .send({ amount: 1500, description: 'Owner draw', drawing_date: '2026-04-05' });

      expect(res.status).toBe(201);
      expect(res.body).toHaveProperty('id');
      expect(Number(res.body.amount)).toBe(1500);
      expect(res.body.recorded_by).toBe('Route Admin');
      createdIds.push(res.body.id);
    });

    it('should return 400 on invalid amount', async () => {
      const res = await request(adminApp)
        .post('/owner-drawings')
        .send({ amount: -10 });

      expect(res.status).toBe(400);
      expect(res.body).toHaveProperty('error');
    });

    it('should return 500 on unexpected service error', async () => {
      jest.spyOn(ownerDrawingService, 'create').mockRejectedValueOnce(new Error('DB down'));
      const res = await request(adminApp)
        .post('/owner-drawings')
        .send({ amount: 500 });

      expect(res.status).toBe(500);
      expect(res.body.error).toBe('Failed to create owner drawing');
    });
  });

  describe('GET /owner-drawings & /summary & /:id', () => {
    it('should list drawings, return summary, and fetch by id', async () => {
      const created = await ownerDrawingService.create({
        amount: 900,
        description: 'Draw check',
        drawing_date: '2026-04-06',
        recorded_by: 'Route Admin',
      });
      createdIds.push(created.id);

      const listRes = await request(adminApp)
        .get('/owner-drawings')
        .query({ start_date: '2026-04-01', end_date: '2026-04-30' });
      expect(listRes.status).toBe(200);
      expect(listRes.body.some((d) => d.id === created.id)).toBe(true);

      const summaryRes = await request(adminApp)
        .get('/owner-drawings/summary')
        .query({ start_date: '2026-04-01', end_date: '2026-04-30' });
      expect(summaryRes.status).toBe(200);
      expect(summaryRes.body.total_amount).toBeGreaterThanOrEqual(900);

      const oneRes = await request(adminApp).get(`/owner-drawings/${created.id}`);
      expect(oneRes.status).toBe(200);
      expect(oneRes.body.id).toBe(created.id);
    });

    it('should return 404 for non-existent drawing id', async () => {
      const res = await request(adminApp).get('/owner-drawings/9999999');
      expect(res.status).toBe(404);
    });

    it('should return 500 on unexpected errors for list, summary, and getById', async () => {
      jest.spyOn(ownerDrawingService, 'list').mockRejectedValueOnce(new Error('DB fail'));
      expect((await request(adminApp).get('/owner-drawings')).status).toBe(500);

      jest.spyOn(ownerDrawingService, 'getSummary').mockRejectedValueOnce(new Error('DB fail'));
      expect((await request(adminApp).get('/owner-drawings/summary')).status).toBe(500);

      jest.spyOn(ownerDrawingService, 'getById').mockRejectedValueOnce(new Error('DB fail'));
      expect((await request(adminApp).get('/owner-drawings/1')).status).toBe(500);
    });
  });

  describe('DELETE /owner-drawings/:id', () => {
    it('should delete an existing drawing and return 404 for missing', async () => {
      const created = await ownerDrawingService.create({
        amount: 400,
        drawing_date: '2026-04-07',
        recorded_by: 'Route Admin',
      });

      const delRes = await request(adminApp).delete(`/owner-drawings/${created.id}`);
      expect(delRes.status).toBe(200);
      expect(delRes.body.id).toBe(created.id);

      const missingRes = await request(adminApp).delete(`/owner-drawings/${created.id}`);
      expect(missingRes.status).toBe(404);
    });

    it('should return 500 on unexpected delete error', async () => {
      jest.spyOn(ownerDrawingService, 'delete').mockRejectedValueOnce(new Error('DB fail'));
      const res = await request(adminApp).delete('/owner-drawings/1');
      expect(res.status).toBe(500);
      expect(res.body.error).toBe('Failed to delete owner drawing');
    });
  });
});

