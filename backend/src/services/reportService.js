/**
 * reportService.js
 *
 * All database logic for report queries.
 * Aggregates data from payment_transactions, product_charges, bookings, etc.
 * Route handlers must NOT import pool directly — delegate here instead.
 */

const pool = require('../database/connection');
const settingsService = require('./settingsService');

class ReportService {
  // ──────────────────────────────────────────────────────────────────────────
  // MODULE 1: Financial Ledger
  // ──────────────────────────────────────────────────────────────────────────

  /**
   * Get ledger entries (payment_transactions) with optional filters.
   * Returns transactions with customer info joined via bookings → users.
   * @param {Object} filters - { method, type, start_date, end_date, booking_id }
   * @returns {Promise<Array>} - Ledger rows
   */
  async getLedger({ method, type, start_date, end_date, booking_id, page = 1, limit = 50 } = {}) {
    // When filtering by booking_id, only show payment_transactions (expenses are not booking-specific)
    if (booking_id) {
      let query = `
        SELECT 
          pt.id,
          pt.booking_id,
          pt.type,
          pt.amount,
          pt.method,
          pt.charge_breakdown,
          pt.notes,
          pt.recorded_by,
          pt.transaction_date,
          pt.transaction_type,
          u.name as customer_name,
          u.phone as customer_phone
        FROM payment_transactions pt
        LEFT JOIN bookings b ON pt.booking_id = b.id
        LEFT JOIN users u ON b.user_id = u.id
        WHERE 1=1
      `;
      const params = [];

      if (method) {
        params.push(method);
        query += ` AND pt.method = $${params.length}`;
      }
      if (type) {
        if (type === 'credit') query += ` AND pt.type = 'payment'`;
        else if (type === 'debit') query += ` AND pt.type = 'refund'`;
        else if (type === 'adjustment') query += ` AND pt.type = 'adjustment'`;
      }
      if (start_date) { params.push(start_date); query += ` AND pt.transaction_date >= $${params.length}::date`; }
      if (end_date) { params.push(end_date); query += ` AND pt.transaction_date < ($${params.length}::date + interval '1 day')`; }

      params.push(booking_id);
      query += ` AND pt.booking_id = $${params.length}`;

      query += ' ORDER BY pt.transaction_date DESC';
      const offset = (page - 1) * limit;
      params.push(limit); query += ` LIMIT $${params.length}`;
      params.push(offset); query += ` OFFSET $${params.length}`;

      const result = await pool.query(query, params);
      return result.rows;
    }

    // Build UNION of payment_transactions + approved Shop Cash expenses
    // Skip expense rows when filtering by type = credit or adjustment (expenses are always debits)
    if (type === 'credit' || type === 'adjustment') {
      // Only show payment_transactions for credit/adjustment filters
      let query = `
        SELECT 
          pt.id,
          pt.booking_id,
          pt.type,
          pt.amount,
          pt.method,
          pt.charge_breakdown,
          pt.notes,
          pt.recorded_by,
          pt.transaction_date,
          pt.transaction_type,
          u.name as customer_name,
          u.phone as customer_phone
        FROM payment_transactions pt
        LEFT JOIN bookings b ON pt.booking_id = b.id
        LEFT JOIN users u ON b.user_id = u.id
        WHERE 1=1
      `;
      const params = [];
      if (method) { params.push(method); query += ` AND pt.method = $${params.length}`; }
      if (type === 'credit') query += ` AND pt.type = 'payment'`;
      else if (type === 'adjustment') query += ` AND pt.type = 'adjustment'`;
      if (start_date) { params.push(start_date); query += ` AND pt.transaction_date >= $${params.length}::date`; }
      if (end_date) { params.push(end_date); query += ` AND pt.transaction_date < ($${params.length}::date + interval '1 day')`; }
      query += ' ORDER BY pt.transaction_date DESC';
      const offset = (page - 1) * limit;
      params.push(limit); query += ` LIMIT $${params.length}`;
      params.push(offset); query += ` OFFSET $${params.length}`;
      const result = await pool.query(query, params);
      return result.rows;
    }

    // UNION query: payment_transactions + approved Shop Cash expenses + approved cash adjustments
    let ptWhere = '1=1';
    let expWhere = "e.approval_status = 'approved' AND e.payment_source = 'Shop Cash'";
    let adjWhere = "ca.approval_status = 'approved'";
    const params = [];

    if (method) {
      params.push(method);
      ptWhere += ` AND pt.method = $${params.length}`;
      // For expenses in the UNION, method is always 'Shop Cash'
      // If filtering for a method other than 'Shop Cash', exclude expense rows
      if (method !== 'Shop Cash') {
        expWhere += ' AND FALSE';
      }
      // Cash adjustments are always cash-level, exclude when filtering by non-Cash method
      if (method !== 'Cash') {
        adjWhere += ' AND FALSE';
      }
    }

    if (type === 'debit') {
      ptWhere += ` AND pt.type = 'refund'`;
      // expenses are always debits, so include them
      // adjustments can be positive or negative — only include negative (shortage) for debit filter
      adjWhere += ' AND ca.amount < 0';
    } else if (!type || type === '') {
      // no type filter — include all
    }

    if (start_date) {
      params.push(start_date);
      ptWhere += ` AND pt.transaction_date >= $${params.length}::date`;
      expWhere += ` AND e.expense_date >= $${params.length}::date`;
      adjWhere += ` AND ca.adjustment_date >= $${params.length}::date`;
    }

    if (end_date) {
      params.push(end_date);
      ptWhere += ` AND pt.transaction_date < ($${params.length}::date + interval '1 day')`;
      expWhere += ` AND e.expense_date < ($${params.length}::date + interval '1 day')`;
      adjWhere += ` AND ca.adjustment_date < ($${params.length}::date + interval '1 day')`;
    }

    const query = `
      SELECT * FROM (
        SELECT 
          pt.id,
          pt.booking_id,
          pt.type,
          pt.amount,
          pt.method,
          pt.charge_breakdown,
          pt.notes,
          pt.recorded_by,
          pt.transaction_date,
          pt.transaction_type,
          u.name as customer_name,
          u.phone as customer_phone
        FROM payment_transactions pt
        LEFT JOIN bookings b ON pt.booking_id = b.id
        LEFT JOIN users u ON b.user_id = u.id
        WHERE ${ptWhere}

        UNION ALL

        SELECT
          e.id * -1 as id,
          NULL::int as booking_id,
          'expense' as type,
          e.amount,
          'Shop Cash' as method,
          NULL::jsonb as charge_breakdown,
          e.category || COALESCE(': ' || e.description, '') as notes,
          e.recorded_by,
          e.expense_date as transaction_date,
          'expense' as transaction_type,
          NULL as customer_name,
          NULL as customer_phone
        FROM expenses e
        WHERE ${expWhere}

        UNION ALL

        SELECT
          ca.id * -2 as id,
          NULL::int as booking_id,
          'adjustment' as type,
          ca.amount,
          'Cash' as method,
          NULL::jsonb as charge_breakdown,
          ca.reason as notes,
          ca.recorded_by,
          ca.adjustment_date as transaction_date,
          'adjustment' as transaction_type,
          NULL as customer_name,
          NULL as customer_phone
        FROM cash_adjustments ca
        WHERE ${adjWhere}
      ) combined
      ORDER BY transaction_date DESC
    `;

    // Pagination
    const offset = (page - 1) * limit;
    params.push(limit);
    const fullQuery = query + ` LIMIT $${params.length}`;
    params.push(offset);
    const finalQuery = fullQuery + ` OFFSET $${params.length}`;

    const result = await pool.query(finalQuery, params);
    return result.rows;
  }

  /**
   * Get ledger summary (total credits, debits, expenses, adjustments, net) for filtered period.
   * Only approved 'Shop Cash' expenses are included in the ledger totals.
   * Approved cash adjustments (+surplus / -shortage) also affect the net balance.
   * @param {Object} filters - { method, start_date, end_date }
   * @returns {Promise<Object>} - { total_credits, total_debits, total_expenses, total_adjustments, net_balance, method_breakdown }
   */
  async getLedgerSummary({ method, start_date, end_date } = {}) {
    let whereClause = 'WHERE 1=1';
    const params = [];

    if (method) {
      params.push(method);
      whereClause += ` AND pt.method = $${params.length}`;
    }

    if (start_date) {
      params.push(start_date);
      whereClause += ` AND pt.transaction_date >= $${params.length}::date`;
    }

    if (end_date) {
      params.push(end_date);
      whereClause += ` AND pt.transaction_date < ($${params.length}::date + interval '1 day')`;
    }

    // Totals from payment_transactions
    const totalsQuery = `
      SELECT 
        COALESCE(SUM(CASE WHEN pt.type = 'payment' THEN pt.amount ELSE 0 END), 0)::int as total_credits,
        COALESCE(SUM(CASE WHEN pt.type = 'refund' THEN pt.amount ELSE 0 END), 0)::int as total_debits
      FROM payment_transactions pt
      ${whereClause}
    `;
    const totalsResult = await pool.query(totalsQuery, params);

    // Shop Cash expense total (only if not filtering by a non-cash method)
    let totalExpenses = 0;
    if (!method || method === 'Shop Cash') {
      let expWhere = "WHERE approval_status = 'approved' AND payment_source = 'Shop Cash'";
      const expParams = [];
      if (start_date) { expParams.push(start_date); expWhere += ` AND expense_date >= $${expParams.length}::date`; }
      if (end_date) { expParams.push(end_date); expWhere += ` AND expense_date < ($${expParams.length}::date + interval '1 day')`; }

      const expResult = await pool.query(
        `SELECT COALESCE(SUM(amount), 0)::int as total FROM expenses ${expWhere}`,
        expParams
      );
      totalExpenses = expResult.rows[0].total;
    }

    // Cash adjustments total (only if not filtering by a non-Cash method)
    let totalAdjustments = 0;
    if (!method || method === 'Cash') {
      let adjWhere = "WHERE approval_status = 'approved'";
      const adjParams = [];
      if (start_date) { adjParams.push(start_date); adjWhere += ` AND adjustment_date >= $${adjParams.length}::date`; }
      if (end_date) { adjParams.push(end_date); adjWhere += ` AND adjustment_date < ($${adjParams.length}::date + interval '1 day')`; }

      const adjResult = await pool.query(
        `SELECT COALESCE(SUM(amount), 0)::int as total FROM cash_adjustments ${adjWhere}`,
        adjParams
      );
      totalAdjustments = adjResult.rows[0].total;
    }

    const { total_credits, total_debits } = totalsResult.rows[0];
    // Adjustments can be positive (surplus) or negative (shortage)
    const net_balance = total_credits - total_debits - totalExpenses + totalAdjustments;

    // Method breakdown
    const breakdownQuery = `
      SELECT 
        pt.method,
        COALESCE(SUM(CASE WHEN pt.type = 'payment' THEN pt.amount ELSE 0 END), 0)::int as credits,
        COALESCE(SUM(CASE WHEN pt.type = 'refund' THEN pt.amount ELSE 0 END), 0)::int as debits
      FROM payment_transactions pt
      ${whereClause}
      GROUP BY pt.method
      ORDER BY credits DESC
    `;

    const breakdownResult = await pool.query(breakdownQuery, params);

    return {
      total_credits,
      total_debits,
      total_expenses: totalExpenses,
      total_adjustments: totalAdjustments,
      net_balance,
      method_breakdown: breakdownResult.rows
    };
  }

