-- ═══════════════════════════════════════════════════════════════════════════
-- Add salesman commission rate setting
-- Default: 5% commission on effective_rent of picked-up/completed products
-- ═══════════════════════════════════════════════════════════════════════════

INSERT INTO settings (setting_key, setting_value, setting_type, description, category)
VALUES 
    ('salesman_commission_rate', '5', 'number', 'Salesman commission rate (%) applied on effective rent of fulfilled products', 'billing')
ON CONFLICT (setting_key) DO NOTHING;
