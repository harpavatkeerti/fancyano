-- ═══════════════════════════════════════════════════════════════════════════════
-- 066_add_code_prefix_to_product_types.sql
-- Adds code_prefix column to product_types for auto-generating product codes
-- ═══════════════════════════════════════════════════════════════════════════════

ALTER TABLE product_types
  ADD COLUMN IF NOT EXISTS code_prefix VARCHAR(10) DEFAULT NULL;

COMMENT ON COLUMN product_types.code_prefix IS 'Optional prefix for auto-generating product codes (e.g. LH for Lehenga → LH-000001)';