  // ──────────────────────────────────────────────────────────────────────────
  // MODULE 1b: Shop Cash Ledger
  // ──────────────────────────────────────────────────────────────────────────

  /**
   * Get the shop cash ledger — a chronological list of all cash-affecting
   * transactions with running balance, starting from the admin-set opening balance.
   *
   * Cash-affecting events:
   *  - payment_transactions with method='Cash' and type='payment' → credit
   *  - payment_transactions with method='Cash' and type='refund'  → debit
   *  - expenses with payment_source='Shop Cash' and approval_status='approved' → debit
   *  - cash_adjustments with approval_status='approved' → credit (surplus) or debit (shortage)
   *
   * @param {Object} filters - { start_date, end_date }
   * @returns {Promise<Object>} - { opening_balance, opening_balance_date, entries[], closing_balance, total_credits, total_debits }
   */
  async getCashLedger({ start_date, end_date } = {}) {
    const settingsService = require('./settingsService');

    // 1. Get opening balance setting
    const obSetting = await settingsService.getByKey('cash_opening_balance');
    let openingAmount = 0;
    let openingDate = null;
    if (obSetting) {
      try {
        const parsed = JSON.parse(obSetting.setting_value);
        openingAmount = parsed.amount || 0;
        openingDate = parsed.set_date || null;
      } catch { /* ignore parse errors */ }
    }

    // 2. Calculate the "carry-forward" balance = opening_balance + all cash transactions BEFORE start_date
    //    This gives us the correct starting balance for the requested date range.
    let carryForward = openingAmount;
    if (start_date && openingDate) {
      const carryParams = [openingDate, start_date];
      const carryQuery = `
        SELECT COALESCE(SUM(amount), 0)::int as net FROM (
          SELECT CASE WHEN pt.type = 'payment' THEN pt.amount ELSE -pt.amount END as amount
          FROM payment_transactions pt
          WHERE pt.method = 'Cash'
            AND pt.type IN ('payment', 'refund')
            AND pt.transaction_date >= $1::date
            AND pt.transaction_date < $2::date

          UNION ALL

          SELECT -e.amount as amount
          FROM expenses e
          WHERE e.payment_source = 'Shop Cash'
            AND e.approval_status = 'approved'
            AND e.expense_date >= $1::date
            AND e.expense_date < $2::date

          UNION ALL

          SELECT ca.amount as amount
          FROM cash_adjustments ca
          WHERE ca.approval_status = 'approved'
            AND ca.adjustment_date >= $1::date
            AND ca.adjustment_date < $2::date

          UNION ALL

          SELECT -od.amount as amount
          FROM owner_drawings od
          WHERE od.drawing_date >= $1::date
            AND od.drawing_date < $2::date
        ) sub
      `;
      const carryResult = await pool.query(carryQuery, carryParams);
      carryForward += carryResult.rows[0].net;
    }

    // 3. Fetch all cash-affecting transactions in the date range
    // Build per-table date filters since each table has different date column names
    const params = [];
    let ptDateFilter = '';
    let expDateFilter = '';
    let adjDateFilter = '';
    let odDateFilter = '';

    if (start_date) {
      params.push(start_date);
      const idx = params.length;
      ptDateFilter += ` AND pt.transaction_date >= $${idx}::date`;
      expDateFilter += ` AND e.expense_date >= $${idx}::date`;
      adjDateFilter += ` AND ca.adjustment_date >= $${idx}::date`;
      odDateFilter += ` AND od.drawing_date >= $${idx}::date`;
    }
    if (end_date) {
      params.push(end_date);
      const idx = params.length;
      ptDateFilter += ` AND pt.transaction_date < ($${idx}::date + interval '1 day')`;
      expDateFilter += ` AND e.expense_date < ($${idx}::date + interval '1 day')`;
      adjDateFilter += ` AND ca.adjustment_date < ($${idx}::date + interval '1 day')`;
      odDateFilter += ` AND od.drawing_date < ($${idx}::date + interval '1 day')`;
    }
    // If no date range but opening date exists, start from opening date
    if (!start_date && openingDate) {
      params.push(openingDate);
      const idx = params.length;
      ptDateFilter += ` AND pt.transaction_date >= $${idx}::date`;
      expDateFilter += ` AND e.expense_date >= $${idx}::date`;
      adjDateFilter += ` AND ca.adjustment_date >= $${idx}::date`;
      odDateFilter += ` AND od.drawing_date >= $${idx}::date`;
    }

    const query = `
      SELECT * FROM (
        SELECT
          pt.id as ref_id,
          'payment' as source,
          pt.transaction_date as txn_date,
          pt.amount as credit,
          0 as debit,
          'Cash received — Booking #' || pt.booking_id || COALESCE(' (' || u.name || ')', '') as narration
        FROM payment_transactions pt
        LEFT JOIN bookings b ON pt.booking_id = b.id
        LEFT JOIN users u ON b.user_id = u.id
        WHERE pt.method = 'Cash' AND pt.type = 'payment'
          ${ptDateFilter}

        UNION ALL

        SELECT
          pt.id as ref_id,
          'refund' as source,
          pt.transaction_date as txn_date,
          0 as credit,
          pt.amount as debit,
          'Cash refund — Booking #' || pt.booking_id || COALESCE(' (' || u.name || ')', '') as narration
        FROM payment_transactions pt
        LEFT JOIN bookings b ON pt.booking_id = b.id
        LEFT JOIN users u ON b.user_id = u.id
        WHERE pt.method = 'Cash' AND pt.type = 'refund'
          ${ptDateFilter}

        UNION ALL

        SELECT
          e.id as ref_id,
          'expense' as source,
          e.expense_date as txn_date,
          0 as credit,
          e.amount as debit,
          'Expense — ' || e.category || COALESCE(': ' || e.description, '') as narration
        FROM expenses e
        WHERE e.payment_source = 'Shop Cash'
          AND e.approval_status = 'approved'
          ${expDateFilter}

        UNION ALL

        SELECT
          ca.id as ref_id,
          'adjustment' as source,
          ca.adjustment_date as txn_date,
          CASE WHEN ca.amount > 0 THEN ca.amount ELSE 0 END as credit,
          CASE WHEN ca.amount < 0 THEN ABS(ca.amount) ELSE 0 END as debit,
          'Cash adjustment — ' || CASE WHEN ca.amount >= 0 THEN 'Surplus' ELSE 'Shortage' END || ': ' || ca.reason as narration
        FROM cash_adjustments ca
        WHERE ca.approval_status = 'approved'
          ${adjDateFilter}

        UNION ALL

        SELECT
          od.id as ref_id,
          'drawing' as source,
          od.drawing_date as txn_date,
          0 as credit,
          od.amount as debit,
          'Owner Drawing' || COALESCE(': ' || od.description, '') as narration
        FROM owner_drawings od
        WHERE 1=1
          ${odDateFilter}
      ) combined
      ORDER BY txn_date ASC, ref_id ASC
    `;

    const result = await pool.query(query, params);

    // 4. Compute running balance
    let runningBalance = carryForward;
    let totalCredits = 0;
    let totalDebits = 0;
    const entries = result.rows.map(row => {
      const credit = parseInt(row.credit) || 0;
      const debit = parseInt(row.debit) || 0;
      totalCredits += credit;
      totalDebits += debit;
      runningBalance += credit - debit;
      return {
        date: row.txn_date,
        narration: row.narration,
        credit: credit || null,
        debit: debit || null,
        balance: runningBalance,
        source: row.source,
        ref_id: row.ref_id,
      };
    });

    return {
      opening_balance: carryForward,
      opening_balance_date: openingDate,
      entries,
      closing_balance: runningBalance,
      total_credits: totalCredits,
      total_debits: totalDebits,
    };
  }

  /**
   * Set or update the shop cash ledger opening balance in settings.
   * @param {Object} params - { amount, setBy }
   * @returns {Promise<Object>} - Updated or created settings row
   */
  async setCashOpeningBalance({ amount, setBy = 'admin' } = {}) {
    if (amount == null || isNaN(Number(amount))) {
      const err = new Error('amount is required and must be a number');
      err.status = 400;
      throw err;
    }

    const value = JSON.stringify({
      amount: Math.round(Number(amount)),
      set_date: new Date().toISOString().split('T')[0],
      set_by: setBy || 'admin',
    });

    const existing = await settingsService.getByKey('cash_opening_balance');
    if (existing) {
      return settingsService.update('cash_opening_balance', {
        setting_value: value,
        description: 'Opening cash balance for the shop cash ledger',
      });
    }

    return settingsService.create({
      setting_key: 'cash_opening_balance',
      setting_value: value,
      setting_type: 'json',
      description: 'Opening cash balance for the shop cash ledger',
      category: 'financial',
    });
  }

  // ──────────────────────────────────────────────────────────────────────────
  // MODULE 2: Rental Collection Report
  // ──────────────────────────────────────────────────────────────────────────

  /**
   * Get rental collection summary for a date range.
   * @param {Object} filters - { start_date, end_date }
   * @returns {Promise<Object>} - { rent_due, rent_collected, outstanding, collection_pct }
   */
  async getRentalCollectionSummary({ start_date, end_date } = {}) {
    let whereClause = `WHERE pc.charge_type = 'rent'
      AND bp.status NOT IN ('exchanged', 'cancelled', 'discarded')`;
    const params = [];

    if (start_date) {
      params.push(start_date);
      whereClause += ` AND bp.booked_from >= $${params.length}::date`;
    }

    if (end_date) {
      params.push(end_date);
      whereClause += ` AND bp.booked_from <= $${params.length}::date`;
    }

    const query = `
      SELECT 
        COALESCE(SUM(pc.due_amount), 0)::int as rent_due,
        COALESCE(SUM(pc.paid_amount), 0)::int as rent_collected,
        COALESCE(SUM(pc.due_amount - pc.paid_amount), 0)::int as outstanding
      FROM product_charges pc
      JOIN booking_products bp ON pc.booking_product_id = bp.id
      ${whereClause}
    `;

    const result = await pool.query(query, params);
    const row = result.rows[0];
    row.collection_pct = row.rent_due > 0
      ? Math.round((row.rent_collected / row.rent_due) * 1000) / 10
      : 0;

    return row;
  }

