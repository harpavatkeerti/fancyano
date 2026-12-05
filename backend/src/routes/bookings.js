const express = require('express');
const router = express.Router();
const requireRole = require('../middleware/requireRole');
const bookingService = require('../services/bookingService');
const chargeAccountingService = require('../services/chargeAccountingService');
const bookingCalculationService = require('../services/bookingCalculationService');
const { ProductService } = require('../services/productService');

// GET all bookings
router.get('/', async (req, res) => {
  try {
    const { status, search, limit, offset } = req.query;
    const bookings = await bookingService.getBookingsList({
      status,
      search,
      limit: limit ? parseInt(limit) : undefined,
      offset: offset ? parseInt(offset) : undefined
    });
    res.json(bookings);
  } catch (error) {
    console.error('Error fetching bookings:', error);
    res.status(500).json({ error: 'Failed to fetch bookings' });
  }
});

// GET bookings by product ID (for availability checking)
router.get('/by-product/:productId', async (req, res) => {
  try {
    const { productId } = req.params;
    const { size } = req.query;
    const bookings = await bookingService.getBookingsByProductId(parseInt(productId), size || null);
    res.json(bookings);
  } catch (error) {
    console.error('Error fetching bookings by product:', error);
    res.status(500).json({ error: 'Failed to fetch bookings' });
  }
});

// GET delayed bookings (products picked up but not returned past return date)
router.get('/delayed', async (req, res) => {
  try {
    const delayedBookings = await bookingService.getDelayedBookings();
    res.json(delayedBookings);
  } catch (error) {
    console.error('Error fetching delayed bookings:', error);
    res.status(500).json({ error: 'Failed to fetch delayed bookings' });
  }
});

// GET booking by ID with financial summary
router.get('/:id', async (req, res) => {
  try {
    const { id } = req.params;
    const bookingId = parseInt(id);

    // Get booking details
    const booking = await bookingService.getBookingById(bookingId);

    // Get payment summary
    const paymentSummary = await chargeAccountingService.getPaymentSummary(bookingId);

    // Combine both
    const response = {
      ...booking,
      payment_summary: paymentSummary
    };

    res.json(response);
  } catch (error) {
    if (error.message === 'Booking not found') {
      return res.status(404).json({ error: 'Booking not found' });
    }
    console.error('Error fetching booking:', error);
    res.status(500).json({ error: 'Failed to fetch booking' });
  }
});

// POST create booking
router.post('/', async (req, res) => {
  try {
    const {
      user_id,
      booking_date,
      products,
      transport_charge = 0,
      created_by,
      discount_amount = 0,
      special_notes = ''
    } = req.body;

    // Validate required fields
    if (!user_id || !booking_date || !products || products.length === 0) {
      return res.status(400).json({
        error: 'Required fields missing',
        required: ['user_id', 'booking_date', 'products']
      });
    }

    // Validate no duplicate product-size combinations
    const seen = new Set();
    for (const p of products) {
      const productId = p.id || p.product_id;
      const size = p.size || null;
      const key = `${productId}-${size}`;
      if (seen.has(key)) {
        return res.status(400).json({
          error: `Duplicate product-size combination: product ${productId}${size ? ` (size: ${size})` : ''} appears multiple times`
        });
      }
      seen.add(key);
    }

    // Fetch product details and calculate discounts using shared service
    const productIds = products.map(p => p.id || p.product_id);
    const productMap = await bookingCalculationService.fetchProductDetails(productIds);

    // Transform product data with fetched details and calculated discounts
    const transformedProducts = products.map(p => {
      const productId = p.id || p.product_id;
      const productDetails = productMap[productId];

      if (!productDetails) {
        throw new Error(`Product with id ${productId} not found`);
      }

      const size = p.size || null;

      return {
        productId,
        bookedFrom: p.booked_from,
        bookedTo: p.booked_to,
        rent: ProductService.getProductRent(productDetails, size),
        securityDeposit: productDetails.security_deposit,
        size,
        quantity: p.quantity || 1,
        measurements: p.measurements,
        specialRequirements: p.special_requirements,
        discountType: p.discountType || null,
        discountValue: p.discountValue || 0,
        transportDetails: p.transport_details || null
      };
    });

    // Create booking using service
    const result = await bookingService.createBooking({
      userId: user_id,
      bookingDate: booking_date,
      products: transformedProducts,
      transportCharge: transport_charge,
      createdBy: created_by,
      discountAmount: Math.floor(parseInt(discount_amount) || 0),
      specialNotes: special_notes || ''
    });

    // Fetch complete booking details to return
    const booking = await bookingService.getBookingById(result.booking_id);

    res.status(201).json(booking);
  } catch (error) {
    console.error('Error creating booking:', error);

    if (error.message.includes('not found')) {
      return res.status(404).json({ error: error.message });
    }

    res.status(500).json({
      error: 'Failed to create booking',
      details: error.message
    });
  }
});

