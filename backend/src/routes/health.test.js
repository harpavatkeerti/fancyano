/**
 * health.test.js
 *
 * Route tests for /health.
 */

const request = require('supertest');
const express = require('express');
const pool = require('../database/connection');

const app = express();
app.use('/health', require('./health'));

describe('Health Route', () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('GET /health returns 200 ok when DB responds', async () => {
    const res = await request(app).get('/health');
    expect(res.status).toBe(200);
    expect(res.body.status).toBe('ok');
    expect(res.body.message).toBe('Server is running');
    expect(res.body.timestamp).toBeDefined();
  });

  it('GET /health returns 500 error when DB query fails', async () => {
    jest.spyOn(pool, 'query').mockRejectedValueOnce(new Error('Connection refused'));
    const res = await request(app).get('/health');
    expect(res.status).toBe(500);
    expect(res.body.status).toBe('error');
    expect(res.body.error).toBe('Connection refused');
  });
});