  /**
   * Get monthly rental collection breakdown for a financial year.
   * FY starts in April.
   * @param {number} fy_start_year - e.g. 2025 for FY 2025-26
   * @returns {Promise<Array>} - Monthly breakdown rows
   */
  async getRentalCollectionMonthly(fy_start_year) {
    const fyStart = `${fy_start_year}-04-01`;
    const fyEnd = `${fy_start_year + 1}-03-31`;

    const query = `
      SELECT 
        TO_CHAR(DATE_TRUNC('month', bp.booked_from), 'Mon YYYY') as month_label,
        EXTRACT(MONTH FROM DATE_TRUNC('month', bp.booked_from))::int as month_num,
        EXTRACT(YEAR FROM DATE_TRUNC('month', bp.booked_from))::int as year,
        COALESCE(SUM(pc.due_amount), 0)::int as rent_due,
        COALESCE(SUM(pc.paid_amount), 0)::int as rent_collected,
        COALESCE(SUM(pc.due_amount - pc.paid_amount), 0)::int as outstanding
      FROM product_charges pc
      JOIN booking_products bp ON pc.booking_product_id = bp.id
      WHERE pc.charge_type = 'rent'
        AND bp.status NOT IN ('exchanged', 'cancelled', 'discarded')
        AND bp.booked_from >= $1::date
        AND bp.booked_from <= $2::date
      GROUP BY DATE_TRUNC('month', bp.booked_from)
      ORDER BY DATE_TRUNC('month', bp.booked_from)
    `;

    const result = await pool.query(query, [fyStart, fyEnd]);

    return result.rows.map(row => ({
      ...row,
      collection_pct: row.rent_due > 0
        ? Math.round((row.rent_collected / row.rent_due) * 1000) / 10
        : 0
    }));
  }

  /**
   * Get booking-level rent details for a specific month.
   * @param {number} year
   * @param {number} month - 1-12
   * @returns {Promise<Array>} - Booking-level rent rows
   */
  async getRentalCollectionByBooking(year, month) {
    const startDate = `${year}-${String(month).padStart(2, '0')}-01`;
    const endDate = new Date(year, month, 0).toISOString().split('T')[0]; // last day of month

    const query = `
      SELECT 
        b.id as booking_id,
        u.name as customer_name,
        COALESCE(
          json_agg(DISTINCT jsonb_build_object(
            'name', p.name,
            'code', p.code
          )) FILTER (WHERE p.id IS NOT NULL),
          '[]'
        ) as products,
        COALESCE(SUM(pc.due_amount), 0)::int as rent_due,
        COALESCE(SUM(pc.paid_amount), 0)::int as rent_paid,
        CASE 
          WHEN SUM(pc.due_amount) = SUM(pc.paid_amount) THEN 'Fully Paid'
          WHEN SUM(pc.paid_amount) > 0 THEN 'Partial'
          ELSE 'Unpaid'
        END as payment_status
      FROM product_charges pc
      JOIN booking_products bp ON pc.booking_product_id = bp.id
      JOIN bookings b ON bp.booking_id = b.id
      LEFT JOIN users u ON b.user_id = u.id
      LEFT JOIN products p ON bp.product_id = p.id
      WHERE pc.charge_type = 'rent'
        AND bp.status NOT IN ('exchanged', 'cancelled', 'discarded')
        AND bp.booked_from >= $1::date
        AND bp.booked_from <= $2::date
      GROUP BY b.id, u.name
      ORDER BY b.id
    `;

    const result = await pool.query(query, [startDate, endDate]);
    return result.rows;
  }

  // ──────────────────────────────────────────────────────────────────────────
  // MODULE 5: Charges & Penalties Report
  // ──────────────────────────────────────────────────────────────────────────

  /**
   * Get all additional charges (penalties/fees) with optional filters.
   * @param {Object} filters - { charge_type, start_date, end_date }
   * @returns {Promise<Array>} - Charge rows with booking and product info
   */
  async getChargesReport({ charge_type, start_date, end_date } = {}) {
    const penaltyTypes = [
      'exchange_penalty', 'downgrade_penalty', 'cancellation_penalty',
      'late_fee', 'damage_fee'
    ];

    let whereClause = `WHERE pc.charge_type = ANY($1::text[])`;
    const params = [charge_type ? [charge_type] : penaltyTypes];

    if (start_date) {
      params.push(start_date);
      whereClause += ` AND pc.created_at >= $${params.length}::date`;
    }

    if (end_date) {
      params.push(end_date);
      whereClause += ` AND pc.created_at < ($${params.length}::date + interval '1 day')`;
    }

    const query = `
      SELECT 
        pc.id,
        pc.charge_type,
        pc.due_amount as amount,
        pc.notes,
        pc.policy_reference,
        pc.created_at as date,
        b.id as booking_id,
        u.name as customer_name,
        p.name as product_name,
        p.code as product_code
      FROM product_charges pc
      JOIN booking_products bp ON pc.booking_product_id = bp.id
      JOIN bookings b ON bp.booking_id = b.id
      LEFT JOIN users u ON b.user_id = u.id
      LEFT JOIN products p ON bp.product_id = p.id
      ${whereClause}
      ORDER BY pc.created_at DESC
    `;

    const result = await pool.query(query, params);
    return result.rows;
  }

  /**
   * Get charges summary per type for a date range.
   * @param {Object} filters - { start_date, end_date }
   * @returns {Promise<Array>} - { charge_type, total_amount, count }
   */
  async getChargesSummary({ start_date, end_date } = {}) {
    const penaltyTypes = [
      'exchange_penalty', 'downgrade_penalty', 'cancellation_penalty',
      'late_fee', 'damage_fee'
    ];

    let whereClause = `WHERE pc.charge_type = ANY($1::text[])`;
    const params = [penaltyTypes];

    if (start_date) {
      params.push(start_date);
      whereClause += ` AND pc.created_at >= $${params.length}::date`;
    }

    if (end_date) {
      params.push(end_date);
      whereClause += ` AND pc.created_at < ($${params.length}::date + interval '1 day')`;
    }

    const query = `
      SELECT 
        pc.charge_type,
        COALESCE(SUM(pc.due_amount), 0)::int as total_amount,
        COUNT(*)::int as count
      FROM product_charges pc
      ${whereClause}
      GROUP BY pc.charge_type
      ORDER BY total_amount DESC
    `;

    const result = await pool.query(query, params);
    return result.rows;
  }

  // ──────────────────────────────────────────────────────────────────────────
  // MODULE 7: Dead Inventory / Slow-Moving Products
  // ──────────────────────────────────────────────────────────────────────────

  /**
   * Get dead inventory report — products not booked recently.
   * @param {Object} filters - { min_idle_days, never_booked_only }
   * @returns {Promise<Array>} - Product rows with idle days
   */
  async getDeadInventory({ min_idle_days = 30, never_booked_only = false, lookback_months = 12 } = {}) {
    // Calculate lookback date
    const lookbackDate = new Date();
    lookbackDate.setMonth(lookbackDate.getMonth() - lookback_months);
    const lookbackDateStr = lookbackDate.toISOString().split('T')[0];

    // Total available products count
    const totalResult = await pool.query(
      `SELECT COUNT(*)::int AS total FROM products WHERE status = 'available'`
    );
    const total_products = totalResult.rows[0].total;

    // Dead products with booking-based revenue loss
    // Revenue loss = number of missed bookings × product.rent (flat min charge)
    // A "missed booking" = a non-overlapping booking of another product with the
    // same name+category during dates when this dead product was idle.
    // We use greedy interval scheduling to find the maximum number of bookings
    // this single product could have realistically served (can only serve one at a time).
    const query = `
      WITH dead AS (
        SELECT 
          p.id,
          p.code AS product_code,
          p.name AS product_name,
          p.image,
          p.category_id,
          pc_cat.name AS category,
          p.rent AS rent_per_day,
          MAX(bp.booked_to) AS last_booked_date,
          COALESCE(MAX(bp.booked_to)::date, p.created_at::date) AS idle_since,
          CASE 
            WHEN MAX(bp.booked_to) IS NULL THEN 
              EXTRACT(DAY FROM NOW() - p.created_at)::int
            ELSE 
              EXTRACT(DAY FROM NOW() - MAX(bp.booked_to))::int
          END AS days_idle,
          CASE WHEN MAX(bp.id) IS NULL THEN true ELSE false END AS never_booked
        FROM products p
        LEFT JOIN product_categories pc_cat ON p.category_id = pc_cat.id
        LEFT JOIN booking_products bp ON bp.product_id = p.id 
          AND bp.status NOT IN ('cancelled', 'exchanged', 'discarded')
        WHERE p.status = 'available'
        GROUP BY p.id, p.code, p.name, p.image, p.category_id, pc_cat.name, p.rent, p.created_at
        HAVING 
          CASE 
            WHEN MAX(bp.booked_to) IS NULL THEN 
              EXTRACT(DAY FROM NOW() - p.created_at)::int
            ELSE 
              EXTRACT(DAY FROM NOW() - MAX(bp.booked_to))::int
          END >= $1
          ${never_booked_only ? 'AND MAX(bp.id) IS NULL' : ''}
      ),
      similar_bookings AS (
        SELECT 
          d.id AS dead_product_id,
          bp.booked_from,
          bp.booked_to
        FROM dead d
        JOIN products p_sim ON p_sim.name = d.product_name 
          AND p_sim.category_id IS NOT DISTINCT FROM d.category_id
          AND p_sim.id != d.id
        JOIN booking_products bp ON bp.product_id = p_sim.id
        JOIN bookings b ON bp.booking_id = b.id
        WHERE bp.status NOT IN ('cancelled', 'exchanged', 'discarded')
          AND b.status NOT IN ('cancelled', 'discarded')
          AND bp.booked_from >= GREATEST($2::date, d.idle_since)
          AND bp.booked_from <= CURRENT_DATE
          AND NOT EXISTS (
            SELECT 1 
            FROM booking_products dbp
            JOIN bookings db ON dbp.booking_id = db.id
            WHERE dbp.product_id = d.id
              AND dbp.status NOT IN ('cancelled', 'exchanged', 'discarded')
              AND db.status NOT IN ('cancelled', 'discarded')
              AND dbp.booked_from <= bp.booked_to
              AND dbp.booked_to >= bp.booked_from
          )
      )
      SELECT 
        d.id, d.product_code, d.product_name, d.image, d.category, d.rent_per_day,
        d.last_booked_date, d.days_idle, d.never_booked,
        COALESCE(
          json_agg(json_build_object('from', sb.booked_from, 'to', sb.booked_to))
          FILTER (WHERE sb.dead_product_id IS NOT NULL),
          '[]'
        ) AS similar_booking_dates
      FROM dead d
      LEFT JOIN similar_bookings sb ON sb.dead_product_id = d.id
      GROUP BY d.id, d.product_code, d.product_name, d.image, d.category_id,
               d.category, d.rent_per_day, d.last_booked_date, d.idle_since, d.days_idle, d.never_booked
      ORDER BY d.days_idle DESC
    `;

    const result = await pool.query(query, [min_idle_days, lookbackDateStr]);

    // Greedy interval scheduling: for each product, find the maximum number of
    // non-overlapping bookings it could have served (one booking at a time).
    // Algorithm: sort by end date, greedily pick non-overlapping intervals.
    const dead_products = result.rows.map(product => {
      const bookings = product.similar_booking_dates || [];
      
      // Sort by end date (booked_to) — greedy optimal for maximizing count
      bookings.sort((a, b) => new Date(a.to) - new Date(b.to));
      
      let missedBookings = 0;
      let lastEnd = null;
      
      for (const booking of bookings) {
        const bookingStart = new Date(booking.from);
        if (!lastEnd || bookingStart > lastEnd) {
          missedBookings++;
          lastEnd = new Date(booking.to);
        }
      }
      
      // Clean up — don't send raw booking dates to frontend
      delete product.similar_booking_dates;
      
      return {
        ...product,
        missed_bookings: missedBookings,
        revenue_loss: missedBookings * product.rent_per_day
      };
    });

    // Sort by revenue_loss descending, then days_idle descending
    dead_products.sort((a, b) => b.revenue_loss - a.revenue_loss || b.days_idle - a.days_idle);

    return { total_products, dead_products };
  }

