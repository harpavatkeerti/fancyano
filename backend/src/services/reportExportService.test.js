const reportExportService = require('./reportExportService');

describe('ReportExportService', () => {
  describe('isSupported', () => {
    test('should return true for known modules', () => {
      expect(reportExportService.isSupported('ledger')).toBe(true);
      expect(reportExportService.isSupported('rental')).toBe(true);
      expect(reportExportService.isSupported('charges')).toBe(true);
      expect(reportExportService.isSupported('expenses')).toBe(true);
      expect(reportExportService.isSupported('purchases')).toBe(true);
      expect(reportExportService.isSupported('pnl')).toBe(true);
      expect(reportExportService.isSupported('booking-details')).toBe(true);
    });

    test('should return false for unknown modules', () => {
      expect(reportExportService.isSupported('nonexistent')).toBe(false);
      expect(reportExportService.isSupported('')).toBe(false);
    });
  });

  describe('getModuleTitle', () => {
    test('should return human-readable title for known modules', () => {
      expect(reportExportService.getModuleTitle('ledger')).toBeTruthy();
      expect(typeof reportExportService.getModuleTitle('ledger')).toBe('string');
      expect(reportExportService.getModuleTitle('ledger').length).toBeGreaterThan(0);
    });

    test('should return Booking Details title', () => {
      expect(reportExportService.getModuleTitle('booking-details')).toBe('Booking Details');
    });

    test('should return module name for unknown modules', () => {
      expect(reportExportService.getModuleTitle('unknown_mod')).toBe('unknown_mod');
    });
  });

  describe('generateCsv', () => {
    test('should generate CSV for ledger data', () => {
      const data = [{
        id: 1, booking_id: 10, type: 'payment', amount: 5000,
        method: 'cash', recorded_by: 'admin', created_at: '2025-01-15T10:00:00Z',
        customer_name: 'Test User'
      }];

      const csv = reportExportService.generateCsv('ledger', data);
      expect(typeof csv).toBe('string');
      expect(csv.length).toBeGreaterThan(0);
      // CSV should contain header row and data row
      const lines = csv.trim().split('\n');
      expect(lines.length).toBeGreaterThanOrEqual(2);
    });

    test('should handle empty data gracefully', () => {
      const csv = reportExportService.generateCsv('ledger', []);
      expect(typeof csv).toBe('string');
      // Should at least have a header row
      const lines = csv.trim().split('\n');
      expect(lines.length).toBeGreaterThanOrEqual(1);
    });

    test('should throw for unknown module', () => {
      expect(() => reportExportService.generateCsv('nonexistent', []))
        .toThrow('Unknown report module');
    });

    test('should generate CSV for expenses data', () => {
      const data = [{
        id: 1, category: 'Electricity', amount: 3000,
        description: 'Monthly bill', recorded_by: 'admin',
        expense_date: '2025-01-15', created_at: '2025-01-15T10:00:00Z'
      }];

      const csv = reportExportService.generateCsv('expenses', data);
      expect(csv).toContain('Electricity');
    });

    test('should generate CSV for purchases data', () => {
      const data = [{
        id: 1, vendor_name: 'Test Vendor', amount: 15000,
        description: 'Fabric', recorded_by: 'admin',
        purchase_date: '2025-01-15', created_at: '2025-01-15T10:00:00Z'
      }];

      const csv = reportExportService.generateCsv('purchases', data);
      expect(csv).toContain('Test Vendor');
    });

    test('should generate CSV for booking-details data', () => {
      const data = [{
        booking_product_id: 1,
        booking_id: 100,
        pickup_date: '2025-09-25',
        drop_date: '2025-09-28',
        product_name: 'Red Sherwani',
        product_code: 'SH-001',
        size: '40',
        customer_name: 'Rahul Sharma',
        customer_phone: '9876543210',
        customer_alternate_phone: '9123456789',
        transport_opted: true,
        transport_details: { transporter_name: 'Sharma Travels', bus_no: 'MH-01-1234', destination: 'Mumbai', destination_phone: '9111222333' },
        measurements: { chest: '40', waist: '34', shoulder: '18' },
      }];

      const csv = reportExportService.generateCsv('booking-details', data);
      expect(csv).toContain('Red Sherwani');
      expect(csv).toContain('Rahul Sharma');
      expect(csv).toContain('9876543210');
      expect(csv).toContain('Yes');
      expect(csv).toContain('Sharma Travels');
      expect(csv).toContain('Chest: 40');
      // Should have header + 1 data row
      const lines = csv.trim().split('\n');
      expect(lines.length).toBe(2);
    });

    test('should handle booking-details with no transport and no measurements', () => {
      const data = [{
        booking_product_id: 2,
        booking_id: 101,
        pickup_date: '2025-10-01',
        drop_date: '2025-10-05',
        product_name: 'Blue Pagdi',
        product_code: 'PG-002',
        size: null,
        customer_name: 'Priya Patel',
        customer_phone: '8765432109',
        customer_alternate_phone: null,
        transport_opted: false,
        transport_details: null,
        measurements: null,
      }];

      const csv = reportExportService.generateCsv('booking-details', data);
      expect(csv).toContain('Blue Pagdi');
      expect(csv).toContain('No');
    });
  });
});
