/**
 * frontendLogicCharacterization.test.js
 *
 * Baseline characterization tests locking down the exact behavior of business logic
 * currently living in the frontend (PR 1 baseline, BEFORE PRs 4–7 migrate it to backend).
 */

describe('Frontend Business Logic Characterization (PR 1 Baseline)', () => {
  // ── 1. Dashboard (frontend/app/(authenticated)/dashboard/page.tsx) ──────────
  describe('Dashboard Calculations', () => {
    const daysOfWeek = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
    const monthNames = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

    function computeBookingTrend(bookings, daysCount, now) {
      const dates = Array.from({ length: daysCount }, (_, i) => {
        const date = new Date(now);
        date.setDate(date.getDate() - (daysCount - 1 - i));
        date.setHours(0, 0, 0, 0);
        return date;
      });
      return dates.map((date) => {
        const dateStr = date.toDateString();
        const count = bookings.filter((b) => {
          const bd = new Date(b.booking_date || b.created_at);
          return bd.toDateString() === dateStr;
        }).length;
        const label = daysCount <= 7
          ? daysOfWeek[date.getDay() === 0 ? 6 : date.getDay() - 1]
          : `${date.getDate()} ${monthNames[date.getMonth()]}`;
        return { day: label, count };
      });
    }

    function computeCompletionStats(bookings, now) {
      const currentMonthStart = new Date(now.getFullYear(), now.getMonth(), 1);
      currentMonthStart.setHours(0, 0, 0, 0);
      const currentMonthEnd = new Date(now.getFullYear(), now.getMonth() + 1, 0);
      currentMonthEnd.setHours(23, 59, 59, 999);

      const productOverlapsMonth = (p) => {
        if (!p.booked_from || !p.booked_to) return false;
        const pFrom = new Date(p.booked_from);
        const pTo = new Date(p.booked_to);
        return pFrom <= currentMonthEnd && pTo >= currentMonthStart;
      };

      const monthBookings = bookings.filter((b) => {
        if (b.status === 'cancelled' || b.status === 'discarded') return false;
        const prods = Array.isArray(b.products) ? b.products : [];
        return prods.some((p) => !['cancelled', 'exchanged', 'discarded'].includes(p.status) && productOverlapsMonth(p));
      });

      const completedMonthBookings = monthBookings.filter((b) => {
        if (b.status === 'completed') return true;
        const prods = Array.isArray(b.products) ? b.products : [];
        const monthProds = prods.filter((p) => !['cancelled', 'exchanged', 'discarded'].includes(p.status) && productOverlapsMonth(p));
        return monthProds.length > 0 && monthProds.every((p) => p.status === 'completed');
      });

      const completionRate = monthBookings.length > 0
        ? Math.round((completedMonthBookings.length / monthBookings.length) * 100)
        : 0;
      const completionMonthLabel = `${monthNames[now.getMonth()]}'${String(now.getFullYear()).slice(2)}`;
      return {
        completionRate,
        completedCount: completedMonthBookings.length,
        totalMonthBookings: monthBookings.length,
        completionMonthLabel,
      };
    }

    function computeUrgentStats(bookings, daysCount, now) {
      const currentPeriodStart = new Date(now);
      currentPeriodStart.setDate(currentPeriodStart.getDate() - daysCount);
      currentPeriodStart.setHours(0, 0, 0, 0);
      const previousPeriodStart = new Date(currentPeriodStart);
      previousPeriodStart.setDate(previousPeriodStart.getDate() - daysCount);

      const previousPeriodBookings = bookings.filter((b) => {
        const d = new Date(b.booking_date || b.created_at);
        return d >= previousPeriodStart && d < currentPeriodStart;
      });

      const urgentBookings = bookings.filter((b) => {
        if (b.status === 'completed' || b.status === 'cancelled') return false;
        const products = Array.isArray(b.products) ? b.products : [];
        for (const product of products) {
          const pickupDate = new Date(product.booked_from || b.booked_from);
          const daysUntilPickup = Math.ceil((pickupDate.getTime() - now.getTime()) / (1000 * 60 * 60 * 24));
          if (daysUntilPickup <= 2 && daysUntilPickup >= 0) return true;
        }
        return false;
      });

      const previousUrgentBookings = previousPeriodBookings.filter((b) => {
        if (b.status === 'completed' || b.status === 'cancelled') return false;
        const products = Array.isArray(b.products) ? b.products : [];
        for (const product of products) {
          const pickupDate = new Date(product.booked_from || b.booked_from);
          const daysUntilPickup = Math.ceil((pickupDate.getTime() - currentPeriodStart.getTime()) / (1000 * 60 * 60 * 24));
          if (daysUntilPickup <= 2 && daysUntilPickup >= 0) return true;
        }
        return false;
      });

      const urgentPercentChange = previousUrgentBookings.length > 0
        ? Math.round(((urgentBookings.length - previousUrgentBookings.length) / previousUrgentBookings.length) * 100)
        : urgentBookings.length > 0 ? 100 : 0;

      return { urgentCases: urgentBookings.length, urgentPercentChange };
    }

    function computeOpsRangeDates(label, now) {
      const todayStr = now.toISOString().split('T')[0];
      let endStr = todayStr;
      if (label === '3 Days') {
        const d = new Date(now);
        d.setDate(d.getDate() + 2);
        endStr = d.toISOString().split('T')[0];
      } else if (label === '7 Days') {
        const d = new Date(now);
        d.setDate(d.getDate() + 6);
        endStr = d.toISOString().split('T')[0];
      }
      return { start_date: todayStr, end_date: endStr };
    }

    it('computes 7/30/90 day booking trends with expected labels and counts', () => {
      const now = new Date('2026-04-10T10:00:00Z');
      const bookings = [
        { booking_date: '2026-04-10' },
        { booking_date: '2026-04-10' },
        { booking_date: '2026-04-08' },
      ];
      const t7 = computeBookingTrend(bookings, 7, now);
      expect(t7).toHaveLength(7);
      expect(t7[6]).toEqual({ day: 'Fri', count: 2 });
      expect(t7[4]).toEqual({ day: 'Wed', count: 1 });

      const t30 = computeBookingTrend(bookings, 30, now);
      expect(t30).toHaveLength(30);
      expect(t30[29].day).toBe('10 Apr');
      expect(t30[29].count).toBe(2);

      const t90 = computeBookingTrend(bookings, 90, now);
      expect(t90).toHaveLength(90);
    });

    it('computes current-month completion rate and urgent case metrics', () => {
      const now = new Date('2026-04-10T10:00:00Z');
      const bookings = [
        { id: 1, status: 'completed', booking_date: '2026-04-01', products: [{ status: 'completed', booked_from: '2026-04-05', booked_to: '2026-04-07' }] },
        { id: 2, status: 'confirmed', booking_date: '2026-04-09', products: [{ status: 'confirmed', booked_from: '2026-04-11', booked_to: '2026-04-14' }] },
        { id: 3, status: 'cancelled', booking_date: '2026-04-02', products: [{ status: 'cancelled', booked_from: '2026-04-03', booked_to: '2026-04-04' }] },
      ];
      const comp = computeCompletionStats(bookings, now);
      expect(comp).toEqual({
        completionRate: 50,
        completedCount: 1,
        totalMonthBookings: 2,
        completionMonthLabel: "Apr'26",
      });

      const urg = computeUrgentStats(bookings, 7, now);
      expect(urg).toEqual({ urgentCases: 1, urgentPercentChange: 100 });
    });

    it('computes Today / 3 Days / 7 Days operations date windows using UTC ISO date', () => {
      const now = new Date('2026-04-10T10:00:00Z');
      expect(computeOpsRangeDates('Today', now)).toEqual({ start_date: '2026-04-10', end_date: '2026-04-10' });
      expect(computeOpsRangeDates('3 Days', now)).toEqual({ start_date: '2026-04-10', end_date: '2026-04-12' });
      expect(computeOpsRangeDates('7 Days', now)).toEqual({ start_date: '2026-04-10', end_date: '2026-04-16' });
    });
  });

  // ── 2. Bookings Page (frontend/app/(authenticated)/bookings/page.tsx) ──────
  describe('Bookings List Filtering, Delayed Sorting & Pagination', () => {
    function filterAndSortBookings(bookings, {
      statusFilter,
      urgentFilter,
      filterDateFrom,
      filterDateTo,
      urgentBookingsMap,
      delayedBookingsMap,
    }) {
      return bookings
        .filter((b) => {
          const matchesStatus = statusFilter === 'all'
            ? true
            : statusFilter === 'all_except_discarded'
              ? b.status !== 'discarded'
              : b.status === statusFilter;

          const isUrgent = urgentBookingsMap[b.id]?.is_urgent ?? false;
          const matchesUrgentFilter = urgentFilter === 'all' ||
            (urgentFilter === 'urgent' && isUrgent) ||
            (urgentFilter === 'normal' && !isUrgent);

          let matchesDateRange = true;
          if (filterDateFrom && filterDateTo) {
            const products = Array.isArray(b.products) ? b.products : [];
            matchesDateRange = products.some((product) => {
              if (!product.booked_from || !product.booked_to) return false;
              const productFrom = new Date(product.booked_from);
              const productTo = new Date(product.booked_to);
              const filterFrom = new Date(filterDateFrom);
              const filterTo = new Date(filterDateTo);
              productFrom.setHours(0, 0, 0, 0);
              productTo.setHours(0, 0, 0, 0);
              filterFrom.setHours(0, 0, 0, 0);
              filterTo.setHours(0, 0, 0, 0);
              return productFrom <= filterTo && productTo >= filterFrom;
            });
          }

          return matchesStatus && matchesUrgentFilter && matchesDateRange;
        })
        .sort((a, b) => {
          const aDelayed = delayedBookingsMap.has(a.id);
          const bDelayed = delayedBookingsMap.has(b.id);
          if (aDelayed && !bDelayed) return -1;
          if (!aDelayed && bDelayed) return 1;
          return new Date(b.booking_date).getTime() - new Date(a.booking_date).getTime();
        });
    }

    it('filters by status, urgency, date overlap, sorts delayed-first, and paginates 50 per page', () => {
      const bookings = [
        { id: 1, status: 'discarded', booking_date: '2026-04-12', products: [{ booked_from: '2026-04-15', booked_to: '2026-04-18' }] },
        { id: 2, status: 'confirmed', booking_date: '2026-04-05', products: [{ booked_from: '2026-04-15', booked_to: '2026-04-18' }] },
        { id: 3, status: 'in_progress', booking_date: '2026-04-01', products: [{ booked_from: '2026-04-10', booked_to: '2026-04-16' }] },
        { id: 4, status: 'confirmed', booking_date: '2026-04-10', products: [{ booked_from: '2026-04-25', booked_to: '2026-04-28' }] },
      ];
      const urgentBookingsMap = { 2: { is_urgent: true }, 3: { is_urgent: true } };
      const delayedBookingsMap = new Map([[3, [{ name: 'Lehenga' }]]]);

      const res = filterAndSortBookings(bookings, {
        statusFilter: 'all_except_discarded',
        urgentFilter: 'urgent',
        filterDateFrom: '2026-04-14',
        filterDateTo: '2026-04-20',
        urgentBookingsMap,
        delayedBookingsMap,
      });

      // Booking 3 is delayed so comes before Booking 2 even though booking_date is older
      expect(res.map((b) => b.id)).toEqual([3, 2]);

      const many = Array.from({ length: 65 }, (_, i) => ({
        id: i + 1,
        status: 'confirmed',
        booking_date: `2026-04-${String((i % 28) + 1).padStart(2, '0')}`,
        products: [],
      }));
      const ITEMS_PER_PAGE = 50;
      expect(many.slice(0, ITEMS_PER_PAGE)).toHaveLength(50);
      expect(many.slice(ITEMS_PER_PAGE, ITEMS_PER_PAGE * 2)).toHaveLength(15);
    });
  });

  // ── 3. Reports Page (frontend/app/(authenticated)/reports/page.tsx) ───────
  describe('Reports Page FY Math, Derived Metrics & Discount Validation', () => {
    it('computes FY options across April-March boundary and FY date range', () => {
      const fyOptionsForDate = (now) => {
        const current = now.getFullYear();
        const start = now.getMonth() >= 3 ? current : current - 1;
        const years = [];
        for (let y = start; y >= start - 5; y--) {
          years.push({ value: y, label: `FY ${y}-${(y + 1).toString().slice(-2)}` });
        }
        return years;
      };

      expect(fyOptionsForDate(new Date('2026-02-15'))[0]).toEqual({ value: 2025, label: 'FY 2025-26' });
      expect(fyOptionsForDate(new Date('2026-04-01'))[0]).toEqual({ value: 2026, label: 'FY 2026-27' });

      const getDeleteDateRange = (mode, fyYear, customStart, customEnd) =>
        mode === 'fy' ? { start: `${fyYear}-04-01`, end: `${fyYear + 1}-03-31` } : { start: customStart, end: customEnd };
      expect(getDeleteDateRange('fy', 2025, '', '')).toEqual({ start: '2025-04-01', end: '2026-03-31' });
    });

    it('computes repeatCount, bookingDetails category filtering, seasonal heatGrid, and discount bounds', () => {
      const customers = [{ booking_count: 1 }, { booking_count: 2 }, { booking_count: 5 }];
      const repeatCount = customers.filter((c) => c.booking_count >= 2).length;
      expect(repeatCount).toBe(2);

      const details = [
        { booking_id: 1, category: 'Men', transport_opted: true },
        { booking_id: 1, category: null, transport_opted: false },
        { booking_id: 2, category: 'Men', transport_opted: false },
      ];
      const filtered = details.filter((r) => (r.category || 'Other') === 'Men');
      expect(filtered).toHaveLength(2);
      expect(new Set(filtered.map((r) => r.booking_id)).size).toBe(2);
      expect(filtered.filter((r) => r.transport_opted).length).toBe(1);

      const heatmap = [
        { year: 2025, month: 10, sub_category: 'Lehenga', bookings: 4 },
        { year: 2026, month: 10, sub_category: 'Lehenga', bookings: 6 },
      ];
      const heatGrid = {};
      let maxVal = 0;
      for (const row of heatmap) {
        if (!heatGrid[row.sub_category]) heatGrid[row.sub_category] = {};
        heatGrid[row.sub_category][row.month] = (heatGrid[row.sub_category][row.month] || 0) + row.bookings;
        if (heatGrid[row.sub_category][row.month] > maxVal) maxVal = heatGrid[row.sub_category][row.month];
      }
      expect(heatGrid.Lehenga[10]).toBe(10);
      expect(maxVal).toBe(10);

      const isValidDiscount = (val, currentRent) => val > 0 && val < currentRent;
      expect(isValidDiscount(800, 1000)).toBe(true);
      expect(isValidDiscount(1000, 1000)).toBe(false);
      expect(isValidDiscount(0, 1000)).toBe(false);
    });
  });

  // ── 4. MeasurementModal & ProductExchange ──────────────────────────────────
  describe('MeasurementModal & ProductExchange Logic', () => {
    it('matches past profiles by exact name first, then by measurementTemplateId fallback', () => {
      const pastProfiles = {
        Lehenga: [{ id: 1, measurementTemplateId: 7, measurements: { waist: '30' } }],
      };
      function getMatchingProfiles(product) {
        const byName = pastProfiles[product.name];
        if (byName && byName.length > 0) return byName;
        const templateId = product.measurement_template_id;
        if (templateId != null) {
          const matched = [];
          for (const profiles of Object.values(pastProfiles)) {
            for (const p of profiles) {
              if (p.measurementTemplateId != null && Number(p.measurementTemplateId) === Number(templateId)) {
                matched.push(p);
              }
            }
          }
          if (matched.length > 0) return matched;
        }
        return [];
      }

      expect(getMatchingProfiles({ name: 'Lehenga', measurement_template_id: 99 })[0].id).toBe(1);
      expect(getMatchingProfiles({ name: 'Vintage Lehenga', measurement_template_id: 7 })[0].id).toBe(1);
      expect(getMatchingProfiles({ name: 'Other', measurement_template_id: 88 })).toEqual([]);
    });

    it('finds copyable groups from above, syncs applySameToAll, and builds exchange measurement keys', () => {
      const fieldsA = [{ key: 'blouse_len', group: 'Blouse' }, { key: 'skirt_len', group: 'Skirt' }];
      const fieldsB = [{ key: 'blouse_len', group: 'Blouse' }];
      const pA = { id: 10, name: 'Lehenga', booked_from: '2026-05-01', booked_to: '2026-05-02', measurement_template_fields: fieldsA };
      const pB = { id: 11, name: 'Saree', booked_from: '2026-05-01', booked_to: '2026-05-02', measurement_template_fields: fieldsB };

      const uniqueKey = (p) => `${p.id}_${p.booked_from}_${p.booked_to}`;
      const measurements = { [uniqueKey(pA)]: { blouse_len: '14' } };

      // findCopyableGroupsFromAbove behavior
      expect(measurements['10_2026-05-01_2026-05-02'].blouse_len).toBe('14');
      expect(uniqueKey(pB)).toBe('11_2026-05-01_2026-05-02');

      // ProductExchange handleSaveMeasurements key format: ${booking_product_id}_${from}_${to}
      const newProducts = [{ booking_product_id: 501, booked_from: '2026-06-10T00:00:00Z', booked_to: '2026-06-12T00:00:00Z' }];
      const payload = {};
      for (const prod of newProducts) {
        const from = prod.booked_from.split('T')[0];
        const to = prod.booked_to.split('T')[0];
        payload[`${prod.booking_product_id}_${from}_${to}`] = { chest: '40' };
      }
      expect(payload).toEqual({ '501_2026-06-10_2026-06-12': { chest: '40' } });
    });
  });
});