  // ──────────────────────────────────────────────────────────────────────────
  // MODULE 10: Security Deposit Summary
  // ──────────────────────────────────────────────────────────────────────────

  /**
   * Get security deposit summary grouped by payment method.
   * @param {Object} filters - { start_date, end_date }
   * @returns {Promise<Array>} - { method, collected, refunded, held }
   */
  async getSecurityDepositSummary({ start_date, end_date } = {}) {
    let dateFilter = '';
    const params = [];

    if (start_date) {
      params.push(start_date);
      dateFilter += ` AND pt.transaction_date >= $${params.length}::date`;
    }

    if (end_date) {
      params.push(end_date);
      dateFilter += ` AND pt.transaction_date < ($${params.length}::date + interval '1 day')`;
    }

    const query = `
      SELECT 
        pt.method,
        COALESCE(SUM(CASE WHEN pt.type = 'payment' THEN (pt.charge_breakdown->>'security')::int ELSE 0 END), 0)::int as collected,
        COALESCE(SUM(CASE WHEN pt.type = 'refund' THEN (pt.charge_breakdown->>'security_refund')::int ELSE 0 END), 0)::int as refunded,
        COALESCE(
          SUM(CASE WHEN pt.type = 'payment' THEN (pt.charge_breakdown->>'security')::int ELSE 0 END) - 
          SUM(CASE WHEN pt.type = 'refund' THEN (pt.charge_breakdown->>'security_refund')::int ELSE 0 END), 0
        )::int as held
      FROM payment_transactions pt
      WHERE (jsonb_exists(pt.charge_breakdown, 'security') OR jsonb_exists(pt.charge_breakdown, 'security_refund'))
        ${dateFilter}
      GROUP BY pt.method
      ORDER BY collected DESC
    `;

    const result = await pool.query(query, params);
    return result.rows;
  }

  /**
   * Get outstanding (unreturned) security deposits at the booking level.
   * Uses product_charges as the source of truth: a product has outstanding security
   * when its security charge has paid_amount > 0 and security_settled is FALSE.
   * @returns {Promise<Array>} - { booking_id, customer_name, customer_phone, booking_status, held }
   */
  async getSecurityDepositOutstanding() {
    const query = `
      SELECT
        bp.booking_id,
        u.name  AS customer_name,
        u.phone AS customer_phone,
        b.status AS booking_status,
        SUM(pc.paid_amount)::int AS held
      FROM product_charges pc
      JOIN booking_products bp ON pc.booking_product_id = bp.id
      JOIN bookings b ON bp.booking_id = b.id
      LEFT JOIN users u ON b.user_id = u.id
      WHERE pc.charge_type = 'security'
        AND pc.paid_amount > 0
        AND bp.status NOT IN ('exchanged', 'cancelled', 'discarded')
        AND bp.security_settled = FALSE
      GROUP BY bp.booking_id, u.name, u.phone, b.status
      ORDER BY bp.booking_id
    `;

    const result = await pool.query(query);
    return result.rows;
  }

  // ──────────────────────────────────────────────────────────────────────────
  // MODULE 11: Customer Report
  // ──────────────────────────────────────────────────────────────────────────

  /**
   * Get top customers by booking count and revenue.
   * @param {Object} filters - { limit }
   * @returns {Promise<Array>} - Customer rows
   */
  async getCustomerReport({ limit = 50, start_date, end_date } = {}) {
    const params = [limit];
    let dateFilter = '';
    if (start_date && end_date) {
      params.push(start_date, end_date);
      dateFilter = `AND b.booking_date >= $2::date AND b.booking_date <= $3::date`;
    }

    const query = `
      SELECT 
        u.id as user_id,
        u.name as customer_name,
        u.phone as customer_phone,
        COUNT(DISTINCT b.id)::int as booking_count,
        MAX(b.booking_date)::text as last_booking_date,
        COALESCE(SUM(
          CASE WHEN pt.type = 'payment' THEN pt.amount ELSE 0 END
        ), 0)::int as total_revenue,
        COALESCE(SUM(
          CASE WHEN pt.type = 'payment' THEN pt.amount ELSE 0 END
        ) - SUM(
          CASE WHEN pt.type = 'refund' THEN pt.amount ELSE 0 END
        ), 0)::int as net_revenue
      FROM users u
      JOIN bookings b ON b.user_id = u.id
      LEFT JOIN payment_transactions pt ON pt.booking_id = b.id
      WHERE u.role = 'customer' ${dateFilter}
      GROUP BY u.id, u.name, u.phone
      ORDER BY total_revenue DESC
      LIMIT $1
    `;

    const result = await pool.query(query, params);
    return result.rows;
  }

  /**
   * Get customers with outstanding dues.
   * @returns {Promise<Array>} - Customer rows with outstanding amounts
   */
  async getCustomerOutstanding() {
    const query = `
      SELECT 
        u.id as user_id,
        u.name as customer_name,
        u.phone as customer_phone,
        COUNT(DISTINCT b.id)::int as active_bookings,
        COALESCE(SUM(pc.due_amount - pc.paid_amount), 0)::int as total_outstanding
      FROM users u
      JOIN bookings b ON b.user_id = u.id
      JOIN booking_products bp ON bp.booking_id = b.id
      JOIN product_charges pc ON pc.booking_product_id = bp.id
      WHERE u.role = 'customer'
        AND b.status NOT IN ('completed', 'cancelled')
        AND bp.status NOT IN ('exchanged', 'cancelled', 'discarded')
        AND pc.due_amount > pc.paid_amount
      GROUP BY u.id, u.name, u.phone
      HAVING SUM(pc.due_amount - pc.paid_amount) > 0
      ORDER BY total_outstanding DESC
    `;

    const result = await pool.query(query);
    return result.rows;
  }

  /**
   * Get outstanding RENT payments summary with aging buckets and booking-level detail.
   * Only counts rent charges (not security deposits/fees — those have their own reports).
   * Age is based on pickup_date (when rental starts and payment becomes due).
   *
   * @param {Object} [options]
   * @param {string} [options.start_date] - Filter by pickup_date from this date
   * @param {string} [options.end_date] - Filter by drop_date until this date
   * @param {string} [options.bucket] - Pre-filter by aging bucket: 'recent' (0-7d), 'medium' (7-30d), 'old' (30+d)
   */
  async getOutstandingPaymentsSummary({ start_date, end_date, bucket } = {}) {
    // Build dynamic WHERE clauses
    const params = [];
    const conditions = [
      `b.status NOT IN ('completed', 'cancelled', 'discarded')`,
      `bp.status NOT IN ('exchanged', 'cancelled', 'discarded')`,
      `pc.charge_type != 'security'`,
      `pc.due_amount > pc.paid_amount`,
    ];

    // Both From and To filter on pickup date (booked_from)
    if (start_date) {
      params.push(start_date);
      conditions.push(`bp.booked_from::date >= $${params.length}::date`);
    }
    if (end_date) {
      params.push(end_date);
      conditions.push(`bp.booked_from::date <= $${params.length}::date`);
    }

    // Buckets are FORWARD-LOOKING based on days until pickup:
    // recent (0-7): pickup within next 0-7 days from today
    // medium (7-30): pickup within 8-30 days from today
    // old (30+): pickup more than 30 days from today
    if (bucket === 'recent') {
      conditions.push(`(bp.booked_from::date - CURRENT_DATE) >= 0`);
      conditions.push(`(bp.booked_from::date - CURRENT_DATE) <= 7`);
    } else if (bucket === 'medium') {
      conditions.push(`(bp.booked_from::date - CURRENT_DATE) > 7`);
      conditions.push(`(bp.booked_from::date - CURRENT_DATE) <= 30`);
    } else if (bucket === 'old') {
      conditions.push(`(bp.booked_from::date - CURRENT_DATE) > 30`);
    }

    const whereClause = conditions.join('\n        AND ');

    const query = `
      SELECT 
        b.id AS booking_id,
        u.name AS customer_name,
        u.phone AS customer_phone,
        MIN(bp.booked_from) AS pickup_date,
        MAX(bp.booked_to) AS drop_date,
        SUM(pc.due_amount - pc.paid_amount)::int AS outstanding_amount,
        (MIN(bp.booked_from::date) - CURRENT_DATE) AS days_until_pickup
      FROM bookings b
      JOIN users u ON b.user_id = u.id
      JOIN booking_products bp ON bp.booking_id = b.id
      JOIN product_charges pc ON pc.booking_product_id = bp.id
      WHERE ${whereClause}
      GROUP BY b.id, u.name, u.phone
      HAVING SUM(pc.due_amount - pc.paid_amount) > 0
      ORDER BY MIN(bp.booked_from) ASC
    `;

    const result = await pool.query(query, params);
    const items = result.rows;

    // Calculate aging buckets (forward-looking)
    let total = 0;
    const buckets = { recent: { amount: 0, count: 0 }, medium: { amount: 0, count: 0 }, old: { amount: 0, count: 0 } };

    for (const row of items) {
      const amt = row.outstanding_amount;
      const daysUntil = parseInt(row.days_until_pickup) || 0;
      total += amt;
      if (daysUntil > 30) {
        buckets.old.amount += amt;
        buckets.old.count++;
      } else if (daysUntil > 7) {
        buckets.medium.amount += amt;
        buckets.medium.count++;
      } else {
        // 0-7 days (including past/overdue pickups with negative days)
        buckets.recent.amount += amt;
        buckets.recent.count++;
      }
    }

    return {
      summary: { total, count: items.length, buckets },
      items,
    };
  }

  // ──────────────────────────────────────────────────────────────────────────
  // MODULE 12: Salesman Performance Report
  // ──────────────────────────────────────────────────────────────────────────

