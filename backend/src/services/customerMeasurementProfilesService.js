const pool = require('../database/connection');

/**
 * CustomerMeasurementProfilesService — manages measurement profiles for repeat customers.
 *
 * A measurement profile stores a customer's measurements for a specific product
 * subcategory (product_type_name). Each save creates a new row — old rows are
 * never updated or deleted, preserving full history.
 */
class CustomerMeasurementProfilesService {
  /**
   * Get past measurement profiles for a customer, grouped by product_type_name.
   * Returns the most recent profiles per subcategory (capped at `limit` per type).
   *
   * @param {number} userId - The customer's user ID
   * @param {number} [limitPerType=5] - Max profiles to return per subcategory
   * @returns {Promise<Object>} Profiles grouped by product_type_name
   */
  async getByUserId(userId, limitPerType = 5) {
    if (!userId) {
      const err = new Error('userId is required');
      err.status = 400;
      throw err;
    }

    // Use a window function to rank profiles per subcategory and cap at limitPerType
    const result = await pool.query(
      `SELECT
         cmp.id,
         cmp.product_type_name,
         cmp.measurement_template_id,
         cmp.measurements,
         cmp.source_booking_id,
         cmp.source_booking_product_id,
         cmp.source_product_id,
         cmp.source_product_code,
         cmp.source_product_image,
         cmp.created_at,
         p.name AS source_product_name,
         bp.size AS source_size
       FROM (
         SELECT *,
           ROW_NUMBER() OVER (
             PARTITION BY product_type_name
             ORDER BY created_at DESC
           ) AS rn
         FROM customer_measurement_profiles
         WHERE user_id = $1
       ) cmp
       LEFT JOIN booking_products bp ON cmp.source_booking_product_id = bp.id
       LEFT JOIN products p ON cmp.source_product_id = p.id
       WHERE cmp.rn <= $2
       ORDER BY cmp.product_type_name, cmp.created_at DESC`,
      [userId, limitPerType]
    );

    // Group by product_type_name
    const profiles = {};
    for (const row of result.rows) {
      const typeName = row.product_type_name;
      if (!profiles[typeName]) profiles[typeName] = [];
      profiles[typeName].push({
        id: row.id,
        measurementTemplateId: row.measurement_template_id,
        measurements: typeof row.measurements === 'string'
          ? JSON.parse(row.measurements)
          : row.measurements,
        sourceBookingId: row.source_booking_id,
        sourceProductCode: row.source_product_code,
        sourceProductImage: row.source_product_image,
        sourceProductName: row.source_product_name || null,
        sourceSize: row.source_size || null,
        createdAt: row.created_at,
      });
    }

    return profiles;
  }

  /**
   * Create a measurement profile for a customer.
   * Called internally when measurements are saved (via bookingService).
   *
   * @param {Object} data - Profile data
   * @param {number} data.userId - Customer user ID
   * @param {string} data.productTypeName - Product subcategory name
   * @param {number|null} data.measurementTemplateId - Template ID
   * @param {Object} data.measurements - The measurement values (JSONB)
   * @param {number|null} data.sourceBookingId - Booking that created this profile
   * @param {number|null} data.sourceBookingProductId - Booking product row
   * @param {number|null} data.sourceProductId - Catalog product ID
   * @param {string|null} data.sourceProductCode - Product code for display
   * @param {string|null} data.sourceProductImage - Product image for display
   * @param {Object} [client] - Optional pg client for transactional use
   * @returns {Promise<Object>} Created profile row
   */
  async create(data, client = null) {
    const db = client || pool;

    const {
      userId,
      productTypeName,
      measurementTemplateId = null,
      measurements,
      sourceBookingId = null,
      sourceBookingProductId = null,
      sourceProductId = null,
      sourceProductCode = null,
      sourceProductImage = null,
    } = data;

    if (!userId || !productTypeName || !measurements) {
      const err = new Error('userId, productTypeName, and measurements are required');
      err.status = 400;
      throw err;
    }

    // Skip if measurements is empty
    const measurementKeys = Object.keys(measurements);
    if (measurementKeys.length === 0) return null;

    // Skip if all values are empty strings
    const hasValue = measurementKeys.some(k => measurements[k] !== '' && measurements[k] != null);
    if (!hasValue) return null;

    // If source_booking_product_id is provided, upsert to avoid duplicates
    // (e.g. from migration backfill + subsequent save)
    if (sourceBookingProductId) {
      const result = await db.query(
        `INSERT INTO customer_measurement_profiles (
           user_id, product_type_name, measurement_template_id,
           measurements,
           source_booking_id, source_booking_product_id,
           source_product_id, source_product_code, source_product_image
         ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
         ON CONFLICT (source_booking_product_id)
         WHERE source_booking_product_id IS NOT NULL
         DO UPDATE SET
           measurements = EXCLUDED.measurements,
           measurement_template_id = EXCLUDED.measurement_template_id,
           source_product_code = EXCLUDED.source_product_code,
           source_product_image = EXCLUDED.source_product_image
         RETURNING *`,
        [
          userId, productTypeName, measurementTemplateId,
          JSON.stringify(measurements),
          sourceBookingId, sourceBookingProductId,
          sourceProductId, sourceProductCode, sourceProductImage,
        ]
      );
      return result.rows[0];
    }

    const result = await db.query(
      `INSERT INTO customer_measurement_profiles (
         user_id, product_type_name, measurement_template_id,
         measurements,
         source_booking_id, source_booking_product_id,
         source_product_id, source_product_code, source_product_image
       ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
       RETURNING *`,
      [
        userId, productTypeName, measurementTemplateId,
        JSON.stringify(measurements),
        sourceBookingId, sourceBookingProductId,
        sourceProductId, sourceProductCode, sourceProductImage,
      ]
    );

    return result.rows[0];
  }
}

module.exports = new CustomerMeasurementProfilesService();