// PUT update booking — handles status changes, measurements, and special requirements
router.put('/:id', async (req, res) => {
  try {
    const { id } = req.params;
    const result = await bookingService.updateBooking(parseInt(id), req.body);
    res.json(result);
  } catch (error) {
    if (error.message === 'Booking not found') {
      return res.status(404).json({ error: 'Booking not found' });
    }
    if (error.message.startsWith('Invalid status')) {
      return res.status(400).json({ error: error.message });
    }
    console.error('Error updating booking:', error);
    res.status(500).json({ error: 'Failed to update booking' });
  }
});



// PUT confirm booking
router.put('/:id/confirm', async (req, res) => {
  try {
    const { id } = req.params;
    const { confirmed_by } = req.body;

    const result = await bookingService.confirmBooking(parseInt(id), confirmed_by || 'system');

    res.json(result);
  } catch (error) {
    if (error.message.includes('Cannot confirm')) {
      return res.status(400).json({ error: error.message });
    }
    if (error.message === 'Booking not found') {
      return res.status(404).json({ error: 'Booking not found' });
    }
    console.error('Error confirming booking:', error);
    res.status(500).json({ error: 'Failed to confirm booking' });
  }
});

// POST apply final settlement discount to a booking
router.post('/:id/final-discount', async (req, res) => {
  try {
    const { id } = req.params;
    const { discount_amount, reason, applied_by } = req.body;

    if (discount_amount === undefined || discount_amount === null) {
      return res.status(400).json({ error: 'discount_amount is required' });
    }

    const result = await bookingService.applyFinalSettlementDiscount(
      parseInt(id),
      discount_amount,
      reason || '',
      applied_by || 'system'
    );

    res.json({ message: 'Final settlement discount applied', discount_details: result });
  } catch (error) {
    if (error.message === 'Booking not found') {
      return res.status(404).json({ error: 'Booking not found' });
    }
    if (error.message.includes('already has') || error.message.includes('discount_amount')) {
      return res.status(400).json({ error: error.message });
    }
    console.error('Error applying final settlement discount:', error);
    res.status(500).json({ error: 'Failed to apply discount', details: error.message });
  }
});

// POST finalize booking with optional final discount
router.post('/:id/finalize', async (req, res) => {
  try {
    const { id } = req.params;
    const { final_discount, finalized_by } = req.body;

    const finalDiscount = final_discount || 0;

    if (finalDiscount < 0) {
      return res.status(400).json({
        error: 'final_discount must be >= 0'
      });
    }

    const result = await bookingService.finalizeBooking(
      parseInt(id),
      finalDiscount,
      finalized_by || 'system'
    );

    res.json({
      success: true,
      ...result
    });
  } catch (error) {
    if (error.message === 'Booking not found') {
      return res.status(404).json({ error: 'Booking not found' });
    }
    if (error.message.includes('Cannot finalize')) {
      return res.status(400).json({ error: error.message });
    }
    console.error('Error finalizing booking:', error);
    res.status(500).json({ error: 'Failed to finalize booking', details: error.message });
  }
});

// PUT update booking status (check if should be completed/cancelled)
router.put('/:id/status', async (req, res) => {
  try {
    const { id } = req.params;

    const result = await bookingService.updateBookingStatus(parseInt(id));

    res.json(result);
  } catch (error) {
    if (error.message === 'Booking not found') {
      return res.status(404).json({ error: 'Booking not found' });
    }
    console.error('Error updating booking status:', error);
    res.status(500).json({ error: 'Failed to update booking status' });
  }
});