  /**
   * Get salesman performance metrics with commission calculation.
   * Commission = commission_rate × SUM(effective_rent) for products with
   * status IN ('in_progress', 'completed') only.
   *
   * @param {Object} [options]
   * @param {string} [options.salesman_name] - Filter by specific salesman
   * @param {string} [options.start_date] - Filter from date (based on booking creation)
   * @param {string} [options.end_date] - Filter until date
   * @returns {Promise<Array>} - Salesman rows with metrics and commission
   */
  async getSalesmanPerformance({ salesman_name, start_date, end_date } = {}) {
    // Fetch commission rate from settings
    let commissionRate = 5; // default
    try {
      const settingResult = await pool.query(
        `SELECT setting_value FROM settings WHERE setting_key = 'salesman_commission_rate'`
      );
      if (settingResult.rows.length > 0) {
        commissionRate = parseFloat(settingResult.rows[0].setting_value) || 5;
      }
    } catch { /* use default */ }

    // Build common booking filter
    const params = [];
    const conditions = [`b.created_by IS NOT NULL`, `b.created_by != ''`];

    if (salesman_name) {
      params.push(salesman_name);
      conditions.push(`b.created_by = $${params.length}`);
    }
    if (start_date) {
      params.push(start_date);
      conditions.push(`b.booking_date >= $${params.length}::date`);
    }
    if (end_date) {
      params.push(end_date);
      conditions.push(`b.booking_date <= $${params.length}::date`);
    }

    const whereClause = conditions.join(' AND ');

    // Query 1a: Bookings count, cancellations
    const bookingsQuery = `
      SELECT 
        b.created_by AS salesman,
        COUNT(DISTINCT b.id)::int AS bookings_created,
        COUNT(DISTINCT CASE WHEN b.status = 'cancelled' THEN b.id END)::int AS cancellations
      FROM bookings b
      WHERE ${whereClause}
      GROUP BY b.created_by
    `;

    const bookingsResult = await pool.query(bookingsQuery, params);

    // Query 1b: Rent revenue from product_charges (reliable source)
    // Includes ALL non-cancelled/discarded bookings, ALL product statuses except exchanged/cancelled
    const rentRevenueQuery = `
      SELECT 
        b.created_by AS salesman,
        COALESCE(SUM(pc.due_amount), 0)::int AS rent_revenue
      FROM bookings b
      JOIN booking_products bp ON bp.booking_id = b.id
      JOIN product_charges pc ON pc.booking_product_id = bp.id
      WHERE ${whereClause}
        AND b.status NOT IN ('cancelled', 'discarded')
        AND bp.status NOT IN ('exchanged', 'cancelled', 'discarded')
        AND pc.charge_type = 'rent'
      GROUP BY b.created_by
    `;

    const rentRevenueResult = await pool.query(rentRevenueQuery, params);
    const rentRevenueMap = {};
    for (const row of rentRevenueResult.rows) {
      rentRevenueMap[row.salesman] = row.rent_revenue;
    }

    // Query 2: Commissionable revenue from product_charges (rent only)
    // Only for booking_products with status in_progress/completed
    const commissionQuery = `
      SELECT 
        b.created_by AS salesman,
        COALESCE(SUM(pc.paid_amount), 0)::int AS commissionable_revenue
      FROM bookings b
      JOIN booking_products bp ON bp.booking_id = b.id
      JOIN product_charges pc ON pc.booking_product_id = bp.id
      WHERE ${whereClause}
        AND b.status NOT IN ('cancelled', 'discarded')
        AND bp.status IN ('in_progress', 'completed')
        AND pc.charge_type = 'rent'
      GROUP BY b.created_by
    `;

    const commissionResult = await pool.query(commissionQuery, params);
    const commissionMap = {};
    for (const row of commissionResult.rows) {
      commissionMap[row.salesman] = row.commissionable_revenue;
    }

    // Query 3: Payments collected on bookings created by each salesman
    const collectionsQuery = `
      SELECT 
        b.created_by AS salesman,
        COALESCE(SUM(CASE WHEN pt.type = 'payment' THEN pt.amount ELSE 0 END), 0)::int AS payments_collected
      FROM bookings b
      JOIN payment_transactions pt ON pt.booking_id = b.id
      WHERE ${whereClause}
      GROUP BY b.created_by
    `;

    const collectionsResult = await pool.query(collectionsQuery, params);
    const collectionsMap = {};
    for (const row of collectionsResult.rows) {
      collectionsMap[row.salesman] = row.payments_collected;
    }

    return {
      commission_rate: commissionRate,
      items: bookingsResult.rows.map(row => {
        const commissionable = commissionMap[row.salesman] || 0;
        return {
          ...row,
          rent_revenue: rentRevenueMap[row.salesman] || 0,
          payments_collected: collectionsMap[row.salesman] || 0,
          commissionable_revenue: commissionable,
          commission: Math.round(commissionable * commissionRate / 100),
        };
      }).sort((a, b) => b.rent_revenue - a.rent_revenue)
    };
  }

  // ──────────────────────────────────────────────────────────────────────────
  // MODULE 12b: Inventory Utilization Report
  // ──────────────────────────────────────────────────────────────────────────

  /**
   * Get inventory utilization metrics.
   * Shows what % of products are currently booked, by sub-category,
   * and monthly trend for the last 12 months.
   *
   * @returns {Promise<Object>} - { overall, by_category, monthly_trend }
   */
  async getInventoryUtilization({ start_date, end_date } = {}) {
    // Total units (each size = 1 unit; no sizes = 1 unit) — always full inventory
    const totalResult = await pool.query(
      `SELECT SUM(COALESCE(array_length(available_sizes, 1), 1))::int AS total FROM products WHERE status = 'available'`
    );
    const totalProducts = totalResult.rows[0].total;

    // Date filter for booked_from (pickup date) — parameterized
    const hasDateRange = Boolean(start_date && end_date);
    const rangeParams = hasDateRange ? [start_date, end_date] : [];
    const dateFilter = hasDateRange
      ? `AND bp.booked_from >= $1::date AND bp.booked_from <= $2::date`
      : '';

    // Booked units = distinct (product_id, size) in active bookings
    const bookedResult = await pool.query(`
      SELECT COUNT(DISTINCT (bp.product_id, COALESCE(bp.size, '')))::int AS booked
      FROM booking_products bp
      JOIN bookings b ON bp.booking_id = b.id
      WHERE bp.status NOT IN ('cancelled', 'exchanged', 'discarded')
        AND b.status NOT IN ('cancelled', 'discarded')
        ${dateFilter}
    `, rangeParams);
    const bookedNow = bookedResult.rows[0].booked;

    // Sub-category breakdown (size-aware)
    const categoryResult = await pool.query(`
      SELECT 
        COALESCE(pt.name, p.name) AS sub_category,
        COALESCE(pcat.name, 'Other') AS category,
        SUM(COALESCE(array_length(p.available_sizes, 1), 1))::int AS total_products,
        COUNT(DISTINCT CASE 
          WHEN bp.status NOT IN ('cancelled', 'exchanged', 'discarded')
           AND b.status NOT IN ('cancelled', 'discarded')
           ${dateFilter}
          THEN (bp.product_id, COALESCE(bp.size, ''))
        END)::int AS booked_now
      FROM products p
      LEFT JOIN product_categories pcat ON p.category_id = pcat.id
      LEFT JOIN product_types pt ON pt.name = p.name 
        AND (pt.category_id = p.category_id OR (pt.category_id IS NULL AND p.category_id IS NULL))
      LEFT JOIN booking_products bp ON bp.product_id = p.id
      LEFT JOIN bookings b ON bp.booking_id = b.id
      WHERE p.status = 'available'
      GROUP BY COALESCE(pt.name, p.name), COALESCE(pcat.name, 'Other')
      ORDER BY total_products DESC
    `, rangeParams);

    // Monthly utilization trend
    // When date range selected, show months within that range; otherwise last 12 months
    const trendParams = [];
    let startExpr = `CURRENT_DATE - interval '11 months'`;
    if (start_date) {
      trendParams.push(start_date);
      startExpr = `$${trendParams.length}::date`;
    }
    let endExpr = `CURRENT_DATE`;
    if (end_date) {
      trendParams.push(end_date);
      endExpr = `$${trendParams.length}::date`;
    }
    let trendDateFilter = '';
    if (hasDateRange) {
      trendParams.push(start_date, end_date);
      const pFrom = trendParams.length - 1;
      const pTo = trendParams.length;
      trendDateFilter = `AND bp.booked_from >= $${pFrom}::date AND bp.booked_from <= $${pTo}::date`;
    }

    const trendResult = await pool.query(`
      WITH months AS (
        SELECT generate_series(
          date_trunc('month', ${startExpr}),
          date_trunc('month', ${endExpr}),
          interval '1 month'
        )::date AS month_start
      )
      SELECT 
        TO_CHAR(m.month_start, 'Mon YYYY') AS month_label,
        m.month_start,
        COUNT(DISTINCT (bp.product_id, COALESCE(bp.size, '')))::int AS booked_count
      FROM months m
      LEFT JOIN booking_products bp ON 
        date_trunc('month', bp.booked_from)::date = m.month_start
        AND bp.status NOT IN ('cancelled', 'exchanged', 'discarded')
        ${trendDateFilter}
      LEFT JOIN bookings b ON bp.booking_id = b.id
        AND b.status NOT IN ('cancelled', 'discarded')
      GROUP BY m.month_start
      ORDER BY m.month_start
    `, trendParams);

    return {
      overall: {
        total_products: totalProducts,
        booked_now: bookedNow,
        available_now: totalProducts - bookedNow,
        utilization_pct: totalProducts > 0 ? Math.round((bookedNow / totalProducts) * 100) : 0,
      },
      by_category: categoryResult.rows.map(row => ({
        ...row,
        available: row.total_products - row.booked_now,
        utilization_pct: row.total_products > 0 ? Math.round((row.booked_now / row.total_products) * 100) : 0,
      })),
      monthly_trend: trendResult.rows.map(row => ({
        ...row,
        total_products: totalProducts,
        utilization_pct: totalProducts > 0 ? Math.round((row.booked_count / totalProducts) * 100) : 0,
      })),
    };
  }

  // ──────────────────────────────────────────────────────────────────────────
  // MODULE: Exchange & Cancellation Analytics
  // ──────────────────────────────────────────────────────────────────────────

