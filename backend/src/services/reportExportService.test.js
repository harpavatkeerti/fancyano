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

    test('should generate CSV for all remaining modules and handle escaping', () => {
      expect(reportExportService.generateCsv('rental', [
        { month: 'Apr 2025', bookings: 10, revenue: 50000, collected: 40000, outstanding: 10000 },
      ])).toContain('Apr 2025');

      expect(reportExportService.generateCsv('charges', [
        { booking_id: 1, customer_name: 'A, "B"\nC', charge_type: 'late_fee', amount: 200, charge_date: '2025-04-01' },
      ])).toContain('"A, ""B""\nC"');

      expect(reportExportService.generateCsv('security', [
        { booking_id: 1, customer_name: 'C', deposit_amount: 5000, returned_amount: 4000, held_amount: 1000, status: 'held' },
      ])).toContain('5000');

      expect(reportExportService.generateCsv('dead', [
        { name: 'Old Gown', category: 'Gown', rental_price: 3000, total_bookings: 0, last_booked_date: null, idle_days: 120 },
      ])).toContain('Old Gown');

      expect(reportExportService.generateCsv('customers', [
        { customer_name: 'Riya', customer_phone: '9999999999', total_bookings: 3, total_revenue: 15000, total_paid: 12000, outstanding: 3000 },
      ])).toContain('Riya');

      expect(reportExportService.generateCsv('salesman', [
        { salesman: 'Amit', total_bookings: 5, total_revenue: 25000, total_collected: 20000, collection_rate: 80 },
      ])).toContain('80%');

      expect(reportExportService.generateCsv('products', [
        { name: 'Sherwani', category: 'Men', total_bookings: 8, total_revenue: 40000, avg_revenue: 5000 },
      ])).toContain('Sherwani');

      expect(reportExportService.generateCsv('pnl', {
        rental_revenue: 50000,
        charges_revenue: 2000,
        security_deposits: 10000,
        total_revenue: 52000,
        expenses: 8000,
        purchases: 12000,
        total_costs: 20000,
        net_profit: 32000,
      })).toContain('Net Profit / Loss');

      expect(reportExportService.generateCsv('pnl', null)).toBe('Metric,Value');
    });
  });

  describe('generatePdf', () => {
    const fs = require('fs');
    const createdFiles = [];

    afterEach(() => {
      while (createdFiles.length > 0) {
        const p = createdFiles.pop();
        if (fs.existsSync(p)) fs.unlinkSync(p);
      }
    });

    test('should throw for unknown module', async () => {
      await expect(reportExportService.generatePdf('unknown_mod', [])).rejects.toThrow('Unknown report module');
    });

    test('should generate PDF for every supported module including multi-page pagination and persistent option', async () => {
      const samples = {
        ledger: {
          data: Array.from({ length: 45 }, (_, i) => ({
            transaction_date: '2025-04-01',
            booking_id: i + 1,
            customer_name: `Customer ${i}`,
            transaction_type: 'payment',
            payment_method: 'Cash',
            amount: 1000,
            charge_breakdown: { rent: 800, security: 200 },
            recorded_by: 'Admin',
          })),
          options: {
            start_date: '2025-04-01',
            end_date: '2025-04-30',
            summaryData: { total_collected: 45000, cash: 45000, online: 0 },
          },
        },
        rental: {
          data: [{ month: 'Apr 2025', bookings: 4, revenue: 20000, collected: 15000, outstanding: 5000 }],
        },
        charges: {
          data: [{ booking_id: 2, customer_name: 'Test', charge_type: 'damage_fee', amount: 500, created_at: '2025-04-02' }],
        },
        security: {
          data: [{ booking_id: 3, customer_name: 'Test', deposit_amount: 5000, returned_amount: 5000, held_amount: 0, status: 'returned' }],
        },
        expenses: {
          data: [{ expense_date: '2025-04-03', category: 'Rent', description: 'Shop rent', amount: 15000, recorded_by: 'Admin' }],
        },
        purchases: {
          data: [{ purchase_date: '2025-04-04', vendor_name: 'Silk Co', item_description: 'Lehenga', amount: 8000, recorded_by: 'Admin' }],
        },
        dead: {
          data: [{ name: 'Gown', category: 'Women', rental_price: 2500, total_bookings: 0, last_booked_date: null, idle_days: 90 }],
        },
        customers: {
          data: [{ customer_name: 'Neha', customer_phone: '9876543210', total_bookings: 2, total_revenue: 8000, total_paid: 8000, outstanding: 0 }],
        },
        salesman: {
          data: [{ salesman: 'Raj', total_bookings: 3, total_revenue: 12000, total_collected: 9000, collection_rate: 75 }],
        },
        products: {
          data: [{ name: 'Sherwani', category: 'Men', total_bookings: 5, total_revenue: 25000, avg_revenue: 5000 }],
        },
        pnl: {
          data: {
            rental_revenue: 50000,
            charges_revenue: 2000,
            security_deposits: 10000,
            total_revenue: 52000,
            expenses: 8000,
            purchases: 12000,
            total_costs: 20000,
            net_profit: 32000,
          },
          options: { persistent: true },
        },
        'booking-details': {
          data: [{
            booking_id: 10,
            pickup_date: '2025-04-10',
            drop_date: '2025-04-12',
            product_name: 'Lehenga',
            size: 'M',
            customer_name: 'Riya',
            customer_phone: '9876543210',
            transport_opted: true,
            transport_details: { transporter_name: 'Fast Bus' },
            measurements: { bust: '34' },
          }],
        },
      };

      for (const [mod, cfg] of Object.entries(samples)) {
        const res = await reportExportService.generatePdf(mod, cfg.data, cfg.options || {});
        createdFiles.push(res.outputPath);
        expect(res.fileName).toContain(`Report_${mod}_`);
        expect(fs.existsSync(res.outputPath)).toBe(true);
        expect(fs.readFileSync(res.outputPath).slice(0, 4).toString()).toBe('%PDF');
      }
    });
  });
});
