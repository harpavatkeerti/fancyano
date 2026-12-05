'use client';

import { useState, useEffect, useCallback } from 'react';
import { useSearchParams } from 'next/navigation';
import { reportsApi, cashAdjustmentsApi, expensesApi, ownerDrawingsApi, bookingsApi, productsApi, api as apiWrapper, Expense, ExpenseSummary, CashAdjustment, OwnerDrawing } from '@/lib/api';
import { toast } from '@/lib/toast';
import { DateRangePicker, CashAdjustmentFormModal, ExpenseFormModal } from '@/components/common';
import { makeShareableUrl } from '@/lib/urlHelper';
import { getImageUrl } from '@/lib/imageHelper';
import { useConfirm } from '@/hooks/useConfirm';
import Link from 'next/link';

// ── Types ────────────────────────────────────────────────────────────────

interface LedgerEntry {
  id: number;
  booking_id: number;
  type: string;
  amount: number;
  method: string;
  charge_breakdown: Record<string, number> | null;
  notes: string;
  recorded_by: string;
  transaction_date: string;
  transaction_type: string;
  customer_name: string;
  customer_phone: string;
}

interface LedgerSummary {
  total_credits: number;
  total_debits: number;
  total_expenses: number;
  total_adjustments: number;
  net_balance: number;
  method_breakdown: Array<{ method: string; credits: number; debits: number }>;
}



interface RentalSummary {
  rent_due: number;
  rent_collected: number;
  outstanding: number;
  collection_pct: number;
}

interface MonthlyRental {
  month_label: string;
  month_num: number;
  year: number;
  rent_due: number;
  rent_collected: number;
  outstanding: number;
  collection_pct: number;
}

interface ChargesSummaryRow {
  charge_type: string;
  total_amount: number;
  count: number;
}

interface DeadInventoryRow {
  id: number;
  product_code: string;
  product_name: string;
  image: string | null;
  category: string;
  rent_per_day: number;
  last_booked_date: string | null;
  days_idle: number;
  never_booked: boolean;
  missed_bookings: number;
  revenue_loss: number;
}

interface UtilizationCategory {
  sub_category: string;
  category: string;
  total_products: number;
  booked_now: number;
  available: number;
  utilization_pct: number;
}

interface UtilizationData {
  overall: { total_products: number; booked_now: number; available_now: number; utilization_pct: number };
  by_category: UtilizationCategory[];
  monthly_trend: { month_label: string; booked_count: number; total_products: number; utilization_pct: number }[];
}

interface SecurityDepositRow {
  method: string;
  collected: number;
  refunded: number;
  held: number;
}

interface SecurityDepositOutstandingRow {
  booking_id: number;
  customer_name: string;
  customer_phone: string;
  booking_status: string;
  held: number;
}

interface CustomerRow {
  user_id: number;
  customer_name: string;
  customer_phone: string;
  booking_count: number;
  last_booking_date: string | null;
  total_revenue: number;
  net_revenue: number;
}

interface SalesmanRow {
  salesman: string;
  bookings_created: number;
  rent_revenue: number;
  payments_collected: number;
  cancellations: number;
  commissionable_revenue: number;
  commission: number;
}

interface ProductRow {
  id: number;
  product_code: string;
  product_name: string;
  image: string | null;
  category: string;
  rent_per_day: number;
  purchase_price: number;
  times_rented: number;
  total_rent_collected: number;
  roi_pct: number | null;
}

interface ExchangeCancelData {
  overview: {
    total_bookings: number; cancelled_bookings: number; discarded_bookings: number;
    exchanged_products: number; cancelled_products: number;
    revenue_lost_cancellations: number; revenue_from_exchanges: number;
    total_penalties: number; exchange_penalties: number; downgrade_penalties: number;
    cancellation_rate: number; exchange_rate: number;
  };
  monthly: { month_label: string; total_bookings: number; cancelled: number; discarded: number; exchanged: number; cancellation_rate: number }[];
  top_exchanged: { product_code: string; product_name: string; exchange_count: number; total_penalty: number }[];
  exchange_reasons: { reason: string; count: number }[];
}

interface SeasonalDemandData {
  heatmap: { year: number; month: number; month_label: string; sub_category: string; bookings: number }[];
  monthly_totals: { year: number; month: number; month_label: string; bookings: number }[];
  years: number[];
  peak_months: Record<string, { month: number; month_label: string; bookings: number }[]>;
  stock: Record<string, number>;
  yoy_growth: { month: number; month_label: string; prev_year: number; curr_year: number; prev_bookings: number; curr_bookings: number; growth_pct: number }[];
}


// ── Report menu items ────────────────────────────────────────────────────

const reportModules = [
  { key: 'ledger',     label: 'Financial Ledger',      icon: '💰', section: 'Financial' },
  { key: 'cash-ledger', label: 'Shop Cash Ledger',      icon: '🏪', section: 'Financial' },
  { key: 'rental',     label: 'Rental Collection',     icon: '🏠', section: 'Financial' },
  { key: 'charges',    label: 'Charges & Penalties',   icon: '⚡', section: 'Financial' },
  { key: 'security',   label: 'Security Deposits',     icon: '🔒', section: 'Financial' },
  { key: 'expenses',   label: 'Expenses',              icon: '💸', section: 'Financial' },
  { key: 'outstanding', label: 'Outstanding Payments', icon: '💳', section: 'Financial' },
  { key: 'customers',  label: 'Customer Report',       icon: '👥', section: 'Business' },
  { key: 'salesman',   label: 'Salesman Performance',  icon: '📊', section: 'Business' },
  { key: 'products',   label: 'Product Performance',   icon: '🏆', section: 'Business' },
  { key: 'pnl',         label: 'Profit & Loss',          icon: '📈', section: 'Dashboard' },
  { key: 'booking-details', label: 'Booking Details', icon: '📋', section: 'Operations' },
  { key: 'upcoming-ops', label: 'Pickups & Returns', icon: '📅', section: 'Operations' },
  { key: 'dead',       label: 'Inventory Health',      icon: '📦', section: 'Analytics' },
  { key: 'exchange-cancel', label: 'Exchange & Cancellation', icon: '🔄', section: 'Analytics' },
  { key: 'seasonal', label: 'Seasonal Demand', icon: '📈', section: 'Analytics' },
  { key: 'delete-bookings', label: 'Delete Bookings', icon: '🗑️', section: 'Admin Tools' },
];

// ── Helpers ──────────────────────────────────────────────────────────────

const fmt = (n: number) => `₹${n.toLocaleString('en-IN')}`;
const fmtDate = (d: string) => new Date(d).toLocaleDateString('en-IN', {
  day: '2-digit', month: 'short', year: 'numeric'
});
const chargeLabel = (t: string) => t.replace(/_/g, ' ').replace(/\b\w/g, c => c.toUpperCase());

const getToday = () => new Date().toISOString().split('T')[0];

// ── Component ────────────────────────────────────────────────────────────

