-- Migration 068: Create owner_drawings table
-- Owner drawings are capital withdrawals (NOT business expenses).
-- They debit shop cash but are excluded from P&L calculations.

CREATE TABLE IF NOT EXISTS owner_drawings (
  id SERIAL PRIMARY KEY,
  amount INTEGER NOT NULL CHECK (amount > 0),
  description TEXT,
  drawing_date DATE NOT NULL DEFAULT CURRENT_DATE,
  recorded_by VARCHAR(100) NOT NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_owner_drawings_date ON owner_drawings(drawing_date);

COMMENT ON TABLE owner_drawings IS 'Owner capital withdrawals — debits cash but excluded from P&L expense calculations';