  /**
   * Get exchange and cancellation analytics.
   * @param {Object} filters - { start_date, end_date }
   * @returns {Promise<Object>} - { overview, monthly, top_exchanged, exchange_reasons }
   */
  async getExchangeCancellationAnalytics({ start_date, end_date } = {}) {
    const dateParams = start_date && end_date ? [start_date, end_date] : [];
    const dateFilter = dateParams.length
      ? `AND b.booking_date >= $1::date AND b.booking_date <= $2::date`
      : '';

    // Overview stats
    const overview = await pool.query(`
      SELECT
        COUNT(DISTINCT b.id)::int AS total_bookings,
        COUNT(DISTINCT CASE WHEN b.status = 'cancelled' THEN b.id END)::int AS cancelled_bookings,
        COUNT(DISTINCT CASE WHEN b.status = 'discarded' THEN b.id END)::int AS discarded_bookings,
        COUNT(DISTINCT CASE WHEN bp.status = 'exchanged' THEN bp.id END)::int AS exchanged_products,
        COUNT(DISTINCT CASE WHEN bp.status = 'cancelled' THEN bp.id END)::int AS cancelled_products,
        COALESCE(SUM(CASE WHEN bp.status = 'cancelled' THEN bp.effective_rent ELSE 0 END), 0)::int AS revenue_lost_cancellations
      FROM bookings b
      LEFT JOIN booking_products bp ON bp.booking_id = b.id
      WHERE 1=1 ${dateFilter}
    `, dateParams);

    // Penalty recovery
    const penalties = await pool.query(`
      SELECT
        COALESCE(SUM(beh.exchange_penalty), 0)::int AS exchange_penalties,
        COALESCE(SUM(beh.downgrade_penalty), 0)::int AS downgrade_penalties
      FROM booking_exchange_history beh
      JOIN bookings b ON beh.booking_id = b.id
      WHERE 1=1 ${dateFilter}
    `, dateParams);

    // Monthly trend
    const monthly = await pool.query(`
      SELECT
        TO_CHAR(date_trunc('month', b.booking_date), 'Mon YYYY') AS month_label,
        date_trunc('month', b.booking_date)::date AS month_start,
        COUNT(DISTINCT b.id)::int AS total_bookings,
        COUNT(DISTINCT CASE WHEN b.status = 'cancelled' THEN b.id END)::int AS cancelled,
        COUNT(DISTINCT CASE WHEN b.status = 'discarded' THEN b.id END)::int AS discarded,
        COUNT(DISTINCT CASE WHEN bp.status = 'exchanged' THEN bp.id END)::int AS exchanged
      FROM bookings b
      LEFT JOIN booking_products bp ON bp.booking_id = b.id
      WHERE b.booking_date IS NOT NULL ${dateFilter}
      GROUP BY date_trunc('month', b.booking_date)
      ORDER BY month_start DESC
      LIMIT 12
    `, dateParams);

    // Top exchanged products
    const topExchanged = await pool.query(`
      SELECT
        p.code AS product_code,
        p.name AS product_name,
        COUNT(beh.id)::int AS exchange_count,
        COALESCE(SUM(beh.exchange_penalty + beh.downgrade_penalty), 0)::int AS total_penalty
      FROM booking_exchange_history beh
      JOIN bookings b ON beh.booking_id = b.id
      JOIN booking_products bp ON bp.id = beh.old_booking_product_id
      JOIN products p ON bp.product_id = p.id
      WHERE 1=1 ${dateFilter}
      GROUP BY p.id, p.code, p.name
      ORDER BY exchange_count DESC
      LIMIT 10
    `, dateParams);

    // Exchange reasons
    const reasons = await pool.query(`
      SELECT
        COALESCE(beh.reason, 'Not specified') AS reason,
        COUNT(*)::int AS count
      FROM booking_exchange_history beh
      JOIN bookings b ON beh.booking_id = b.id
      WHERE 1=1 ${dateFilter}
      GROUP BY beh.reason
      ORDER BY count DESC
    `, dateParams);

    const ov = overview.rows[0];
    const pen = penalties.rows[0];

    return {
      overview: {
        ...ov,
        revenue_from_exchanges: pen.exchange_penalties + pen.downgrade_penalties,
        total_penalties: pen.exchange_penalties + pen.downgrade_penalties,
        exchange_penalties: pen.exchange_penalties,
        downgrade_penalties: pen.downgrade_penalties,
        cancellation_rate: ov.total_bookings > 0 ? Math.round(((ov.cancelled_bookings + ov.discarded_bookings) / ov.total_bookings) * 100) : 0,
        exchange_rate: ov.total_bookings > 0 ? Math.round((ov.exchanged_products / Math.max(ov.total_bookings, 1)) * 100) : 0,
      },
      monthly: monthly.rows.map(r => ({
        ...r,
        cancellation_rate: r.total_bookings > 0 ? Math.round(((r.cancelled + r.discarded) / r.total_bookings) * 100) : 0,
      })),
      top_exchanged: topExchanged.rows,
      exchange_reasons: reasons.rows,
    };
  }

  // ──────────────────────────────────────────────────────────────────────────
  // MODULE: Seasonal Demand Forecasting
  // ──────────────────────────────────────────────────────────────────────────

  /**
   * Get seasonal demand data — monthly bookings by sub-category across years.
   * Demand is based on pickup-to-drop range: a booking spanning Sept 28 – Oct 5
   * counts as demand in both Sept AND Oct.
   * @returns {Promise<Object>} - { heatmap, peak_months, yoy_growth, stock }
   */
  async getSeasonalDemand() {
    // Expand each booking across all months it occupies (booked_from to booked_to)
    const baseFilter = `
      bp.status NOT IN ('cancelled', 'exchanged', 'discarded')
      AND b.status NOT IN ('cancelled', 'discarded')
      AND bp.booked_from IS NOT NULL AND bp.booked_to IS NOT NULL
    `;

    // Monthly booking counts by sub-category and year (expanded across occupied months)
    const heatmap = await pool.query(`
      WITH expanded AS (
        SELECT
          bp.product_id, COALESCE(bp.size, '') AS sz,
          COALESCE(p.name, 'Other') AS sub_category,
          generate_series(
            date_trunc('month', bp.booked_from),
            date_trunc('month', bp.booked_to),
            interval '1 month'
          )::date AS occupied_month
        FROM booking_products bp
        JOIN products p ON bp.product_id = p.id
        JOIN bookings b ON bp.booking_id = b.id
        WHERE ${baseFilter}
      )
      SELECT
        EXTRACT(YEAR FROM occupied_month)::int AS year,
        EXTRACT(MONTH FROM occupied_month)::int AS month,
        TO_CHAR(occupied_month, 'Mon') AS month_label,
        sub_category,
        COUNT(DISTINCT (product_id, sz))::int AS bookings
      FROM expanded
      GROUP BY year, month, month_label, sub_category
      ORDER BY year, month
    `);

    // Overall monthly totals (all categories combined)
    const monthlyTotals = await pool.query(`
      WITH expanded AS (
        SELECT
          bp.product_id, COALESCE(bp.size, '') AS sz,
          generate_series(
            date_trunc('month', bp.booked_from),
            date_trunc('month', bp.booked_to),
            interval '1 month'
          )::date AS occupied_month
        FROM booking_products bp
        JOIN bookings b ON bp.booking_id = b.id
        WHERE ${baseFilter}
      )
      SELECT
        EXTRACT(YEAR FROM occupied_month)::int AS year,
        EXTRACT(MONTH FROM occupied_month)::int AS month,
        TO_CHAR(occupied_month, 'Mon') AS month_label,
        COUNT(DISTINCT (product_id, sz))::int AS bookings
      FROM expanded
      GROUP BY year, month, month_label
      ORDER BY year, month
    `);

    // Peak months per sub-category (top 3 months with highest demand)
    const peakMonths = await pool.query(`
      WITH expanded AS (
        SELECT
          bp.product_id, COALESCE(bp.size, '') AS sz,
          COALESCE(p.name, 'Other') AS sub_category,
          generate_series(
            date_trunc('month', bp.booked_from),
            date_trunc('month', bp.booked_to),
            interval '1 month'
          )::date AS occupied_month
        FROM booking_products bp
        JOIN products p ON bp.product_id = p.id
        JOIN bookings b ON bp.booking_id = b.id
        WHERE ${baseFilter}
      ),
      monthly_counts AS (
        SELECT
          sub_category,
          EXTRACT(MONTH FROM occupied_month)::int AS month,
          TO_CHAR(occupied_month, 'Mon') AS month_label,
          COUNT(*)::int AS bookings
        FROM expanded
        GROUP BY sub_category, month, month_label
      ),
      ranked AS (
        SELECT *, ROW_NUMBER() OVER (PARTITION BY sub_category ORDER BY bookings DESC) AS rn
        FROM monthly_counts
      )
      SELECT sub_category, month, month_label, bookings
      FROM ranked WHERE rn <= 3
      ORDER BY sub_category, bookings DESC
    `);

    // Current stock per sub-category
    const stock = await pool.query(`
      SELECT
        p.name AS sub_category,
        SUM(COALESCE(array_length(p.available_sizes, 1), 1))::int AS current_stock
      FROM products p
      WHERE p.status = 'available'
      GROUP BY p.name
      ORDER BY current_stock DESC
    `);

    // Build peak months by sub-category
    const peakMap = {};
    for (const row of peakMonths.rows) {
      if (!peakMap[row.sub_category]) peakMap[row.sub_category] = [];
      peakMap[row.sub_category].push({ month: row.month, month_label: row.month_label, bookings: row.bookings });
    }

    // Build stock map
    const stockMap = {};
    for (const row of stock.rows) {
      stockMap[row.sub_category] = row.current_stock;
    }

    // Build YoY growth (compare same months between years)
    const years = [...new Set(monthlyTotals.rows.map(r => r.year))].sort();
    const yoyGrowth = [];
    if (years.length >= 2) {
      const prevYear = years[years.length - 2];
      const currYear = years[years.length - 1];
      const prevData = {};
      const currData = {};
      for (const r of monthlyTotals.rows) {
        if (r.year === prevYear) prevData[r.month] = r.bookings;
        if (r.year === currYear) currData[r.month] = r.bookings;
      }
      for (let m = 1; m <= 12; m++) {
        const prev = prevData[m] || 0;
        const curr = currData[m] || 0;
        if (prev > 0 || curr > 0) {
          yoyGrowth.push({
            month: m,
            month_label: ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'][m-1],
            prev_year: prevYear,
            curr_year: currYear,
            prev_bookings: prev,
            curr_bookings: curr,
            growth_pct: prev > 0 ? Math.round(((curr - prev) / prev) * 100) : (curr > 0 ? 100 : 0),
          });
        }
      }
    }

    return {
      heatmap: heatmap.rows,
      monthly_totals: monthlyTotals.rows,
      years,
      peak_months: peakMap,
      stock: stockMap,
      yoy_growth: yoyGrowth,
    };
  }

  // ──────────────────────────────────────────────────────────────────────────
  // MODULE 13: Product Performance Report
  // ──────────────────────────────────────────────────────────────────────────

  /**
   * Get product performance metrics.
   * @param {Object} filters - { limit }
   * @returns {Promise<Array>} - Product rows with performance data
   */
  async getProductPerformance({ limit = 50 } = {}) {
    const query = `
      SELECT 
        p.id,
        p.code as product_code,
        p.name as product_name,
        p.image,
        pc_cat.name as category,
        p.rent as rent_per_day,
        p.purchase_price,
        COUNT(DISTINCT bp.id) FILTER (WHERE bp.status NOT IN ('exchanged', 'cancelled', 'discarded'))::int as times_rented,
        COALESCE(SUM(pc.paid_amount) FILTER (WHERE pc.charge_type = 'rent'), 0)::int as total_rent_collected,
        CASE 
          WHEN p.purchase_price > 0 THEN 
            ROUND((COALESCE(SUM(pc.paid_amount) FILTER (WHERE pc.charge_type = 'rent'), 0)::numeric / p.purchase_price) * 100, 1)
          ELSE NULL
        END as roi_pct
      FROM products p
      LEFT JOIN product_categories pc_cat ON p.category_id = pc_cat.id
      LEFT JOIN booking_products bp ON bp.product_id = p.id
      LEFT JOIN product_charges pc ON pc.booking_product_id = bp.id
      WHERE p.status = 'available'
      GROUP BY p.id, p.code, p.name, p.image, pc_cat.name, p.rent, p.purchase_price
      ORDER BY total_rent_collected DESC
      LIMIT $1
    `;

    const result = await pool.query(query, [limit]);
    return result.rows;
  }

