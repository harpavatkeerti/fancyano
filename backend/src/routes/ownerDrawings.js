/**
 * ownerDrawings.js — Route handlers for owner drawings (capital withdrawals).
 *
 * Admin-only. These are NOT business expenses.
 * All business logic lives in ownerDrawingService.js.
 */

const express = require('express');
const router = express.Router();
const ownerDrawingService = require('../services/ownerDrawingService');
const requireRole = require('../middleware/requireRole');

// GET /owner-drawings — List all drawings with optional date filters
router.get('/', requireRole('admin'), async (req, res) => {
  try {
    const { start_date, end_date } = req.query;
    const drawings = await ownerDrawingService.list({ start_date, end_date });
    res.json(drawings);
  } catch (error) {
    console.error('Error fetching owner drawings:', error);
    res.status(500).json({ error: 'Failed to fetch owner drawings' });
  }
});

// GET /owner-drawings/summary — Summary totals for a date range
router.get('/summary', requireRole('admin'), async (req, res) => {
  try {
    const { start_date, end_date } = req.query;
    const summary = await ownerDrawingService.getSummary({ start_date, end_date });
    res.json(summary);
  } catch (error) {
    console.error('Error fetching drawing summary:', error);
    res.status(500).json({ error: 'Failed to fetch drawing summary' });
  }
});

// GET /owner-drawings/:id — Get single drawing
router.get('/:id', requireRole('admin'), async (req, res) => {
  try {
    const drawing = await ownerDrawingService.getById(parseInt(req.params.id));
    res.json(drawing);
  } catch (error) {
    if (error.status === 404) {
      return res.status(404).json({ error: error.message });
    }
    console.error('Error fetching owner drawing:', error);
    res.status(500).json({ error: 'Failed to fetch owner drawing' });
  }
});

// POST /owner-drawings — Create a new drawing
router.post('/', requireRole('admin'), async (req, res) => {
  try {
    const { amount, description, drawing_date } = req.body;
    const drawing = await ownerDrawingService.create({
      amount,
      description,
      drawing_date,
      recorded_by: req.user.name,
    });
    res.status(201).json(drawing);
  } catch (error) {
    if (error.status === 400) {
      return res.status(400).json({ error: error.message });
    }
    console.error('Error creating owner drawing:', error);
    res.status(500).json({ error: 'Failed to create owner drawing' });
  }
});

// DELETE /owner-drawings/:id — Delete a drawing
router.delete('/:id', requireRole('admin'), async (req, res) => {
  try {
    const drawing = await ownerDrawingService.delete(parseInt(req.params.id));
    res.json(drawing);
  } catch (error) {
    if (error.status === 404) {
      return res.status(404).json({ error: error.message });
    }
    console.error('Error deleting owner drawing:', error);
    res.status(500).json({ error: 'Failed to delete owner drawing' });
  }
});

module.exports = router;