// GET preview of bookings to be deleted by date range (admin only)
router.get('/by-date-range/preview', requireRole('admin'), async (req, res) => {
  try {
    const { start_date, end_date, status } = req.query;
    if (!start_date || !end_date) {
      return res.status(400).json({ error: 'start_date and end_date are required' });
    }
    const statusFilter = status ? status.split(',') : undefined;
    const result = await bookingService.previewBookingsByDateRange(start_date, end_date, statusFilter);
    res.json(result);
  } catch (error) {
    console.error('Error previewing bookings by date range:', error);
    res.status(500).json({ error: 'Failed to preview bookings' });
  }
});

// DELETE bookings by date range (admin only)
router.delete('/by-date-range', requireRole('admin'), async (req, res) => {
  try {
    const { start_date, end_date, status } = req.query;
    if (!start_date || !end_date) {
      return res.status(400).json({ error: 'start_date and end_date are required' });
    }
    const statusFilter = status ? status.split(',') : undefined;
    const result = await bookingService.deleteBookingsByDateRange(start_date, end_date, statusFilter);
    res.json({
      message: `Deleted ${result.deleted_count} booking(s) in range ${start_date} to ${end_date}`,
      deleted_count: result.deleted_count
    });
  } catch (error) {
    console.error('Error deleting bookings by date range:', error);
    res.status(500).json({ error: 'Failed to delete bookings by date range' });
  }
});

// DELETE specific bookings by IDs (admin only)
router.post('/by-ids/delete', requireRole('admin'), async (req, res) => {
  try {
    const { ids } = req.body;
    if (!Array.isArray(ids) || ids.length === 0) {
      return res.status(400).json({ error: 'ids array is required and must not be empty' });
    }
    const bookingIds = ids.map(id => parseInt(id)).filter(id => !isNaN(id));
    if (bookingIds.length === 0) {
      return res.status(400).json({ error: 'No valid booking IDs provided' });
    }
    const result = await bookingService.deleteBookingsByIds(bookingIds);
    res.json({
      message: `Deleted ${result.deleted_count} booking(s)`,
      deleted_count: result.deleted_count
    });
  } catch (error) {
    console.error('Error deleting bookings by IDs:', error);
    res.status(500).json({ error: 'Failed to delete selected bookings' });
  }
});

// DELETE all bookings for a user (admin only)
router.delete('/by-user/:userId', requireRole('admin'), async (req, res) => {
  try {
    const result = await bookingService.deleteBookingsByUserId(parseInt(req.params.userId));
    res.json({
      message: `Deleted ${result.deleted_count} booking(s) for user #${req.params.userId}`,
      deleted_count: result.deleted_count
    });
  } catch (error) {
    if (error.status === 404 || error.message === 'User not found') {
      return res.status(404).json({ error: 'User not found' });
    }
    console.error('Error deleting bookings for user:', error);
    res.status(500).json({ error: 'Failed to delete bookings for user' });
  }
});

// DELETE booking (admin only)
router.delete('/:id', requireRole('admin'), async (req, res) => {
  try {
    await bookingService.deleteBooking(parseInt(req.params.id));
    res.json({ message: 'Booking deleted successfully' });
  } catch (error) {
    if (error.status === 404 || error.message === 'Booking not found') {
      return res.status(404).json({ error: 'Booking not found' });
    }
    console.error('Error deleting booking:', error);
    res.status(500).json({ error: 'Failed to delete booking' });
  }
});


// GET activity log for a booking
router.get('/:id/activity-log', async (req, res) => {
  try {
    const { id } = req.params;

    const activityLog = await bookingService.getActivityLog(parseInt(id));

    res.json({
      success: true,
      booking_id: parseInt(id),
      activities: activityLog,
      count: activityLog.length
    });
  } catch (error) {
    if (error.message === 'Booking not found') {
      return res.status(404).json({ error: 'Booking not found' });
    }
    console.error('Error fetching activity log:', error);
    res.status(500).json({ error: 'Failed to fetch activity log', details: error.message });
  }
});

module.exports = router;