  // ──────────────────────────────────────────────────────────────────────────
  // MODULE 14: Sub-Category Revenue Breakdown
  // ──────────────────────────────────────────────────────────────────────────

  /**
   * Revenue breakdown by product sub-category (product_type).
   * Groups rent revenue by product type (Lehenga, Sherwani, etc.)
   * along with the parent category (Women, Men, etc.).
   *
   * @param {Object} [options]
   * @param {string} [options.start_date] - Filter from date (based on transaction_date)
   * @param {string} [options.end_date] - Filter until date (based on transaction_date)
   */
  async getSubCategoryRevenue({ start_date, end_date } = {}) {
    const params = [];
    const conditions = [
      `b.status NOT IN ('cancelled', 'discarded')`,
      `bp.status NOT IN ('exchanged', 'cancelled', 'discarded')`,
      `pc.charge_type = 'rent'`,
    ];

    if (start_date) {
      params.push(start_date);
      conditions.push(`b.booking_date >= $${params.length}::date`);
    }
    if (end_date) {
      params.push(end_date);
      conditions.push(`b.booking_date <= $${params.length}::date`);
    }

    const whereClause = conditions.join(' AND ');

    const query = `
      SELECT 
        COALESCE(pt.name, p.name) AS sub_category,
        COALESCE(pcat.name, 'Other') AS category,
        COUNT(DISTINCT bp.id)::int AS bookings_count,
        COUNT(DISTINCT p.id)::int AS products_count,
        COALESCE(SUM(pc.due_amount), 0)::int AS total_charged,
        COALESCE(SUM(pc.paid_amount), 0)::int AS total_collected,
        COALESCE(SUM(pc.due_amount - pc.paid_amount), 0)::int AS total_pending
      FROM booking_products bp
      JOIN bookings b ON bp.booking_id = b.id
      JOIN products p ON bp.product_id = p.id
      LEFT JOIN product_categories pcat ON p.category_id = pcat.id
      LEFT JOIN product_types pt ON pt.name = p.name 
        AND (pt.category_id = p.category_id OR (pt.category_id IS NULL AND p.category_id IS NULL))
      JOIN product_charges pc ON pc.booking_product_id = bp.id
      WHERE ${whereClause}
      GROUP BY COALESCE(pt.name, p.name), COALESCE(pcat.name, 'Other')
      ORDER BY total_collected DESC
    `;

    const result = await pool.query(query, params);
    const items = result.rows;

    // Calculate totals
    const totals = items.reduce((acc, row) => ({
      total_charged: acc.total_charged + row.total_charged,
      total_collected: acc.total_collected + row.total_collected,
      total_pending: acc.total_pending + row.total_pending,
      bookings_count: acc.bookings_count + row.bookings_count,
    }), { total_charged: 0, total_collected: 0, total_pending: 0, bookings_count: 0 });

    return { items, totals };
  }

  // ──────────────────────────────────────────────────────────────────────────
  // MODULE 9: Profit & Loss Dashboard
  // ──────────────────────────────────────────────────────────────────────────

  /**
   * Get P&L summary for a date range.
   * Revenue = rent payments + penalty charges + late fees
   * Expenses = expenses table
   * Purchases = purchases table (inventory cost)
   * Profit = Revenue - Expenses - Purchases
   * @param {Object} filters - { start_date, end_date }
   */
  async getProfitAndLoss({ start_date, end_date } = {}) {
    const dateFilter = (alias, dateCol, isTimestamp = false) => {
      const conditions = [];
      const params = [];
      if (start_date) { params.push(start_date); conditions.push(`${alias}.${dateCol} >= $${params.length}::date`); }
      if (end_date) {
        params.push(end_date);
        if (isTimestamp) {
          conditions.push(`${alias}.${dateCol} < ($${params.length}::date + interval '1 day')`);
        } else {
          conditions.push(`${alias}.${dateCol} <= $${params.length}::date`);
        }
      }
      return { conditions, params };
    };

    // Exclude discarded/cancelled bookings from P&L calculations
    const bookingJoin = `JOIN bookings b ON pt.booking_id = b.id AND b.status NOT IN ('cancelled', 'discarded')`;

    // Revenue: payments received (type='payment'), excluding security deposits
    const revFilter = dateFilter('pt', 'transaction_date', true);
    let revQuery = `SELECT
      COALESCE(SUM(pt.amount - COALESCE((pt.charge_breakdown->>'security')::int, 0)), 0)::int as total,
      COALESCE(SUM(COALESCE((pt.charge_breakdown->>'security')::int, 0)), 0)::int as security_collected
      FROM payment_transactions pt ${bookingJoin} WHERE pt.type = 'payment'`;
    if (revFilter.conditions.length) revQuery += ' AND ' + revFilter.conditions.join(' AND ');
    const revResult = await pool.query(revQuery, revFilter.params);

    // Refunds: money returned (type='refund'), excluding security refunds
    const refFilter = dateFilter('pt', 'transaction_date', true);
    let refQuery = `SELECT
      COALESCE(SUM(pt.amount - COALESCE((pt.charge_breakdown->>'security_refund')::int, 0)), 0)::int as total,
      COALESCE(SUM(COALESCE((pt.charge_breakdown->>'security_refund')::int, 0)), 0)::int as security_refunded
      FROM payment_transactions pt ${bookingJoin} WHERE pt.type = 'refund'`;
    if (refFilter.conditions.length) refQuery += ' AND ' + refFilter.conditions.join(' AND ');
    const refResult = await pool.query(refQuery, refFilter.params);

    // Expenses
    const expFilter = dateFilter('e', 'expense_date');
    let expQuery = `SELECT COALESCE(SUM(e.amount), 0)::int as total FROM expenses e WHERE e.approval_status = 'approved'`;
    if (expFilter.conditions.length) expQuery += ' AND ' + expFilter.conditions.join(' AND ');
    const expResult = await pool.query(expQuery, expFilter.params);

    // Purchases (inventory cost)
    const purFilter = dateFilter('p', 'purchase_date');
    let purQuery = `SELECT COALESCE(SUM(p.amount), 0)::int as total FROM purchases p`;
    if (purFilter.conditions.length) purQuery += ' WHERE ' + purFilter.conditions.join(' AND ');
    const purResult = await pool.query(purQuery, purFilter.params);

    const revenue = revResult.rows[0].total;
    const securityCollected = revResult.rows[0].security_collected;
    const refunds = refResult.rows[0].total;
    const securityRefunded = refResult.rows[0].security_refunded;
    const expenses = expResult.rows[0].total;
    const purchases = purResult.rows[0].total;
    const netRevenue = revenue - refunds;
    const profit = netRevenue - expenses - purchases;

    return {
      revenue,
      refunds,
      net_revenue: netRevenue,
      expenses,
      purchases,
      profit,
      profit_margin: netRevenue > 0 ? Math.round((profit / netRevenue) * 100) : 0,
      security_collected: securityCollected,
      security_refunded: securityRefunded
    };
  }

  /**
   * Get monthly P&L breakdown for a fiscal year.
   * @param {number} fy_start_year - The calendar year the fiscal year starts (e.g. 2025 for FY 2025-26)
   */
  async getProfitAndLossMonthly(fy_start_year) {
    const fyYear = parseInt(fy_start_year, 10) || new Date().getFullYear();
    const fyStart = `${fyYear}-04-01`;
    const fyEnd = `${fyYear + 1}-03-31`;

    const query = `
      WITH months AS (
        SELECT generate_series(
          $1::date,
          $2::date,
          '1 month'::interval
        )::date as month_start
      ),
      revenue AS (
        SELECT date_trunc('month', pt.transaction_date)::date as month,
               COALESCE(SUM(CASE WHEN pt.type = 'payment' THEN pt.amount - COALESCE((pt.charge_breakdown->>'security')::int, 0) ELSE 0 END), 0)::int as income,
               COALESCE(SUM(CASE WHEN pt.type = 'refund' THEN pt.amount - COALESCE((pt.charge_breakdown->>'security_refund')::int, 0) ELSE 0 END), 0)::int as refunds,
               COALESCE(SUM(CASE WHEN pt.type = 'payment' THEN COALESCE((pt.charge_breakdown->>'security')::int, 0) ELSE 0 END), 0)::int as security_collected,
               COALESCE(SUM(CASE WHEN pt.type = 'refund' THEN COALESCE((pt.charge_breakdown->>'security_refund')::int, 0) ELSE 0 END), 0)::int as security_refunded
        FROM payment_transactions pt
        JOIN bookings b ON pt.booking_id = b.id AND b.status NOT IN ('cancelled', 'discarded')
        WHERE pt.transaction_date >= $1::date AND pt.transaction_date < ($2::date + interval '1 day')
        GROUP BY month
      ),
      exp AS (
        SELECT date_trunc('month', expense_date)::date as month,
               COALESCE(SUM(amount), 0)::int as expenses
        FROM expenses
        WHERE expense_date >= $1::date AND expense_date <= $2::date
          AND approval_status = 'approved'
        GROUP BY month
      ),
      pur AS (
        SELECT date_trunc('month', purchase_date)::date as month,
               COALESCE(SUM(amount), 0)::int as purchases
        FROM purchases
        WHERE purchase_date >= $1::date AND purchase_date <= $2::date
        GROUP BY month
      )
      SELECT
        TO_CHAR(m.month_start, 'Mon YYYY') as month_label,
        EXTRACT(MONTH FROM m.month_start)::int as month_num,
        EXTRACT(YEAR FROM m.month_start)::int as year,
        COALESCE(r.income, 0) as revenue,
        COALESCE(r.refunds, 0) as refunds,
        COALESCE(r.income, 0) - COALESCE(r.refunds, 0) as net_revenue,
        COALESCE(e.expenses, 0) as expenses,
        COALESCE(p.purchases, 0) as purchases,
        (COALESCE(r.income, 0) - COALESCE(r.refunds, 0) - COALESCE(e.expenses, 0) - COALESCE(p.purchases, 0)) as profit,
        COALESCE(r.security_collected, 0) as security_collected,
        COALESCE(r.security_refunded, 0) as security_refunded
      FROM months m
      LEFT JOIN revenue r ON date_trunc('month', m.month_start) = r.month
      LEFT JOIN exp e ON date_trunc('month', m.month_start) = e.month
      LEFT JOIN pur p ON date_trunc('month', m.month_start) = p.month
      ORDER BY m.month_start
    `;

    const result = await pool.query(query, [fyStart, fyEnd]);
    return result.rows;
  }

  // ──────────────────────────────────────────────────────────────────────────
  // MODULE 14: Booking Details (per-product report)
  // ──────────────────────────────────────────────────────────────────────────