export default function ReportsPage() {
  const searchParams = useSearchParams();
  const moduleParam = searchParams.get('module');
  const validModules = reportModules.map(m => m.key);
  const initialReport = moduleParam && validModules.includes(moduleParam) ? moduleParam : 'ledger';
  const [activeReport, setActiveReport] = useState(initialReport);
  const [loading, setLoading] = useState(false);

  // Sync activeReport when ?module= query param changes (e.g. from notification click)
  useEffect(() => {
    if (moduleParam && validModules.includes(moduleParam)) {
      setActiveReport(moduleParam);
    }
  }, [moduleParam]);

  // --- Ledger state ---
  const [ledgerEntries, setLedgerEntries] = useState<LedgerEntry[]>([]);
  const [ledgerSummary, setLedgerSummary] = useState<LedgerSummary | null>(null);
  const [ledgerFilters, setLedgerFilters] = useState({ method: '', type: '', start_date: getToday(), end_date: getToday(), booking_id: '' });

  // --- Cash adjustments state ---
  const [adjustments, setAdjustments] = useState<CashAdjustment[]>([]);
  const [showAdjustmentModal, setShowAdjustmentModal] = useState(false);
  const [ledgerView, setLedgerView] = useState<'transactions' | 'adjustments' | 'drawings'>('transactions');

  // --- Owner drawings state ---
  const [ownerDrawings, setOwnerDrawings] = useState<OwnerDrawing[]>([]);
  const [showDrawingModal, setShowDrawingModal] = useState(false);
  const [drawingForm, setDrawingForm] = useState({ amount: '', description: '', drawing_date: new Date().toISOString().split('T')[0] });

  // --- Cash Ledger state ---
  const [cashLedgerData, setCashLedgerData] = useState<any>(null);
  const [cashLedgerDates, setCashLedgerDates] = useState({ start_date: getToday(), end_date: getToday() });
  const [showOpeningBalanceModal, setShowOpeningBalanceModal] = useState(false);
  const [openingBalanceInput, setOpeningBalanceInput] = useState('');

  // --- Rental collection state ---
  const [rentalSummary, setRentalSummary] = useState<RentalSummary | null>(null);
  const [monthlyRental, setMonthlyRental] = useState<MonthlyRental[]>([]);
  const [selectedFY, setSelectedFY] = useState(() => {
    const now = new Date();
    return now.getMonth() >= 3 ? now.getFullYear() : now.getFullYear() - 1;
  });

  // --- Charges state ---
  const [chargesSummary, setChargesSummary] = useState<ChargesSummaryRow[]>([]);

  // --- Inventory Health state ---
  const [deadInventory, setDeadInventory] = useState<DeadInventoryRow[]>([]);
  const [totalProducts, setTotalProducts] = useState(0);
  const [idleDays, setIdleDays] = useState(30);
  const [lookbackMonths, setLookbackMonths] = useState(12);
  const [utilization, setUtilization] = useState<UtilizationData | null>(null);
  const [inventoryTab, setInventoryTab] = useState<'overview' | 'dead'>('overview');
  const [discountProductId, setDiscountProductId] = useState<number | null>(null);
  const [discountRent, setDiscountRent] = useState('');
  const [utilStartDate, setUtilStartDate] = useState('');
  const [utilEndDate, setUtilEndDate] = useState('');
  const [showDeadPanel, setShowDeadPanel] = useState(false);
  const [showNeverBookedPanel, setShowNeverBookedPanel] = useState(false);

  // --- Exchange & Cancellation state ---
  const [exchangeCancelData, setExchangeCancelData] = useState<ExchangeCancelData | null>(null);
  const [excStartDate, setExcStartDate] = useState('');
  const [excEndDate, setExcEndDate] = useState('');

  // --- Seasonal Demand state ---
  const [seasonalData, setSeasonalData] = useState<SeasonalDemandData | null>(null);

  // --- Security deposits state ---
  const [securityDeposits, setSecurityDeposits] = useState<SecurityDepositRow[]>([]);
  const [securityDepositOutstanding, setSecurityDepositOutstanding] = useState<SecurityDepositOutstandingRow[]>([]);

  // --- Customer state ---
  const [customers, setCustomers] = useState<CustomerRow[]>([]);
  const [custStartDate, setCustStartDate] = useState('');
  const [custEndDate, setCustEndDate] = useState('');

  // --- Salesman state ---
  const [salesmen, setSalesmen] = useState<SalesmanRow[]>([]);
  const [salesmanCommissionRate, setSalesmanCommissionRate] = useState(5);
  const [salesmanDateStart, setSalesmanDateStart] = useState('');
  const [salesmanDateEnd, setSalesmanDateEnd] = useState('');

  // --- Product state ---
  const [products, setProducts] = useState<ProductRow[]>([]);

  // --- Expenses state ---
  const [expenses, setExpenses] = useState<Expense[]>([]);
  const [expenseSummary, setExpenseSummary] = useState<ExpenseSummary[]>([]);
  const [showExpenseModal, setShowExpenseModal] = useState(false);
  const [expenseFilters, setExpenseFilters] = useState({ start_date: '', end_date: '' });

  // --- Recurring expenses state ---
  const [recurringExpenses, setRecurringExpenses] = useState<any[]>([]);

  // Default expense categories
  const defaultCategories = ['Shop Rent', 'Dry Clean', 'Electricity', 'Salary', 'Maintenance', 'Transport', 'Packaging', 'Miscellaneous'];

  // --- Rental drill-down state ---
  const [rentalDrillDown, setRentalDrillDown] = useState<any[]>([]);
  const [drillDownMonth, setDrillDownMonth] = useState<{ year: number; month: number; label: string } | null>(null);
  const [drillDownLoading, setDrillDownLoading] = useState(false);

  // --- P&L state ---
  const [pnlSummary, setPnlSummary] = useState<any>(null);
  const [pnlMonthly, setPnlMonthly] = useState<any[]>([]);
  const [pnlFyYear, setPnlFyYear] = useState(() => {
    const now = new Date();
    return now.getMonth() < 3 ? now.getFullYear() - 1 : now.getFullYear();
  });
  const [pnlMode, setPnlMode] = useState<'fy' | 'custom'>('fy');
  const [pnlCustomStart, setPnlCustomStart] = useState('');
  const [pnlCustomEnd, setPnlCustomEnd] = useState('');
  const [pnlTab, setPnlTab] = useState<'summary' | 'subcategory'>('summary');
  const [subCategoryData, setSubCategoryData] = useState<{ items: any[]; totals: any } | null>(null);
  // --- Booking details state ---
  interface BookingDetailRow {
    booking_product_id: number;
    booking_id: number;
    pickup_date: string;
    drop_date: string;
    product_status: string;
    size: string | null;
    measurements: Record<string, any> | null;
    special_requirements: string | null;
    product_name: string;
    product_code: string;
    customer_name: string;
    customer_phone: string;
    customer_alternate_phone: string | null;
    transport_opted: boolean;
    transport_details: {
      transporter_id?: number;
      transporter_name?: string;
      phone?: string;
      bus_no?: string;
      source_address?: string;
      destination?: string;
      destination_address?: string;
      destination_phone?: string;
    } | null;
    category: string;
  }
  const [bookingDetailsData, setBookingDetailsData] = useState<BookingDetailRow[]>([]);
  const [bookingDetailsFilters, setBookingDetailsFilters] = useState({ pickup_from: '', pickup_to: '' });
  const [bookingDetailsExpandedRows, setBookingDetailsExpandedRows] = useState<Set<number>>(new Set());
  const [bookingDetailsPrintMode, setBookingDetailsPrintMode] = useState(false);
  const [bookingDetailsCategoryFilter, setBookingDetailsCategoryFilter] = useState<string>('');

  // --- Delete bookings state ---
  const [deleteMode, setDeleteMode] = useState<'fy' | 'custom'>('fy');
  const [deleteFyYear, setDeleteFyYear] = useState(() => {
    const now = new Date();
    return now.getMonth() < 3 ? now.getFullYear() - 2 : now.getFullYear() - 1;
  });
  const [deleteCustomStart, setDeleteCustomStart] = useState('');
  const [deleteCustomEnd, setDeleteCustomEnd] = useState('');
  const [deleteStatusFilter, setDeleteStatusFilter] = useState<Set<string>>(new Set(['completed', 'cancelled', 'discarded']));
  const [deletePreview, setDeletePreview] = useState<{ bookings: any[]; count: number } | null>(null);
  const [deletePreviewLoading, setDeletePreviewLoading] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [selectedBookingIds, setSelectedBookingIds] = useState<Set<number>>(new Set());
  const { confirm: confirmDelete, ConfirmDialog: DeleteConfirmDialog } = useConfirm();

  // --- Upcoming operations state ---
  const [opsData, setOpsData] = useState<{
    pickups: { count: number; items: any[] };
    returns: { count: number; items: any[] };
    overdue: { count: number; items: any[] };
  } | null>(null);
  const [opsTab, setOpsTab] = useState<'pickups' | 'returns' | 'overdue'>('pickups');
  const [opsStartDate, setOpsStartDate] = useState(() => new Date().toISOString().split('T')[0]);
  const [opsEndDate, setOpsEndDate] = useState(() => new Date().toISOString().split('T')[0]);
  const [opsQuickLabel, setOpsQuickLabel] = useState<string>('Today');

  // --- Outstanding Payments state ---
  const [outstandingData, setOutstandingData] = useState<{
    summary: { total: number; count: number; buckets: { recent: { amount: number; count: number }; medium: { amount: number; count: number }; old: { amount: number; count: number } } };
    items: any[];
  } | null>(null);
  const bucketParam = searchParams.get('bucket');
  const [outstandingBucket, setOutstandingBucket] = useState<string>(bucketParam || '');
  const [outstandingStartDate, setOutstandingStartDate] = useState('');
  const [outstandingEndDate, setOutstandingEndDate] = useState('');

  // --- Export & Share state ---
  const [exporting, setExporting] = useState(false);
  const [showEmailModal, setShowEmailModal] = useState(false);
  const [emailTo, setEmailTo] = useState('');
  const [emailSending, setEmailSending] = useState(false);
  const [showWhatsAppModal, setShowWhatsAppModal] = useState(false);
  const [whatsAppPhone, setWhatsAppPhone] = useState('');
  const [whatsAppSending, setWhatsAppSending] = useState(false);

  // --- Export helpers ---
  const getExportParams = () => {
    const params: Record<string, any> = {};
    // Use the active module's date filters
    switch (activeReport) {
      case 'ledger':
        if (ledgerFilters.start_date) params.start_date = ledgerFilters.start_date;
        if (ledgerFilters.end_date) params.end_date = ledgerFilters.end_date;
        break;
      case 'expenses':
        if (expenseFilters.start_date) params.start_date = expenseFilters.start_date;
        if (expenseFilters.end_date) params.end_date = expenseFilters.end_date;
        break;
      case 'pnl':
        if (pnlMode === 'custom') {
          if (pnlCustomStart) params.start_date = pnlCustomStart;
          if (pnlCustomEnd) params.end_date = pnlCustomEnd;
        } else {
          params.start_date = `${pnlFyYear}-04-01`;
          params.end_date = `${pnlFyYear + 1}-03-31`;
        }
        break;
      case 'booking-details':
        if (bookingDetailsFilters.pickup_from) params.start_date = bookingDetailsFilters.pickup_from;
        if (bookingDetailsFilters.pickup_to) params.end_date = bookingDetailsFilters.pickup_to;
        break;
    }
    return params;
  };

  const handleExportPdf = async () => {
    setExporting(true);
    try {
      const params = getExportParams();
      const response = await reportsApi.exportPdf(activeReport, params);
      const blob = new Blob([response.data], { type: 'application/pdf' });
      const url = window.URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${reportModules.find(m => m.key === activeReport)?.label || 'Report'}.pdf`;
      a.click();
      window.URL.revokeObjectURL(url);
      toast.success('PDF downloaded');
    } catch { toast.error('Failed to download PDF'); }
    finally { setExporting(false); }
  };

  const handleExportCsv = async () => {
    setExporting(true);
    try {
      const params = getExportParams();
      const response = await reportsApi.exportCsv(activeReport, params);
      const blob = new Blob([response.data], { type: 'text/csv' });
      const url = window.URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${reportModules.find(m => m.key === activeReport)?.label || 'Report'}.csv`;
      a.click();
      window.URL.revokeObjectURL(url);
      toast.success('CSV downloaded');
    } catch { toast.error('Failed to download CSV'); }
    finally { setExporting(false); }
  };

  const handleEmailShare = async () => {
    if (!emailTo) { toast.error('Please enter an email address'); return; }
    setEmailSending(true);
    try {
      const params = getExportParams();
      await reportsApi.shareEmail({
        module: activeReport,
        email: emailTo,
        start_date: params.start_date,
        end_date: params.end_date
      });
      toast.success(`Report sent to ${emailTo}`);
      setShowEmailModal(false);
      setEmailTo('');
    } catch (err: any) {
      toast.error(err?.response?.data?.error || 'Failed to send email');
    }
    finally { setEmailSending(false); }
  };

  const handleWhatsAppShare = async () => {
    if (!whatsAppPhone) { toast.error('Please enter a phone number'); return; }
    // Strip non-digits, ensure country code
    let phone = whatsAppPhone.replace(/\D/g, '');
    if (phone.startsWith('0')) phone = '91' + phone.slice(1);
    if (phone.length === 10) phone = '91' + phone;
    if (phone.length < 10 || phone.length > 15) { toast.error('Invalid phone number'); return; }

    setWhatsAppSending(true);
    try {
      const params = getExportParams();
      const response = await reportsApi.shareWhatsApp({
        module: activeReport,
        start_date: params.start_date,
        end_date: params.end_date
      });
      const { url, title } = response.data;
      const publicUrl = makeShareableUrl(url);
      const message = `${title} Report from Fancyano\n\nDownload PDF: ${publicUrl}`;
      const waUrl = `https://wa.me/${phone}?text=${encodeURIComponent(message)}`;
      window.open(waUrl, '_blank');
      setShowWhatsAppModal(false);
      setWhatsAppPhone('');
      toast.success('Opening WhatsApp...');
    } catch { toast.error('Failed to generate report for sharing'); }
    finally { setWhatsAppSending(false); }
  };

  // ── Data loaders ───────────────────────────────────────────────────────

  const loadLedger = useCallback(async () => {
    setLoading(true);
    try {
      const params: Record<string, any> = {};
      if (ledgerFilters.method) params.method = ledgerFilters.method;
      if (ledgerFilters.type) params.type = ledgerFilters.type;
      if (ledgerFilters.start_date) params.start_date = ledgerFilters.start_date;
      if (ledgerFilters.end_date) params.end_date = ledgerFilters.end_date;
      if (ledgerFilters.booking_id) params.booking_id = ledgerFilters.booking_id;

      const [entriesRes, summaryRes, adjRes, drawingsRes] = await Promise.all([
        reportsApi.getLedger(params),
        reportsApi.getLedgerSummary(params),
        cashAdjustmentsApi.list(),
        ownerDrawingsApi.list()
      ]);
      setLedgerEntries(entriesRes.data);
      setLedgerSummary(summaryRes.data);
      setAdjustments(adjRes.data);
      setOwnerDrawings(drawingsRes.data);
    } catch (err) {
      toast.error('Failed to load ledger data');
    } finally {
      setLoading(false);
    }
  }, [ledgerFilters]);

  const loadCashLedger = useCallback(async () => {
    setLoading(true);
    try {
      const res = await reportsApi.getCashLedger({
        start_date: cashLedgerDates.start_date,
        end_date: cashLedgerDates.end_date,
      });
      setCashLedgerData(res.data);
    } catch (err) {
      toast.error('Failed to load cash ledger');
    } finally {
      setLoading(false);
    }
  }, [cashLedgerDates]);

  const loadRental = useCallback(async () => {
    setLoading(true);
    try {
      const [summaryRes, monthlyRes] = await Promise.all([
        reportsApi.getRentalCollection(),
        reportsApi.getRentalCollectionMonthly(selectedFY)
      ]);
      setRentalSummary(summaryRes.data);
      setMonthlyRental(monthlyRes.data);
    } catch (err) {
      toast.error('Failed to load rental collection data');
    } finally {
      setLoading(false);
    }
  }, [selectedFY]);

  const loadCharges = useCallback(async () => {
    setLoading(true);
    try {
      const res = await reportsApi.getChargesSummary();
      setChargesSummary(res.data);
    } catch (err) {
      toast.error('Failed to load charges data');
    } finally {
      setLoading(false);
    }
  }, []);

  const loadDeadInventory = useCallback(async () => {
    setLoading(true);
    try {
      const [deadRes, utilRes] = await Promise.all([
        reportsApi.getDeadInventory({ min_idle_days: idleDays, lookback_months: lookbackMonths }),
        reportsApi.getInventoryUtilization(),
      ]);
      setDeadInventory(deadRes.data.dead_products);
      setTotalProducts(deadRes.data.total_products);
      setUtilization(utilRes.data);
    } catch (err) {
      toast.error('Failed to load inventory health data');
    } finally {
      setLoading(false);
    }
  }, [idleDays, lookbackMonths]);

  // Reload utilization only when both dates are set or both cleared
  useEffect(() => {
    // Skip if both are partially filled (user is still picking)
    if ((utilStartDate && !utilEndDate) || (!utilStartDate && utilEndDate)) return;
    const loadUtil = async () => {
      try {
        const params: Record<string, any> = {};
        if (utilStartDate && utilEndDate) {
          params.start_date = utilStartDate;
          params.end_date = utilEndDate;
        }
        const res = await reportsApi.getInventoryUtilization(params);
        setUtilization(res.data);
      } catch {
        // silent — main load already showed error
      }
    };
    loadUtil();
  }, [utilStartDate, utilEndDate]);

  const loadExchangeCancel = useCallback(async () => {
    setLoading(true);
    try {
      const params: Record<string, any> = {};
      if (excStartDate && excEndDate) {
        params.start_date = excStartDate;
        params.end_date = excEndDate;
      }
      const res = await reportsApi.getExchangeCancellationAnalytics(params);
      setExchangeCancelData(res.data);
    } catch {
      toast.error('Failed to load exchange/cancellation analytics');
    } finally {
      setLoading(false);
    }
  }, [excStartDate, excEndDate]);

  const loadSeasonalDemand = useCallback(async () => {
    setLoading(true);
    try {
      const res = await reportsApi.getSeasonalDemand();
      setSeasonalData(res.data);
    } catch {
      toast.error('Failed to load seasonal demand data');
    } finally {
      setLoading(false);
    }
  }, []);

  const loadSecurityDeposits = useCallback(async () => {
    setLoading(true);
    try {
      const [summaryRes, outstandingRes] = await Promise.all([
        reportsApi.getSecurityDeposits(),
        reportsApi.getSecurityDepositOutstanding()
      ]);
      setSecurityDeposits(summaryRes.data);
      setSecurityDepositOutstanding(outstandingRes.data);
    } catch (err) {
      toast.error('Failed to load security deposits');
    } finally {
      setLoading(false);
    }
  }, []);

  const loadCustomers = useCallback(async (params?: { start_date?: string; end_date?: string }) => {
    setLoading(true);
    try {
      const res = await reportsApi.getCustomers(params);
      setCustomers(res.data);
    } catch (err) {
      toast.error('Failed to load customer report');
    } finally {
      setLoading(false);
    }
  }, []);

  const loadSalesmen = useCallback(async (params?: { start_date?: string; end_date?: string }) => {
    setLoading(true);
    try {
      const res = await reportsApi.getSalesmanPerformance(params);
      setSalesmanCommissionRate(res.data.commission_rate || 5);
      setSalesmen(res.data.items || []);
    } catch (err) {
      toast.error('Failed to load salesman performance');
    } finally {
      setLoading(false);
    }
  }, []);

  const loadProducts = useCallback(async () => {
    setLoading(true);
    try {
      const res = await reportsApi.getProductPerformance();
      setProducts(res.data);
    } catch (err) {
      toast.error('Failed to load product performance');
    } finally {
      setLoading(false);
    }
  }, []);

  const loadExpenses = useCallback(async (filters?: { start_date?: string; end_date?: string }) => {
    setLoading(true);
    try {
      // Process any due recurring expenses first
      await expensesApi.processRecurring().catch(() => {});
      const params = filters || {};
      const [listRes, summaryRes, recurringRes] = await Promise.all([
        expensesApi.list(params),
        expensesApi.getSummary(params),
        expensesApi.listRecurring()
      ]);
      setExpenses(listRes.data);
      setExpenseSummary(summaryRes.data);
      setRecurringExpenses(recurringRes.data);
    } catch (err) {
      toast.error('Failed to load expenses');
    } finally {
      setLoading(false);
    }
  }, []);


  const loadPnl = useCallback(async () => {
    setLoading(true);
    try {
      let dateParams: { start_date: string; end_date: string } | undefined;
      if (pnlMode === 'custom') {
        if (!pnlCustomStart || !pnlCustomEnd) { setLoading(false); return; }
        dateParams = { start_date: pnlCustomStart, end_date: pnlCustomEnd };
        const [summaryRes, subCatRes] = await Promise.all([
          reportsApi.getPnl(dateParams),
          reportsApi.getSubCategoryRevenue(dateParams),
        ]);
        setPnlSummary(summaryRes.data);
        setPnlMonthly([]);
        setSubCategoryData(subCatRes.data);
      } else {
        const fyStart = `${pnlFyYear}-04-01`;
        const fyEnd = `${pnlFyYear + 1}-03-31`;
        dateParams = { start_date: fyStart, end_date: fyEnd };
        const [summaryRes, monthlyRes, subCatRes] = await Promise.all([
          reportsApi.getPnl(dateParams),
          reportsApi.getPnlMonthly(pnlFyYear),
          reportsApi.getSubCategoryRevenue(dateParams),
        ]);
        setPnlSummary(summaryRes.data);
        setPnlMonthly(monthlyRes.data);
        setSubCategoryData(subCatRes.data);
      }
    } catch (error) { console.error('Error loading P&L:', error); }
    finally { setLoading(false); }
  }, [pnlFyYear, pnlMode, pnlCustomStart, pnlCustomEnd]);

  // Reload P&L when FY year, mode, or custom dates change
  useEffect(() => {
    if (activeReport === 'pnl') {
      // In custom mode, only load if both dates are set
      if (pnlMode === 'custom' && (!pnlCustomStart || !pnlCustomEnd)) return;
      loadPnl();
    }
  }, [pnlFyYear, pnlMode, pnlCustomStart, pnlCustomEnd]);

  // --- Booking details loader ---
  const loadBookingDetails = useCallback(async (filters?: { pickup_from?: string; pickup_to?: string }) => {
    setLoading(true);
    try {
      const cleanParams: Record<string, string> = {};
      if (filters?.pickup_from) cleanParams.pickup_from = filters.pickup_from;
      if (filters?.pickup_to) cleanParams.pickup_to = filters.pickup_to;
      const res = await reportsApi.getBookingDetails(cleanParams);
      setBookingDetailsData(res.data);
    } catch (err) {
      toast.error('Failed to load booking details');
    } finally {
      setLoading(false);
    }
  }, []);

  // ── Load data when report changes ─────────────────────────────────────

  useEffect(() => {
    switch (activeReport) {
      case 'ledger':    loadLedger(); break;
      case 'cash-ledger': loadCashLedger(); break;
      case 'rental':    loadRental(); break;
      case 'charges':   loadCharges(); break;
      case 'dead':      loadDeadInventory(); break;
      case 'exchange-cancel': loadExchangeCancel(); break;
      case 'seasonal': loadSeasonalDemand(); break;
      case 'security':  loadSecurityDeposits(); break;
      case 'customers': loadCustomers(); break;
      case 'salesman':  loadSalesmen(); break;
      case 'products':  loadProducts(); break;
      case 'expenses':  loadExpenses(); break;
      case 'pnl':       loadPnl(); break;
      case 'booking-details': loadBookingDetails(); break;
    }
  }, [activeReport, loadLedger, loadCashLedger, loadRental, loadCharges, loadDeadInventory, loadExchangeCancel, loadSeasonalDemand, loadSecurityDeposits, loadCustomers, loadSalesmen, loadProducts, loadExpenses, loadPnl, loadBookingDetails]);

  // ── Cash adjustment actions ───────────────────────────────────────────

  const handleApproveAdjustment = async (id: number) => {
    try {
      await cashAdjustmentsApi.approve(id);
      toast.success('Adjustment approved');
      loadLedger();
    } catch (err) {
      toast.error('Failed to approve adjustment');
    }
  };

  const handleRejectAdjustment = async (id: number) => {
    try {
      await cashAdjustmentsApi.reject(id);
      toast.success('Adjustment rejected');
      loadLedger();
    } catch (err) {
      toast.error('Failed to reject adjustment');
    }
  };

  // ── Expense actions ───────────────────────────────────────────────────

  const handleDeleteExpense = async (id: number) => {
    try {
      await expensesApi.delete(id);
      toast.success('Expense deleted');
      loadExpenses();
    } catch (err) {
      toast.error('Failed to delete expense');
    }
  };

  const handleApproveExpense = async (id: number) => {
    try {
      await expensesApi.approve(id);
      toast.success('Expense approved');
      loadExpenses();
    } catch (err) {
      toast.error('Failed to approve expense');
    }
  };

  const handleRejectExpense = async (id: number) => {
    try {
      await expensesApi.reject(id);
      toast.success('Expense rejected');
      loadExpenses();
    } catch (err) {
      toast.error('Failed to reject expense');
    }
  };

  // ── Rental drill-down ─────────────────────────────────────────────────

  const loadRentalDrillDown = async (year: number, month: number, label: string) => {
    setDrillDownMonth({ year, month, label });
    setDrillDownLoading(true);
    try {
      const res = await reportsApi.getRentalCollectionBookings(year, month);
      setRentalDrillDown(res.data);
    } catch (err) {
      toast.error('Failed to load booking details');
    } finally {
      setDrillDownLoading(false);
    }
  };

  // ── Expense date filter ───────────────────────────────────────────────

  const handleExpenseDateFilter = () => {
    const filters: Record<string, string> = {};
    if (expenseFilters.start_date) filters.start_date = expenseFilters.start_date;
    if (expenseFilters.end_date) filters.end_date = expenseFilters.end_date;
    loadExpenses(filters);
  };

  const clearExpenseFilters = () => {
    setExpenseFilters({ start_date: '', end_date: '' });
    loadExpenses();
  };

  // ── Render helpers ────────────────────────────────────────────────────

  const renderSummaryCard = (title: string, value: string, subtitle?: string, color = 'text-gray-900') => (
    <div className="bg-white rounded-xl shadow-sm border border-gray-100 p-5">
      <p className="text-sm font-medium text-gray-500 mb-1">{title}</p>
      <p className={`text-2xl font-bold ${color}`}>{value}</p>
      {subtitle && <p className="text-xs text-gray-400 mt-1">{subtitle}</p>}
    </div>
  );

  // ── Financial Ledger Panel ────────────────────────────────────────────

  const renderLedger = () => (
    <div className="space-y-6">
      {/* Summary Cards */}
      {ledgerSummary && (
        <div className="grid grid-cols-1 sm:grid-cols-5 gap-4">
          {renderSummaryCard('Total Credits', fmt(ledgerSummary.total_credits), 'Money In', 'text-green-600')}
          {renderSummaryCard('Total Debits', fmt(ledgerSummary.total_debits), 'Refunds', 'text-red-600')}
          {renderSummaryCard('Shop Cash Expenses', fmt(ledgerSummary.total_expenses || 0), 'Cash outflows', 'text-orange-600')}
          {renderSummaryCard('Cash Adjustments', fmt(ledgerSummary.total_adjustments || 0), ledgerSummary.total_adjustments >= 0 ? 'Surplus' : 'Shortage', ledgerSummary.total_adjustments >= 0 ? 'text-emerald-600' : 'text-amber-600')}
          {renderSummaryCard('Net Balance', fmt(ledgerSummary.net_balance), 'Actual cash position', 'text-blue-600')}
        </div>
      )}

      {/* Method Breakdown */}
      {ledgerSummary && ledgerSummary.method_breakdown.length > 0 && (
        <div className="bg-white rounded-xl shadow-sm border border-gray-100 p-5">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between mb-4 gap-2">
            <h3 className="text-sm font-semibold text-gray-700">Payment Method Breakdown</h3>
            <div className="flex items-center gap-2 flex-wrap">
              <span className="text-xs text-gray-400">
                {ledgerFilters.start_date === ledgerFilters.end_date
                  ? fmtDate(ledgerFilters.start_date)
                  : `${fmtDate(ledgerFilters.start_date)} – ${fmtDate(ledgerFilters.end_date)}`}
              </span>
              <input
                type="date"
                value={ledgerFilters.start_date}
                onChange={e => setLedgerFilters(f => ({ ...f, start_date: e.target.value }))}
                max={ledgerFilters.end_date || getToday()}
                className="px-2 py-1 border border-gray-200 rounded-md text-xs focus:outline-none focus:ring-1 focus:ring-red-500"
              />
              <span className="text-xs text-gray-400">to</span>
              <input
                type="date"
                value={ledgerFilters.end_date}
                onChange={e => setLedgerFilters(f => ({ ...f, end_date: e.target.value }))}
                min={ledgerFilters.start_date}
                max={getToday()}
                className="px-2 py-1 border border-gray-200 rounded-md text-xs focus:outline-none focus:ring-1 focus:ring-red-500"
              />
              {(ledgerFilters.start_date !== getToday() || ledgerFilters.end_date !== getToday()) && (
                <button
                  onClick={() => setLedgerFilters(f => ({ ...f, start_date: getToday(), end_date: getToday() }))}
                  className="text-xs text-red-500 hover:text-red-700 font-medium"
                >
                  Reset to Today
                </button>
              )}
            </div>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            {ledgerSummary.method_breakdown.map(m => (
              <div key={m.method} className="bg-gray-50 rounded-lg p-3 text-center">
                <p className="text-xs font-medium text-gray-500 mb-2">{m.method}</p>
                <p className="text-sm font-bold text-green-600">{fmt(m.credits)}</p>
                <p className="text-[10px] text-gray-400">Collected</p>
                {m.debits > 0 && (
                  <>
                    <p className="text-xs text-red-500 mt-1">-{fmt(m.debits)}</p>
                    <p className="text-[10px] text-gray-400">Refunds</p>
                  </>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* View Toggle */}
      <div className="flex items-center gap-2">
        <button
          onClick={() => setLedgerView('transactions')}
          className={`px-4 py-2 rounded-lg text-sm font-medium transition-colors ${
            ledgerView === 'transactions' ? 'bg-red-600 text-white' : 'bg-gray-100 text-gray-700 hover:bg-gray-200'
          }`}
        >
          Transactions
        </button>
        <button
          onClick={() => setLedgerView('adjustments')}
          className={`px-4 py-2 rounded-lg text-sm font-medium transition-colors ${
            ledgerView === 'adjustments' ? 'bg-red-600 text-white' : 'bg-gray-100 text-gray-700 hover:bg-gray-200'
          }`}
        >
          Cash Adjustments
          {adjustments.filter(a => a.approval_status === 'pending').length > 0 && (
            <span className="ml-2 bg-yellow-400 text-yellow-900 text-xs px-2 py-0.5 rounded-full">
              {adjustments.filter(a => a.approval_status === 'pending').length}
            </span>
          )}
        </button>
        <button
          onClick={() => setLedgerView('drawings')}
          className={`px-4 py-2 rounded-lg text-sm font-medium transition-colors ${
            ledgerView === 'drawings' ? 'bg-red-600 text-white' : 'bg-gray-100 text-gray-700 hover:bg-gray-200'
          }`}
        >
          Owner Drawings
        </button>
      </div>

      {/* Filters (for transactions view) */}
      {ledgerView === 'transactions' && (
        <div className="bg-white rounded-xl shadow-sm border border-gray-100 p-4">
          <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
            <select
              value={ledgerFilters.method}
              onChange={e => setLedgerFilters(f => ({ ...f, method: e.target.value }))}
              className="px-3 py-2 border border-gray-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-red-500"
            >
              <option value="">All Methods</option>
              <option value="Cash">Cash</option>
              <option value="Online">Online</option>
              <option value="Card">Card</option>
              <option value="UPI">UPI</option>
            </select>
            <select
              value={ledgerFilters.type}
              onChange={e => setLedgerFilters(f => ({ ...f, type: e.target.value }))}
              className="px-3 py-2 border border-gray-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-red-500"
            >
              <option value="">All Types</option>
              <option value="credit">Credit (Payment)</option>
              <option value="debit">Debit (Refund)</option>
            </select>
            <div className="sm:col-span-2">
              <DateRangePicker
                label="📅 Date Range"
                startDate={ledgerFilters.start_date}
                endDate={ledgerFilters.end_date}
                onStartDateChange={(date) => setLedgerFilters(f => ({ ...f, start_date: date }))}
                onEndDateChange={(date) => setLedgerFilters(f => ({ ...f, end_date: date }))}
                minDate="2000-01-01"
                maxDate={new Date().toISOString().split('T')[0]}
                compact
                startLabel="Start Date"
                endLabel="End Date"
              />
            </div>
            <input
              type="text"
              value={ledgerFilters.booking_id}
              onChange={e => setLedgerFilters(f => ({ ...f, booking_id: e.target.value }))}
              className="px-3 py-2 border border-gray-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-red-500"
              placeholder="Booking ID"
            />
          </div>
          <div className="flex justify-end mt-3">
            <button
              onClick={() => { setLedgerFilters({ method: '', type: '', start_date: getToday(), end_date: getToday(), booking_id: '' }); loadLedger(); }}
              className="px-3 py-1.5 text-xs text-gray-600 hover:text-red-600 font-medium transition-colors"
            >
              Clear Filters
            </button>
          </div>
        </div>
      )}

      {/* Cash Adjustment Button */}
      {ledgerView === 'adjustments' && (
        <div className="flex justify-end">
          <button
            onClick={() => setShowAdjustmentModal(true)}
            className="px-4 py-2 bg-red-600 text-white rounded-lg text-sm font-medium hover:bg-red-700 transition-colors"
          >
            + New Adjustment
          </button>
        </div>
      )}

      {/* Cash Adjustment Modal */}
      {showAdjustmentModal && (
        <CashAdjustmentFormModal
          onClose={() => setShowAdjustmentModal(false)}
          onSuccess={loadLedger}
          userName=""
        />
      )}

      {/* Transactions Table */}
      {ledgerView === 'transactions' && (
        <div className="bg-white rounded-xl shadow-sm border border-gray-100 overflow-hidden">
          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-gray-200">
              <thead className="bg-gray-50">
                <tr>
                  <th className="px-4 py-3 text-left text-xs font-semibold text-gray-600">Date</th>
                  <th className="px-4 py-3 text-left text-xs font-semibold text-gray-600">Booking</th>
                  <th className="px-4 py-3 text-left text-xs font-semibold text-gray-600">Customer</th>
                  <th className="px-4 py-3 text-left text-xs font-semibold text-gray-600">Type</th>
                  <th className="px-4 py-3 text-left text-xs font-semibold text-gray-600">Method</th>
                  <th className="px-4 py-3 text-right text-xs font-semibold text-gray-600">Amount</th>
                  <th className="px-4 py-3 text-left text-xs font-semibold text-gray-600">Category</th>
                  <th className="px-4 py-3 text-left text-xs font-semibold text-gray-600">Recorded By</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {ledgerEntries.length === 0 ? (
                  <tr><td colSpan={8} className="px-4 py-8 text-center text-gray-400">No transactions found</td></tr>
                ) : ledgerEntries.map(entry => (
                  <tr key={entry.id} className="hover:bg-gray-50 transition-colors">
                    <td className="px-4 py-3 text-sm text-gray-700">{fmtDate(entry.transaction_date)}</td>
                    <td className="px-4 py-3 text-sm font-medium text-blue-600">
                      {entry.type === 'expense' || entry.type === 'adjustment' ? <span className="text-gray-400 italic">—</span> : `#${entry.booking_id}`}
                    </td>
                    <td className="px-4 py-3 text-sm text-gray-700">
                      {entry.type === 'expense' || entry.type === 'adjustment' ? (entry.notes || '—') : (entry.customer_name || '—')}
                    </td>
                    <td className="px-4 py-3">
                      <span className={`inline-block px-2 py-0.5 rounded-full text-xs font-medium ${
                        entry.type === 'payment' ? 'bg-green-100 text-green-700' :
                        entry.type === 'expense' ? 'bg-orange-100 text-orange-700' :
                        entry.type === 'adjustment' ? 'bg-blue-100 text-blue-700' :
                        'bg-red-100 text-red-700'
                      }`}>
                        {entry.type === 'payment' ? 'Credit' : entry.type === 'expense' ? 'Expense' : entry.type === 'adjustment' ? 'Adjustment' : 'Debit'}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-sm text-gray-700">{entry.method}</td>
                    <td className={`px-4 py-3 text-sm font-semibold text-right ${
                      entry.type === 'payment' ? 'text-green-600' :
                      entry.type === 'adjustment' && entry.amount > 0 ? 'text-green-600' :
                      'text-red-600'
                    }`}>
                      {entry.type === 'payment' ? '+' : entry.type === 'adjustment' ? (entry.amount > 0 ? '+' : '') : '-'}{fmt(Math.abs(entry.amount))}
                    </td>
                    <td className="px-4 py-3 text-sm text-gray-500" title={
                      entry.charge_breakdown
                        ? Object.entries(entry.charge_breakdown).map(([k, v]) => `${chargeLabel(k)}: ${fmt(v)}`).join(', ')
                        : ''
                    }>
                      {entry.type === 'expense' || entry.type === 'adjustment'
                        ? '—'
                        : entry.charge_breakdown
                          ? Object.keys(entry.charge_breakdown).map(k => chargeLabel(k)).join(', ')
                          : '—'}
                    </td>
                    <td className="px-4 py-3 text-sm text-gray-500">{entry.recorded_by || '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Adjustments Table */}
      {ledgerView === 'adjustments' && (
        <div className="bg-white rounded-xl shadow-sm border border-gray-100 overflow-hidden">
          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-gray-200">
              <thead className="bg-gray-50">
                <tr>
                  <th className="px-4 py-3 text-left text-xs font-semibold text-gray-600">Date</th>
                  <th className="px-4 py-3 text-left text-xs font-semibold text-gray-600">Reason</th>
                  <th className="px-4 py-3 text-right text-xs font-semibold text-gray-600">Amount</th>
                  <th className="px-4 py-3 text-left text-xs font-semibold text-gray-600">Status</th>
                  <th className="px-4 py-3 text-left text-xs font-semibold text-gray-600">Recorded By</th>
                  <th className="px-4 py-3 text-left text-xs font-semibold text-gray-600">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {adjustments.length === 0 ? (
                  <tr><td colSpan={6} className="px-4 py-8 text-center text-gray-400">No adjustments found</td></tr>
                ) : adjustments.map(adj => (
                  <tr key={adj.id} className="hover:bg-gray-50 transition-colors">
                    <td className="px-4 py-3 text-sm text-gray-700">{fmtDate(adj.adjustment_date)}</td>
                    <td className="px-4 py-3 text-sm text-gray-700">{adj.reason}</td>
                    <td className={`px-4 py-3 text-sm font-semibold text-right ${
                      adj.amount > 0 ? 'text-green-600' : 'text-red-600'
                    }`}>
                      {adj.amount > 0 ? '+' : ''}{fmt(adj.amount)}
                    </td>
                    <td className="px-4 py-3">
                      <span className={`inline-block px-2 py-0.5 rounded-full text-xs font-medium ${
                        adj.approval_status === 'approved' ? 'bg-green-100 text-green-700' :
                        adj.approval_status === 'pending' ? 'bg-yellow-100 text-yellow-700' :
                        'bg-red-100 text-red-700'
                      }`}>
                        {adj.approval_status}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-sm text-gray-500">{adj.recorded_by}</td>
                    <td className="px-4 py-3">
                      {adj.approval_status === 'pending' && (
                        <div className="flex gap-2">
                          <button
                            onClick={() => handleApproveAdjustment(adj.id)}
                            className="px-3 py-1 bg-green-500 text-white rounded text-xs font-medium hover:bg-green-600 transition-colors"
                          >
                            Approve
                          </button>
                          <button
                            onClick={() => handleRejectAdjustment(adj.id)}
                            className="px-3 py-1 bg-red-500 text-white rounded text-xs font-medium hover:bg-red-600 transition-colors"
                          >
                            Reject
                          </button>
                        </div>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Owner Drawings View */}
      {ledgerView === 'drawings' && (
        <>
          <div className="flex justify-end">
            <button
              onClick={() => setShowDrawingModal(true)}
              className="px-4 py-2 bg-red-600 text-white rounded-lg text-sm font-medium hover:bg-red-700 transition-colors"
            >
              + Add Drawing
            </button>
          </div>
          <div className="bg-white rounded-xl shadow-sm border border-gray-100 overflow-hidden">
            <div className="overflow-x-auto">
              <table className="min-w-full divide-y divide-gray-200">
                <thead className="bg-gray-50">
                  <tr>
                    <th className="px-4 py-3 text-left text-xs font-semibold text-gray-600">Date</th>
                    <th className="px-4 py-3 text-left text-xs font-semibold text-gray-600">Description</th>
                    <th className="px-4 py-3 text-right text-xs font-semibold text-gray-600">Amount</th>
                    <th className="px-4 py-3 text-left text-xs font-semibold text-gray-600">Recorded By</th>
                    <th className="px-4 py-3 text-center text-xs font-semibold text-gray-600">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100">
                  {ownerDrawings.length === 0 ? (
                    <tr><td colSpan={5} className="px-4 py-8 text-center text-gray-400">No owner drawings found</td></tr>
                  ) : ownerDrawings.map(d => (
                    <tr key={d.id} className="hover:bg-gray-50 transition-colors">
                      <td className="px-4 py-3 text-sm text-gray-700">{fmtDate(d.drawing_date)}</td>
                      <td className="px-4 py-3 text-sm text-gray-700">{d.description || '—'}</td>
                      <td className="px-4 py-3 text-sm text-right font-semibold text-red-600">{fmt(d.amount)}</td>
                      <td className="px-4 py-3 text-sm text-gray-500">{d.recorded_by}</td>
                      <td className="px-4 py-3 text-center">
                        <button
                          onClick={async () => {
                            if (!confirm('Delete this drawing entry?')) return;
                            try {
                              await ownerDrawingsApi.delete(d.id);
                              toast.success('Drawing deleted');
                              loadLedger();
                            } catch {
                              toast.error('Failed to delete');
                            }
                          }}
                          className="text-xs text-red-500 hover:text-red-700 font-medium"
                        >
                          Delete
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {ownerDrawings.length > 0 && (
              <div className="px-4 py-3 bg-gray-50 border-t border-gray-200 text-right">
                <span className="text-sm text-gray-500">Total: </span>
                <span className="text-sm font-bold text-red-600">
                  {fmt(ownerDrawings.reduce((sum, d) => sum + d.amount, 0))}
                </span>
              </div>
            )}
          </div>
        </>
      )}

      {/* Owner Drawing Modal */}
      {showDrawingModal && (
        <div className="fixed inset-0 bg-black/40 flex items-center justify-center z-50">
          <div className="bg-white rounded-xl shadow-lg p-6 w-full max-w-sm mx-4">
            <h3 className="text-lg font-semibold text-gray-800 mb-4">Record Owner Drawing</h3>
            <div className="space-y-3">
              <div>
                <label className="block text-xs text-gray-500 mb-1">Amount (₹)</label>
                <input
                  type="number"
                  value={drawingForm.amount}
                  onChange={e => setDrawingForm(f => ({ ...f, amount: e.target.value }))}
                  placeholder="e.g. 25000"
                  className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-red-500"
                  autoFocus
                />
              </div>
              <div>
                <label className="block text-xs text-gray-500 mb-1">Description</label>
                <input
                  type="text"
                  value={drawingForm.description}
                  onChange={e => setDrawingForm(f => ({ ...f, description: e.target.value }))}
                  placeholder="e.g. October salary, Personal expense"
                  className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-red-500"
                />
              </div>
              <div>
                <label className="block text-xs text-gray-500 mb-1">Date</label>
                <input
                  type="date"
                  value={drawingForm.drawing_date}
                  onChange={e => setDrawingForm(f => ({ ...f, drawing_date: e.target.value }))}
                  className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-red-500"
                />
              </div>
            </div>
            <div className="flex justify-end gap-2 mt-4">
              <button
                onClick={() => { setShowDrawingModal(false); setDrawingForm({ amount: '', description: '', drawing_date: new Date().toISOString().split('T')[0] }); }}
                className="px-4 py-2 text-sm text-gray-600 hover:text-gray-800"
              >
                Cancel
              </button>
              <button
                onClick={async () => {
                  const amt = parseInt(drawingForm.amount);
                  if (!amt || amt <= 0) { toast.error('Enter a valid amount'); return; }
                  try {
                    await ownerDrawingsApi.create({
                      amount: amt,
                      description: drawingForm.description || undefined,
                      drawing_date: drawingForm.drawing_date || undefined,
                    });
                    toast.success(`Drawing of ${fmt(amt)} recorded`);
                    setShowDrawingModal(false);
                    setDrawingForm({ amount: '', description: '', drawing_date: new Date().toISOString().split('T')[0] });
                    loadLedger();
                  } catch {
                    toast.error('Failed to record drawing');
                  }
                }}
                className="px-4 py-2 bg-red-600 text-white rounded-lg text-sm font-medium hover:bg-red-700 transition-colors"
              >
                Save
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );

  // ── Shop Cash Ledger Panel ─────────────────────────────────────────────

  const handleSetOpeningBalance = async () => {
    const amount = parseInt(openingBalanceInput);
    if (isNaN(amount) || amount < 0) {
      toast.error('Please enter a valid amount');
      return;
    }
    try {
      await reportsApi.setCashOpeningBalance(amount);
      toast.success(`Opening balance set to ₹${amount.toLocaleString('en-IN')}`);
      setShowOpeningBalanceModal(false);
      setOpeningBalanceInput('');
      loadCashLedger();
    } catch {
      toast.error('Failed to set opening balance');
    }
  };

  const renderCashLedger = () => (
    <div className="space-y-6">
      {/* Header with opening balance and date controls */}
      <div className="bg-white rounded-xl shadow-sm border border-gray-100 p-5">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div>
            <h3 className="text-sm font-semibold text-gray-700">Shop Cash Ledger</h3>
            <p className="text-xs text-gray-400 mt-1">
              {cashLedgerData?.opening_balance_date
                ? `Opening balance set on ${fmtDate(cashLedgerData.opening_balance_date)}`
                : 'No opening balance set'}
            </p>
          </div>
          <div className="flex items-center gap-2 flex-wrap">
            <input
              type="date"
              value={cashLedgerDates.start_date}
              onChange={e => setCashLedgerDates(d => ({ ...d, start_date: e.target.value }))}
              max={cashLedgerDates.end_date || getToday()}
              className="px-2 py-1.5 border border-gray-200 rounded-md text-xs focus:outline-none focus:ring-1 focus:ring-red-500"
            />
            <span className="text-xs text-gray-400">to</span>
            <input
              type="date"
              value={cashLedgerDates.end_date}
              onChange={e => setCashLedgerDates(d => ({ ...d, end_date: e.target.value }))}
              min={cashLedgerDates.start_date}
              max={getToday()}
              className="px-2 py-1.5 border border-gray-200 rounded-md text-xs focus:outline-none focus:ring-1 focus:ring-red-500"
            />
            {(cashLedgerDates.start_date !== getToday() || cashLedgerDates.end_date !== getToday()) && (
              <button
                onClick={() => setCashLedgerDates({ start_date: getToday(), end_date: getToday() })}
                className="text-xs text-red-500 hover:text-red-700 font-medium"
              >
                Today
              </button>
            )}
            <button
              onClick={() => {
                setOpeningBalanceInput(cashLedgerData?.opening_balance?.toString() || '');
                setShowOpeningBalanceModal(true);
              }}
              className="px-3 py-1.5 bg-blue-50 text-blue-700 rounded-lg text-xs font-medium hover:bg-blue-100 transition-colors"
            >
              Set Opening Balance
            </button>
          </div>
        </div>
      </div>

      {/* Summary Cards */}
      {cashLedgerData && (
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
          {renderSummaryCard('Opening Balance', fmt(cashLedgerData.opening_balance), cashLedgerDates.start_date === getToday() ? 'Today' : fmtDate(cashLedgerDates.start_date), 'text-gray-700')}
          {renderSummaryCard('Total Credits', fmt(cashLedgerData.total_credits), 'Cash In', 'text-green-600')}
          {renderSummaryCard('Total Debits', fmt(cashLedgerData.total_debits), 'Cash Out', 'text-red-600')}
          {renderSummaryCard('Closing Balance', fmt(cashLedgerData.closing_balance), cashLedgerDates.end_date === getToday() ? 'Current Cash' : fmtDate(cashLedgerDates.end_date), 'text-blue-600')}
        </div>
      )}

      {/* Ledger Table */}
      {cashLedgerData && (
        <div className="bg-white rounded-xl shadow-sm border border-gray-100 overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="bg-gray-50 border-b border-gray-200">
                  <th className="text-left px-4 py-3 text-xs font-semibold text-gray-500 uppercase">Date</th>
                  <th className="text-left px-4 py-3 text-xs font-semibold text-gray-500 uppercase">Narration</th>
                  <th className="text-right px-4 py-3 text-xs font-semibold text-gray-500 uppercase">Credit</th>
                  <th className="text-right px-4 py-3 text-xs font-semibold text-gray-500 uppercase">Debit</th>
                  <th className="text-right px-4 py-3 text-xs font-semibold text-gray-500 uppercase">Balance</th>
                </tr>
              </thead>
              <tbody>
                {/* Opening balance row */}
                <tr className="bg-blue-50 border-b border-blue-100">
                  <td className="px-4 py-2.5 text-xs text-gray-600">
                    {cashLedgerDates.start_date === getToday() ? 'Today' : fmtDate(cashLedgerDates.start_date)}
                  </td>
                  <td className="px-4 py-2.5 text-xs font-medium text-blue-700">Opening Balance</td>
                  <td className="px-4 py-2.5 text-right"></td>
                  <td className="px-4 py-2.5 text-right"></td>
                  <td className="px-4 py-2.5 text-right text-xs font-bold text-blue-700">
                    {fmt(cashLedgerData.opening_balance)}
                  </td>
                </tr>
                {/* Transaction rows */}
                {cashLedgerData.entries.map((entry: any, idx: number) => (
                  <tr key={idx} className="border-b border-gray-100 hover:bg-gray-50 transition-colors">
                    <td className="px-4 py-2.5 text-xs text-gray-500 whitespace-nowrap">{fmtDate(entry.date)}</td>
                    <td className="px-4 py-2.5 text-xs text-gray-700">
                      <span className={`inline-block w-2 h-2 rounded-full mr-2 ${
                        entry.source === 'payment' ? 'bg-green-400'
                          : entry.source === 'refund' ? 'bg-red-400'
                          : entry.source === 'expense' ? 'bg-orange-400'
                          : entry.source === 'drawing' ? 'bg-indigo-400'
                          : 'bg-purple-400'
                      }`}></span>
                      {entry.narration}
                    </td>
                    <td className="px-4 py-2.5 text-right text-xs font-medium text-green-600">
                      {entry.credit ? fmt(entry.credit) : ''}
                    </td>
                    <td className="px-4 py-2.5 text-right text-xs font-medium text-red-600">
                      {entry.debit ? fmt(entry.debit) : ''}
                    </td>
                    <td className="px-4 py-2.5 text-right text-xs font-semibold text-gray-800">
                      {fmt(entry.balance)}
                    </td>
                  </tr>
                ))}
                {/* Closing balance row */}
                <tr className="bg-blue-50 border-t-2 border-blue-200">
                  <td className="px-4 py-2.5 text-xs text-gray-600">
                    {cashLedgerDates.end_date === getToday() ? 'Today' : fmtDate(cashLedgerDates.end_date)}
                  </td>
                  <td className="px-4 py-2.5 text-xs font-medium text-blue-700">Closing Balance</td>
                  <td className="px-4 py-2.5 text-right text-xs font-bold text-green-600">
                    {fmt(cashLedgerData.total_credits)}
                  </td>
                  <td className="px-4 py-2.5 text-right text-xs font-bold text-red-600">
                    {fmt(cashLedgerData.total_debits)}
                  </td>
                  <td className="px-4 py-2.5 text-right text-xs font-bold text-blue-700">
                    {fmt(cashLedgerData.closing_balance)}
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
          {cashLedgerData.entries.length === 0 && (
            <div className="text-center py-8 text-gray-400 text-sm">No cash transactions for this period</div>
          )}
        </div>
      )}

      {/* Legend */}
      <div className="flex gap-4 text-xs text-gray-500 flex-wrap">
        <span><span className="inline-block w-2 h-2 rounded-full bg-green-400 mr-1"></span>Cash Payment</span>
        <span><span className="inline-block w-2 h-2 rounded-full bg-red-400 mr-1"></span>Cash Refund</span>
        <span><span className="inline-block w-2 h-2 rounded-full bg-orange-400 mr-1"></span>Shop Expense</span>
        <span><span className="inline-block w-2 h-2 rounded-full bg-purple-400 mr-1"></span>Cash Adjustment</span>
        <span><span className="inline-block w-2 h-2 rounded-full bg-indigo-400 mr-1"></span>Owner Drawing</span>
      </div>

      {/* Opening Balance Modal */}
      {showOpeningBalanceModal && (
        <div className="fixed inset-0 bg-black/40 flex items-center justify-center z-50">
          <div className="bg-white rounded-xl shadow-lg p-6 w-full max-w-sm mx-4">
            <h3 className="text-lg font-semibold text-gray-800 mb-2">Set Opening Cash Balance</h3>
            <p className="text-xs text-gray-500 mb-4">
              Enter the current physical cash count in the shop. This becomes the starting point for the ledger from today.
            </p>
            <div className="flex items-center gap-2 mb-4">
              <span className="text-gray-500 text-sm">₹</span>
              <input
                type="number"
                value={openingBalanceInput}
                onChange={e => setOpeningBalanceInput(e.target.value)}
                placeholder="e.g. 27170"
                className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-red-500"
                autoFocus
              />
            </div>
            <div className="flex justify-end gap-2">
              <button
                onClick={() => setShowOpeningBalanceModal(false)}
                className="px-4 py-2 text-sm text-gray-600 hover:text-gray-800"
              >
                Cancel
              </button>
              <button
                onClick={handleSetOpeningBalance}
                className="px-4 py-2 bg-red-600 text-white rounded-lg text-sm font-medium hover:bg-red-700 transition-colors"
              >
                Save
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );

  // ── Rental Collection Panel ───────────────────────────────────────────

  const renderRental = () => (
    <div className="space-y-6">
      {rentalSummary && (
        <div className="grid grid-cols-1 sm:grid-cols-4 gap-4">
          {renderSummaryCard('Rent Due', fmt(rentalSummary.rent_due), 'Total expected', 'text-gray-900')}
          {renderSummaryCard('Rent Collected', fmt(rentalSummary.rent_collected), 'Actually received', 'text-green-600')}
          {renderSummaryCard('Outstanding', fmt(rentalSummary.outstanding), 'Pending payment', 'text-red-600')}
          {renderSummaryCard('Collection %', `${rentalSummary.collection_pct}%`, 'Collection rate', 'text-blue-600')}
        </div>
      )}

      {/* FY selector */}
      <div className="flex items-center justify-between">
        <h3 className="text-lg font-semibold text-gray-800">Monthly Breakdown</h3>
        <select
          value={selectedFY}
          onChange={e => setSelectedFY(parseInt(e.target.value))}
          className="px-4 py-2 border border-gray-300 rounded-lg text-sm bg-white focus:outline-none focus:ring-2 focus:ring-red-500"
        >
          {Array.from({ length: 5 }, (_, i) => {
            const year = new Date().getFullYear() - i;
            return (
              <option key={year} value={year}>
                FY {year}-{(year + 1).toString().slice(-2)}
              </option>
            );
          })}
        </select>
      </div>

      {/* Monthly table */}
      <div className="bg-white rounded-xl shadow-sm border border-gray-100 overflow-hidden">
        <div className="overflow-x-auto">
          <table className="min-w-full divide-y divide-gray-200">
            <thead className="bg-gray-50">
              <tr>
                <th className="px-4 py-3 text-left text-xs font-semibold text-gray-600">Month</th>
                <th className="px-4 py-3 text-right text-xs font-semibold text-gray-600">Rent Due</th>
                <th className="px-4 py-3 text-right text-xs font-semibold text-gray-600">Collected</th>
                <th className="px-4 py-3 text-right text-xs font-semibold text-gray-600">Outstanding</th>
                <th className="px-4 py-3 text-right text-xs font-semibold text-gray-600">Collection %</th>
                <th className="px-4 py-3 text-center text-xs font-semibold text-gray-600"></th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {monthlyRental.length === 0 ? (
                <tr><td colSpan={6} className="px-4 py-8 text-center text-gray-400">No data for this FY</td></tr>
              ) : monthlyRental.map(m => (
                <tr
                  key={m.month_label}
                  className="hover:bg-red-50 transition-colors cursor-pointer"
                  onClick={() => loadRentalDrillDown(m.year, m.month_num, m.month_label)}
                >
                  <td className="px-4 py-3 text-sm font-medium text-red-600 underline">{m.month_label}</td>
                  <td className="px-4 py-3 text-sm text-right text-gray-700">{fmt(m.rent_due)}</td>
                  <td className="px-4 py-3 text-sm text-right text-green-600 font-medium">{fmt(m.rent_collected)}</td>
                  <td className="px-4 py-3 text-sm text-right text-red-600">{fmt(m.outstanding)}</td>
                  <td className="px-4 py-3 text-sm text-right">
                    <span className={`font-medium ${m.collection_pct >= 90 ? 'text-green-600' : m.collection_pct >= 70 ? 'text-yellow-600' : 'text-red-600'}`}>
                      {m.collection_pct}%
                    </span>
                  </td>
                  <td className="px-4 py-3 text-sm text-center">
                    <span className="text-gray-400 text-xs">▶ View</span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Booking-level drill-down */}
      {drillDownMonth && (
        <div className="bg-white rounded-xl shadow-sm border border-gray-100 overflow-hidden">
          <div className="flex items-center justify-between px-5 py-4 border-b border-gray-100 bg-gray-50">
            <h3 className="text-sm font-semibold text-gray-800">
              📋 Booking Details — {drillDownMonth.label}
            </h3>
            <button onClick={() => { setDrillDownMonth(null); setRentalDrillDown([]); }} className="text-xs text-gray-500 hover:text-red-600 font-medium">
              ✕ Close
            </button>
          </div>
          {drillDownLoading ? (
            <div className="flex items-center justify-center py-10">
              <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-red-600"></div>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="min-w-full divide-y divide-gray-200">
                <thead className="bg-gray-50">
                  <tr>
                    <th className="px-4 py-3 text-left text-xs font-semibold text-gray-600">Booking ID</th>
                    <th className="px-4 py-3 text-left text-xs font-semibold text-gray-600">Customer</th>
                    <th className="px-4 py-3 text-left text-xs font-semibold text-gray-600">Products</th>
                    <th className="px-4 py-3 text-right text-xs font-semibold text-gray-600">Rent Due</th>
                    <th className="px-4 py-3 text-right text-xs font-semibold text-gray-600">Paid</th>
                    <th className="px-4 py-3 text-right text-xs font-semibold text-gray-600">Pending</th>
                    <th className="px-4 py-3 text-center text-xs font-semibold text-gray-600">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100">
                  {rentalDrillDown.length === 0 ? (
                    <tr><td colSpan={7} className="px-4 py-8 text-center text-gray-400">No bookings for this month</td></tr>
                  ) : rentalDrillDown.map((b: any) => (
                    <tr key={b.booking_id} className="hover:bg-gray-50 transition-colors">
                      <td className="px-4 py-3 text-sm">
                        <Link
                          href={`/bookings/${b.booking_id}`}
                          className="text-red-600 hover:text-red-800 font-semibold underline"
                        >
                          #{b.booking_id}
                        </Link>
                      </td>
                      <td className="px-4 py-3 text-sm font-medium text-gray-900">{b.customer_name || '—'}</td>
                      <td className="px-4 py-3 text-sm text-gray-500">
                        {Array.isArray(b.products) ? b.products.map((p: any) => p.code || p.name).join(', ') : '—'}
                      </td>
                      <td className="px-4 py-3 text-sm text-right text-gray-700">{fmt(b.rent_due)}</td>
                      <td className="px-4 py-3 text-sm text-right text-green-600 font-medium">{fmt(b.rent_paid)}</td>
                      <td className="px-4 py-3 text-sm text-right font-semibold text-red-600">{fmt(b.rent_due - b.rent_paid)}</td>
                      <td className="px-4 py-3 text-sm text-center">
                        <span className={`px-2 py-1 rounded-full text-xs font-medium ${
                          b.payment_status === 'Fully Paid' ? 'bg-green-100 text-green-700' :
                          b.payment_status === 'Partial' ? 'bg-yellow-100 text-yellow-700' :
                          'bg-red-100 text-red-700'
                        }`}>
                          {b.payment_status}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
    </div>
  );

  // ── Charges & Penalties Panel ─────────────────────────────────────────

  const renderCharges = () => {
    const totalCharges = chargesSummary.reduce((s, r) => s + r.total_amount, 0);
    const totalCount = chargesSummary.reduce((s, r) => s + r.count, 0);

    return (
      <div className="space-y-6">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          {renderSummaryCard('Total Charges', fmt(totalCharges), `${totalCount} charges total`, 'text-red-600')}
          {renderSummaryCard('Charge Types', `${chargesSummary.length}`, 'Active penalty categories', 'text-gray-900')}
        </div>

        <div className="bg-white rounded-xl shadow-sm border border-gray-100 overflow-hidden">
          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-gray-200">
              <thead className="bg-gray-50">
                <tr>
                  <th className="px-4 py-3 text-left text-xs font-semibold text-gray-600">Charge Type</th>
                  <th className="px-4 py-3 text-right text-xs font-semibold text-gray-600">Count</th>
                  <th className="px-4 py-3 text-right text-xs font-semibold text-gray-600">Total Amount</th>
                  <th className="px-4 py-3 text-right text-xs font-semibold text-gray-600">Avg Per Charge</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {chargesSummary.length === 0 ? (
                  <tr><td colSpan={4} className="px-4 py-8 text-center text-gray-400">No charges found</td></tr>
                ) : chargesSummary.map(row => (
                  <tr key={row.charge_type} className="hover:bg-gray-50 transition-colors">
                    <td className="px-4 py-3 text-sm font-medium text-gray-700">{chargeLabel(row.charge_type)}</td>
                    <td className="px-4 py-3 text-sm text-right text-gray-700">{row.count}</td>
                    <td className="px-4 py-3 text-sm text-right font-semibold text-red-600">{fmt(row.total_amount)}</td>
                    <td className="px-4 py-3 text-sm text-right text-gray-500">
                      {row.count > 0 ? fmt(Math.round(row.total_amount / row.count)) : '—'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    );
  };

  // ── Dead Inventory Panel ──────────────────────────────────────────────

  // ── Inventory Health Panel (merged dead inventory + utilization) ──────

  const applyDiscount = async (productId: number, newRent: number) => {
    try {
      await apiWrapper.client.patch(`/products/${productId}/rent`, { rent: newRent });
      toast.success('Rent updated to ' + fmt(newRent));
      setDiscountProductId(null);
      setDiscountRent('');
      loadDeadInventory();
    } catch {
      toast.error('Failed to update rent');
    }
  };

  const renderDeadInventory = () => (
    <div className="space-y-6">
      {/* Sub-tabs */}
      <div className="flex gap-1 bg-gray-100 rounded-lg p-1 w-fit">
        {[
          { key: 'overview' as const, label: '📊 Utilization Overview' },
          { key: 'dead' as const, label: '💤 Dead / Idle Products' },
        ].map(tab => (
          <button
            key={tab.key}
            onClick={() => setInventoryTab(tab.key)}
            className={`px-4 py-2 rounded-md text-sm font-medium transition-colors ${
              inventoryTab === tab.key
                ? 'bg-white text-gray-900 shadow-sm'
                : 'text-gray-500 hover:text-gray-700'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {/* Date range filter */}
      <div className="flex items-center gap-3 flex-wrap">
        <DateRangePicker
          label="📅 Pickup Date Range"
          startDate={utilStartDate}
          endDate={utilEndDate}
          onStartDateChange={setUtilStartDate}
          onEndDateChange={setUtilEndDate}
          minDate="2000-01-01"
          compact
          startLabel="From"
          endLabel="To"
        />
        {(utilStartDate || utilEndDate) && (
          <button
            onClick={() => { setUtilStartDate(''); setUtilEndDate(''); }}
            className="px-3 py-1.5 text-xs font-medium text-red-600 bg-red-50 rounded-lg hover:bg-red-100 border border-red-200 transition-colors"
          >
            Clear
          </button>
        )}
        {!utilStartDate && !utilEndDate && (
          <span className="text-xs text-gray-400 italic">Showing all bookings</span>
        )}
      </div>

      {inventoryTab === 'overview' && utilization && (
        <div className="space-y-6">
          {/* Overview cards */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
            {renderSummaryCard('Total Units', `${utilization.overall.total_products}`, 'Each size = 1 unit', 'text-gray-900')}
            {renderSummaryCard('Booked', `${utilization.overall.booked_now}`, 'Active or upcoming bookings', 'text-blue-600')}
            {renderSummaryCard('Available', `${utilization.overall.available_now}`, 'No active bookings', 'text-green-600')}
            {renderSummaryCard('Utilization', `${utilization.overall.utilization_pct}%`, 'Current utilization rate', utilization.overall.utilization_pct >= 70 ? 'text-green-600' : utilization.overall.utilization_pct >= 40 ? 'text-yellow-600' : 'text-red-600')}
          </div>

          {/* Sub-category breakdown */}
          <div className="bg-white rounded-xl shadow-sm border border-gray-100 overflow-hidden">
            <div className="px-4 py-3 border-b border-gray-100">
              <h3 className="text-sm font-semibold text-gray-700">Utilization by Sub-Category</h3>
            </div>
            <div className="overflow-x-auto">
              <table className="min-w-full divide-y divide-gray-200">
                <thead className="bg-gray-50">
                  <tr>
                    <th className="px-4 py-3 text-left text-xs font-semibold text-gray-600">Sub-Category</th>
                    <th className="px-4 py-3 text-left text-xs font-semibold text-gray-600">Category</th>
                    <th className="px-4 py-3 text-right text-xs font-semibold text-gray-600">Total</th>
                    <th className="px-4 py-3 text-right text-xs font-semibold text-gray-600">Booked</th>
                    <th className="px-4 py-3 text-right text-xs font-semibold text-gray-600">Available</th>
                    <th className="px-4 py-3 text-right text-xs font-semibold text-gray-600">Utilization</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100">
                  {utilization.by_category.map(cat => (
                    <tr key={cat.sub_category} className="hover:bg-gray-50 transition-colors">
                      <td className="px-4 py-3 text-sm font-medium text-gray-900">{cat.sub_category}</td>
                      <td className="px-4 py-3 text-sm text-gray-500">{cat.category}</td>
                      <td className="px-4 py-3 text-sm text-right text-gray-700">{cat.total_products}</td>
                      <td className="px-4 py-3 text-sm text-right text-blue-600 font-medium">{cat.booked_now}</td>
                      <td className="px-4 py-3 text-sm text-right text-green-600">{cat.available}</td>
                      <td className="px-4 py-3 text-sm text-right">
                        <div className="flex items-center justify-end gap-2">
                          <div className="w-16 h-2 bg-gray-200 rounded-full overflow-hidden">
                            <div
                              className={`h-full rounded-full ${cat.utilization_pct >= 70 ? 'bg-green-500' : cat.utilization_pct >= 40 ? 'bg-yellow-500' : 'bg-red-400'}`}
                              style={{ width: `${cat.utilization_pct}%` }}
                            />
                          </div>
                          <span className={`font-medium text-xs ${cat.utilization_pct >= 70 ? 'text-green-600' : cat.utilization_pct >= 40 ? 'text-yellow-600' : 'text-red-600'}`}>
                            {cat.utilization_pct}%
                          </span>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* Monthly trend */}
          <div className="bg-white rounded-xl shadow-sm border border-gray-100 p-4">
            <h3 className="text-sm font-semibold text-gray-700 mb-3">
              Monthly Utilization Trend {utilStartDate && utilEndDate 
                ? `(${utilStartDate.split('-').reverse().join('/')} — ${utilEndDate.split('-').reverse().join('/')})` 
                : '(Last 12 Months)'}
            </h3>
            <div className="flex items-end gap-1 h-32">
              {utilization.monthly_trend.map(m => (
                <div key={m.month_label} className="flex-1 flex flex-col items-center gap-1">
                  <span className="text-[10px] text-gray-500 font-medium">{m.utilization_pct}%</span>
                  <div className="w-full bg-gray-100 rounded-t relative" style={{ height: '100px' }}>
                    <div
                      className={`absolute bottom-0 w-full rounded-t transition-all ${m.utilization_pct >= 70 ? 'bg-green-400' : m.utilization_pct >= 40 ? 'bg-yellow-400' : 'bg-red-300'}`}
                      style={{ height: `${Math.max(m.utilization_pct, 2)}%` }}
                    />
                  </div>
                  <span className="text-[9px] text-gray-400 leading-tight text-center">{m.month_label.split(' ')[0]}</span>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {inventoryTab === 'dead' && (
        <div className="space-y-4">
          {/* Summary cards */}
          <div className="grid grid-cols-1 sm:grid-cols-4 gap-4">
            <div
              onClick={() => { setShowDeadPanel(!showDeadPanel); setShowNeverBookedPanel(false); }}
              className="cursor-pointer group"
            >
              {renderSummaryCard(
                'Total Products',
                `${totalProducts}`,
                `${deadInventory.length} dead / idle (${totalProducts > 0 ? Math.round(deadInventory.length / totalProducts * 100) : 0}%)`,
                'text-gray-900'
              )}
            </div>
            <div
              onClick={() => { setShowDeadPanel(!showDeadPanel); setShowNeverBookedPanel(false); }}
              className="cursor-pointer group"
            >
              {renderSummaryCard(
                'Dead / Idle',
                `${deadInventory.length}`,
                `Idle ≥ ${idleDays} days — click to view ▼`,
                'text-red-600'
              )}
            </div>
            <div
              onClick={() => { setShowNeverBookedPanel(!showNeverBookedPanel); setShowDeadPanel(false); }}
              className="cursor-pointer group"
            >
              {renderSummaryCard(
                'Never Booked',
                `${deadInventory.filter(p => p.never_booked).length}`,
                'Click to view products ▼',
                'text-orange-600'
              )}
            </div>
            {renderSummaryCard(
              'Revenue Loss',
              fmt(deadInventory.reduce((s, p) => s + (p.revenue_loss || 0), 0)),
              `${deadInventory.reduce((s, p) => s + (p.missed_bookings || 0), 0)} missed bookings (${lookbackMonths}mo)`,
              'text-red-700'
            )}
          </div>

          {/* Expandable: Dead / Idle products grid */}
          {showDeadPanel && deadInventory.length > 0 && (
            <div className="bg-white rounded-xl shadow-sm border border-red-100 p-4">
              <div className="flex items-center justify-between mb-3">
                <h4 className="text-sm font-semibold text-red-700">💤 Dead / Idle Products ({deadInventory.length})</h4>
                <button onClick={() => setShowDeadPanel(false)} className="text-xs text-gray-400 hover:text-gray-600">✕ Close</button>
              </div>
              <div className="grid grid-cols-3 sm:grid-cols-4 md:grid-cols-6 lg:grid-cols-8 gap-3">
                {deadInventory.map(p => (
                  <Link href={`/products/${p.id}`} key={p.id} className="flex flex-col items-center gap-1.5 p-2 rounded-lg hover:bg-red-50 transition-colors border border-gray-100 hover:border-red-200">
                    {getImageUrl(p.image) ? (
                      <img src={getImageUrl(p.image)!} alt={p.product_name} className="w-14 h-14 rounded-lg object-cover border border-gray-200" />
                    ) : (
                      <div className="w-14 h-14 rounded-lg bg-gray-100 flex items-center justify-center text-gray-400 text-[10px]">No img</div>
                    )}
                    <span className="text-xs font-mono text-blue-600 leading-tight">{p.product_code}</span>
                    <span className="text-[10px] text-gray-500 text-center leading-tight line-clamp-1">{p.product_name}</span>
                  </Link>
                ))}
              </div>
            </div>
          )}

          {/* Expandable: Never Booked products grid */}
          {showNeverBookedPanel && (() => {
            const neverBooked = deadInventory.filter(p => p.never_booked);
            return neverBooked.length > 0 ? (
              <div className="bg-white rounded-xl shadow-sm border border-orange-100 p-4">
                <div className="flex items-center justify-between mb-3">
                  <h4 className="text-sm font-semibold text-orange-700">🚫 Never Booked Products ({neverBooked.length})</h4>
                  <button onClick={() => setShowNeverBookedPanel(false)} className="text-xs text-gray-400 hover:text-gray-600">✕ Close</button>
                </div>
                <div className="grid grid-cols-3 sm:grid-cols-4 md:grid-cols-6 lg:grid-cols-8 gap-3">
                  {neverBooked.map(p => (
                    <Link href={`/products/${p.id}`} key={p.id} className="flex flex-col items-center gap-1.5 p-2 rounded-lg hover:bg-orange-50 transition-colors border border-gray-100 hover:border-orange-200">
                      {getImageUrl(p.image) ? (
                        <img src={getImageUrl(p.image)!} alt={p.product_name} className="w-14 h-14 rounded-lg object-cover border border-gray-200" />
                      ) : (
                        <div className="w-14 h-14 rounded-lg bg-gray-100 flex items-center justify-center text-gray-400 text-[10px]">No img</div>
                      )}
                      <span className="text-xs font-mono text-orange-600 leading-tight">{p.product_code}</span>
                      <span className="text-[10px] text-gray-500 text-center leading-tight line-clamp-1">{p.product_name}</span>
                    </Link>
                  ))}
                </div>
              </div>
            ) : (
              <div className="bg-orange-50 rounded-xl p-4 text-center text-sm text-orange-600">No never-booked products found</div>
            );
          })()}

          {/* Filters row */}
          <div className="flex items-center gap-6 flex-wrap">
            <div className="flex items-center gap-3">
              <span className="text-sm text-gray-600">Min idle days:</span>
              {[30, 60, 90, 180].map(d => (
                <button
                  key={d}
                  onClick={() => setIdleDays(d)}
                  className={`px-3 py-1.5 rounded-lg text-sm font-medium transition-colors ${
                    idleDays === d ? 'bg-red-600 text-white' : 'bg-gray-100 text-gray-700 hover:bg-gray-200'
                  }`}
                >
                  {d}+
                </button>
              ))}
            </div>
            <div className="flex items-center gap-3">
              <span className="text-sm text-gray-600">Benchmark period:</span>
              {[6, 12].map(m => (
                <button
                  key={m}
                  onClick={() => setLookbackMonths(m)}
                  className={`px-3 py-1.5 rounded-lg text-sm font-medium transition-colors ${
                    lookbackMonths === m ? 'bg-blue-600 text-white' : 'bg-gray-100 text-gray-700 hover:bg-gray-200'
                  }`}
                >
                  {m} months
                </button>
              ))}
            </div>
          </div>

          {/* Dead products table */}
          <div className="bg-white rounded-xl shadow-sm border border-gray-100 overflow-hidden">
            <div className="overflow-x-auto">
              <table className="min-w-full divide-y divide-gray-200">
                <thead className="bg-gray-50">
                  <tr>
                    <th className="px-4 py-3 text-left text-xs font-semibold text-gray-600">Product</th>
                    <th className="px-4 py-3 text-left text-xs font-semibold text-gray-600">Category</th>
                    <th className="px-4 py-3 text-right text-xs font-semibold text-gray-600">Rent</th>
                    <th className="px-4 py-3 text-right text-xs font-semibold text-gray-600">Days Idle</th>
                    <th className="px-4 py-3 text-right text-xs font-semibold text-gray-600">Missed Bookings</th>
                    <th className="px-4 py-3 text-right text-xs font-semibold text-gray-600">Revenue Loss</th>
                    <th className="px-4 py-3 text-left text-xs font-semibold text-gray-600">Status</th>
                    <th className="px-4 py-3 text-center text-xs font-semibold text-gray-600">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100">
                  {deadInventory.length === 0 ? (
                    <tr><td colSpan={8} className="px-4 py-8 text-center text-gray-400">No dead inventory found</td></tr>
                  ) : deadInventory.map(p => (
                    <tr key={p.id} className="hover:bg-gray-50 transition-colors">
                      <td className="px-4 py-3">
                        <div className="flex items-center gap-3">
                          {getImageUrl(p.image) ? (
                            <img src={getImageUrl(p.image)!} alt={p.product_name} className="w-10 h-10 rounded-lg object-cover border border-gray-200" />
                          ) : (
                            <div className="w-10 h-10 rounded-lg bg-gray-100 flex items-center justify-center text-gray-400 text-xs">No img</div>
                          )}
                          <div>
                            <Link href={`/products/${p.id}`} className="text-sm font-mono text-blue-600 hover:text-blue-800 hover:underline">
                              {p.product_code}
                            </Link>
                            <div className="text-sm font-medium text-gray-900">{p.product_name}</div>
                          </div>
                        </div>
                      </td>
                      <td className="px-4 py-3 text-sm text-gray-500">{p.category || '—'}</td>
                      <td className="px-4 py-3 text-sm text-right text-gray-700">{fmt(p.rent_per_day)}</td>
                      <td className="px-4 py-3 text-sm text-right font-semibold text-red-600">{p.days_idle}</td>
                      <td className="px-4 py-3 text-sm text-right">
                        {(p.missed_bookings || 0) > 0 ? (
                          <span className="font-semibold text-red-600">{p.missed_bookings}</span>
                        ) : (
                          <span className="text-gray-400">0</span>
                        )}
                      </td>
                      <td className="px-4 py-3 text-sm text-right">
                        {(p.revenue_loss || 0) > 0 ? (
                          <span className="font-semibold text-red-700">{fmt(p.revenue_loss)}</span>
                        ) : (
                          <span className="text-gray-400">—</span>
                        )}
                      </td>
                      <td className="px-4 py-3">
                        <span className={`inline-block px-2 py-0.5 rounded-full text-xs font-medium ${
                          p.never_booked ? 'bg-orange-100 text-orange-700' : 'bg-yellow-100 text-yellow-700'
                        }`}>
                          {p.never_booked ? 'Never Booked' : 'Slow Moving'}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-center">
                        {discountProductId === p.id ? (
                          <div className="flex items-center gap-1 justify-center">
                            <span className="text-xs text-gray-400">₹</span>
                            <input
                              type="number"
                              value={discountRent}
                              onChange={e => setDiscountRent(e.target.value)}
                              placeholder={String(p.rent_per_day)}
                              className="w-16 px-1 py-0.5 text-sm border border-gray-300 rounded text-right focus:ring-1 focus:ring-red-500 focus:outline-none"
                              autoFocus
                            />
                            <button
                              onClick={() => {
                                const val = parseInt(discountRent);
                                if (val > 0 && val < p.rent_per_day) {
                                  applyDiscount(p.id, val);
                                } else {
                                  toast.error('Enter a value less than current rent');
                                }
                              }}
                              className="px-2 py-0.5 bg-green-600 text-white text-xs rounded hover:bg-green-700"
                            >
                              ✓
                            </button>
                            <button
                              onClick={() => { setDiscountProductId(null); setDiscountRent(''); }}
                              className="px-2 py-0.5 bg-gray-200 text-gray-600 text-xs rounded hover:bg-gray-300"
                            >
                              ✕
                            </button>
                          </div>
                        ) : (
                          <div className="flex items-center gap-1 justify-center">
                            <button
                              onClick={() => { setDiscountProductId(p.id); setDiscountRent(''); }}
                              className="px-3 py-1 bg-orange-50 text-orange-700 text-xs font-medium rounded-lg hover:bg-orange-100 transition-colors border border-orange-200"
                            >
                              Discount
                            </button>
                            <Link href={`/inventory?edit=${p.id}`} className="px-3 py-1 bg-gray-50 text-gray-600 text-xs font-medium rounded-lg hover:bg-gray-100 transition-colors border border-gray-200">
                              Edit
                            </Link>
                          </div>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}
    </div>
  );

  // ── Security Deposits Panel ───────────────────────────────────────────

  const renderSecurityDeposits = () => {
    const totalCollected = securityDeposits.reduce((s, r) => s + r.collected, 0);
    const totalRefunded = securityDeposits.reduce((s, r) => s + r.refunded, 0);
    const totalHeld = securityDeposits.reduce((s, r) => s + r.held, 0);

    return (
      <div className="space-y-6">
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          {renderSummaryCard('Total Collected', fmt(totalCollected), 'Security deposits received', 'text-green-600')}
          {renderSummaryCard('Total Refunded', fmt(totalRefunded), 'Security deposits returned', 'text-red-600')}
          {renderSummaryCard('Currently Held', fmt(totalHeld), 'Net deposit balance', 'text-blue-600')}
        </div>

        <div className="bg-white rounded-xl shadow-sm border border-gray-100 overflow-hidden">
          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-gray-200">
              <thead className="bg-gray-50">
                <tr>
                  <th className="px-4 py-3 text-left text-xs font-semibold text-gray-600">Payment Method</th>
                  <th className="px-4 py-3 text-right text-xs font-semibold text-gray-600">Collected</th>
                  <th className="px-4 py-3 text-right text-xs font-semibold text-gray-600">Refunded</th>
                  <th className="px-4 py-3 text-right text-xs font-semibold text-gray-600">Held</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {securityDeposits.length === 0 ? (
                  <tr><td colSpan={4} className="px-4 py-8 text-center text-gray-400">No security deposit data</td></tr>
                ) : securityDeposits.map(row => (
                  <tr key={row.method} className="hover:bg-gray-50 transition-colors">
                    <td className="px-4 py-3 text-sm font-medium text-gray-700">{row.method}</td>
                    <td className="px-4 py-3 text-sm text-right text-green-600 font-medium">{fmt(row.collected)}</td>
                    <td className="px-4 py-3 text-sm text-right text-red-600">{fmt(row.refunded)}</td>
                    <td className="px-4 py-3 text-sm text-right font-semibold text-blue-600">{fmt(row.held)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        {/* Outstanding Security Deposits by Booking */}
        <div className="bg-white rounded-xl shadow-sm border border-gray-100 overflow-hidden">
          <div className="px-5 py-4 border-b border-gray-100">
            <h3 className="text-sm font-semibold text-gray-700">Outstanding Security Deposits by Booking</h3>
            <p className="text-xs text-gray-400 mt-0.5">Bookings with unreturned security deposits</p>
          </div>
          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-gray-200">
              <thead className="bg-gray-50">
                <tr>
                  <th className="px-4 py-3 text-left text-xs font-semibold text-gray-600">Order ID</th>
                  <th className="px-4 py-3 text-left text-xs font-semibold text-gray-600">Customer</th>
                  <th className="px-4 py-3 text-left text-xs font-semibold text-gray-600">Phone</th>
                  <th className="px-4 py-3 text-left text-xs font-semibold text-gray-600">Status</th>
                  <th className="px-4 py-3 text-right text-xs font-semibold text-gray-600">Held</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {securityDepositOutstanding.length === 0 ? (
                  <tr><td colSpan={5} className="px-4 py-8 text-center text-gray-400">No outstanding security deposits</td></tr>
                ) : securityDepositOutstanding.map(row => (
                  <tr key={row.booking_id} className="hover:bg-gray-50 transition-colors">
                    <td className="px-4 py-3 text-sm">
                      <Link
                        href={`/bookings/${row.booking_id}`}
                        className="text-red-600 hover:text-red-800 font-semibold underline"
                      >
                        #{row.booking_id}
                      </Link>
                    </td>
                    <td className="px-4 py-3 text-sm font-medium text-gray-900">{row.customer_name || '—'}</td>
                    <td className="px-4 py-3 text-sm text-gray-500">{row.customer_phone || '—'}</td>
                    <td className="px-4 py-3">
                      <span className={`inline-block px-2 py-0.5 rounded-full text-xs font-medium ${
                        row.booking_status === 'completed' ? 'bg-green-100 text-green-700' :
                        row.booking_status === 'cancelled' ? 'bg-red-100 text-red-700' :
                        'bg-blue-100 text-blue-700'
                      }`}>
                        {row.booking_status ? row.booking_status.charAt(0).toUpperCase() + row.booking_status.slice(1) : '—'}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-sm text-right font-semibold text-blue-600">{fmt(row.held)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    );
  };

  // ── Customer Report Panel ─────────────────────────────────────────────

  const renderCustomers = () => {
    const repeatCount = customers.filter(c => c.booking_count >= 2).length;
    return (
    <div className="space-y-6">
      {/* Date filter */}
      <div className="flex items-center gap-3 flex-wrap">
        <DateRangePicker
          label="📅 Booking Date Range"
          startDate={custStartDate}
          endDate={custEndDate}
          onStartDateChange={setCustStartDate}
          onEndDateChange={setCustEndDate}
          minDate="2000-01-01"
          compact
          startLabel="From"
          endLabel="To"
        />
        <button
          onClick={() => loadCustomers({ start_date: custStartDate || undefined, end_date: custEndDate || undefined })}
          className="px-4 py-2 bg-red-600 hover:bg-red-700 text-white text-sm font-medium rounded-lg transition-colors"
        >
          Apply
        </button>
        {(custStartDate || custEndDate) && (
          <button
            onClick={() => { setCustStartDate(''); setCustEndDate(''); loadCustomers(); }}
            className="px-3 py-2 text-sm text-gray-500 hover:text-gray-700"
          >
            Clear
          </button>
        )}
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-4 gap-4">
        {renderSummaryCard('Total Customers', `${customers.length}`, 'With bookings', 'text-gray-900')}
        {renderSummaryCard('Repeat Customers', `${repeatCount}`, `${customers.length > 0 ? Math.round((repeatCount / customers.length) * 100) : 0}% of total`, 'text-purple-600')}
        {renderSummaryCard('Total Revenue', fmt(customers.reduce((s, c) => s + c.total_revenue, 0)), 'All customer payments', 'text-green-600')}
        {renderSummaryCard('Net Revenue', fmt(customers.reduce((s, c) => s + c.net_revenue, 0)), 'After refunds', 'text-blue-600')}
      </div>

      <div className="bg-white rounded-xl shadow-sm border border-gray-100 overflow-hidden">
        <div className="overflow-x-auto">
          <table className="min-w-full divide-y divide-gray-200">
            <thead className="bg-gray-50">
              <tr>
                <th className="px-4 py-3 text-left text-xs font-semibold text-gray-600">Customer</th>
                <th className="px-4 py-3 text-left text-xs font-semibold text-gray-600">Phone</th>
                <th className="px-4 py-3 text-right text-xs font-semibold text-gray-600">Bookings</th>
                <th className="px-4 py-3 text-right text-xs font-semibold text-gray-600">Last Booking</th>
                <th className="px-4 py-3 text-right text-xs font-semibold text-gray-600">Total Revenue</th>
                <th className="px-4 py-3 text-right text-xs font-semibold text-gray-600">Net Revenue</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {customers.length === 0 ? (
                <tr><td colSpan={6} className="px-4 py-8 text-center text-gray-400">No customer data</td></tr>
              ) : customers.map(c => (
                <tr key={c.user_id} className="hover:bg-gray-50 transition-colors">
                  <td className="px-4 py-3 text-sm font-medium text-gray-900">
                    <div className="flex items-center gap-2">
                      {c.customer_name}
                      {c.booking_count >= 2 && (
                        <span className="px-1.5 py-0.5 text-[10px] font-bold rounded-full bg-purple-100 text-purple-700">🔁 Repeat</span>
                      )}
                    </div>
                  </td>
                  <td className="px-4 py-3 text-sm text-gray-500">
                    {c.customer_phone ? (
                      <a href={`tel:${c.customer_phone}`} className="text-blue-600 hover:underline">{c.customer_phone}</a>
                    ) : '—'}
                  </td>
                  <td className="px-4 py-3 text-sm text-right text-gray-700">{c.booking_count}</td>
                  <td className="px-4 py-3 text-sm text-right text-gray-500">
                    {c.last_booking_date ? fmtDate(c.last_booking_date) : '—'}
                  </td>
                  <td className="px-4 py-3 text-sm text-right text-green-600 font-medium">{fmt(c.total_revenue)}</td>
                  <td className="px-4 py-3 text-sm text-right font-semibold text-blue-600">{fmt(c.net_revenue)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
    );
  };

  // ── Salesman Performance Panel ────────────────────────────────────────

  const renderSalesman = () => (
    <div className="space-y-6">
      {/* Date Filter */}
      <div className="bg-white rounded-xl shadow-sm border border-gray-100 p-4">
        <div className="flex flex-wrap items-center gap-3">
          <DateRangePicker
            label="📅 Date Range"
            startDate={salesmanDateStart}
            endDate={salesmanDateEnd}
            onStartDateChange={setSalesmanDateStart}
            onEndDateChange={setSalesmanDateEnd}
            minDate="2000-01-01"
            maxDate={new Date().toISOString().split('T')[0]}
            compact
            startLabel="From"
            endLabel="To"
          />
          <button
            onClick={() => loadSalesmen({ start_date: salesmanDateStart || undefined, end_date: salesmanDateEnd || undefined })}
            className="px-4 py-2 bg-red-600 hover:bg-red-700 text-white text-sm font-medium rounded-lg transition-colors"
          >
            Apply
          </button>
          {(salesmanDateStart || salesmanDateEnd) && (
            <button
              onClick={() => { setSalesmanDateStart(''); setSalesmanDateEnd(''); loadSalesmen(); }}
              className="px-3 py-2 text-sm text-gray-500 hover:text-gray-700"
            >
              Clear
            </button>
          )}
          <span className="ml-auto text-xs text-gray-400">Commission Rate: <strong className="text-gray-700">{salesmanCommissionRate}%</strong></span>
        </div>
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
        {renderSummaryCard('Salesmen', `${salesmen.length}`, 'Active salesmen', 'text-gray-900')}
        {renderSummaryCard('Total Bookings', `${salesmen.reduce((s, r) => s + r.bookings_created, 0)}`, 'All bookings created', 'text-blue-600')}
        {renderSummaryCard('Rent Revenue', fmt(salesmen.reduce((s, r) => s + r.rent_revenue, 0)), 'Rent collected from all salesmen', 'text-green-600')}
        {renderSummaryCard('Total Commission', fmt(salesmen.reduce((s, r) => s + r.commission, 0)), `At ${salesmanCommissionRate}% rate`, 'text-purple-600')}
      </div>

      <div className="bg-white rounded-xl shadow-sm border border-gray-100 overflow-hidden">
        <div className="overflow-x-auto">
          <table className="min-w-full divide-y divide-gray-200">
            <thead className="bg-gray-50">
              <tr>
                <th className="px-4 py-3 text-left text-xs font-semibold text-gray-600">Salesman</th>
                <th className="px-4 py-3 text-right text-xs font-semibold text-gray-600">Bookings</th>
                <th className="px-4 py-3 text-right text-xs font-semibold text-gray-600">Rent Revenue</th>
                <th className="px-4 py-3 text-right text-xs font-semibold text-gray-600">Payments Collected</th>
                <th className="px-4 py-3 text-right text-xs font-semibold text-gray-600">Commissionable</th>
                <th className="px-4 py-3 text-right text-xs font-semibold text-gray-600">Commission ({salesmanCommissionRate}%)</th>
                <th className="px-4 py-3 text-right text-xs font-semibold text-gray-600">Cancellations</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {salesmen.length === 0 ? (
                <tr><td colSpan={7} className="px-4 py-8 text-center text-gray-400">No salesman data</td></tr>
              ) : salesmen.map(s => (
                <tr key={s.salesman} className="hover:bg-gray-50 transition-colors">
                  <td className="px-4 py-3 text-sm font-medium text-gray-900">{s.salesman}</td>
                  <td className="px-4 py-3 text-sm text-right text-gray-700">{s.bookings_created}</td>
                  <td className="px-4 py-3 text-sm text-right text-green-600 font-medium">{fmt(s.rent_revenue)}</td>
                  <td className="px-4 py-3 text-sm text-right text-blue-600">{fmt(s.payments_collected)}</td>
                  <td className="px-4 py-3 text-sm text-right text-gray-600">{fmt(s.commissionable_revenue)}</td>
                  <td className="px-4 py-3 text-sm text-right font-semibold text-purple-600">{fmt(s.commission)}</td>
                  <td className="px-4 py-3 text-sm text-right text-red-600">{s.cancellations}</td>
                </tr>
              ))}
              {salesmen.length > 0 && (
                <tr className="bg-gray-100 font-bold">
                  <td className="px-4 py-3 text-sm text-gray-900">TOTAL</td>
                  <td className="px-4 py-3 text-sm text-right">{salesmen.reduce((s, r) => s + r.bookings_created, 0)}</td>
                  <td className="px-4 py-3 text-sm text-right text-green-700">{fmt(salesmen.reduce((s, r) => s + r.rent_revenue, 0))}</td>
                  <td className="px-4 py-3 text-sm text-right text-blue-700">{fmt(salesmen.reduce((s, r) => s + r.payments_collected, 0))}</td>
                  <td className="px-4 py-3 text-sm text-right text-gray-700">{fmt(salesmen.reduce((s, r) => s + r.commissionable_revenue, 0))}</td>
                  <td className="px-4 py-3 text-sm text-right text-purple-700">{fmt(salesmen.reduce((s, r) => s + r.commission, 0))}</td>
                  <td className="px-4 py-3 text-sm text-right text-red-700">{salesmen.reduce((s, r) => s + r.cancellations, 0)}</td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );

  // ── Product Performance Panel ─────────────────────────────────────────

  const renderProducts = () => (
    <div className="space-y-6">
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        {renderSummaryCard('Products', `${products.length}`, 'Available products', 'text-gray-900')}
        {renderSummaryCard('Total Rent', fmt(products.reduce((s, p) => s + p.total_rent_collected, 0)), 'All rent collected', 'text-green-600')}
        {renderSummaryCard('Total Rentals', `${products.reduce((s, p) => s + p.times_rented, 0)}`, 'Times rented', 'text-blue-600')}
      </div>

      <div className="bg-white rounded-xl shadow-sm border border-gray-100 overflow-hidden">
        <div className="overflow-x-auto">
          <table className="min-w-full divide-y divide-gray-200">
            <thead className="bg-gray-50">
              <tr>
                <th className="px-4 py-3 text-left text-xs font-semibold text-gray-600">Product</th>
                <th className="px-4 py-3 text-left text-xs font-semibold text-gray-600">Category</th>
                <th className="px-4 py-3 text-right text-xs font-semibold text-gray-600">Rent/Day</th>
                <th className="px-4 py-3 text-right text-xs font-semibold text-gray-600">Times Rented</th>
                <th className="px-4 py-3 text-right text-xs font-semibold text-gray-600">Total Rent</th>
                <th className="px-4 py-3 text-right text-xs font-semibold text-gray-600">ROI %</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {products.length === 0 ? (
                <tr><td colSpan={6} className="px-4 py-8 text-center text-gray-400">No product data</td></tr>
              ) : products.map(p => (
                <tr key={p.id} className="hover:bg-gray-50 transition-colors">
                  <td className="px-4 py-3">
                    <div className="flex items-center gap-3">
                      {getImageUrl(p.image) ? (
                        <img src={getImageUrl(p.image)!} alt={p.product_name} className="w-10 h-10 rounded-lg object-cover border border-gray-200" />
                      ) : (
                        <div className="w-10 h-10 rounded-lg bg-gray-100 flex items-center justify-center text-gray-400 text-xs">No img</div>
                      )}
                      <div>
                        <Link href={`/products/${p.id}`} className="text-sm font-mono text-blue-600 hover:text-blue-800 hover:underline">
                          {p.product_code}
                        </Link>
                        <div className="text-sm font-medium text-gray-900">{p.product_name}</div>
                      </div>
                    </div>
                  </td>
                  <td className="px-4 py-3 text-sm text-gray-500">{p.category || '—'}</td>
                  <td className="px-4 py-3 text-sm text-right text-gray-700">{fmt(p.rent_per_day)}</td>
                  <td className="px-4 py-3 text-sm text-right font-medium text-blue-600">{p.times_rented}</td>
                  <td className="px-4 py-3 text-sm text-right text-green-600 font-medium">{fmt(p.total_rent_collected)}</td>
                  <td className="px-4 py-3 text-sm text-right">
                    {p.roi_pct != null ? (
                      <span className={`font-medium ${p.roi_pct >= 100 ? 'text-green-600' : p.roi_pct >= 50 ? 'text-yellow-600' : 'text-red-600'}`}>
                        {p.roi_pct}%
                      </span>
                    ) : '—'}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );

  // ── Expenses Panel ────────────────────────────────────────────────────

  const renderExpenses = () => {
    const totalExpenses = expenseSummary.reduce((s, r) => s + r.total_amount, 0);
    return (
      <div className="space-y-6">
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          {renderSummaryCard('Total Expenses', fmt(totalExpenses), `${expenses.length} entries`, 'text-red-600')}
          {renderSummaryCard('Categories', `${expenseSummary.length}`, 'Active categories', 'text-gray-900')}
          {renderSummaryCard('Avg/Entry', expenses.length > 0 ? fmt(Math.round(totalExpenses / expenses.length)) : '₹0', 'Average expense', 'text-blue-600')}
        </div>

        {/* Summary by category */}
        {expenseSummary.length > 0 && (
          <div className="bg-white rounded-xl shadow-sm border border-gray-100 p-5">
            <h3 className="text-sm font-semibold text-gray-700 mb-3">By Category</h3>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              {expenseSummary.map(s => (
                <div key={s.category} className="bg-gray-50 rounded-lg p-3 text-center">
                  <p className="text-xs text-gray-500 mb-1">{s.category}</p>
                  <p className="text-sm font-bold text-red-600">{fmt(s.total_amount)}</p>
                  <p className="text-xs text-gray-400">{s.count} entries</p>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Date filter */}
        <div className="bg-white rounded-xl shadow-sm border border-gray-100 p-4">
          <div className="flex flex-wrap items-end gap-3">
            <div className="sm:col-span-2">
              <DateRangePicker
                label="📅 Date Range"
                startDate={expenseFilters.start_date}
                endDate={expenseFilters.end_date}
                onStartDateChange={(date) => { setExpenseFilters(f => ({ ...f, start_date: date })); }}
                onEndDateChange={(date) => { setExpenseFilters(f => ({ ...f, end_date: date })); }}
                minDate="2000-01-01"
                compact
                startLabel="Start Date"
                endLabel="End Date"
              />
            </div>
            <button onClick={handleExpenseDateFilter} className="px-4 py-2 bg-red-600 text-white rounded-lg text-sm font-medium hover:bg-red-700 transition-colors">
              Apply
            </button>
            {(expenseFilters.start_date || expenseFilters.end_date) && (
              <button onClick={clearExpenseFilters} className="px-3 py-2 text-sm text-gray-600 hover:text-red-600 font-medium transition-colors">
                Clear
              </button>
            )}
          </div>
        </div>

        {/* Add expense button (opens modal) */}
        <div className="flex justify-end">
          <button onClick={() => setShowExpenseModal(true)} className="px-4 py-2 bg-red-600 text-white rounded-lg text-sm font-medium hover:bg-red-700 transition-colors">
            + Add Expense
          </button>
        </div>

        {/* Expense Modal */}
        {showExpenseModal && (
          <ExpenseFormModal
            onClose={() => setShowExpenseModal(false)}
            onSuccess={loadExpenses}
            userName=""
            categories={defaultCategories}
            allowRecurring={true}
          />
        )}

        {/* Expenses table — with approval status */}
        <div className="bg-white rounded-xl shadow-sm border border-gray-100 overflow-hidden">
          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-gray-200">
              <thead className="bg-gray-50">
                <tr>
                  <th className="px-4 py-3 text-left text-xs font-semibold text-gray-600">Date</th>
                  <th className="px-4 py-3 text-left text-xs font-semibold text-gray-600">Category</th>
                  <th className="px-4 py-3 text-left text-xs font-semibold text-gray-600">Description</th>
                  <th className="px-4 py-3 text-right text-xs font-semibold text-gray-600">Amount</th>
                  <th className="px-4 py-3 text-left text-xs font-semibold text-gray-600">Paid From</th>
                  <th className="px-4 py-3 text-left text-xs font-semibold text-gray-600">Status</th>
                  <th className="px-4 py-3 text-left text-xs font-semibold text-gray-600">Recorded By</th>
                  <th className="px-4 py-3 text-left text-xs font-semibold text-gray-600">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {expenses.length === 0 ? (
                  <tr><td colSpan={8} className="px-4 py-8 text-center text-gray-400">No expenses found</td></tr>
                ) : expenses.map(e => (
                  <tr key={e.id} className="hover:bg-gray-50 transition-colors">
                    <td className="px-4 py-3 text-sm text-gray-700">{fmtDate(e.expense_date)}</td>
                    <td className="px-4 py-3 text-sm font-medium text-gray-900">{e.category}</td>
                    <td className="px-4 py-3 text-sm text-gray-500">{e.description || '—'}</td>
                    <td className="px-4 py-3 text-sm text-right font-semibold text-red-600">{fmt(e.amount)}</td>
                    <td className="px-4 py-3">
                      <span className={`inline-block px-2 py-0.5 rounded-full text-xs font-medium ${
                        e.payment_source === 'Shop Cash' ? 'bg-blue-100 text-blue-700' :
                        e.payment_source === 'Online' ? 'bg-purple-100 text-purple-700' :
                        'bg-gray-100 text-gray-700'
                      }`}>
                        {e.payment_source || 'Shop Cash'}
                      </span>
                    </td>
                    <td className="px-4 py-3">
                      <span className={`inline-block px-2 py-0.5 rounded-full text-xs font-medium ${
                        e.approval_status === 'approved' ? 'bg-green-100 text-green-700' :
                        e.approval_status === 'pending' ? 'bg-yellow-100 text-yellow-700' :
                        'bg-red-100 text-red-700'
                      }`}>
                        {e.approval_status || 'approved'}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-sm text-gray-500">{e.recorded_by}</td>
                    <td className="px-4 py-3">
                      <div className="flex gap-2">
                        {e.approval_status === 'pending' && (
                          <>
                            <button onClick={() => handleApproveExpense(e.id)} className="px-3 py-1 bg-green-500 text-white rounded text-xs font-medium hover:bg-green-600 transition-colors">Approve</button>
                            <button onClick={() => handleRejectExpense(e.id)} className="px-3 py-1 bg-red-500 text-white rounded text-xs font-medium hover:bg-red-600 transition-colors">Reject</button>
                          </>
                        )}
                        <button onClick={() => handleDeleteExpense(e.id)} className="text-red-500 hover:text-red-700 text-xs font-medium">Delete</button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        {/* ── Recurring Expenses Section ───────────────────────────────── */}
        <div className="bg-white rounded-xl shadow-sm border border-gray-100 overflow-hidden">
          <div className="px-5 py-3 border-b border-gray-100 bg-gray-50">
            <h3 className="text-sm font-semibold text-gray-700">🔄 Recurring Monthly Expenses</h3>
          </div>

          {recurringExpenses.length === 0 ? (
            <div className="px-5 py-6 text-center text-gray-400 text-sm">No recurring expenses configured. Add one to auto-create monthly entries.</div>
          ) : (
            <div className="divide-y divide-gray-100">
              {recurringExpenses.map((rec: any) => (
                <div key={rec.id} className="px-5 py-3 flex items-center justify-between">
                  <div className="flex items-center gap-3">
                    <span className={`inline-block w-2 h-2 rounded-full ${
                      rec.approval_status === 'pending' ? 'bg-yellow-400' :
                      rec.approval_status === 'rejected' ? 'bg-red-400' :
                      rec.is_active ? 'bg-green-500' : 'bg-gray-300'
                    }`} />
                    <div>
                      <div className="text-sm font-medium text-gray-900">
                        {rec.category}
                        {rec.approval_status && rec.approval_status !== 'approved' && (
                          <span className={`ml-2 inline-block px-2 py-0.5 rounded-full text-xs font-medium ${
                            rec.approval_status === 'pending' ? 'bg-yellow-100 text-yellow-700' : 'bg-red-100 text-red-700'
                          }`}>
                            {rec.approval_status}
                          </span>
                        )}
                      </div>
                      <div className="text-xs text-gray-500">
                        {rec.description || 'Monthly'} • Next: {rec.next_due_date ? fmtDate(rec.next_due_date) : '—'}
                        {rec.last_created_date && <span> • Last: {fmtDate(rec.last_created_date)}</span>}
                        {rec.created_by && <span> • by {rec.created_by}</span>}
                      </div>
                    </div>
                  </div>
                  <div className="flex items-center gap-3">
                    <span className="text-sm font-bold text-red-600">{fmt(rec.amount)}/mo</span>
                    {rec.approval_status === 'pending' ? (
                      <>
                        <button
                          onClick={async () => { await expensesApi.approveRecurring(rec.id); loadExpenses(); }}
                          className="px-2 py-1 text-xs bg-green-500 text-white rounded font-medium hover:bg-green-600 transition-colors"
                        >
                          Approve
                        </button>
                        <button
                          onClick={async () => { await expensesApi.rejectRecurring(rec.id); loadExpenses(); }}
                          className="px-2 py-1 text-xs bg-red-500 text-white rounded font-medium hover:bg-red-600 transition-colors"
                        >
                          Reject
                        </button>
                      </>
                    ) : rec.approval_status !== 'rejected' && (
                      rec.is_active ? (
                        <button
                          onClick={async () => { await expensesApi.deactivateRecurring(rec.id); loadExpenses(); }}
                          className="px-2 py-1 text-xs bg-yellow-100 text-yellow-700 rounded font-medium hover:bg-yellow-200"
                        >
                          Pause
                        </button>
                      ) : (
                        <button
                          onClick={async () => { await expensesApi.activateRecurring(rec.id); loadExpenses(); }}
                          className="px-2 py-1 text-xs bg-green-100 text-green-700 rounded font-medium hover:bg-green-200"
                        >
                          Activate
                        </button>
                      )
                    )}
                    <button
                      onClick={async () => { if (confirm('Delete this recurring expense?')) { await expensesApi.deleteRecurring(rec.id); loadExpenses(); } }}
                      className="px-2 py-1 text-xs text-red-500 hover:text-red-700 font-medium"
                    >
                      Delete
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    );
  };

  // ── P&L Dashboard ────────────────────────────────────────────────────

  const renderPnl = () => (
    <div className="space-y-6">
      {/* Date Range Selector */}
      <div className="bg-white rounded-xl shadow-sm border border-gray-100 p-4">
        <div className="flex flex-wrap items-center gap-3">
          {/* Mode Toggle */}
          <div className="flex rounded-lg overflow-hidden border border-gray-200">
            <button
              onClick={() => { setPnlMode('fy'); }}
              className={`px-4 py-2 text-sm font-medium transition-colors ${
                pnlMode === 'fy' ? 'bg-red-600 text-white' : 'bg-white text-gray-700 hover:bg-gray-50'
              }`}
            >
              Fiscal Year
            </button>
            <button
              onClick={() => { setPnlMode('custom'); setPnlSummary(null); setPnlMonthly([]); }}
              className={`px-4 py-2 text-sm font-medium transition-colors ${
                pnlMode === 'custom' ? 'bg-red-600 text-white' : 'bg-white text-gray-700 hover:bg-gray-50'
              }`}
            >
              Custom Dates
            </button>
          </div>

          {/* FY Selector */}
          {pnlMode === 'fy' && (
            <select
              value={pnlFyYear}
              onChange={e => { setPnlFyYear(parseInt(e.target.value)); }}
              className="px-3 py-2 border border-gray-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-red-500 bg-white"
            >
              {Array.from({ length: 5 }, (_, i) => {
                const y = new Date().getFullYear() - i;
                return <option key={y} value={y}>FY {y}-{(y + 1).toString().slice(2)}</option>;
              })}
            </select>
          )}

          {/* Custom Date Range */}
          {pnlMode === 'custom' && (
            <DateRangePicker
              label="📅 Date Range"
              startDate={pnlCustomStart}
              endDate={pnlCustomEnd}
              onStartDateChange={(date) => setPnlCustomStart(date)}
              onEndDateChange={(date) => setPnlCustomEnd(date)}
              minDate="2000-01-01"
              maxDate={new Date().toISOString().split('T')[0]}
              compact
              startLabel="Start Date"
              endLabel="End Date"
            />
          )}

          <button onClick={loadPnl} className="px-4 py-2 bg-red-600 hover:bg-red-700 text-white text-sm font-medium rounded-lg transition-colors">
            Refresh
          </button>
        </div>

        {/* Custom date range label */}
        {pnlMode === 'custom' && pnlCustomStart && pnlCustomEnd && (
          <p className="text-xs text-gray-500 mt-2">
            Showing data from <strong>{new Date(pnlCustomStart + 'T00:00:00').toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' })}</strong> to <strong>{new Date(pnlCustomEnd + 'T00:00:00').toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' })}</strong>
          </p>
        )}
      </div>

      {/* Prompt for custom mode */}
      {pnlMode === 'custom' && (!pnlCustomStart || !pnlCustomEnd) && (
        <div className="bg-blue-50 border border-blue-200 rounded-xl p-6 text-center">
          <p className="text-blue-600 text-sm font-medium">📅 Select both start and end dates above to view P&L data for that period</p>
        </div>
      )}

      {/* Tab Bar */}
      <div className="flex gap-1 bg-gray-100 rounded-lg p-1">
        <button
          onClick={() => setPnlTab('summary')}
          className={`flex-1 px-4 py-2 text-sm font-medium rounded-md transition-colors ${pnlTab === 'summary' ? 'bg-white text-gray-900 shadow-sm' : 'text-gray-500 hover:text-gray-700'}`}
        >
          📊 Summary
        </button>
        <button
          onClick={() => setPnlTab('subcategory')}
          className={`flex-1 px-4 py-2 text-sm font-medium rounded-md transition-colors ${pnlTab === 'subcategory' ? 'bg-white text-gray-900 shadow-sm' : 'text-gray-500 hover:text-gray-700'}`}
        >
          🏷️ Sub-Category Revenue
        </button>
      </div>

      {/* ─── SUMMARY TAB ─── */}
      {pnlTab === 'summary' && (
        <>
          {/* Summary Cards */}
          {pnlSummary && (
            <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
              {renderSummaryCard('Gross Revenue', fmt(pnlSummary.revenue), 'Rent & charges (excl. security)', 'text-green-600')}
              {renderSummaryCard('Security Deposits', fmt(pnlSummary.security_collected || 0), 'Collected (refundable)', 'text-teal-600')}
              {renderSummaryCard('Refunds', fmt(pnlSummary.refunds), 'Money returned (excl. security)', 'text-orange-600')}
              {renderSummaryCard('Net Revenue', fmt(pnlSummary.net_revenue), 'Revenue after refunds', 'text-blue-600')}
              {renderSummaryCard('Expenses', fmt(pnlSummary.expenses), 'Operating expenses', 'text-red-600')}
              {renderSummaryCard('Purchases', fmt(pnlSummary.purchases), 'Inventory cost', 'text-purple-600')}
              {renderSummaryCard(
                pnlSummary.profit >= 0 ? 'Net Profit' : 'Net Loss',
                fmt(Math.abs(pnlSummary.profit)),
                `${pnlSummary.profit_margin}% margin`,
                pnlSummary.profit >= 0 ? 'text-green-700' : 'text-red-700'
              )}
            </div>
          )}

          {/* Profit/Loss Bar Visual */}
          {pnlSummary && pnlSummary.net_revenue > 0 && (
            <div className="bg-white rounded-xl border border-gray-200 p-5">
              <h3 className="text-sm font-semibold text-gray-700 mb-3">Revenue Breakdown</h3>
              <div className="flex h-8 rounded-full overflow-hidden bg-gray-100">
                {pnlSummary.profit > 0 && (
                  <div className="bg-green-500 flex items-center justify-center text-white text-xs font-bold" style={{ width: `${Math.round((pnlSummary.profit / pnlSummary.net_revenue) * 100)}%` }}>
                    Profit {Math.round((pnlSummary.profit / pnlSummary.net_revenue) * 100)}%
                  </div>
                )}
                {pnlSummary.expenses > 0 && (
                  <div className="bg-red-400 flex items-center justify-center text-white text-xs font-bold" style={{ width: `${Math.round((pnlSummary.expenses / pnlSummary.net_revenue) * 100)}%` }}>
                    Expenses {Math.round((pnlSummary.expenses / pnlSummary.net_revenue) * 100)}%
                  </div>
                )}
                {pnlSummary.purchases > 0 && (
                  <div className="bg-purple-400 flex items-center justify-center text-white text-xs font-bold" style={{ width: `${Math.round((pnlSummary.purchases / pnlSummary.net_revenue) * 100)}%` }}>
                    Purchases {Math.round((pnlSummary.purchases / pnlSummary.net_revenue) * 100)}%
                  </div>
                )}
              </div>
            </div>
          )}

          {/* Monthly Breakdown Table (FY mode only) */}
          {pnlMode === 'fy' && (
          <div className="bg-white rounded-xl border border-gray-200 overflow-hidden">
            <div className="px-5 py-3 border-b border-gray-100 bg-gray-50">
              <h3 className="text-sm font-semibold text-gray-700">Monthly P&L — FY {pnlFyYear}-{(pnlFyYear + 1).toString().slice(2)}</h3>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="bg-gray-50 text-gray-600 text-xs uppercase">
                  <tr>
                    <th className="px-4 py-3 text-left">Month</th>
                    <th className="px-4 py-3 text-right">Revenue</th>
                    <th className="px-4 py-3 text-right">Refunds</th>
                    <th className="px-4 py-3 text-right">Net Revenue</th>
                    <th className="px-4 py-3 text-right">Expenses</th>
                    <th className="px-4 py-3 text-right">Purchases</th>
                    <th className="px-4 py-3 text-right">Profit/Loss</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100">
                  {pnlMonthly.length === 0 ? (
                    <tr><td colSpan={7} className="px-4 py-8 text-center text-gray-400">No data for this fiscal year</td></tr>
                  ) : pnlMonthly.map((row: any, i: number) => (
                    <tr key={i} className="hover:bg-gray-50">
                      <td className="px-4 py-3 font-medium text-gray-900">{row.month_label}</td>
                      <td className="px-4 py-3 text-right text-green-600">{fmt(row.revenue)}</td>
                      <td className="px-4 py-3 text-right text-orange-500">{fmt(row.refunds)}</td>
                      <td className="px-4 py-3 text-right text-blue-600 font-medium">{fmt(row.net_revenue)}</td>
                      <td className="px-4 py-3 text-right text-red-500">{fmt(row.expenses)}</td>
                      <td className="px-4 py-3 text-right text-purple-500">{fmt(row.purchases)}</td>
                      <td className={`px-4 py-3 text-right font-bold ${row.profit >= 0 ? 'text-green-700' : 'text-red-700'}`}>
                        {row.profit >= 0 ? '+' : '-'}{fmt(Math.abs(row.profit))}
                      </td>
                    </tr>
                  ))}
                  {/* Totals row */}
                  {pnlMonthly.length > 0 && (
                    <tr className="bg-gray-100 font-bold">
                      <td className="px-4 py-3 text-gray-900">TOTAL</td>
                      <td className="px-4 py-3 text-right text-green-700">{fmt(pnlMonthly.reduce((s: number, r: any) => s + r.revenue, 0))}</td>
                      <td className="px-4 py-3 text-right text-orange-600">{fmt(pnlMonthly.reduce((s: number, r: any) => s + r.refunds, 0))}</td>
                      <td className="px-4 py-3 text-right text-blue-700">{fmt(pnlMonthly.reduce((s: number, r: any) => s + r.net_revenue, 0))}</td>
                      <td className="px-4 py-3 text-right text-red-600">{fmt(pnlMonthly.reduce((s: number, r: any) => s + r.expenses, 0))}</td>
                      <td className="px-4 py-3 text-right text-purple-600">{fmt(pnlMonthly.reduce((s: number, r: any) => s + r.purchases, 0))}</td>
                      <td className={`px-4 py-3 text-right ${pnlMonthly.reduce((s: number, r: any) => s + r.profit, 0) >= 0 ? 'text-green-700' : 'text-red-700'}`}>
                        {(() => { const t = pnlMonthly.reduce((s: number, r: any) => s + r.profit, 0); return `${t >= 0 ? '+' : '-'}${fmt(Math.abs(t))}`; })()}
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>)}
        </>
      )}

      {/* ─── SUB-CATEGORY TAB ─── */}
      {pnlTab === 'subcategory' && subCategoryData && (
        <div className="bg-white rounded-xl border border-gray-200 overflow-hidden">
          <div className="px-5 py-3 border-b border-gray-100 bg-gray-50 flex items-center justify-between">
            <h3 className="text-sm font-semibold text-gray-700">Revenue by Product Type</h3>
            <span className="text-xs text-gray-400">{subCategoryData.items.length} types</span>
          </div>
          {subCategoryData.items.length === 0 ? (
            <p className="text-sm text-gray-500 text-center py-8">No revenue data for this period</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="bg-gray-50 text-gray-600 text-xs uppercase">
                  <tr>
                    <th className="px-4 py-3 text-left">Product Type</th>
                    <th className="px-4 py-3 text-left">Category</th>
                    <th className="px-4 py-3 text-right">Bookings</th>
                    <th className="px-4 py-3 text-right">Charged</th>
                    <th className="px-4 py-3 text-right">Collected</th>
                    <th className="px-4 py-3 text-right">Pending</th>
                    <th className="px-4 py-3 text-left w-40">Share</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100">
                  {subCategoryData.items.map((row: any, i: number) => {
                    const sharePercent = subCategoryData.totals.total_collected > 0
                      ? Math.round((row.total_collected / subCategoryData.totals.total_collected) * 100)
                      : 0;
                    const colors = ['bg-blue-500', 'bg-green-500', 'bg-purple-500', 'bg-orange-500', 'bg-pink-500', 'bg-teal-500', 'bg-red-500', 'bg-yellow-500', 'bg-indigo-500', 'bg-cyan-500'];
                    return (
                      <tr key={i} className="hover:bg-gray-50">
                        <td className="px-4 py-3 font-medium text-gray-900">{row.sub_category}</td>
                        <td className="px-4 py-3">
                          <span className={`px-2 py-0.5 rounded-full text-xs font-medium ${row.category === 'Women' ? 'bg-pink-100 text-pink-700' : row.category === 'Men' ? 'bg-blue-100 text-blue-700' : 'bg-gray-100 text-gray-700'}`}>
                            {row.category}
                          </span>
                        </td>
                        <td className="px-4 py-3 text-right text-gray-600">{row.bookings_count}</td>
                        <td className="px-4 py-3 text-right text-gray-600">{fmt(row.total_charged)}</td>
                        <td className="px-4 py-3 text-right font-semibold text-green-600">{fmt(row.total_collected)}</td>
                        <td className="px-4 py-3 text-right font-medium text-red-500">{row.total_pending > 0 ? fmt(row.total_pending) : '—'}</td>
                        <td className="px-4 py-3">
                          <div className="flex items-center gap-2">
                            <div className="flex-1 h-2 bg-gray-100 rounded-full overflow-hidden">
                              <div className={`h-full rounded-full ${colors[i % colors.length]}`} style={{ width: `${sharePercent}%` }} />
                            </div>
                            <span className="text-xs text-gray-500 w-8 text-right">{sharePercent}%</span>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                  {/* Totals */}
                  <tr className="bg-gray-100 font-bold">
                    <td className="px-4 py-3 text-gray-900">TOTAL</td>
                    <td className="px-4 py-3" />
                    <td className="px-4 py-3 text-right text-gray-700">{subCategoryData.totals.bookings_count}</td>
                    <td className="px-4 py-3 text-right text-gray-700">{fmt(subCategoryData.totals.total_charged)}</td>
                    <td className="px-4 py-3 text-right text-green-700">{fmt(subCategoryData.totals.total_collected)}</td>
                    <td className="px-4 py-3 text-right text-red-600">{fmt(subCategoryData.totals.total_pending)}</td>
                    <td className="px-4 py-3" />
                  </tr>
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
    </div>
  );

  // ── Active panel renderer ─────────────────────────────────────────────

  // ── Booking Details Panel ──────────────────────────────────────────────

  const fmtMeasurements = (m: Record<string, any> | null) => {
    if (!m || typeof m !== 'object') return null;
    const entries = Object.entries(m).filter(([, v]) => v !== null && v !== undefined && v !== '');
    return entries.length > 0 ? entries : null;
  };

  const handleBookingDetailsFilter = () => {
    loadBookingDetails(bookingDetailsFilters);
  };

  const clearBookingDetailsFilters = () => {
    setBookingDetailsFilters({ pickup_from: '', pickup_to: '' });
    setBookingDetailsCategoryFilter('');
    loadBookingDetails({ pickup_from: '', pickup_to: '' });
  };

  const toggleExpandRow = (id: number) => {
    setBookingDetailsExpandedRows(prev => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id); else next.add(id);
      return next;
    });
  };

  // Group data by booking_id for counting unique bookings
  const groupByBooking = (data: BookingDetailRow[]) => {
    const groups: Map<number, BookingDetailRow[]> = new Map();
    data.forEach(row => {
      if (!groups.has(row.booking_id)) groups.set(row.booking_id, []);
      groups.get(row.booking_id)!.push(row);
    });
    return groups;
  };

  // Group data by booking_id + pickup_date for print card view
  // So products with different pickup dates within the same booking get separate cards
  const groupByBookingAndDate = (data: BookingDetailRow[]) => {
    const groups: Map<string, BookingDetailRow[]> = new Map();
    data.forEach(row => {
      const key = `${row.booking_id}|${row.pickup_date}`;
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key)!.push(row);
    });
    return groups;
  };

  const handlePrint = () => {
    setBookingDetailsPrintMode(true);
    setTimeout(() => {
      window.print();
      setBookingDetailsPrintMode(false);
    }, 200);
  };

  const renderBookingDetails = () => {
    // Extract unique categories from all data for the filter dropdown
    const allCategories = Array.from(new Set(bookingDetailsData.map(r => r.category || 'Other'))).sort();

    // Apply category filter
    const filteredData = bookingDetailsCategoryFilter
      ? bookingDetailsData.filter(r => (r.category || 'Other') === bookingDetailsCategoryFilter)
      : bookingDetailsData;

    const grouped = groupByBooking(filteredData);
    const uniqueBookings = grouped.size;
    const transportCount = filteredData.filter(r => r.transport_opted).length;

    return (
      <div className="space-y-6">
        {/* Summary Cards */}
        <div className="grid grid-cols-1 sm:grid-cols-4 gap-4 print:hidden">
          {renderSummaryCard('Total Products', String(filteredData.length), bookingDetailsCategoryFilter ? `Filtered: ${bookingDetailsCategoryFilter}` : 'Items in date range')}
          {renderSummaryCard('Unique Bookings', String(uniqueBookings), 'Distinct bookings')}
          {renderSummaryCard('Transport Opted', String(transportCount), `${filteredData.length > 0 ? Math.round(transportCount / filteredData.length * 100) : 0}% of products`)}
          {renderSummaryCard('Categories', String(allCategories.length), allCategories.join(', '))}
        </div>

        {/* Filters */}
        <div className="bg-white rounded-xl shadow-sm border border-gray-100 p-4 print:hidden">
          <div className="flex flex-wrap items-end gap-3">
            <div className="sm:col-span-2">
              <DateRangePicker
                label="📅 Pickup Date Range"
                startDate={bookingDetailsFilters.pickup_from}
                endDate={bookingDetailsFilters.pickup_to}
                onStartDateChange={(date) => { setBookingDetailsFilters(f => ({ ...f, pickup_from: date })); }}
                onEndDateChange={(date) => { setBookingDetailsFilters(f => ({ ...f, pickup_to: date })); }}
                minDate="2000-01-01"
                compact
                startLabel="Pickup From"
                endLabel="Pickup To"
              />
            </div>
            <button onClick={handleBookingDetailsFilter} className="px-4 py-2 bg-red-600 text-white rounded-lg text-sm font-medium hover:bg-red-700 transition-colors">
              Apply
            </button>
            {(bookingDetailsFilters.pickup_from || bookingDetailsFilters.pickup_to) && (
              <button onClick={clearBookingDetailsFilters} className="px-3 py-2 text-sm text-gray-600 hover:text-red-600 font-medium transition-colors">
                Clear
              </button>
            )}

            {/* Category Filter */}
            {allCategories.length > 0 && (
              <div className="flex items-center gap-2">
                <span className="text-xs font-medium text-gray-500">Category:</span>
                <select
                  value={bookingDetailsCategoryFilter}
                  onChange={e => setBookingDetailsCategoryFilter(e.target.value)}
                  className="px-3 py-2 border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-red-500 focus:border-red-500 bg-white min-w-[140px]"
                >
                  <option value="">All Categories</option>
                  {allCategories.map(cat => (
                    <option key={cat} value={cat}>{cat}</option>
                  ))}
                </select>
                {bookingDetailsCategoryFilter && (
                  <button
                    onClick={() => setBookingDetailsCategoryFilter('')}
                    className="text-xs text-red-500 hover:text-red-700 font-medium transition-colors"
                  >
                    ✕
                  </button>
                )}
              </div>
            )}

            <div className="ml-auto">
              <button
                onClick={handlePrint}
                className="flex items-center gap-1.5 px-4 py-2 bg-gray-800 text-white text-sm font-medium rounded-lg hover:bg-gray-900 transition-colors"
              >
                🖨️ Print
              </button>
            </div>
          </div>
        </div>

        {/* ── Table View (on-screen) ── */}
        <div className="print:hidden">
          {filteredData.length === 0 ? (
            <div className="text-center py-16 text-gray-400">
              <p className="text-lg">{bookingDetailsCategoryFilter ? `No products found for "${bookingDetailsCategoryFilter}" category` : 'No booking details found'}</p>
              <p className="text-sm mt-1">{bookingDetailsCategoryFilter ? 'Try selecting a different category or clear the filter' : 'Select a pickup date range and click Apply'}</p>
            </div>
          ) : (
            <div className="bg-white rounded-xl shadow-sm border border-gray-100 overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="bg-gray-50 border-b border-gray-200">
                      <th className="px-3 py-3 text-left text-xs font-semibold text-gray-600">Pickup</th>
                      <th className="px-3 py-3 text-left text-xs font-semibold text-gray-600">Drop</th>
                      <th className="px-3 py-3 text-left text-xs font-semibold text-gray-600">Bkg#</th>
                      <th className="px-3 py-3 text-left text-xs font-semibold text-gray-600">Product</th>
                      <th className="px-3 py-3 text-left text-xs font-semibold text-gray-600">Category</th>
                      <th className="px-3 py-3 text-left text-xs font-semibold text-gray-600">Customer</th>
                      <th className="px-3 py-3 text-left text-xs font-semibold text-gray-600">Phone</th>
                      <th className="px-3 py-3 text-left text-xs font-semibold text-gray-600">Transport</th>
                      <th className="px-3 py-3 text-left text-xs font-semibold text-gray-600">Measurements</th>
                      <th className="px-3 py-3 text-center text-xs font-semibold text-gray-600"></th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-100">
                    {filteredData.map(row => {
                      const expanded = bookingDetailsExpandedRows.has(row.booking_product_id);
                      const mEntries = fmtMeasurements(row.measurements);
                      return (
                        <>
                          <tr key={row.booking_product_id} className="hover:bg-gray-50 transition-colors">
                            <td className="px-3 py-2.5 whitespace-nowrap">{fmtDate(row.pickup_date)}</td>
                            <td className="px-3 py-2.5 whitespace-nowrap">{fmtDate(row.drop_date)}</td>
                            <td className="px-3 py-2.5">
                              <Link href={`/bookings/${row.booking_id}`} className="text-red-600 hover:underline font-medium">
                                #{row.booking_id}
                              </Link>
                            </td>
                            <td className="px-3 py-2.5">
                              <span className="font-medium">{row.product_name}</span>
                              {row.product_code && <span className="text-gray-400 text-xs ml-1">({row.product_code})</span>}
                              {row.size && <span className="text-xs bg-gray-100 text-gray-600 px-1.5 py-0.5 rounded ml-1">{row.size}</span>}
                            </td>
                            <td className="px-3 py-2.5">
                              <span className={`inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium ${
                                (row.category || 'Other') === 'Men' ? 'bg-blue-50 text-blue-700' :
                                (row.category || 'Other') === 'Women' ? 'bg-pink-50 text-pink-700' :
                                'bg-gray-100 text-gray-600'
                              }`}>
                                {row.category || 'Other'}
                              </span>
                            </td>
                            <td className="px-3 py-2.5 font-medium">{row.customer_name}</td>
                            <td className="px-3 py-2.5 text-xs">
                              <div>{row.customer_phone}</div>
                              {row.customer_alternate_phone && <div className="text-gray-400">{row.customer_alternate_phone}</div>}
                            </td>
                            <td className="px-3 py-2.5">
                              {row.transport_opted ? (
                                <span className="inline-flex items-center gap-1 text-green-700 bg-green-50 px-2 py-0.5 rounded-full text-xs font-medium">✅ Yes</span>
                              ) : (
                                <span className="text-gray-400 text-xs">No</span>
                              )}
                            </td>
                            <td className="px-3 py-2.5">
                              {mEntries ? (
                                <span className="text-xs text-gray-500">{mEntries.length} field{mEntries.length > 1 ? 's' : ''}</span>
                              ) : (
                                <span className="text-gray-300 text-xs">—</span>
                              )}
                            </td>
                            <td className="px-3 py-2.5 text-center">
                              {(row.transport_opted || mEntries) && (
                                <button
                                  onClick={() => toggleExpandRow(row.booking_product_id)}
                                  className="text-gray-400 hover:text-gray-700 text-xs transition-colors"
                                >
                                  {expanded ? '▲ Less' : '▼ More'}
                                </button>
                              )}
                            </td>
                          </tr>
                          {expanded && (
                            <tr key={`${row.booking_product_id}-detail`} className="bg-gray-50">
                              <td colSpan={10} className="px-6 py-3">
                                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
                                  {row.transport_opted && row.transport_details && (
                                    <div>
                                      <p className="font-semibold text-gray-700 mb-1">🚚 Transport Details</p>
                                      <div className="bg-white rounded-lg p-3 space-y-1 border border-gray-200">
                                        {row.transport_details.transporter_name && <p><span className="text-gray-500">Transporter:</span> {row.transport_details.transporter_name}</p>}
                                        {row.transport_details.bus_no && <p><span className="text-gray-500">Bus No:</span> {row.transport_details.bus_no}</p>}
                                        {row.transport_details.phone && <p><span className="text-gray-500">Phone:</span> {row.transport_details.phone}</p>}
                                        {row.transport_details.destination && <p><span className="text-gray-500">Destination:</span> {row.transport_details.destination}</p>}
                                        {row.transport_details.destination_address && <p><span className="text-gray-500">Address:</span> {row.transport_details.destination_address}</p>}
                                        {row.transport_details.destination_phone && <p><span className="text-gray-500">Dest Phone:</span> {row.transport_details.destination_phone}</p>}
                                      </div>
                                    </div>
                                  )}
                                  {mEntries && (
                                    <div>
                                      <p className="font-semibold text-gray-700 mb-1">📏 Measurements</p>
                                      <div className="bg-white rounded-lg p-3 border border-gray-200">
                                        <div className="grid grid-cols-2 gap-x-4 gap-y-1">
                                          {mEntries.map(([key, val]) => (
                                            <p key={key}>
                                              <span className="text-gray-500">{key.replace(/_/g, ' ').replace(/\b\w/g, c => c.toUpperCase())}:</span>{' '}
                                              <span className="font-medium">{String(val)}</span>
                                            </p>
                                          ))}
                                        </div>
                                      </div>
                                    </div>
                                  )}
                                  {row.special_requirements && (
                                    <div className="sm:col-span-2">
                                      <p className="font-semibold text-gray-700 mb-1">📝 Special Requirements</p>
                                      <p className="text-gray-600">{row.special_requirements}</p>
                                    </div>
                                  )}
                                </div>
                              </td>
                            </tr>
                          )}
                        </>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>

        {/* ── Print Card View ── */}
        {bookingDetailsPrintMode && (
          <div className="hidden print:block">
            <div className="text-center mb-4">
              <h2 className="text-lg font-bold">Booking Details Report</h2>
              {bookingDetailsFilters.pickup_from && bookingDetailsFilters.pickup_to && (
                <p className="text-sm text-gray-600">Pickup: {fmtDate(bookingDetailsFilters.pickup_from)} — {fmtDate(bookingDetailsFilters.pickup_to)}</p>
              )}
              {bookingDetailsCategoryFilter && (
                <p className="text-sm text-gray-600">Category: {bookingDetailsCategoryFilter}</p>
              )}
              <p className="text-xs text-gray-400">Generated: {new Date().toLocaleDateString('en-IN')}</p>
            </div>
            {Array.from(groupByBookingAndDate(filteredData).entries()).map(([groupKey, products]) => {
              const first = products[0];
              return (
                <div key={groupKey} className="border border-gray-400 rounded-lg mb-4 break-inside-avoid">
                  {/* Card Header */}
                  <div className="bg-gray-100 px-4 py-2 rounded-t-lg border-b border-gray-300">
                    <p className="font-bold text-sm">
                      Booking #{first.booking_id} &nbsp;|&nbsp; Pickup: {fmtDate(first.pickup_date)} &nbsp;|&nbsp; Drop: {fmtDate(first.drop_date)}
                    </p>
                    <p className="text-xs text-gray-700">
                      Customer: {first.customer_name} &nbsp;|&nbsp; Ph: {first.customer_phone}
                      {first.customer_alternate_phone ? ` | Alt Ph: ${first.customer_alternate_phone}` : ''}
                    </p>
                  </div>
                  {/* Products */}
                  <div className="px-4 py-2">
                    {products.map((prod, idx) => {
                      const pm = fmtMeasurements(prod.measurements);
                      return (
                        <div key={prod.booking_product_id}>
                          {idx > 0 && <hr className="border-dashed border-gray-300 my-2" />}
                          <p className="font-semibold text-sm">
                            Product: {prod.product_name}
                            {prod.product_code ? ` (${prod.product_code})` : ''}
                            {prod.size ? ` | Size: ${prod.size}` : ''}
                          </p>
                          {/* Show drop date if different from first product's drop date */}
                          {prod.drop_date !== first.drop_date && (
                            <p className="text-xs text-gray-600">
                              Drop: {fmtDate(prod.drop_date)}
                            </p>
                          )}
                          <p className="text-xs mt-0.5">
                            <span className="font-medium">Transport:</span>{' '}
                            {prod.transport_opted ? (
                              <>
                                ✅ Yes
                                {prod.transport_details?.transporter_name && ` — ${prod.transport_details.transporter_name}`}
                                {prod.transport_details?.bus_no && ` | Bus: ${prod.transport_details.bus_no}`}
                                {prod.transport_details?.destination && ` | Dest: ${prod.transport_details.destination}`}
                                {prod.transport_details?.destination_phone && ` | Ph: ${prod.transport_details.destination_phone}`}
                              </>
                            ) : 'No'}
                          </p>
                          {pm && (
                            <p className="text-xs mt-0.5">
                              <span className="font-medium">Measurements:</span>{' '}
                              {pm.map(([k, v]) => `${k.replace(/_/g, ' ').replace(/\b\w/g, c => c.toUpperCase())}: ${v}`).join(' | ')}
                            </p>
                          )}
                          {prod.special_requirements && (
                            <p className="text-xs mt-0.5 text-gray-600">
                              <span className="font-medium">Notes:</span> {prod.special_requirements}
                            </p>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    );
  };

  const renderActiveReport = () => {
    if (loading) {
      return (
        <div className="flex items-center justify-center py-20">
          <div className="animate-spin rounded-full h-10 w-10 border-b-2 border-red-600"></div>
        </div>
      );
    }

    switch (activeReport) {
      case 'ledger':    return renderLedger();
      case 'cash-ledger': return renderCashLedger();
      case 'rental':    return renderRental();
      case 'charges':   return renderCharges();
      case 'dead':      return renderDeadInventory();
      case 'exchange-cancel': return renderExchangeCancel();
      case 'seasonal': return renderSeasonalDemand();
      case 'security':  return renderSecurityDeposits();
      case 'customers': return renderCustomers();
      case 'salesman':  return renderSalesman();
      case 'products':  return renderProducts();
      case 'expenses':  return renderExpenses();
      case 'pnl':       return renderPnl();
      case 'booking-details': return renderBookingDetails();
      case 'upcoming-ops': return renderUpcomingOps();
      case 'outstanding': return renderOutstandingPayments();
      case 'delete-bookings': return renderDeleteBookings();
      default:          return null;
    }
  };

  // ── Outstanding Payments Panel ────────────────────────────────────────

  useEffect(() => {
    if (activeReport === 'outstanding') {
      loadOutstandingPayments(bucketParam || undefined);
      if (bucketParam) setOutstandingBucket(bucketParam);
    }
  }, [activeReport, bucketParam]);

  const loadOutstandingPayments = async (bucketOverride?: string) => {
    const b = bucketOverride !== undefined ? bucketOverride : outstandingBucket;
    setLoading(true);
    try {
      const params: any = {};
      if (b) params.bucket = b;
      if (outstandingStartDate) params.start_date = outstandingStartDate;
      if (outstandingEndDate) params.end_date = outstandingEndDate;
      const res = await reportsApi.getOutstandingPayments(params);
      setOutstandingData(res.data);
    } catch (error: any) {
      toast.error(error?.response?.data?.error || 'Failed to fetch outstanding payments');
    } finally {
      setLoading(false);
    }
  };

  const bucketOptions = [
    { key: '', label: 'All', emoji: '📋' },
    { key: 'recent', label: '0–7 Days', emoji: '🟢' },
    { key: 'medium', label: '7–30 Days', emoji: '🟡' },
    { key: 'old', label: '30+ Days', emoji: '🔴' },
  ];

  const renderOutstandingPayments = () => {
    return (
      <div className="space-y-6">
        {/* Filters */}
        <div className="bg-white rounded-xl shadow-sm border border-gray-100 p-4">
          <div className="flex items-center gap-4 flex-wrap">
            {/* Bucket quick-filter buttons */}
            <div className="flex gap-2">
              {bucketOptions.map(opt => (
                <button
                  key={opt.key}
                  onClick={() => { setOutstandingBucket(opt.key); loadOutstandingPayments(opt.key); }}
                  className={`px-3 py-1.5 rounded-lg text-sm font-medium transition-colors ${
                    outstandingBucket === opt.key ? 'bg-gray-900 text-white' : 'bg-gray-100 text-gray-600 hover:bg-gray-200'
                  }`}
                >
                  {opt.emoji} {opt.label}
                </button>
              ))}
            </div>

            {/* Date Range Picker */}
            <DateRangePicker
              label=""
              startDate={outstandingStartDate}
              endDate={outstandingEndDate}
              onStartDateChange={(d) => setOutstandingStartDate(d)}
              onEndDateChange={(d) => setOutstandingEndDate(d)}
              compact
              startLabel="From"
              endLabel="To"
            />

            <button
              onClick={() => loadOutstandingPayments()}
              disabled={loading}
              className="px-4 py-1.5 bg-gray-900 text-white rounded-lg text-sm font-medium hover:bg-gray-800 disabled:opacity-50 transition-colors"
            >
              {loading ? 'Loading...' : 'Apply'}
            </button>

            {(outstandingStartDate || outstandingEndDate || outstandingBucket) && (
              <button
                onClick={() => { setOutstandingBucket(''); setOutstandingStartDate(''); setOutstandingEndDate(''); loadOutstandingPayments(''); }}
                className="px-3 py-1.5 text-sm text-gray-600 hover:text-red-600 font-medium transition-colors"
              >
                Clear
              </button>
            )}
          </div>
        </div>

        {/* Summary Cards */}
        {outstandingData && (
          <>
            <div className="grid grid-cols-4 gap-4">
              <button onClick={() => { setOutstandingBucket(''); loadOutstandingPayments(''); }}
                className={`text-left rounded-xl shadow-sm border p-5 transition-all ${!outstandingBucket ? 'border-gray-400 ring-2 ring-gray-200' : 'border-gray-100 hover:shadow-md'} bg-white`}>
                <p className="text-xs text-gray-500 font-medium mb-1">Total Outstanding</p>
                <p className="text-2xl font-bold text-gray-900">{fmt(outstandingData.summary.total)}</p>
                <p className="text-xs text-gray-400 mt-1">{outstandingData.summary.count} booking{outstandingData.summary.count !== 1 ? 's' : ''}</p>
              </button>
              <button onClick={() => { setOutstandingBucket('recent'); loadOutstandingPayments('recent'); }}
                className={`text-left rounded-xl border p-5 transition-all ${outstandingBucket === 'recent' ? 'border-green-400 ring-2 ring-green-200' : 'border-green-100 hover:shadow-md'} bg-green-50`}>
                <p className="text-xs text-green-700 font-medium mb-1">🟢 0–7 days</p>
                <p className="text-xl font-bold text-green-800">{fmt(outstandingData.summary.buckets.recent.amount)}</p>
                <p className="text-xs text-green-600 mt-1">{outstandingData.summary.buckets.recent.count} bookings</p>
              </button>
              <button onClick={() => { setOutstandingBucket('medium'); loadOutstandingPayments('medium'); }}
                className={`text-left rounded-xl border p-5 transition-all ${outstandingBucket === 'medium' ? 'border-yellow-400 ring-2 ring-yellow-200' : 'border-yellow-100 hover:shadow-md'} bg-yellow-50`}>
                <p className="text-xs text-yellow-700 font-medium mb-1">🟡 7–30 days</p>
                <p className="text-xl font-bold text-yellow-800">{fmt(outstandingData.summary.buckets.medium.amount)}</p>
                <p className="text-xs text-yellow-600 mt-1">{outstandingData.summary.buckets.medium.count} bookings</p>
              </button>
              <button onClick={() => { setOutstandingBucket('old'); loadOutstandingPayments('old'); }}
                className={`text-left rounded-xl border p-5 transition-all ${outstandingBucket === 'old' ? 'border-red-400 ring-2 ring-red-200' : 'border-red-100 hover:shadow-md'} bg-red-50`}>
                <p className="text-xs text-red-700 font-medium mb-1">🔴 30+ days</p>
                <p className="text-xl font-bold text-red-800">{fmt(outstandingData.summary.buckets.old.amount)}</p>
                <p className="text-xs text-red-600 mt-1">{outstandingData.summary.buckets.old.count} bookings</p>
              </button>
            </div>

            {/* Detail Table */}
            <div className="bg-white rounded-xl shadow-sm border border-gray-100">
              {outstandingData.items.length === 0 ? (
                <p className="text-sm text-gray-500 text-center py-8">No outstanding payments{outstandingBucket ? ' for this filter' : ''}! 🎉</p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead className="bg-gray-50">
                      <tr>
                        <th className="px-4 py-3 text-left text-xs font-medium text-gray-500">Booking</th>
                        <th className="px-4 py-3 text-left text-xs font-medium text-gray-500">Customer</th>
                        <th className="px-4 py-3 text-left text-xs font-medium text-gray-500">Phone</th>
                        <th className="px-4 py-3 text-left text-xs font-medium text-gray-500">Pickup</th>
                        <th className="px-4 py-3 text-left text-xs font-medium text-gray-500">Drop</th>
                        <th className="px-4 py-3 text-right text-xs font-medium text-gray-500">Due Amount</th>
                        <th className="px-4 py-3 text-right text-xs font-medium text-gray-500">Pickup In</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-gray-100">
                      {outstandingData.items.map((item: any) => {
                        const daysUntil = parseInt(item.days_until_pickup) || 0;
                        const badgeClass = daysUntil < 0 ? 'bg-red-100 text-red-800' : daysUntil <= 7 ? 'bg-green-100 text-green-800' : daysUntil <= 30 ? 'bg-yellow-100 text-yellow-800' : 'bg-blue-100 text-blue-800';
                        const badgeLabel = daysUntil < 0 ? `${Math.abs(daysUntil)}d ago` : `${daysUntil}d`;
                        return (
                          <tr key={item.booking_id} className="hover:bg-gray-50">
                            <td className="px-4 py-3 font-mono">
                              <a href={`/bookings/${item.booking_id}`} className="text-blue-600 hover:underline">#{item.booking_id}</a>
                            </td>
                            <td className="px-4 py-3 text-gray-900 font-medium">{item.customer_name}</td>
                            <td className="px-4 py-3">
                              <a href={`tel:${item.customer_phone}`} className="text-blue-600 hover:underline">{item.customer_phone}</a>
                            </td>
                            <td className="px-4 py-3 text-gray-600">{fmtDate(item.pickup_date)}</td>
                            <td className="px-4 py-3 text-gray-600">{fmtDate(item.drop_date)}</td>
                            <td className="px-4 py-3 text-right font-semibold text-red-600">{fmt(item.outstanding_amount)}</td>
                            <td className="px-4 py-3 text-right">
                              <span className={`px-2 py-0.5 rounded-full text-xs font-bold ${badgeClass}`}>{badgeLabel}</span>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </>
        )}
      </div>
    );
  };

  // ── Upcoming Pickups & Returns Panel ──────────────────────────────────

  // Auto-load when module is selected
  useEffect(() => {
    if (activeReport === 'upcoming-ops' && !opsData) {
      loadUpcomingOps();
    }
  }, [activeReport]);

  const loadUpcomingOps = async (startOverride?: string, endOverride?: string) => {
    const s = startOverride || opsStartDate;
    const e = endOverride || opsEndDate;
    setLoading(true);
    try {
      const res = await reportsApi.getUpcomingOperations({ start_date: s, end_date: e });
      setOpsData(res.data);
    } catch (error: any) {
      toast.error(error?.response?.data?.error || 'Failed to fetch operations');
    } finally {
      setLoading(false);
    }
  };

  const setOpsQuickRange = (label: string) => {
    const now = new Date();
    const todayStr = now.toISOString().split('T')[0];
    let endStr = todayStr;

    if (label === 'Today') {
      endStr = todayStr;
    } else if (label === '3 Days') {
      const d = new Date(now);
      d.setDate(d.getDate() + 2);
      endStr = d.toISOString().split('T')[0];
    } else if (label === '7 Days') {
      const d = new Date(now);
      d.setDate(d.getDate() + 6);
      endStr = d.toISOString().split('T')[0];
    }

    setOpsStartDate(todayStr);
    setOpsEndDate(endStr);
    setOpsQuickLabel(label);
    loadUpcomingOps(todayStr, endStr);
  };

  const renderUpcomingOps = () => {
    return (
      <div className="space-y-6">
        {/* Controls */}
        <div className="bg-white rounded-xl shadow-sm border border-gray-100 p-4">
          <div className="flex items-center gap-4 flex-wrap">
            {/* Quick buttons */}
            <div className="flex gap-2">
              {['Today', '3 Days', '7 Days'].map(label => (
                <button
                  key={label}
                  onClick={() => setOpsQuickRange(label)}
                  className={`px-3 py-1.5 rounded-lg text-sm font-medium transition-colors ${
                    opsQuickLabel === label ? 'bg-gray-900 text-white' : 'bg-gray-100 text-gray-600 hover:bg-gray-200'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

            {/* Date Range Picker */}
            <DateRangePicker
              label=""
              startDate={opsStartDate}
              endDate={opsEndDate}
              onStartDateChange={(d) => { setOpsStartDate(d); setOpsQuickLabel(''); }}
              onEndDateChange={(d) => { setOpsEndDate(d); setOpsQuickLabel(''); }}
              compact
              startLabel="From"
              endLabel="To"
            />

            <button
              onClick={() => loadUpcomingOps()}
              disabled={loading}
              className="px-4 py-1.5 bg-gray-900 text-white rounded-lg text-sm font-medium hover:bg-gray-800 disabled:opacity-50 transition-colors ml-auto"
            >
              {loading ? 'Loading...' : 'Apply'}
            </button>
          </div>
        </div>

        {/* Tabs */}
        {opsData && (
          <div className="space-y-4">
            <div className="flex gap-2">
              {([
                { key: 'pickups' as const, label: 'Pickups', emoji: '🟢', count: opsData.pickups.count },
                { key: 'returns' as const, label: 'Returns', emoji: '🔵', count: opsData.returns.count },
                { key: 'overdue' as const, label: 'Overdue', emoji: '⚠️', count: opsData.overdue.count },
              ]).map(tab => (
                <button
                  key={tab.key}
                  onClick={() => setOpsTab(tab.key)}
                  className={`px-4 py-2.5 rounded-xl text-sm font-medium flex items-center gap-2 transition-all ${
                    opsTab === tab.key
                      ? tab.key === 'pickups' ? 'bg-green-100 text-green-800 border-2 border-green-300'
                      : tab.key === 'returns' ? 'bg-blue-100 text-blue-800 border-2 border-blue-300'
                      : 'bg-red-100 text-red-800 border-2 border-red-300'
                      : 'bg-gray-100 text-gray-600 border-2 border-transparent hover:bg-gray-200'
                  }`}
                >
                  <span>{tab.emoji}</span>
                  <span>{tab.label}</span>
                  <span className={`ml-1 px-2 py-0.5 rounded-full text-xs font-bold ${
                    opsTab === tab.key
                      ? tab.key === 'pickups' ? 'bg-green-200' : tab.key === 'returns' ? 'bg-blue-200' : 'bg-red-200'
                      : 'bg-gray-200'
                  }`}>{tab.count}</span>
                </button>
              ))}
            </div>

            {/* Detail Table */}
            <div className="bg-white rounded-xl shadow-sm border border-gray-100">
              {opsData[opsTab].items.length === 0 ? (
                <p className="text-sm text-gray-500 text-center py-8">No {opsTab} for the selected date.</p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead className="bg-gray-50">
                      <tr>
                        <th className="px-4 py-3 text-left text-xs font-medium text-gray-500">Booking</th>
                        <th className="px-4 py-3 text-left text-xs font-medium text-gray-500">Customer</th>
                        <th className="px-4 py-3 text-left text-xs font-medium text-gray-500">Phone</th>
                        <th className="px-4 py-3 text-left text-xs font-medium text-gray-500">Product</th>
                        <th className="px-4 py-3 text-left text-xs font-medium text-gray-500">Size</th>
                        <th className="px-4 py-3 text-left text-xs font-medium text-gray-500">Pickup</th>
                        <th className="px-4 py-3 text-left text-xs font-medium text-gray-500">Return</th>
                        {opsTab === 'overdue' && (
                          <th className="px-4 py-3 text-right text-xs font-medium text-gray-500">Days Late</th>
                        )}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-gray-100">
                      {opsData[opsTab].items.map((item: any) => (
                        <tr key={item.booking_product_id} className="hover:bg-gray-50">
                          <td className="px-4 py-3 font-mono text-blue-600">
                            <a href={`/bookings/${item.booking_id}`} className="hover:underline">#{item.booking_id}</a>
                          </td>
                          <td className="px-4 py-3 text-gray-900 font-medium">{item.customer_name}</td>
                          <td className="px-4 py-3">
                            <a href={`tel:${item.customer_phone}`} className="text-blue-600 hover:underline">{item.customer_phone}</a>
                          </td>
                          <td className="px-4 py-3 text-gray-600">{item.product_name}</td>
                          <td className="px-4 py-3 text-gray-600">{item.size || '—'}</td>
                          <td className="px-4 py-3 text-gray-600">{fmtDate(item.pickup_date)}</td>
                          <td className="px-4 py-3 text-gray-600">{fmtDate(item.drop_date)}</td>
                          {opsTab === 'overdue' && (
                            <td className="px-4 py-3 text-right">
                              <span className="px-2 py-0.5 rounded-full text-xs font-bold bg-red-100 text-red-800">{item.days_overdue}d late</span>
                            </td>
                          )}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>
        )}

        {!opsData && !loading && (
          <div className="bg-white rounded-xl shadow-sm border border-gray-100 p-8 text-center">
            <p className="text-gray-500">Click <strong>Refresh</strong> to load operations data.</p>
          </div>
        )}
      </div>
    );
  };

  // ── Delete Bookings Panel ─────────────────────────────────────────────

  const getDeleteDateRange = () => {
    if (deleteMode === 'fy') {
      return { start: `${deleteFyYear}-04-01`, end: `${deleteFyYear + 1}-03-31` };
    }
    return { start: deleteCustomStart, end: deleteCustomEnd };
  };

  const handleDeletePreview = async () => {
    const { start, end } = getDeleteDateRange();
    if (!start || !end) {
      toast.error('Please select a date range');
      return;
    }
    setDeletePreviewLoading(true);
    setDeletePreview(null);
    setSelectedBookingIds(new Set());
    try {
      const statusStr = Array.from(deleteStatusFilter).join(',');
      const res = await bookingsApi.previewByDateRange(start, end, statusStr || undefined);
      setDeletePreview(res.data);
      // Select all by default
      setSelectedBookingIds(new Set(res.data.bookings.map((b: any) => b.id)));
    } catch (error: any) {
      toast.error(error?.response?.data?.error || 'Failed to preview bookings');
    } finally {
      setDeletePreviewLoading(false);
    }
  };

  const handleDeleteConfirm = async () => {
    if (!deletePreview || selectedBookingIds.size === 0) return;
    const idsToDelete = Array.from(selectedBookingIds);
    confirmDelete({
      title: 'Delete Bookings',
      message: `Are you sure you want to permanently delete ${idsToDelete.length} selected booking(s)? This action cannot be undone.`,
      confirmText: `Delete ${idsToDelete.length} Booking(s)`,
      confirmColor: 'red',
      onConfirm: async () => {
        setDeleting(true);
        try {
          const res = await bookingsApi.deleteByIds(idsToDelete);
          toast.success(res.data.message);
          // Remove deleted bookings from preview instead of clearing entirely
          if (deletePreview) {
            const remaining = deletePreview.bookings.filter((b: any) => !selectedBookingIds.has(b.id));
            setDeletePreview({ bookings: remaining, count: remaining.length });
          }
          setSelectedBookingIds(new Set());
        } catch (error: any) {
          toast.error(error?.response?.data?.error || 'Failed to delete bookings');
        } finally {
          setDeleting(false);
        }
      },
    });
  };

  const toggleBookingSelection = (id: number) => {
    setSelectedBookingIds(prev => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id); else next.add(id);
      return next;
    });
  };

  const toggleSelectAllBookings = () => {
    if (!deletePreview) return;
    if (selectedBookingIds.size === deletePreview.bookings.length) {
      setSelectedBookingIds(new Set());
    } else {
      setSelectedBookingIds(new Set(deletePreview.bookings.map((b: any) => b.id)));
    }
  };

  const toggleDeleteStatus = (status: string) => {
    setDeleteStatusFilter(prev => {
      const next = new Set(prev);
      if (next.has(status)) next.delete(status); else next.add(status);
      return next;
    });
    setDeletePreview(null);
    setSelectedBookingIds(new Set());
  };

  const fyOptions = () => {
    const current = new Date().getFullYear();
    const start = new Date().getMonth() >= 3 ? current : current - 1;
    const years = [];
    for (let y = start; y >= start - 5; y--) {
      years.push({ value: y, label: `FY ${y}-${(y + 1).toString().slice(-2)}` });
    }
    return years;
  };

  // ── Exchange & Cancellation Analytics Panel ────────────────────────────
  const renderExchangeCancel = () => {
    const d = exchangeCancelData;
    if (!d) return <div className="text-center text-gray-400 py-12">Loading...</div>;
    const ov = d.overview;

    return (
      <div className="space-y-6">
        {/* Date filter */}
        <div className="flex items-center gap-3 flex-wrap">
          <DateRangePicker
            label="📅 Booking Date Range"
            startDate={excStartDate}
            endDate={excEndDate}
            onStartDateChange={setExcStartDate}
            onEndDateChange={setExcEndDate}
            minDate="2000-01-01"
            compact
            startLabel="From"
            endLabel="To"
          />
          {(excStartDate || excEndDate) && (
            <button
              onClick={() => { setExcStartDate(''); setExcEndDate(''); loadExchangeCancel(); }}
              className="px-3 py-1.5 text-xs font-medium text-red-600 bg-red-50 rounded-lg hover:bg-red-100 border border-red-200 transition-colors"
            >
              Clear
            </button>
          )}
          {!excStartDate && !excEndDate && (
            <span className="text-xs text-gray-400 italic">Showing all time</span>
          )}
        </div>

        {/* Overview cards */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
          {renderSummaryCard('Total Bookings', `${ov.total_bookings}`, 'In selected period', 'text-gray-900')}
          {renderSummaryCard('Cancellation Rate', `${ov.cancellation_rate}%`, `${ov.cancelled_bookings} cancelled + ${ov.discarded_bookings} discarded`, ov.cancellation_rate > 10 ? 'text-red-600' : 'text-green-600')}
          {renderSummaryCard('Exchanged Products', `${ov.exchanged_products}`, `${ov.exchange_rate}% exchange rate`, 'text-orange-600')}
          {renderSummaryCard('Penalty Recovery', fmt(ov.total_penalties), `Exchange: ${fmt(ov.exchange_penalties)} | Downgrade: ${fmt(ov.downgrade_penalties)}`, 'text-blue-600')}
        </div>

        {/* Revenue impact */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div className="bg-red-50 rounded-xl border border-red-100 p-4">
            <div className="text-sm text-red-600 font-medium mb-1">Revenue Lost to Cancellations</div>
            <div className="text-2xl font-bold text-red-700">{fmt(ov.revenue_lost_cancellations)}</div>
            <div className="text-xs text-red-500 mt-1">{ov.cancelled_products} products cancelled</div>
          </div>
          <div className="bg-green-50 rounded-xl border border-green-100 p-4">
            <div className="text-sm text-green-600 font-medium mb-1">Revenue from Exchanges</div>
            <div className="text-2xl font-bold text-green-700">{fmt(ov.revenue_from_exchanges)}</div>
            <div className="text-xs text-green-500 mt-1">{ov.exchanged_products} products exchanged</div>
          </div>
        </div>

        {/* Monthly trend */}
        {d.monthly.length > 0 && (
          <div className="bg-white rounded-xl shadow-sm border border-gray-100 overflow-hidden">
            <div className="px-4 py-3 border-b border-gray-100">
              <h3 className="text-sm font-semibold text-gray-700">Monthly Trend</h3>
            </div>
            <table className="min-w-full divide-y divide-gray-200">
              <thead className="bg-gray-50">
                <tr>
                  <th className="px-4 py-3 text-left text-xs font-semibold text-gray-600">Month</th>
                  <th className="px-4 py-3 text-right text-xs font-semibold text-gray-600">Total</th>
                  <th className="px-4 py-3 text-right text-xs font-semibold text-gray-600">Cancelled</th>
                  <th className="px-4 py-3 text-right text-xs font-semibold text-gray-600">Discarded</th>
                  <th className="px-4 py-3 text-right text-xs font-semibold text-gray-600">Exchanged</th>
                  <th className="px-4 py-3 text-right text-xs font-semibold text-gray-600">Cancel %</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {d.monthly.map(m => (
                  <tr key={m.month_label} className="hover:bg-gray-50">
                    <td className="px-4 py-3 text-sm font-medium text-gray-900">{m.month_label}</td>
                    <td className="px-4 py-3 text-sm text-right text-gray-700">{m.total_bookings}</td>
                    <td className="px-4 py-3 text-sm text-right text-red-600 font-medium">{m.cancelled}</td>
                    <td className="px-4 py-3 text-sm text-right text-orange-600">{m.discarded}</td>
                    <td className="px-4 py-3 text-sm text-right text-blue-600">{m.exchanged}</td>
                    <td className="px-4 py-3 text-sm text-right">
                      <span className={`px-2 py-0.5 rounded-full text-xs font-medium ${m.cancellation_rate > 10 ? 'bg-red-100 text-red-700' : 'bg-green-100 text-green-700'}`}>
                        {m.cancellation_rate}%
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-6">
          {/* Top exchanged products */}
          <div className="bg-white rounded-xl shadow-sm border border-gray-100 overflow-hidden">
            <div className="px-4 py-3 border-b border-gray-100">
              <h3 className="text-sm font-semibold text-gray-700">Top Exchanged Products</h3>
            </div>
            {d.top_exchanged.length === 0 ? (
              <div className="px-4 py-8 text-center text-gray-400 text-sm">No exchanges recorded</div>
            ) : (
              <table className="min-w-full divide-y divide-gray-200">
                <thead className="bg-gray-50">
                  <tr>
                    <th className="px-4 py-2 text-left text-xs font-semibold text-gray-600">Product</th>
                    <th className="px-4 py-2 text-right text-xs font-semibold text-gray-600">Exchanges</th>
                    <th className="px-4 py-2 text-right text-xs font-semibold text-gray-600">Penalty</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100">
                  {d.top_exchanged.map(p => (
                    <tr key={p.product_code} className="hover:bg-gray-50">
                      <td className="px-4 py-2">
                        <div className="text-sm font-mono text-blue-600">{p.product_code}</div>
                        <div className="text-xs text-gray-500">{p.product_name}</div>
                      </td>
                      <td className="px-4 py-2 text-sm text-right font-medium text-orange-600">{p.exchange_count}</td>
                      <td className="px-4 py-2 text-sm text-right text-gray-700">{fmt(p.total_penalty)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>

          {/* Exchange reasons */}
          <div className="bg-white rounded-xl shadow-sm border border-gray-100 overflow-hidden">
            <div className="px-4 py-3 border-b border-gray-100">
              <h3 className="text-sm font-semibold text-gray-700">Exchange Reasons</h3>
            </div>
            {d.exchange_reasons.length === 0 ? (
              <div className="px-4 py-8 text-center text-gray-400 text-sm">No exchange reasons recorded</div>
            ) : (
              <div className="p-4 space-y-3">
                {d.exchange_reasons.map(r => {
                  const total = d.exchange_reasons.reduce((s, x) => s + x.count, 0);
                  const pct = total > 0 ? Math.round((r.count / total) * 100) : 0;
                  return (
                    <div key={r.reason}>
                      <div className="flex justify-between text-sm mb-1">
                        <span className="text-gray-700">{r.reason}</span>
                        <span className="text-gray-500 font-medium">{r.count} ({pct}%)</span>
                      </div>
                      <div className="h-2 bg-gray-100 rounded-full overflow-hidden">
                        <div className="h-full bg-blue-500 rounded-full transition-all" style={{ width: `${pct}%` }} />
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </div>
    );
  };

  // ── Seasonal Demand Forecasting Panel ──────────────────────────────────
  const renderSeasonalDemand = () => {
    const d = seasonalData;
    if (!d) return <div className="text-center text-gray-400 py-12">Loading...</div>;

    const months = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
    const subCategories = [...new Set(d.heatmap.map(r => r.sub_category))].sort();

    // Build heatmap grid: subCategory -> month -> total bookings across years
    const heatGrid: Record<string, Record<number, number>> = {};
    let maxVal = 0;
    for (const cat of subCategories) {
      heatGrid[cat] = {};
      for (let m = 1; m <= 12; m++) heatGrid[cat][m] = 0;
    }
    for (const row of d.heatmap) {
      heatGrid[row.sub_category][row.month] += row.bookings;
      if (heatGrid[row.sub_category][row.month] > maxVal) maxVal = heatGrid[row.sub_category][row.month];
    }

    const heatColor = (val: number) => {
      if (val === 0) return 'bg-gray-50 text-gray-400';
      const intensity = Math.min(val / Math.max(maxVal, 1), 1);
      if (intensity > 0.7) return 'bg-green-500 text-white font-bold';
      if (intensity > 0.4) return 'bg-green-300 text-green-900';
      if (intensity > 0.1) return 'bg-green-100 text-green-800';
      return 'bg-green-50 text-green-700';
    };

    return (
      <div className="space-y-6">
        {/* Demand Heatmap */}
        <div className="bg-white rounded-xl shadow-sm border border-gray-100 overflow-hidden">
          <div className="px-4 py-3 border-b border-gray-100">
            <h3 className="text-sm font-semibold text-gray-700">📊 Demand Heatmap (Pickup → Drop Range)</h3>
            <p className="text-xs text-gray-400 mt-0.5">Each booking counts for every month it spans</p>
          </div>
          <div className="overflow-x-auto">
            <table className="min-w-full">
              <thead className="bg-gray-50">
                <tr>
                  <th className="px-3 py-2 text-left text-xs font-semibold text-gray-600 sticky left-0 bg-gray-50 z-10">Sub-Category</th>
                  {months.map(m => (
                    <th key={m} className="px-2 py-2 text-center text-xs font-semibold text-gray-600 min-w-[40px]">{m}</th>
                  ))}
                  <th className="px-3 py-2 text-center text-xs font-semibold text-gray-600">Stock</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {subCategories.map(cat => (
                  <tr key={cat} className="hover:bg-gray-50">
                    <td className="px-3 py-2 text-sm font-medium text-gray-900 sticky left-0 bg-white z-10 whitespace-nowrap">{cat}</td>
                    {Array.from({ length: 12 }, (_, i) => i + 1).map(m => (
                      <td key={m} className="px-1 py-1 text-center">
                        <div className={`text-xs rounded px-1 py-1 ${heatColor(heatGrid[cat]?.[m] || 0)}`}>
                          {heatGrid[cat]?.[m] || '-'}
                        </div>
                      </td>
                    ))}
                    <td className="px-3 py-2 text-center text-sm font-medium text-blue-600">{d.stock[cat] || 0}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        {/* Peak Months by Sub-Category */}
        <div className="bg-white rounded-xl shadow-sm border border-gray-100 overflow-hidden">
          <div className="px-4 py-3 border-b border-gray-100">
            <h3 className="text-sm font-semibold text-gray-700">🔥 Peak Months by Sub-Category</h3>
          </div>
          <div className="p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {Object.entries(d.peak_months).map(([cat, peaks]) => (
              <div key={cat} className="bg-gray-50 rounded-lg p-3">
                <div className="text-sm font-semibold text-gray-800 mb-2">{cat}</div>
                <div className="text-xs text-gray-500 space-y-1">
                  {peaks.map((p, i) => (
                    <div key={p.month} className="flex items-center gap-2">
                      <span className={`w-5 h-5 rounded-full flex items-center justify-center text-xs font-bold ${i === 0 ? 'bg-yellow-400 text-yellow-900' : i === 1 ? 'bg-gray-300 text-gray-700' : 'bg-orange-200 text-orange-800'}`}>
                        {i + 1}
                      </span>
                      <span className="text-gray-700 font-medium">{p.month_label}</span>
                      <span className="text-gray-400">— {p.bookings} bookings</span>
                    </div>
                  ))}
                </div>
                <div className="mt-2 text-xs text-blue-600">Current stock: {d.stock[cat] || 0} units</div>
              </div>
            ))}
          </div>
        </div>

        {/* YoY Growth */}
        {d.yoy_growth.length > 0 && (
          <div className="bg-white rounded-xl shadow-sm border border-gray-100 overflow-hidden">
            <div className="px-4 py-3 border-b border-gray-100">
              <h3 className="text-sm font-semibold text-gray-700">
                📈 Year-over-Year Growth ({d.yoy_growth[0]?.prev_year} vs {d.yoy_growth[0]?.curr_year})
              </h3>
            </div>
            <table className="min-w-full divide-y divide-gray-200">
              <thead className="bg-gray-50">
                <tr>
                  <th className="px-4 py-3 text-left text-xs font-semibold text-gray-600">Month</th>
                  <th className="px-4 py-3 text-right text-xs font-semibold text-gray-600">{d.yoy_growth[0]?.prev_year}</th>
                  <th className="px-4 py-3 text-right text-xs font-semibold text-gray-600">{d.yoy_growth[0]?.curr_year}</th>
                  <th className="px-4 py-3 text-right text-xs font-semibold text-gray-600">Growth</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {d.yoy_growth.map(r => (
                  <tr key={r.month} className="hover:bg-gray-50">
                    <td className="px-4 py-3 text-sm font-medium text-gray-900">{r.month_label}</td>
                    <td className="px-4 py-3 text-sm text-right text-gray-600">{r.prev_bookings}</td>
                    <td className="px-4 py-3 text-sm text-right text-gray-700 font-medium">{r.curr_bookings}</td>
                    <td className="px-4 py-3 text-sm text-right">
                      <span className={`px-2 py-0.5 rounded-full text-xs font-medium ${
                        r.growth_pct > 0 ? 'bg-green-100 text-green-700' : r.growth_pct < 0 ? 'bg-red-100 text-red-700' : 'bg-gray-100 text-gray-600'
                      }`}>
                        {r.growth_pct > 0 ? '+' : ''}{r.growth_pct}%
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {d.yoy_growth.length === 0 && (
          <div className="bg-blue-50 border border-blue-200 rounded-xl p-4 text-sm text-blue-700">
            📊 YoY growth comparison requires at least 2 years of booking data. Keep tracking!
          </div>
        )}
      </div>
    );
  };

  const renderDeleteBookings = () => (
    <div className="space-y-6">
      {/* Warning Banner */}
      <div className="bg-red-50 border border-red-200 rounded-xl p-4 flex items-start gap-3">
        <span className="text-red-500 text-xl mt-0.5">⚠️</span>
        <div>
          <p className="text-sm font-semibold text-red-800">This action is irreversible</p>
          <p className="text-sm text-red-600 mt-1">Deleted bookings, their products, payments, charges, and activity logs will be permanently removed.</p>
        </div>
      </div>

      {/* Date Range Selection */}
      <div className="bg-white rounded-xl shadow-sm border border-gray-100 p-6">
        <h3 className="text-sm font-semibold text-gray-700 mb-4">Select Date Range</h3>
        <div className="flex gap-3 mb-4">
          <button
            onClick={() => { setDeleteMode('fy'); setDeletePreview(null); }}
            className={`px-4 py-2 rounded-lg text-sm font-medium transition-colors ${
              deleteMode === 'fy' ? 'bg-gray-900 text-white' : 'bg-gray-100 text-gray-600 hover:bg-gray-200'
            }`}
          >
            Financial Year
          </button>
          <button
            onClick={() => { setDeleteMode('custom'); setDeletePreview(null); }}
            className={`px-4 py-2 rounded-lg text-sm font-medium transition-colors ${
              deleteMode === 'custom' ? 'bg-gray-900 text-white' : 'bg-gray-100 text-gray-600 hover:bg-gray-200'
            }`}
          >
            Custom Dates
          </button>
        </div>

        {deleteMode === 'fy' ? (
          <select
            value={deleteFyYear}
            onChange={e => { setDeleteFyYear(parseInt(e.target.value)); setDeletePreview(null); }}
            className="w-64 px-4 py-2.5 border border-gray-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-gray-900"
          >
            {fyOptions().map(fy => (
              <option key={fy.value} value={fy.value}>{fy.label}</option>
            ))}
          </select>
        ) : (
          <div className="flex gap-4">
            <div>
              <label className="block text-xs text-gray-500 mb-1">Start Date</label>
              <input
                type="date"
                value={deleteCustomStart}
                onChange={e => { setDeleteCustomStart(e.target.value); setDeletePreview(null); }}
                className="px-4 py-2.5 border border-gray-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-gray-900"
              />
            </div>
            <div>
              <label className="block text-xs text-gray-500 mb-1">End Date</label>
              <input
                type="date"
                value={deleteCustomEnd}
                onChange={e => { setDeleteCustomEnd(e.target.value); setDeletePreview(null); }}
                className="px-4 py-2.5 border border-gray-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-gray-900"
              />
            </div>
          </div>
        )}

        {/* Status Filter */}
        <div className="mt-4">
          <p className="text-xs text-gray-500 mb-2">Include statuses:</p>
          <div className="flex gap-2">
            {['completed', 'cancelled', 'discarded'].map(status => (
              <button
                key={status}
                onClick={() => toggleDeleteStatus(status)}
                className={`px-3 py-1.5 rounded-full text-xs font-medium border transition-colors ${
                  deleteStatusFilter.has(status)
                    ? status === 'completed' ? 'bg-green-100 border-green-300 text-green-800'
                    : status === 'cancelled' ? 'bg-red-100 border-red-300 text-red-800'
                    : 'bg-gray-100 border-gray-300 text-gray-800'
                    : 'bg-white border-gray-200 text-gray-400'
                }`}
              >
                {status.charAt(0).toUpperCase() + status.slice(1)}
              </button>
            ))}
          </div>
        </div>

        {/* Preview Button */}
        <button
          onClick={handleDeletePreview}
          disabled={deletePreviewLoading || deleteStatusFilter.size === 0}
          className="mt-4 px-6 py-2.5 bg-gray-900 text-white rounded-lg text-sm font-medium hover:bg-gray-800 disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
        >
          {deletePreviewLoading ? 'Loading...' : 'Preview Bookings'}
        </button>
      </div>

      {/* Preview Results */}
      {deletePreview && (
        <div className="bg-white rounded-xl shadow-sm border border-gray-100 p-6">
          <div className="flex items-center justify-between mb-4">
            <h3 className="text-sm font-semibold text-gray-700">
              {deletePreview.count === 0
                ? 'No matching bookings found'
                : selectedBookingIds.size === deletePreview.count
                  ? `${deletePreview.count} booking(s) will be deleted`
                  : `${selectedBookingIds.size} of ${deletePreview.count} booking(s) selected for deletion`}
            </h3>
            {deletePreview.count > 0 && (
              <p className="text-sm text-gray-500">
                Total rent: {fmt(deletePreview.bookings.filter((b: any) => selectedBookingIds.has(b.id)).reduce((s: number, b: any) => s + Number(b.total_rent || 0), 0))}
              </p>
            )}
          </div>

          {deletePreview.count > 0 && (
            <>
              <div className="overflow-x-auto max-h-96 overflow-y-auto mb-6">
                <table className="w-full text-sm">
                  <thead className="bg-gray-50 sticky top-0">
                    <tr>
                      <th className="px-3 py-2 text-left">
                        <input
                          type="checkbox"
                          checked={deletePreview.bookings.length > 0 && selectedBookingIds.size === deletePreview.bookings.length}
                          onChange={toggleSelectAllBookings}
                          className="w-4 h-4 rounded border-gray-300 text-red-600 focus:ring-red-500 cursor-pointer"
                        />
                      </th>
                      <th className="px-4 py-2 text-left text-xs font-medium text-gray-500">ID</th>
                      <th className="px-4 py-2 text-left text-xs font-medium text-gray-500">Date</th>
                      <th className="px-4 py-2 text-left text-xs font-medium text-gray-500">Customer</th>
                      <th className="px-4 py-2 text-left text-xs font-medium text-gray-500">Phone</th>
                      <th className="px-4 py-2 text-left text-xs font-medium text-gray-500">Status</th>
                      <th className="px-4 py-2 text-right text-xs font-medium text-gray-500">Products</th>
                      <th className="px-4 py-2 text-right text-xs font-medium text-gray-500">Rent</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-100">
                    {deletePreview.bookings.map((b: any) => (
                      <tr
                        key={b.id}
                        className={`hover:bg-gray-50 cursor-pointer ${selectedBookingIds.has(b.id) ? 'bg-red-50/50' : ''}`}
                        onClick={() => toggleBookingSelection(b.id)}
                      >
                        <td className="px-3 py-2" onClick={e => e.stopPropagation()}>
                          <input
                            type="checkbox"
                            checked={selectedBookingIds.has(b.id)}
                            onChange={() => toggleBookingSelection(b.id)}
                            className="w-4 h-4 rounded border-gray-300 text-red-600 focus:ring-red-500 cursor-pointer"
                          />
                        </td>
                        <td className="px-4 py-2 text-gray-900 font-mono">#{b.id}</td>
                        <td className="px-4 py-2 text-gray-600">{fmtDate(b.booking_date)}</td>
                        <td className="px-4 py-2 text-gray-900">{b.customer_name || '—'}</td>
                        <td className="px-4 py-2 text-gray-600">{b.customer_phone || '—'}</td>
                        <td className="px-4 py-2">
                          <span className={`px-2 py-0.5 rounded-full text-xs font-medium ${
                            b.status === 'completed' ? 'bg-green-100 text-green-800'
                            : b.status === 'cancelled' ? 'bg-red-100 text-red-800'
                            : 'bg-gray-100 text-gray-800'
                          }`}>{b.status}</span>
                        </td>
                        <td className="px-4 py-2 text-right text-gray-600">{b.product_count}</td>
                        <td className="px-4 py-2 text-right text-gray-900 font-medium">{fmt(Number(b.total_rent || 0))}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {/* Delete Button */}
              <div className="border-t border-gray-100 pt-4 flex justify-end">
                <button
                  onClick={handleDeleteConfirm}
                  disabled={deleting || selectedBookingIds.size === 0}
                  className="px-6 py-2.5 bg-red-600 text-white rounded-lg text-sm font-medium hover:bg-red-700 disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
                >
                  {deleting ? 'Deleting...' : `Delete ${selectedBookingIds.size} Booking(s)`}
                </button>
              </div>
            </>
          )}
        </div>
      )}
    </div>
  );

  // ── Main layout ───────────────────────────────────────────────────────

  const sections = [...new Set(reportModules.map(m => m.section))];

  return (
    <div className="space-y-0">
      {/* Page Header */}
      <div className="flex justify-between items-center mb-6 print:hidden">
        <h1 className="text-3xl font-bold text-black">Reports</h1>
      </div>

      <div className="flex gap-6">
        {/* Report Navigation Sidebar */}
        <div className="w-56 flex-shrink-0 print:hidden">
          <div className="bg-white rounded-xl shadow-sm border border-gray-100 overflow-hidden sticky top-24">
            {sections.map(section => (
              <div key={section}>
                <div className="px-4 py-2 bg-gray-50 border-b border-gray-100">
                  <p className="text-xs font-semibold text-gray-400 uppercase tracking-wider">{section}</p>
                </div>
                {reportModules.filter(m => m.section === section).map(mod => (
                  <button
                    key={mod.key}
                    onClick={() => setActiveReport(mod.key)}
                    className={`w-full flex items-center gap-3 px-4 py-3 text-sm text-left transition-colors ${
                      activeReport === mod.key
                        ? 'bg-red-50 text-red-700 font-semibold border-r-2 border-red-600'
                        : 'text-gray-700 hover:bg-gray-50'
                    }`}
                  >
                    <span className="text-base">{mod.icon}</span>
                    <span>{mod.label}</span>
                  </button>
                ))}
              </div>
            ))}
          </div>
        </div>

        {/* Report Content */}
        <div className="flex-1 min-w-0">
          <div className="mb-4 flex items-center justify-between print:hidden">
            <h2 className="text-xl font-bold text-gray-900">
              {reportModules.find(m => m.key === activeReport)?.icon}{' '}
              {reportModules.find(m => m.key === activeReport)?.label}
            </h2>
            {/* Export & Share Toolbar */}
            <div className="flex items-center gap-2">
              <button
                onClick={handleExportPdf}
                disabled={exporting}
                className="flex items-center gap-1.5 px-3 py-1.5 bg-red-600 text-white text-xs font-medium rounded-lg hover:bg-red-700 transition-colors disabled:opacity-50"
              >
                📄 PDF
              </button>
              <button
                onClick={handleExportCsv}
                disabled={exporting}
                className="flex items-center gap-1.5 px-3 py-1.5 bg-green-600 text-white text-xs font-medium rounded-lg hover:bg-green-700 transition-colors disabled:opacity-50"
              >
                📊 CSV
              </button>
              <button
                onClick={() => setShowEmailModal(true)}
                className="flex items-center gap-1.5 px-3 py-1.5 bg-blue-600 text-white text-xs font-medium rounded-lg hover:bg-blue-700 transition-colors"
              >
                ✉️ Email
              </button>
              <button
                onClick={() => setShowWhatsAppModal(true)}
                className="flex items-center gap-1.5 px-3 py-1.5 bg-emerald-600 text-white text-xs font-medium rounded-lg hover:bg-emerald-700 transition-colors"
              >
                💬 WhatsApp
              </button>
            </div>
          </div>

          {/* Email Share Modal */}
          {showEmailModal && (
            <div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center" onClick={() => setShowEmailModal(false)}>
              <div className="bg-white rounded-xl p-6 w-full max-w-md shadow-2xl" onClick={e => e.stopPropagation()}>
                <h3 className="text-lg font-bold text-gray-900 mb-4">✉️ Email Report</h3>
                <p className="text-sm text-gray-500 mb-3">
                  Send <strong>{reportModules.find(m => m.key === activeReport)?.label}</strong> as PDF to:
                </p>
                <input
                  type="email"
                  value={emailTo}
                  onChange={e => setEmailTo(e.target.value)}
                  placeholder="recipient@example.com"
                  className="w-full px-4 py-2.5 border border-gray-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-blue-500 mb-4"
                  autoFocus
                  onKeyDown={e => { if (e.key === 'Enter') handleEmailShare(); }}
                />
                <div className="flex gap-3 justify-end">
                  <button
                    onClick={() => setShowEmailModal(false)}
                    className="px-4 py-2 text-sm text-gray-600 hover:text-gray-800 transition-colors"
                  >
                    Cancel
                  </button>
                  <button
                    onClick={handleEmailShare}
                    disabled={emailSending}
                    className="px-4 py-2 bg-blue-600 text-white text-sm font-medium rounded-lg hover:bg-blue-700 transition-colors disabled:opacity-50"
                  >
                    {emailSending ? 'Sending...' : 'Send Report'}
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* WhatsApp Share Modal */}
          {showWhatsAppModal && (
            <div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center" onClick={() => setShowWhatsAppModal(false)}>
              <div className="bg-white rounded-xl p-6 w-full max-w-md shadow-2xl" onClick={e => e.stopPropagation()}>
                <h3 className="text-lg font-bold text-gray-900 mb-4">💬 Share via WhatsApp</h3>
                <p className="text-sm text-gray-500 mb-3">
                  Send <strong>{reportModules.find(m => m.key === activeReport)?.label}</strong> PDF link to:
                </p>
                <input
                  type="tel"
                  value={whatsAppPhone}
                  onChange={e => setWhatsAppPhone(e.target.value)}
                  placeholder="Phone number (e.g. 9876543210)"
                  className="w-full px-4 py-2.5 border border-gray-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500 mb-4"
                  autoFocus
                  onKeyDown={e => { if (e.key === 'Enter') handleWhatsAppShare(); }}
                />
                <p className="text-xs text-gray-400 mb-4">Indian numbers auto-prefixed with +91. Include country code for international.</p>
                <div className="flex gap-3 justify-end">
                  <button
                    onClick={() => setShowWhatsAppModal(false)}
                    className="px-4 py-2 text-sm text-gray-600 hover:text-gray-800 transition-colors"
                  >
                    Cancel
                  </button>
                  <button
                    onClick={handleWhatsAppShare}
                    disabled={whatsAppSending}
                    className="px-4 py-2 bg-emerald-600 text-white text-sm font-medium rounded-lg hover:bg-emerald-700 transition-colors disabled:opacity-50"
                  >
                    {whatsAppSending ? 'Generating...' : 'Send via WhatsApp'}
                  </button>
                </div>
              </div>
            </div>
          )}

          {renderActiveReport()}
        </div>
      </div>
      {DeleteConfirmDialog}
    </div>
  );
}
