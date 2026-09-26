-- Add security_settled flag to booking_products
-- TRUE = security return has been processed (via processSecurityReturn)
-- FALSE (default) = security not yet settled
ALTER TABLE booking_products
ADD COLUMN IF NOT EXISTS security_settled BOOLEAN NOT NULL DEFAULT FALSE;

-- Backfill: mark products that already had their security return processed
-- (identified by existing activity log entries)
UPDATE booking_products bp
SET security_settled = TRUE
WHERE EXISTS (
  SELECT 1 FROM booking_activity_log bal
  WHERE bal.booking_id = bp.booking_id
    AND bal.event_type = 'security_return_processed'
    AND (bal.details->>'booking_product_id')::int = bp.id
);

COMMENT ON COLUMN booking_products.security_settled IS 'Whether the security deposit return has been processed for this product';
