-- Migration 067: Add cash_opening_balance setting
-- Stores the admin-set opening cash balance for the shop cash ledger.
-- The value is a JSON object: {"amount": 27170, "set_date": "2026-10-12", "set_by": "admin"}

INSERT INTO settings (setting_key, setting_value, setting_type, description, category)
VALUES (
  'cash_opening_balance',
  '{"amount": 27170, "set_date": "2026-10-12", "set_by": "admin"}',
  'json',
  'Opening cash balance for the shop cash ledger. Transactions before set_date are excluded.',
  'financial'
)
ON CONFLICT (setting_key) DO NOTHING;
