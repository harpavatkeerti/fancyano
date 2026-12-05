const express = require('express');
const router = express.Router();
const customerMeasurementProfilesService = require('../services/customerMeasurementProfilesService');

// ── GET /api/customer-measurement-profiles/:userId ──────────────────────────
// Returns past measurement profiles for a customer, grouped by product subcategory.
// Accessible by any authenticated user (admin or salesman).
router.get('/:userId', async (req, res) => {
  try {
    const userId = parseInt(req.params.userId);
    if (isNaN(userId)) {
      return res.status(400).json({ error: 'Invalid userId' });
    }

    const profiles = await customerMeasurementProfilesService.getByUserId(userId);
    res.json({ profiles });
  } catch (error) {
    if (error.status) return res.status(error.status).json({ error: error.message });
    console.error('Error fetching customer measurement profiles:', error);
    res.status(500).json({ error: 'Failed to fetch customer measurement profiles' });
  }
});

module.exports = router;
