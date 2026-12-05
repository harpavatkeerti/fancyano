import { AxiosInstance } from 'axios';

export function createReportsApi(api: AxiosInstance) {
  return {
    // Ledger
    getLedger: (params?: Record<string, any>) => api.get('/reports/ledger', { params }),
    getLedgerSummary: (params?: Record<string, any>) => api.get('/reports/ledger/summary', { params }),

    // Cash Ledger
    getCashLedger: (params?: Record<string, any>) => api.get('/reports/cash-ledger', { params }),
    setCashOpeningBalance: (amount: number) => api.put('/reports/cash-ledger/opening-balance', { amount }),

    // Rental Collection
    getRentalCollection: (params?: Record<string, any>) => api.get('/reports/rental-collection', { params }),
    getRentalCollectionMonthly: (fy_start_year: number) =>
      api.get('/reports/rental-collection/monthly', { params: { fy_start_year } }),
    getRentalCollectionBookings: (year: number, month: number) =>
      api.get('/reports/rental-collection/bookings', { params: { year, month } }),

    // Charges & Penalties
    getCharges: (params?: Record<string, any>) => api.get('/reports/charges', { params }),
    getChargesSummary: (params?: Record<string, any>) => api.get('/reports/charges/summary', { params }),

    // Dead Inventory & Utilization
    getDeadInventory: (params?: Record<string, any>) => api.get('/reports/dead-inventory', { params }),
    getInventoryUtilization: (params?: Record<string, any>) => api.get('/reports/inventory-utilization', { params }),
    getExchangeCancellationAnalytics: (params?: Record<string, any>) => api.get('/reports/exchange-cancellation-analytics', { params }),
    getSeasonalDemand: () => api.get('/reports/seasonal-demand'),

    // Security Deposits
    getSecurityDeposits: (params?: Record<string, any>) => api.get('/reports/security-deposits', { params }),
    getSecurityDepositOutstanding: () => api.get('/reports/security-deposits/outstanding'),

    // Customer Reports
    getCustomers: (params?: Record<string, any>) => api.get('/reports/customers', { params }),
    getCustomerOutstanding: () => api.get('/reports/customers/outstanding'),

    // Outstanding Payments (with aging buckets)
    getOutstandingPayments: (params?: { start_date?: string; end_date?: string; bucket?: string }) => api.get('/reports/outstanding-payments', { params }),

    // Salesman Performance
    getSalesmanPerformance: (params?: { start_date?: string; end_date?: string }) => api.get('/reports/salesman-performance', { params }),

    // Product Performance
    getProductPerformance: (params?: Record<string, any>) => api.get('/reports/product-performance', { params }),

    // P&L Dashboard
    getPnl: (params?: Record<string, any>) => api.get('/reports/pnl', { params }),
    getPnlMonthly: (fy_start_year: number) => api.get('/reports/pnl/monthly', { params: { fy_start_year } }),

    // Sub-Category Revenue Breakdown
    getSubCategoryRevenue: (params?: { start_date?: string; end_date?: string }) => api.get('/reports/sub-category-revenue', { params }),

    // Booking Details (per-product report)
    getBookingDetails: (params?: Record<string, any>) => api.get('/reports/booking-details', { params }),

    // Upcoming Operations (pickups, returns, overdue)
    getUpcomingOperations: (params?: { date?: string; start_date?: string; end_date?: string; limit?: number }) => api.get('/reports/upcoming-operations', { params }),

    // Category Bookings (dashboard widget)
    getCategoryBookings: (params?: { days?: number; category?: string }) => api.get('/reports/category-bookings', { params }),

    // Dashboard Rental Collection Trend (daily)
    getDashboardRentalTrend: (params?: { days?: number }) => api.get('/reports/dashboard-rental-trend', { params }),

    // Export & Sharing
    exportPdf: (moduleName: string, params?: Record<string, any>) =>
      api.get(`/reports/export/${moduleName}/pdf`, { params, responseType: 'blob' }),
    exportCsv: (moduleName: string, params?: Record<string, any>) =>
      api.get(`/reports/export/${moduleName}/csv`, { params, responseType: 'blob' }),
    shareEmail: (data: { module: string; email: string; start_date?: string; end_date?: string }) =>
      api.post('/reports/share/email', data),
    shareWhatsApp: (data: { module: string; start_date?: string; end_date?: string }) =>
      api.post('/reports/share/whatsapp', data),
  };
}
