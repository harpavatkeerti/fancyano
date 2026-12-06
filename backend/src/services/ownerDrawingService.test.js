/**
 * ownerDrawingService.test.js
 *
 * Integration tests for OwnerDrawingService.
 */

const pool = require('../database/connection');
const ownerDrawingService = require('./ownerDrawingService');

describe('OwnerDrawingService', () => {
  const createdIds = [];

  afterEach(async () => {
    if (createdIds.length > 0) {
      await pool.query('DELETE FROM owner_drawings WHERE id = ANY($1)', [createdIds]);
      createdIds.length = 0;
    }
  });

  describe('create', () => {
    it('should create an owner drawing with trimmed description and explicit date', async () => {
      const drawing = await ownerDrawingService.create({
        amount: 2500,
        description: '  Personal withdrawal  ',
        drawing_date: '2026-04-01',
        recorded_by: 'Test Admin',
      });
      createdIds.push(drawing.id);

      expect(drawing).toHaveProperty('id');
      expect(Number(drawing.amount)).toBe(2500);
      expect(drawing.description).toBe('Personal withdrawal');
      expect(drawing.recorded_by).toBe('Test Admin');
    });

    it('should default description to null and drawing_date to today when omitted', async () => {
      const drawing = await ownerDrawingService.create({
        amount: 1000,
        recorded_by: 'Test Admin',
      });
      createdIds.push(drawing.id);

      expect(drawing.description).toBeNull();
      expect(drawing.drawing_date).toBeDefined();
    });

    it('should reject missing, zero, or negative amount', async () => {
      await expect(
        ownerDrawingService.create({ amount: 0, recorded_by: 'Admin' })
      ).rejects.toMatchObject({ status: 400, message: 'Amount must be a positive number' });

      await expect(
        ownerDrawingService.create({ amount: -100, recorded_by: 'Admin' })
      ).rejects.toMatchObject({ status: 400 });

      await expect(
        ownerDrawingService.create({ recorded_by: 'Admin' })
      ).rejects.toMatchObject({ status: 400 });
    });

    it('should reject missing recorded_by', async () => {
      await expect(
        ownerDrawingService.create({ amount: 500 })
      ).rejects.toMatchObject({ status: 400, message: 'Recorded by is required' });
    });
  });

  describe('list', () => {
    it('should list drawings with and without date range filters', async () => {
      const d1 = await ownerDrawingService.create({
        amount: 1000,
        description: 'Early',
        drawing_date: '2026-01-10',
        recorded_by: 'Admin',
      });
      const d2 = await ownerDrawingService.create({
        amount: 2000,
        description: 'Mid',
        drawing_date: '2026-02-15',
        recorded_by: 'Admin',
      });
      const d3 = await ownerDrawingService.create({
        amount: 3000,
        description: 'Late',
        drawing_date: '2026-03-20',
        recorded_by: 'Admin',
      });
      createdIds.push(d1.id, d2.id, d3.id);

      const all = await ownerDrawingService.list();
      expect(all.some((r) => r.id === d1.id)).toBe(true);
      expect(all.some((r) => r.id === d2.id)).toBe(true);
      expect(all.some((r) => r.id === d3.id)).toBe(true);

      const filtered = await ownerDrawingService.list({
        start_date: '2026-02-01',
        end_date: '2026-02-28',
      });
      expect(filtered.map((r) => r.id)).toContain(d2.id);
      expect(filtered.map((r) => r.id)).not.toContain(d1.id);
      expect(filtered.map((r) => r.id)).not.toContain(d3.id);
    });
  });

  describe('getById', () => {
    it('should return drawing by id', async () => {
      const d = await ownerDrawingService.create({
        amount: 750,
        drawing_date: '2026-04-10',
        recorded_by: 'Admin',
      });
      createdIds.push(d.id);

      const fetched = await ownerDrawingService.getById(d.id);
      expect(fetched.id).toBe(d.id);
      expect(Number(fetched.amount)).toBe(750);
    });

    it('should throw 404 when drawing not found', async () => {
      await expect(ownerDrawingService.getById(9999999)).rejects.toMatchObject({
        status: 404,
        message: 'Owner drawing not found',
      });
    });
  });

  describe('delete', () => {
    it('should delete an existing drawing and return it', async () => {
      const d = await ownerDrawingService.create({
        amount: 500,
        drawing_date: '2026-04-11',
        recorded_by: 'Admin',
      });

      const deleted = await ownerDrawingService.delete(d.id);
      expect(deleted.id).toBe(d.id);

      await expect(ownerDrawingService.getById(d.id)).rejects.toMatchObject({ status: 404 });
    });

    it('should throw 404 when deleting non-existent drawing', async () => {
      await expect(ownerDrawingService.delete(9999999)).rejects.toMatchObject({
        status: 404,
        message: 'Owner drawing not found',
      });
    });
  });

  describe('getSummary', () => {
    it('should aggregate total_amount and count with and without date filters', async () => {
      const d1 = await ownerDrawingService.create({
        amount: 1200,
        drawing_date: '2025-05-01',
        recorded_by: 'Admin',
      });
      const d2 = await ownerDrawingService.create({
        amount: 800,
        drawing_date: '2025-05-15',
        recorded_by: 'Admin',
      });
      createdIds.push(d1.id, d2.id);

      const rangeSummary = await ownerDrawingService.getSummary({
        start_date: '2025-05-01',
        end_date: '2025-05-31',
      });
      expect(rangeSummary.total_amount).toBeGreaterThanOrEqual(2000);
      expect(rangeSummary.count).toBeGreaterThanOrEqual(2);

      const allSummary = await ownerDrawingService.getSummary();
      expect(allSummary.total_amount).toBeGreaterThanOrEqual(2000);
      expect(allSummary.count).toBeGreaterThanOrEqual(2);
    });
  });
});

