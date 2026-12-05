/**
 * ownerDrawingService.js
 *
 * All database logic for owner drawings (capital withdrawals).
 * These are NOT business expenses — they debit cash but are excluded from P&L.
 * Route handlers must NOT import pool directly — delegate here instead.
 */

const pool = require('../database/connection');

class OwnerDrawingService {
  /**
   * Create a new owner drawing.
   * @param {Object} data - { amount, description, drawing_date, recorded_by }
   * @returns {Promise<Object>} - Created drawing row
   */
  async create({ amount, description, drawing_date, recorded_by }) {
    if (!amount || amount <= 0) {
      const err = new Error('Amount must be a positive number');
      err.status = 400;
      throw err;
    }
    if (!recorded_by) {
      const err = new Error('Recorded by is required');
      err.status = 400;
      throw err;
    }

    const result = await pool.query(
      `INSERT INTO owner_drawings (amount, description, drawing_date, recorded_by)
       VALUES ($1, $2, $3, $4)
       RETURNING *`,
      [amount, description?.trim() || null, drawing_date || new Date(), recorded_by]
    );
    return result.rows[0];
  }

  /**
   * List owner drawings with optional date filters.
   * @param {Object} filters - { start_date, end_date }
   * @returns {Promise<Array>} - Drawing rows
   */
  async list({ start_date, end_date } = {}) {
    let query = 'SELECT * FROM owner_drawings WHERE 1=1';
    const params = [];

    if (start_date) {
      params.push(start_date);
      query += ` AND drawing_date >= $${params.length}`;
    }

    if (end_date) {
      params.push(end_date);
      query += ` AND drawing_date <= $${params.length}`;
    }

    query += ' ORDER BY drawing_date DESC, created_at DESC';

    const result = await pool.query(query, params);
    return result.rows;
  }

  /**
   * Get a single owner drawing by ID.
   * @param {number} id
   * @returns {Promise<Object>} - Drawing row
   */
  async getById(id) {
    const result = await pool.query('SELECT * FROM owner_drawings WHERE id = $1', [id]);
    if (result.rows.length === 0) {
      const err = new Error('Owner drawing not found');
      err.status = 404;
      throw err;
    }
    return result.rows[0];
  }

  /**
   * Delete an owner drawing.
   * @param {number} id
   * @returns {Promise<Object>} - Deleted drawing row
   */
  async delete(id) {
    const result = await pool.query('DELETE FROM owner_drawings WHERE id = $1 RETURNING *', [id]);
    if (result.rows.length === 0) {
      const err = new Error('Owner drawing not found');
      err.status = 404;
      throw err;
    }
    return result.rows[0];
  }

  /**
   * Get summary of owner drawings for a date range.
   * @param {Object} filters - { start_date, end_date }
   * @returns {Promise<Object>} - { total_amount, count }
   */
  async getSummary({ start_date, end_date } = {}) {
    let whereClause = 'WHERE 1=1';
    const params = [];

    if (start_date) {
      params.push(start_date);
      whereClause += ` AND drawing_date >= $${params.length}`;
    }

    if (end_date) {
      params.push(end_date);
      whereClause += ` AND drawing_date <= $${params.length}`;
    }

    const result = await pool.query(
      `SELECT COALESCE(SUM(amount), 0)::int as total_amount, COUNT(*)::int as count
       FROM owner_drawings ${whereClause}`,
      params
    );
    return result.rows[0];
  }
}

module.exports = new OwnerDrawingService();