  /**
   * Get per-product booking details filtered by pickup date range.
   * Each row = one booking_product with customer info, transport, and measurements.
   * Sorted by pickup date ascending, then drop date, then booking id.
   * Cancelled/discarded products are excluded.
   *
   * @param {Object} filters - { pickup_from, pickup_to }
   * @returns {Promise<Array>} - Per-product rows
   */
  async getBookingDetails({ pickup_from, pickup_to } = {}) {
    let query = `
      SELECT
        bp.id AS booking_product_id,
        bp.booking_id,
        bp.booked_from AS pickup_date,
        bp.booked_to AS drop_date,
        bp.status AS product_status,
        bp.size,
        bp.measurements,
        bp.special_requirements,
        p.name AS product_name,
        p.code AS product_code,
        u.name AS customer_name,
        u.phone AS customer_phone,
        u.alternate_phone AS customer_alternate_phone,
        CASE WHEN bp.transporter_id IS NOT NULL OR bp.transport_details IS NOT NULL
             THEN true ELSE false END AS transport_opted,
        COALESCE(pc_cat.name, 'Other') AS category,
        CASE WHEN bp.transporter_id IS NOT NULL
             THEN jsonb_build_object(
               'transporter_id', bp.transporter_id,
               'transporter_name', tr.name,
               'phone', tr.phone,
               'bus_no', tr.bus_no
             ) || COALESCE(bp.transport_details, '{}'::jsonb)
             ELSE bp.transport_details
        END AS transport_details
      FROM booking_products bp
      JOIN bookings b ON bp.booking_id = b.id
      JOIN users u ON b.user_id = u.id
      JOIN products p ON bp.product_id = p.id
      LEFT JOIN product_categories pc_cat ON p.category_id = pc_cat.id
      LEFT JOIN transporters tr ON bp.transporter_id = tr.id
      WHERE bp.status NOT IN ('cancelled', 'discarded', 'exchanged')
    `;
    const params = [];

    if (pickup_from) {
      params.push(pickup_from);
      query += ` AND bp.booked_from >= $${params.length}::date`;
    }
    if (pickup_to) {
      params.push(pickup_to);
      query += ` AND bp.booked_from <= $${params.length}::date`;
    }

    query += ` ORDER BY bp.booked_from ASC, bp.booked_to ASC, bp.booking_id ASC`;

    const result = await pool.query(query, params);
    return result.rows;
  }

  /**
   * Get upcoming operations summary: pickups, returns, and overdue returns.
   * Supports single date or date range queries.
   *
   * @param {Object} [options]
   * @param {string} [options.date] - Single reference date (defaults to today)
   * @param {string} [options.start_date] - Range start (overrides date if provided)
   * @param {string} [options.end_date] - Range end
   * @param {number} [options.limit] - Max items per category (defaults to all)
   */
  async getUpcomingOperations({ date, start_date, end_date, limit } = {}) {
    const today = new Date().toISOString().split('T')[0];
    const fromDate = start_date || date || today;
    const toDate = end_date || start_date || date || today;
    const limitClause = limit ? `LIMIT ${parseInt(limit)}` : '';

    // Pickups: products where booked_from falls in the date range and not yet picked up
    const pickupsQuery = `
      SELECT bp.id AS booking_product_id, bp.booking_id, bp.booked_from AS pickup_date, bp.booked_to AS drop_date,
             p.name AS product_name, p.code AS product_code, bp.size,
             u.name AS customer_name, u.phone AS customer_phone
      FROM booking_products bp
      JOIN bookings b ON bp.booking_id = b.id
      JOIN products p ON bp.product_id = p.id
      JOIN users u ON b.user_id = u.id
      WHERE bp.booked_from::date BETWEEN $1::date AND $2::date
        AND bp.picked_up_at IS NULL
        AND bp.status NOT IN ('cancelled', 'exchanged', 'discarded')
        AND b.status NOT IN ('cancelled', 'discarded')
      ORDER BY bp.booked_from ASC, bp.booking_id ASC
      ${limitClause}
    `;

    // Returns: products where booked_to falls in the date range, picked up but not returned
    const returnsQuery = `
      SELECT bp.id AS booking_product_id, bp.booking_id, bp.booked_from AS pickup_date, bp.booked_to AS drop_date,
             p.name AS product_name, p.code AS product_code, bp.size,
             u.name AS customer_name, u.phone AS customer_phone
      FROM booking_products bp
      JOIN bookings b ON bp.booking_id = b.id
      JOIN products p ON bp.product_id = p.id
      JOIN users u ON b.user_id = u.id
      WHERE bp.booked_to::date BETWEEN $1::date AND $2::date
        AND bp.picked_up_at IS NOT NULL
        AND bp.returned_at IS NULL
        AND bp.status NOT IN ('cancelled', 'exchanged', 'discarded', 'completed')
        AND b.status NOT IN ('cancelled', 'discarded')
      ORDER BY bp.booked_to ASC, bp.booking_id ASC
      ${limitClause}
    `;

    // Overdue: products past their return date, picked up but not returned
    const overdueQuery = `
      SELECT bp.id AS booking_product_id, bp.booking_id, bp.booked_from AS pickup_date, bp.booked_to AS drop_date,
             p.name AS product_name, p.code AS product_code, bp.size,
             u.name AS customer_name, u.phone AS customer_phone,
             (CURRENT_DATE - bp.booked_to::date) AS days_overdue
      FROM booking_products bp
      JOIN bookings b ON bp.booking_id = b.id
      JOIN products p ON bp.product_id = p.id
      JOIN users u ON b.user_id = u.id
      WHERE bp.booked_to::date < $1::date
        AND bp.picked_up_at IS NOT NULL
        AND bp.returned_at IS NULL
        AND bp.status NOT IN ('cancelled', 'exchanged', 'discarded', 'completed')
        AND b.status NOT IN ('cancelled', 'discarded')
      ORDER BY bp.booked_to ASC
      ${limitClause}
    `;

    // Count queries
    const pickupsCountQuery = `
      SELECT COUNT(*) AS count FROM booking_products bp
      JOIN bookings b ON bp.booking_id = b.id
      WHERE bp.booked_from::date BETWEEN $1::date AND $2::date
        AND bp.picked_up_at IS NULL
        AND bp.status NOT IN ('cancelled', 'exchanged', 'discarded')
        AND b.status NOT IN ('cancelled', 'discarded')
    `;
    const returnsCountQuery = `
      SELECT COUNT(*) AS count FROM booking_products bp
      JOIN bookings b ON bp.booking_id = b.id
      WHERE bp.booked_to::date BETWEEN $1::date AND $2::date
        AND bp.picked_up_at IS NOT NULL
        AND bp.returned_at IS NULL
        AND bp.status NOT IN ('cancelled', 'exchanged', 'discarded', 'completed')
        AND b.status NOT IN ('cancelled', 'discarded')
    `;
    const overdueCountQuery = `
      SELECT COUNT(*) AS count FROM booking_products bp
      JOIN bookings b ON bp.booking_id = b.id
      WHERE bp.booked_to::date < $1::date
        AND bp.picked_up_at IS NOT NULL
        AND bp.returned_at IS NULL
        AND bp.status NOT IN ('cancelled', 'exchanged', 'discarded', 'completed')
        AND b.status NOT IN ('cancelled', 'discarded')
    `;

    const [pickups, returns, overdue, pickupsCount, returnsCount, overdueCount] = await Promise.all([
      pool.query(pickupsQuery, [fromDate, toDate]),
      pool.query(returnsQuery, [fromDate, toDate]),
      pool.query(overdueQuery, [fromDate]),
      pool.query(pickupsCountQuery, [fromDate, toDate]),
      pool.query(returnsCountQuery, [fromDate, toDate]),
      pool.query(overdueCountQuery, [fromDate]),
    ]);

    return {
      pickups: { count: parseInt(pickupsCount.rows[0].count), items: pickups.rows },
      returns: { count: parseInt(returnsCount.rows[0].count), items: returns.rows },
      overdue: { count: parseInt(overdueCount.rows[0].count), items: overdue.rows },
    };
  }

  // ──────────────────────────────────────────────────────────────────────────
  // CATEGORY BOOKINGS (Dashboard Widget)
  // ──────────────────────────────────────────────────────────────────────────

  /**
   * Get booking counts grouped by product sub-category (product type/name)
   * for the dashboard category widget.
   * @param {Object} params
   * @param {number} params.days - Number of days to look back from today (7, 30, 90)
   * @param {string|null} params.category - Optional parent category name (e.g. 'Men', 'Women') to filter
   * @returns {Promise<Array<{sub_category: string, parent_category: string|null, booking_count: number}>>}
   */
  async getCategoryBookings({ days = 7, category = null } = {}) {
    const params = [days];
    let categoryFilter = '';

    if (category) {
      params.push(category);
      categoryFilter = `AND pc.name = $${params.length}`;
    }

    const result = await pool.query(
      `SELECT p.name AS sub_category,
              pc.name AS parent_category,
              COUNT(DISTINCT bp.booking_id) AS booking_count
       FROM booking_products bp
       JOIN bookings b ON b.id = bp.booking_id
       JOIN products p ON p.id = bp.product_id
       LEFT JOIN product_categories pc ON pc.id = p.category_id
       WHERE b.booking_date >= CURRENT_DATE - $1::INTEGER
         AND b.booking_date <= CURRENT_DATE
         AND b.status NOT IN ('cancelled', 'discarded')
         AND bp.status NOT IN ('cancelled', 'exchanged', 'discarded')
         ${categoryFilter}
       GROUP BY p.name, pc.name
       ORDER BY booking_count DESC`,
      params
    );

    return result.rows;
  }

  // ──────────────────────────────────────────────────────────────────────────
  // DASHBOARD: Rental Collection Trend (daily)
  // ──────────────────────────────────────────────────────────────────────────

  /**
   * Get daily effective rental collection for the dashboard chart.
   * "Effective rental collection" = actual payments received against rent charges,
   * aggregated by transaction_date for the past N days.
   *
   * Only counts the 'rent' portion from charge_breakdown JSONB on each
   * payment_transaction. Transport, security, penalties, fees are excluded.
   *
   * @param {Object} params
   * @param {number} params.days - Number of days to look back (7, 30, 90)
   * @returns {Promise<Array<{date: string, amount: number}>>}
   */
  async getDashboardRentalTrend({ days = 7 } = {}) {
    const query = `
      WITH daily_rent AS (
        SELECT
          pt.transaction_date::date AS txn_date,
          SUM(
            COALESCE((pt.charge_breakdown ->> 'rent')::numeric, 0)
          )::int AS rent_collected
        FROM payment_transactions pt
        WHERE pt.type = 'payment'
          AND pt.transaction_date >= CURRENT_DATE - $1::int
          AND pt.transaction_date < CURRENT_DATE + interval '1 day'
          AND pt.charge_breakdown IS NOT NULL
          AND pt.charge_breakdown ? 'rent'
        GROUP BY pt.transaction_date::date
      )
      SELECT
        d::date AS date,
        COALESCE(dr.rent_collected, 0) AS amount
      FROM generate_series(
        CURRENT_DATE - $1::int + 1,
        CURRENT_DATE,
        '1 day'::interval
      ) d
      LEFT JOIN daily_rent dr ON dr.txn_date = d::date
      ORDER BY d::date
    `;

    const result = await pool.query(query, [days]);
    return result.rows;
  }
}


module.exports = new ReportService();

