-- ═══════════════════════════════════════════════════════════════════════════════
-- 068_customer_measurement_profiles.sql
-- Customer Measurement Profiles: stores measurement history per customer per
-- product subcategory (product_type_name). Each save creates a new row — old
-- rows are never updated or deleted, preserving full history.
-- ═══════════════════════════════════════════════════════════════════════════════

-- ── 1. Create the customer_measurement_profiles table ───────────────────────
CREATE TABLE IF NOT EXISTS customer_measurement_profiles (
  id SERIAL PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,

  -- Links to subcategory (product type) — NOT to a specific product
  product_type_name VARCHAR(100) NOT NULL,  -- e.g. "Lehenga", "Sherwani"
  measurement_template_id INTEGER REFERENCES measurement_templates(id) ON DELETE SET NULL,

  -- The actual measurements
  measurements JSONB NOT NULL,  -- { waist: "32", bust: "34", ... }

  -- Reference: which booking/product created this profile
  source_booking_id INTEGER REFERENCES bookings(id) ON DELETE SET NULL,
  source_booking_product_id INTEGER REFERENCES booking_products(id) ON DELETE SET NULL,
  source_product_id INTEGER REFERENCES products(id) ON DELETE SET NULL,
  source_product_code VARCHAR(100),
  source_product_image TEXT,

  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- ── 2. Indexes ──────────────────────────────────────────────────────────────
CREATE INDEX IF NOT EXISTS idx_cmp_user_id ON customer_measurement_profiles(user_id);
CREATE INDEX IF NOT EXISTS idx_cmp_user_product_type ON customer_measurement_profiles(user_id, product_type_name);
CREATE INDEX IF NOT EXISTS idx_cmp_created_at ON customer_measurement_profiles(created_at DESC);

-- Unique partial index: prevents duplicate profiles for the same booking product
CREATE UNIQUE INDEX IF NOT EXISTS idx_cmp_unique_booking_product
  ON customer_measurement_profiles (source_booking_product_id)
  WHERE source_booking_product_id IS NOT NULL;

-- ── 3. Backfill from existing booking_products data ─────────────────────────
-- For every booking_product that has measurements, create a profile row
-- linking the customer (via booking.user_id) to the product's subcategory.
INSERT INTO customer_measurement_profiles (
  user_id,
  product_type_name,
  measurement_template_id,
  measurements,
  source_booking_id,
  source_booking_product_id,
  source_product_id,
  source_product_code,
  source_product_image,
  created_at
)
SELECT
  b.user_id,
  p.name AS product_type_name,
  bp.measurement_template_id,
  bp.measurements,
  b.id AS source_booking_id,
  bp.id AS source_booking_product_id,
  bp.product_id AS source_product_id,
  p.code AS source_product_code,
  p.image AS source_product_image,
  COALESCE(bp.updated_at, bp.created_at, b.created_at) AS created_at
FROM booking_products bp
JOIN bookings b ON b.id = bp.booking_id
JOIN products p ON bp.product_id = p.id
WHERE bp.measurements IS NOT NULL
  AND bp.status NOT IN ('cancelled', 'discarded')
  AND b.user_id IS NOT NULL
  -- Avoid duplicates on re-run
  AND NOT EXISTS (
    SELECT 1 FROM customer_measurement_profiles cmp
    WHERE cmp.source_booking_product_id = bp.id
  )
ORDER BY b.booking_date ASC;

-- ── 4. Comment ──────────────────────────────────────────────────────────────
COMMENT ON TABLE customer_measurement_profiles IS 'Stores measurement history per customer per product subcategory. Each measurement save creates a new row — never updated, preserving full history.';
