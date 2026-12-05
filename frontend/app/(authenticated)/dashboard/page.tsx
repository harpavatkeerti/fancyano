'use client';

import { useEffect, useState } from 'react';
import { bookingsApi, productsApi, reportsApi, availabilityApi } from '@/lib/api';
import { Booking } from '@/types';
import Link from 'next/link';

interface BookingStats {
  day: string;
  count: number;
}

interface CategoryData {
  name: string;
  count: number;
  color: string;
}

interface UrgentBookingDetailRow {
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
}

interface UrgentBookingEntry {
  booking: Booking;
  reasons: string[];
  conflicts: any[];
}

export default function AdminDashboard() {
  const [stats, setStats] = useState({
    urgentCases: 0,
    urgentPercentChange: 0,
    completionRate: 0,
    completionMonthLabel: '',
    completedCount: 0,
    totalMonthBookings: 0,
    openUrgentCases: 0,
    totalProducts: 0,
    totalBookings: 0,
  });
  const [weeklyBookings, setWeeklyBookings] = useState<BookingStats[]>([]);
  const [rentalTrend, setRentalTrend] = useState<{ day: string; amount: number }[]>([]);
  const [categoryData, setCategoryData] = useState<CategoryData[]>([]);
  const [loading, setLoading] = useState(true);
  const [timeRange, setTimeRange] = useState('Past 7 days');
  const [genderFilter, setGenderFilter] = useState<'Men' | 'Women' | 'All'>('All');
  const [categoryTimeRange, setCategoryTimeRange] = useState<7 | 30 | 90>(7);
  const [categoryLoading, setCategoryLoading] = useState(false);
  const [hoveredPoint, setHoveredPoint] = useState<number | null>(null);
  const [hoveredRentalPoint, setHoveredRentalPoint] = useState<number | null>(null);

  // Urgent cases widget state
  const [urgentDuration, setUrgentDuration] = useState<3 | 5 | 7 | null>(null);
  const [urgentBookings, setUrgentBookings] = useState<UrgentBookingEntry[]>([]);
  const [urgentDetailsLoading, setUrgentDetailsLoading] = useState(false);
  const [urgentExpandedId, setUrgentExpandedId] = useState<number | null>(null);

  // Operations widget state
  const [operations, setOperations] = useState<{
    pickups: { count: number; items: any[] };
    returns: { count: number; items: any[] };
    overdue: { count: number; items: any[] };
  } | null>(null);
  const [opsExpanded, setOpsExpanded] = useState<'pickups' | 'returns' | 'overdue' | null>(null);
  const [opsRange, setOpsRange] = useState<'Today' | '3 Days' | '7 Days'>('Today');

  // Outstanding payments widget state
  const [outstandingData, setOutstandingData] = useState<{
    summary: { total: number; count: number; buckets: { recent: { amount: number; count: number }; medium: { amount: number; count: number }; old: { amount: number; count: number } } };
    items: any[];
  } | null>(null);

  const CATEGORY_PALETTE = [
    '#4A90E2', '#E94B4B', '#8BC88B', '#F5A623', '#9B59B6',
    '#E74C3C', '#3498DB', '#2ECC71', '#E67E22', '#1ABC9C',
    '#D35400', '#8E44AD', '#16A085', '#C0392B', '#2980B9',
    '#27AE60', '#F39C12', '#7D3C98', '#1F618D', '#95A5A6',
  ];

  useEffect(() => {
    fetchDashboardData();
  }, [timeRange]);

  useEffect(() => {
    fetchCategoryData();
  }, [categoryTimeRange, genderFilter]);

  async function fetchCategoryData() {
    setCategoryLoading(true);
    try {
      const params: any = { days: categoryTimeRange };
      if (genderFilter !== 'All') {
        params.category = genderFilter;
      }
      const res = await reportsApi.getCategoryBookings(params);
      const data: CategoryData[] = res.data.map((r: any, i: number) => ({
        name: r.sub_category,
        count: parseInt(r.booking_count),
        color: CATEGORY_PALETTE[i % CATEGORY_PALETTE.length],
      }));
      setCategoryData(data);
    } catch (error) {
      console.error('Error fetching category data:', error);
    } finally {
      setCategoryLoading(false);
    }
  }

  async function fetchDashboardData() {
    try {
      const daysCount = timeRange === 'Past 90 days' ? 90 : timeRange === 'Past 30 days' ? 30 : 7;

      const [productsRes, bookingsRes, opsRes, outstandingRes, rentalTrendRes] = await Promise.all([
        productsApi.getAll(),
        bookingsApi.getAll(),
        reportsApi.getUpcomingOperations(),
        reportsApi.getOutstandingPayments().catch(() => null),
        reportsApi.getDashboardRentalTrend({ days: daysCount }).catch(() => null),
      ]);

      setOperations(opsRes.data);
      if (outstandingRes?.data) setOutstandingData(outstandingRes.data);

      const products = productsRes.data;
      const bookings = bookingsRes.data;

      // Calculate booking trends based on selected time range (always per-day)
      const now = new Date();
      const daysOfWeek = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
      const monthNames = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

      // Build array of dates for the selected range
      const dates = Array.from({ length: daysCount }, (_, i) => {
        const date = new Date(now);
        date.setDate(date.getDate() - (daysCount - 1 - i));
        date.setHours(0, 0, 0, 0);
        return date;
      });

      const bookingTrendData: BookingStats[] = dates.map((date) => {
        const dateStr = date.toDateString();
        const count = bookings.filter((b: any) => {
          const bd = new Date(b.booking_date || b.created_at);
          return bd.toDateString() === dateStr;
        }).length;

        // Label format: day-of-week for 7 days, date for 30/90 days
        const label = daysCount <= 7
          ? daysOfWeek[date.getDay() === 0 ? 6 : date.getDay() - 1]
          : `${date.getDate()} ${monthNames[date.getMonth()]}`;

        return { day: label, count };
      });

      setWeeklyBookings(bookingTrendData);

      // Process rental collection trend data — align labels with booking data
      if (rentalTrendRes?.data) {
        const rentalData = rentalTrendRes.data.map((row: any, i: number) => {
          const date = dates[i] || new Date(row.date);
          const label = daysCount <= 7
            ? daysOfWeek[date.getDay() === 0 ? 6 : date.getDay() - 1]
            : `${date.getDate()} ${monthNames[date.getMonth()]}`;
          return { day: label, amount: parseInt(row.amount) || 0 };
        });
        setRentalTrend(rentalData);
      } else {
        setRentalTrend(dates.map((date) => {
          const label = daysCount <= 7
            ? daysOfWeek[date.getDay() === 0 ? 6 : date.getDay() - 1]
            : `${date.getDate()} ${monthNames[date.getMonth()]}`;
          return { day: label, amount: 0 };
        }));
      }

      // Define current and previous period boundaries
      const currentPeriodStart = new Date(now);
      currentPeriodStart.setDate(currentPeriodStart.getDate() - daysCount);
      currentPeriodStart.setHours(0, 0, 0, 0);

      const previousPeriodStart = new Date(currentPeriodStart);
      previousPeriodStart.setDate(previousPeriodStart.getDate() - daysCount);

      // Build comparison label from previous period start month/year
      const comparisonLabel = `${monthNames[previousPeriodStart.getMonth()]}'${String(previousPeriodStart.getFullYear()).slice(2)}`;

      // Helper: filter bookings by date range based on booking_date or created_at
      const filterByPeriod = (list: any[], start: Date, end: Date) =>
        list.filter((b: any) => {
          const d = new Date(b.booking_date || b.created_at);
          return d >= start && d < end;
        });

      const currentPeriodBookings = filterByPeriod(bookings, currentPeriodStart, now);
      const previousPeriodBookings = filterByPeriod(bookings, previousPeriodStart, currentPeriodStart);

      // Calculate urgent cases (bookings with tight schedules)
      const urgentBookings = bookings.filter((b: any) => {
        if (b.status === 'completed' || b.status === 'cancelled') return false;
        
        const products = Array.isArray(b.products) ? b.products : [];
        for (const product of products) {
          const pickupDate = new Date(product.booked_from || b.booked_from);
          const daysUntilPickup = Math.ceil((pickupDate.getTime() - now.getTime()) / (1000 * 60 * 60 * 24));
          if (daysUntilPickup <= 2 && daysUntilPickup >= 0) return true;
        }
        return false;
      });

      // Calculate urgent cases for previous period (bookings that were urgent at that time)
      const previousUrgentBookings = previousPeriodBookings.filter((b: any) => {
        if (b.status === 'completed' || b.status === 'cancelled') return false;
        const products = Array.isArray(b.products) ? b.products : [];
        for (const product of products) {
          const pickupDate = new Date(product.booked_from || b.booked_from);
          const daysUntilPickup = Math.ceil((pickupDate.getTime() - currentPeriodStart.getTime()) / (1000 * 60 * 60 * 24));
          if (daysUntilPickup <= 2 && daysUntilPickup >= 0) return true;
        }
        return false;
      });

      // Calculate urgent percent change
      const urgentPercentChange = previousUrgentBookings.length > 0
        ? Math.round(((urgentBookings.length - previousUrgentBookings.length) / previousUrgentBookings.length) * 100)
        : urgentBookings.length > 0 ? 100 : 0;



      // Calculate booking completion rate for current month only
      // Uses PRODUCT-LEVEL rental periods (booked_from/booked_to) to check overlap with current month
      // Excludes cancelled and discarded bookings and products
      const currentMonthStart = new Date(now.getFullYear(), now.getMonth(), 1);
      currentMonthStart.setHours(0, 0, 0, 0);
      const currentMonthEnd = new Date(now.getFullYear(), now.getMonth() + 1, 0);
      currentMonthEnd.setHours(23, 59, 59, 999);

      // Helper: check if a product's rental period overlaps with the current month
      const productOverlapsMonth = (p: any) => {
        if (!p.booked_from || !p.booked_to) return false;
        const pFrom = new Date(p.booked_from);
        const pTo = new Date(p.booked_to);
        return pFrom <= currentMonthEnd && pTo >= currentMonthStart;
      };

      // Filter: bookings with at least one active product overlapping this month
      const monthBookings = bookings.filter((b: any) => {
        if (b.status === 'cancelled' || b.status === 'discarded') return false;
        const prods = Array.isArray(b.products) ? b.products : [];
        return prods.some((p: any) =>
          !['cancelled', 'exchanged', 'discarded'].includes(p.status) && productOverlapsMonth(p)
        );
      });

      // A booking is "completed" for this month if all its month-overlapping active products are completed
      const completedMonthBookings = monthBookings.filter((b: any) => {
        if (b.status === 'completed') return true;
        const prods = Array.isArray(b.products) ? b.products : [];
        const monthProds = prods.filter((p: any) =>
          !['cancelled', 'exchanged', 'discarded'].includes(p.status) && productOverlapsMonth(p)
        );
        return monthProds.length > 0 && monthProds.every((p: any) => p.status === 'completed');
      });

      const completionRate = monthBookings.length > 0 
        ? Math.round((completedMonthBookings.length / monthBookings.length) * 100)
        : 0;

      const completionMonthLabel = `${monthNames[now.getMonth()]}'${String(now.getFullYear()).slice(2)}`;

      setStats({
        urgentCases: urgentBookings.length,
        urgentPercentChange,
        completionRate,
        completionMonthLabel,
        completedCount: completedMonthBookings.length,
        totalMonthBookings: monthBookings.length,
        openUrgentCases: urgentBookings.length,
        totalProducts: products.length,
        totalBookings: bookings.length,
      });
    } catch (error) {
      console.error('Error fetching dashboard data:', error);
    } finally {
      setLoading(false);
    }
  }

  function getMaxBookingCount() {
    return Math.max(...weeklyBookings.map(d => d.count), 1);
  }

  function calculateGaugeRotation(value: number, max: number = 100): number {
    // Gauge ranges from -90deg (0%) to 90deg (100%)
    return ((value / max) * 180) - 90;
  }

  function getGaugeColor(value: number): string {
    if (value < 30) return '#8BC88B'; // Green
    if (value < 60) return '#F5A623'; // Yellow
    return '#E94B4B'; // Red
  }

  if (loading) {
    return (
      <div className="flex items-center justify-center min-h-screen">
        <div className="text-xl text-gray-600">Loading dashboard...</div>
      </div>
    );
  }

  const maxCount = getMaxBookingCount();

  return (
    <div className="min-h-screen bg-gray-50 p-6">
      <div className="max-w-7xl mx-auto">
        {/* Header */}
        <div className="mb-8">
          <div className="flex items-center justify-between mb-2">
            <h1 className="text-3xl font-bold text-gray-900">Dashboard:</h1>
          </div>
          <p className="text-gray-600">Hello, Admin</p>
        </div>

        {/* Bookings & Rental Collection Chart */}
        <div className="bg-white rounded-lg shadow-sm p-6 mb-6">
          <div className="flex items-center justify-between mb-6">
            <h2 className="text-lg font-semibold text-gray-900">No. of Bookings & Rental Collection</h2>
            <div className="flex items-center gap-4">
              <div className="flex items-center gap-2">
                <div className="w-3 h-0.5 bg-red-500"></div>
                <span className="text-sm text-gray-600">No. of Orders</span>
              </div>
              <div className="flex items-center gap-2">
                <div className="w-3 h-0.5 bg-emerald-500"></div>
                <span className="text-sm text-gray-600">Rental Collection (₹)</span>
              </div>
              <select
                value={timeRange}
                onChange={(e) => setTimeRange(e.target.value)}
                className="px-3 py-1 border border-gray-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-red-500"
              >
                <option>Past 7 days</option>
                <option>Past 30 days</option>
                <option>Past 90 days</option>
              </select>
            </div>
          </div>

          {/* Dual-axis Line Chart */}
          {(() => {
            // Bookings Y-axis (left) — multiples of 10
            const yMax = Math.max(Math.ceil(maxCount / 10) * 10, 10);
            const tickCount = Math.min(Math.max(yMax / 10, 2), 10);
            const tickStep = yMax / tickCount;
            const ticks = Array.from({ length: tickCount + 1 }, (_, i) => Math.round(i * tickStep));

            // Rental Y-axis (right) — dynamic based on max rental amount
            const maxRental = Math.max(...rentalTrend.map(d => d.amount), 1);
            const rentalYMax = Math.max(Math.ceil(maxRental / 1000) * 1000, 1000);
            const rentalTickCount = Math.min(Math.max(Math.ceil(rentalYMax / 1000), 2), 10);
            const rentalTickStep = rentalYMax / rentalTickCount;
            const rentalTicks = Array.from({ length: rentalTickCount + 1 }, (_, i) => Math.round(i * rentalTickStep));

            // Dynamic X spacing
            const pointCount = weeklyBookings.length;
            const chartLeft = 50;
            const chartRight = 650;
            const chartWidth = chartRight - chartLeft;
            const xSpacing = pointCount > 1 ? (chartWidth / (pointCount - 1)) : 0;
            const labelInterval = pointCount <= 7 ? 1 : pointCount <= 30 ? 7 : 14;
            const dotRadius = pointCount <= 7 ? 4 : pointCount <= 30 ? 2.5 : 1.5;
            const hoverRadius = pointCount <= 7 ? 6 : 4;
            const hitRadius = pointCount <= 7 ? 16 : pointCount <= 30 ? 10 : 8;

            // Format rental amounts for labels
            const formatAmount = (v: number) => {
              if (v >= 100000) return `${(v / 100000).toFixed(v % 100000 === 0 ? 0 : 1)}L`;
              if (v >= 1000) return `${(v / 1000).toFixed(v % 1000 === 0 ? 0 : 1)}K`;
              return v.toString();
            };

            return (
              <div className="relative h-64">
                <svg className="w-full h-full" viewBox="0 0 720 200">
                  {/* Left Y-axis labels (Bookings) */}
                  {ticks.map((value, index) => (
                    <text
                      key={`left-${value}`}
                      x="30"
                      y={180 - (index * (160 / tickCount))}
                      className="text-xs fill-gray-500"
                      textAnchor="end"
                    >
                      {value}
                    </text>
                  ))}

                  {/* Right Y-axis labels (Rental ₹) */}
                  {rentalTicks.map((value, index) => (
                    <text
                      key={`right-${value}`}
                      x="690"
                      y={180 - (index * (160 / rentalTickCount))}
                      className="text-xs fill-emerald-500"
                      textAnchor="start"
                    >
                      ₹{formatAmount(value)}
                    </text>
                  ))}

                  {/* Grid lines */}
                  {ticks.map((value, index) => (
                    <line
                      key={index}
                      x1={chartLeft}
                      y1={180 - (index * (160 / tickCount))}
                      x2={chartRight}
                      y2={180 - (index * (160 / tickCount))}
                      stroke="#E5E7EB"
                      strokeWidth="1"
                    />
                  ))}

                  {/* Bookings line (red) */}
                  <polyline
                    points={weeklyBookings.map((d, i) => {
                      const x = chartLeft + (i * xSpacing);
                      const y = 180 - ((d.count / yMax) * 160);
                      return `${x},${y}`;
                    }).join(' ')}
                    fill="none"
                    stroke="#E94B4B"
                    strokeWidth={pointCount <= 7 ? 3 : 2}
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />

                  {/* Rental collection line (green) with gradient fill */}
                  <defs>
                    <linearGradient id="rentalGradient" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0%" stopColor="#10B981" stopOpacity="0.15" />
                      <stop offset="100%" stopColor="#10B981" stopOpacity="0" />
                    </linearGradient>
                  </defs>
                  {rentalTrend.length > 0 && (
                    <>
                      {/* Fill area under rental line */}
                      <polygon
                        points={[
                          `${chartLeft},180`,
                          ...rentalTrend.map((d, i) => {
                            const x = chartLeft + (i * xSpacing);
                            const y = 180 - ((d.amount / rentalYMax) * 160);
                            return `${x},${y}`;
                          }),
                          `${chartLeft + ((rentalTrend.length - 1) * xSpacing)},180`,
                        ].join(' ')}
                        fill="url(#rentalGradient)"
                      />
                      {/* Rental line */}
                      <polyline
                        points={rentalTrend.map((d, i) => {
                          const x = chartLeft + (i * xSpacing);
                          const y = 180 - ((d.amount / rentalYMax) * 160);
                          return `${x},${y}`;
                        }).join(' ')}
                        fill="none"
                        stroke="#10B981"
                        strokeWidth={pointCount <= 7 ? 2.5 : 1.5}
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        strokeDasharray={pointCount <= 7 ? 'none' : '4 2'}
                      />
                    </>
                  )}

                  {/* Booking data points with tooltips */}
                  {weeklyBookings.map((d, i) => {
                    const x = chartLeft + (i * xSpacing);
                    const y = 180 - ((d.count / yMax) * 160);
                    const isHovered = hoveredPoint === i;
                    return (
                      <g key={`booking-${i}`}>
                        <circle
                          cx={x}
                          cy={y}
                          r={isHovered ? hoverRadius : dotRadius}
                          fill={isHovered ? '#C0392B' : '#E94B4B'}
                          stroke={isHovered ? '#fff' : 'none'}
                          strokeWidth={isHovered ? 2 : 0}
                          style={{ transition: 'r 0.15s, fill 0.15s' }}
                        />
                        <circle
                          cx={x}
                          cy={y}
                          r={hitRadius}
                          fill="transparent"
                          style={{ cursor: 'pointer' }}
                          onMouseEnter={() => { setHoveredPoint(i); setHoveredRentalPoint(null); }}
                          onMouseLeave={() => setHoveredPoint(null)}
                        />
                        {isHovered && (() => {
                          const showBelow = y < 50;
                          const tooltipX = Math.max(60, Math.min(x, 640));
                          const tooltipW = 90;
                          const tooltipH = 32;
                          const rectX = tooltipX - tooltipW / 2;
                          const rectY = showBelow ? y + 12 : y - 44;
                          const arrowY = showBelow
                            ? `${tooltipX - 5},${y + 12} ${tooltipX + 5},${y + 12} ${tooltipX},${y + 6}`
                            : `${tooltipX - 5},${y - 12} ${tooltipX + 5},${y - 12} ${tooltipX},${y - 6}`;
                          const labelY = showBelow ? rectY + 13 : rectY + 12;
                          const countY = showBelow ? rectY + 24 : rectY + 23;

                          return (
                            <g>
                              <rect x={rectX} y={rectY} width={tooltipW} height={tooltipH} rx="6" fill="#1F2937" opacity="0.95" />
                              <polygon points={arrowY} fill="#1F2937" opacity="0.95" />
                              <text x={tooltipX} y={labelY} textAnchor="middle" fill="#9CA3AF" fontSize="9">{d.day}</text>
                              <text x={tooltipX} y={countY} textAnchor="middle" fill="#FFFFFF" fontSize="11" fontWeight="bold">
                                {d.count} bookings
                              </text>
                            </g>
                          );
                        })()}
                      </g>
                    );
                  })}

                  {/* Rental data points with tooltips */}
                  {rentalTrend.map((d, i) => {
                    const x = chartLeft + (i * xSpacing);
                    const y = 180 - ((d.amount / rentalYMax) * 160);
                    const isHovered = hoveredRentalPoint === i;
                    return (
                      <g key={`rental-${i}`}>
                        <circle
                          cx={x}
                          cy={y}
                          r={isHovered ? hoverRadius : dotRadius}
                          fill={isHovered ? '#059669' : '#10B981'}
                          stroke={isHovered ? '#fff' : 'none'}
                          strokeWidth={isHovered ? 2 : 0}
                          style={{ transition: 'r 0.15s, fill 0.15s' }}
                        />
                        <circle
                          cx={x}
                          cy={y}
                          r={hitRadius}
                          fill="transparent"
                          style={{ cursor: 'pointer' }}
                          onMouseEnter={() => { setHoveredRentalPoint(i); setHoveredPoint(null); }}
                          onMouseLeave={() => setHoveredRentalPoint(null)}
                        />
                        {isHovered && (() => {
                          const showBelow = y < 50;
                          const tooltipX = Math.max(60, Math.min(x, 640));
                          const tooltipW = 110;
                          const tooltipH = 32;
                          const rectX = tooltipX - tooltipW / 2;
                          const rectY = showBelow ? y + 12 : y - 44;
                          const arrowY = showBelow
                            ? `${tooltipX - 5},${y + 12} ${tooltipX + 5},${y + 12} ${tooltipX},${y + 6}`
                            : `${tooltipX - 5},${y - 12} ${tooltipX + 5},${y - 12} ${tooltipX},${y - 6}`;
                          const labelY = showBelow ? rectY + 13 : rectY + 12;
                          const countY = showBelow ? rectY + 24 : rectY + 23;

                          return (
                            <g>
                              <rect x={rectX} y={rectY} width={tooltipW} height={tooltipH} rx="6" fill="#065F46" opacity="0.95" />
                              <polygon points={arrowY} fill="#065F46" opacity="0.95" />
                              <text x={tooltipX} y={labelY} textAnchor="middle" fill="#A7F3D0" fontSize="9">{d.day}</text>
                              <text x={tooltipX} y={countY} textAnchor="middle" fill="#FFFFFF" fontSize="11" fontWeight="bold">
                                ₹{d.amount.toLocaleString('en-IN')}
                              </text>
                            </g>
                          );
                        })()}
                      </g>
                    );
                  })}

                  {/* X-axis labels */}
                  {weeklyBookings.map((d, i) => {
                    if (i !== 0 && i !== pointCount - 1 && i % labelInterval !== 0) return null;
                    return (
                      <text
                        key={i}
                        x={chartLeft + (i * xSpacing)}
                        y="195"
                        className="text-xs fill-gray-600"
                        textAnchor="middle"
                      >
                        {d.day}
                      </text>
                    );
                  })}
                </svg>
              </div>
            );
          })()}
        </div>

        {/* Stats Cards Row */}
        <div className="grid grid-cols-2 gap-6 mb-6">
          {/* Urgent Cases — Tight Schedule Bookings */}
          <div className="bg-white rounded-lg shadow-sm p-6">
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-lg font-semibold text-gray-900">🚨 Urgent Cases</h3>
              <span className="text-xs text-gray-400">Tight schedule (≤ 2 day gap)</span>
            </div>

            {/* Duration Buttons */}
            <div className="flex gap-3 mb-4">
              {([3, 5, 7] as const).map(days => {
                const isActive = urgentDuration === days;
                return (
                  <button
                    key={days}
                    onClick={async () => {
                      setUrgentDuration(days);
                      setUrgentDetailsLoading(true);
                      setUrgentExpandedId(null);
                      try {
                        // 1. Fetch all bookings
                        const bookingsRes = await bookingsApi.getAll();
                        const allBookings: Booking[] = bookingsRes.data;

                        // 2. Filter to active bookings with pickup within the selected window
                        const now = new Date();
                        now.setHours(0, 0, 0, 0);
                        const endDate = new Date(now);
                        endDate.setDate(endDate.getDate() + days);

                        const activeBookings = allBookings.filter((b: Booking) => {
                          if (['cancelled', 'completed', 'discarded'].includes(b.status)) return false;
                          // Check if any product has pickup within the window
                          const products = Array.isArray(b.products) ? b.products : [];
                          return products.some((p: any) => {
                            if (['cancelled', 'completed', 'exchanged', 'discarded'].includes(p.status)) return false;
                            const pickupDate = new Date(p.booked_from);
                            pickupDate.setHours(0, 0, 0, 0);
                            return pickupDate >= now && pickupDate < endDate;
                          });
                        });

                        if (activeBookings.length === 0) {
                          setUrgentBookings([]);
                          return;
                        }

                        // 3. Check which are truly urgent (tight schedule)
                        //    Pass the date window so the backend only checks products within it
                        const bookingIds = activeBookings.map(b => b.id);
                        const startStr = now.toISOString().split('T')[0];
                        const endStr = endDate.toISOString().split('T')[0];
                        const urgentRes = await availabilityApi.getUrgentBulk(bookingIds, {
                          start_date: startStr,
                          end_date: endStr,
                        });
                        const urgentMap = urgentRes.data;

                        // 4. Filter to only urgent ones
                        const urgentEntries: UrgentBookingEntry[] = [];
                        for (const booking of activeBookings) {
                          const info = urgentMap[booking.id];
                          if (info?.is_urgent) {
                            urgentEntries.push({
                              booking,
                              reasons: info.reasons || [],
                              conflicts: info.conflicts || [],
                            });
                          }
                        }

                        setUrgentBookings(urgentEntries);
                      } catch (e) {
                        console.error('Error fetching urgent cases:', e);
                        setUrgentBookings([]);
                      } finally {
                        setUrgentDetailsLoading(false);
                      }
                    }}
                    className={`flex-1 py-3 rounded-xl text-sm font-bold transition-all ${
                      isActive
                        ? 'bg-red-600 text-white shadow-lg shadow-red-200 scale-105'
                        : 'bg-gray-100 text-gray-700 hover:bg-red-50 hover:text-red-700'
                    }`}
                  >
                    {days} Days
                  </button>
                );
              })}
            </div>

            {/* Content Area */}
            {urgentDuration === null ? (
              <div className="text-center py-10 text-gray-400">
                <p className="text-4xl mb-2">📋</p>
                <p className="text-sm">Click a duration to view urgent bookings with tight schedules</p>
              </div>
            ) : urgentDetailsLoading ? (
              <div className="text-center py-10 text-gray-500">
                <div className="inline-block w-6 h-6 border-2 border-red-400 border-t-transparent rounded-full animate-spin mb-2"></div>
                <p className="text-sm">Checking tight schedules…</p>
              </div>
            ) : urgentBookings.length === 0 ? (
              <div className="text-center py-10 text-gray-400">
                <p className="text-4xl mb-2">✅</p>
                <p className="text-sm">No urgent cases in the next {urgentDuration} days</p>
              </div>
            ) : (
              <div>
                {/* Summary */}
                <div className="flex items-center gap-4 mb-3 px-1">
                  <span className="text-xs font-semibold text-red-600">
                    {urgentBookings.length} urgent booking{urgentBookings.length > 1 ? 's' : ''}
                  </span>
                  <span className="text-xs text-gray-400 ml-auto">
                    Next {urgentDuration} days from today
                  </span>
                </div>

                {/* Table */}
                <div className="overflow-x-auto border border-gray-100 rounded-lg max-h-[420px] overflow-y-auto">
                  <table className="w-full text-sm">
                    <thead className="bg-gray-50 sticky top-0">
                      <tr>
                        <th className="px-3 py-2 text-left text-xs font-semibold text-gray-600">Bkg#</th>
                        <th className="px-3 py-2 text-left text-xs font-semibold text-gray-600">Customer</th>
                        <th className="px-3 py-2 text-left text-xs font-semibold text-gray-600">Booked For</th>
                        <th className="px-3 py-2 text-left text-xs font-semibold text-gray-600">Items</th>
                        <th className="px-3 py-2 text-left text-xs font-semibold text-gray-600">Status</th>
                        <th className="px-3 py-2 text-left text-xs font-semibold text-gray-600">Urgent Reason</th>
                        <th className="px-3 py-2 text-center text-xs font-semibold text-gray-600"></th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-gray-100">
                      {urgentBookings.map(({ booking, reasons, conflicts }) => {
                        const isExpanded = urgentExpandedId === booking.id;
                        const products = Array.isArray(booking.products) ? booking.products.filter((p: any) => !['cancelled', 'exchanged', 'discarded'].includes(p.status)) : [];
                        const statusColors: Record<string, string> = {
                          pending: 'bg-yellow-100 text-yellow-800',
                          confirmed: 'bg-green-100 text-green-800',
                          in_progress: 'bg-blue-100 text-blue-800',
                        };
                        return (
                          <>
                            <tr key={booking.id} className="hover:bg-red-50/30 transition-colors">
                              <td className="px-3 py-2.5">
                                <Link href={`/bookings/${booking.id}`} className="text-red-600 hover:underline font-bold text-xs">
                                  #{booking.id}
                                </Link>
                              </td>
                              <td className="px-3 py-2.5">
                                <div className="text-xs font-medium">{booking.user.name}</div>
                                <div className="text-[10px] text-gray-400">{booking.user.phone}</div>
                              </td>
                              <td className="px-3 py-2.5 whitespace-nowrap text-xs">
                                {new Date(booking.booked_from).toLocaleDateString('en-IN', { day: '2-digit', month: 'short' })} – {new Date(booking.booked_to).toLocaleDateString('en-IN', { day: '2-digit', month: 'short' })}
                              </td>
                              <td className="px-3 py-2.5 text-xs text-gray-600">
                                {products.length} item{products.length !== 1 ? 's' : ''}
                              </td>
                              <td className="px-3 py-2.5">
                                <span className={`px-2 py-0.5 text-[10px] font-semibold rounded-full ${statusColors[booking.status] || 'bg-gray-100 text-gray-700'}`}>
                                  {booking.status}
                                </span>
                              </td>
                              <td className="px-3 py-2.5">
                                <div className="text-[10px] text-red-700 max-w-[200px]">
                                  {reasons.slice(0, 2).map((r, i) => (
                                    <div key={i} className="truncate">⚠️ {r}</div>
                                  ))}
                                  {reasons.length > 2 && <div className="text-gray-400">+{reasons.length - 2} more</div>}
                                </div>
                              </td>
                              <td className="px-3 py-2.5 text-center">
                                <button
                                  onClick={() => setUrgentExpandedId(isExpanded ? null : booking.id)}
                                  className="text-gray-400 hover:text-gray-700 text-[10px] transition-colors"
                                >
                                  {isExpanded ? '▲ Less' : '▼ More'}
                                </button>
                              </td>
                            </tr>
                            {isExpanded && (
                              <tr key={`${booking.id}-detail`} className="bg-red-50/40">
                                <td colSpan={7} className="px-5 py-3">
                                  <div className="space-y-3">
                                    {/* Products in this booking */}
                                    <div>
                                      <p className="font-semibold text-xs text-gray-700 mb-1.5">📦 Products</p>
                                      <div className="grid gap-1.5">
                                        {products.map((p: any) => (
                                          <div key={p.id} className="flex items-center gap-3 bg-white rounded-lg px-3 py-2 border border-gray-200 text-xs">
                                            <span className="font-medium">{p.name || 'Product'}</span>
                                            {p.code && <span className="text-gray-400">({p.code})</span>}
                                            {p.size && <span className="bg-gray-100 text-gray-600 px-1.5 py-0.5 rounded text-[10px]">{p.size}</span>}
                                            <span className="text-gray-400 ml-auto">
                                              {new Date(p.booked_from).toLocaleDateString('en-IN', { day: '2-digit', month: 'short' })} – {new Date(p.booked_to).toLocaleDateString('en-IN', { day: '2-digit', month: 'short' })}
                                            </span>
                                          </div>
                                        ))}
                                      </div>
                                    </div>
                                    {/* Conflict details */}
                                    {conflicts.length > 0 && (
                                      <div>
                                        <p className="font-semibold text-xs text-red-700 mb-1.5">⚠️ Schedule Conflicts</p>
                                        <div className="grid gap-1.5">
                                          {conflicts.map((c: any, i: number) => (
                                            <div key={i} className="bg-white rounded-lg px-3 py-2 border border-red-200 text-xs">
                                              <span className="font-medium text-red-800">{c.product_code}</span>
                                              {c.size && <span className="text-gray-400 ml-1">({c.size})</span>}
                                              <span className="text-gray-500 mx-1">—</span>
                                              <span className="text-red-700">
                                                {c.gap_days} day gap {c.direction === 'before' ? 'before pickup' : 'after return'}
                                              </span>
                                              <span className="text-gray-400 ml-2">
                                                (Neighbour booking <Link href={`/bookings/${c.neighbour_booking_id}`} className="text-blue-600 hover:underline">#{c.neighbour_booking_id}</Link>:
                                                {' '}{new Date(c.neighbour_from).toLocaleDateString('en-IN', { day: '2-digit', month: 'short' })} – {new Date(c.neighbour_to).toLocaleDateString('en-IN', { day: '2-digit', month: 'short' })})
                                              </span>
                                            </div>
                                          ))}
                                        </div>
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

          {/* Booking Completion Rate Gauge */}
          <div className="bg-white rounded-lg shadow-sm p-6">
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-lg font-semibold text-gray-900">Booking Completion Rate</h3>
              <span className="text-sm text-gray-500">{stats.completionMonthLabel}</span>
            </div>

            {/* Gauge Chart */}
            <div className="flex flex-col items-center justify-center py-8">
              <div className="relative w-48 h-24">
                <svg className="w-full h-full" viewBox="0 0 200 100">
                  {/* Background arc */}
                  <path
                    d="M 20 80 A 80 80 0 0 1 180 80"
                    fill="none"
                    stroke="#E5E7EB"
                    strokeWidth="20"
                    strokeLinecap="round"
                  />
                  
                  {/* Green section */}
                  <path
                    d="M 20 80 A 80 80 0 0 1 73 35"
                    fill="none"
                    stroke="#8BC88B"
                    strokeWidth="20"
                    strokeLinecap="round"
                  />
                  
                  {/* Yellow section */}
                  <path
                    d="M 73 35 A 80 80 0 0 1 127 35"
                    fill="none"
                    stroke="#F5A623"
                    strokeWidth="20"
                    strokeLinecap="round"
                  />
                  
                  {/* Red section */}
                  <path
                    d="M 127 35 A 80 80 0 0 1 180 80"
                    fill="none"
                    stroke="#E94B4B"
                    strokeWidth="20"
                    strokeLinecap="round"
                  />
                  
                  {/* Needle */}
                  <g transform={`rotate(${calculateGaugeRotation(stats.completionRate)} 100 80)`}>
                    <line
                      x1="100"
                      y1="80"
                      x2="100"
                      y2="20"
                      stroke="#1F2937"
                      strokeWidth="3"
                      strokeLinecap="round"
                    />
                    <circle cx="100" cy="80" r="8" fill="#1F2937" />
                  </g>
                </svg>
              </div>
              <div className="text-center mt-4">
                <p className="text-3xl font-bold text-gray-900">{stats.completionRate}%</p>
                <p className="text-sm text-gray-500 mt-1">{stats.completedCount} of {stats.totalMonthBookings} bookings completed</p>
              </div>
            </div>
          </div>
        </div>

        {/* Today's Operations Widget */}
        {operations && (
          <div className="bg-white rounded-lg shadow-sm p-6 mb-6">
            <div className="flex items-center justify-between mb-4">
              <div className="flex items-center gap-3">
                <h3 className="text-lg font-semibold text-gray-900">📅 Operations</h3>
                <div className="flex gap-1 bg-gray-100 rounded-lg p-0.5">
                  {(['Today', '3 Days', '7 Days'] as const).map(label => (
                    <button
                      key={label}
                      onClick={async () => {
                        setOpsRange(label);
                        const now = new Date();
                        const todayStr = now.toISOString().split('T')[0];
                        let endStr = todayStr;
                        if (label === '3 Days') { const d = new Date(now); d.setDate(d.getDate() + 2); endStr = d.toISOString().split('T')[0]; }
                        else if (label === '7 Days') { const d = new Date(now); d.setDate(d.getDate() + 6); endStr = d.toISOString().split('T')[0]; }
                        try {
                          const res = await reportsApi.getUpcomingOperations({ start_date: todayStr, end_date: endStr });
                          setOperations(res.data);
                        } catch (e) { console.error(e); }
                      }}
                      className={`px-2.5 py-1 rounded-md text-xs font-medium transition-colors ${
                        opsRange === label ? 'bg-white text-gray-900 shadow-sm' : 'text-gray-500 hover:text-gray-700'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>
              <Link
                href="/reports?module=upcoming-ops"
                className="text-sm text-blue-600 hover:text-blue-800 font-medium"
              >
                View All →
              </Link>
            </div>
            <div className="grid grid-cols-3 gap-4 mb-4">
              {/* Pickups Card */}
              <button
                onClick={() => setOpsExpanded(opsExpanded === 'pickups' ? null : 'pickups')}
                className={`p-4 rounded-xl border-2 text-left transition-all ${
                  opsExpanded === 'pickups' ? 'border-green-500 bg-green-50' : 'border-gray-100 hover:border-green-300 hover:bg-green-50/50'
                }`}
              >
                <div className="flex items-center gap-2 mb-1">
                  <span className="text-lg">🟢</span>
                  <span className="text-sm font-medium text-gray-600">Pickups</span>
                </div>
                <p className="text-2xl font-bold text-gray-900">{operations.pickups.count}</p>
              </button>
              {/* Returns Card */}
              <button
                onClick={() => setOpsExpanded(opsExpanded === 'returns' ? null : 'returns')}
                className={`p-4 rounded-xl border-2 text-left transition-all ${
                  opsExpanded === 'returns' ? 'border-blue-500 bg-blue-50' : 'border-gray-100 hover:border-blue-300 hover:bg-blue-50/50'
                }`}
              >
                <div className="flex items-center gap-2 mb-1">
                  <span className="text-lg">🔵</span>
                  <span className="text-sm font-medium text-gray-600">Returns</span>
                </div>
                <p className="text-2xl font-bold text-gray-900">{operations.returns.count}</p>
              </button>
              {/* Overdue Card */}
              <button
                onClick={() => setOpsExpanded(opsExpanded === 'overdue' ? null : 'overdue')}
                className={`p-4 rounded-xl border-2 text-left transition-all ${
                  opsExpanded === 'overdue' ? 'border-red-500 bg-red-50' : 'border-gray-100 hover:border-red-300 hover:bg-red-50/50'
                }`}
              >
                <div className="flex items-center gap-2 mb-1">
                  <span className="text-lg">⚠️</span>
                  <span className="text-sm font-medium text-gray-600">Overdue Returns</span>
                </div>
                <p className="text-2xl font-bold text-gray-900">{operations.overdue.count}</p>
              </button>
            </div>

            {/* Expanded Detail Table */}
            {opsExpanded && (() => {
              const data = operations[opsExpanded];
              const label = opsExpanded === 'pickups' ? 'Pickup' : opsExpanded === 'returns' ? 'Return' : 'Overdue';
              if (data.items.length === 0) return (
                <p className="text-sm text-gray-500 text-center py-4">No {label.toLowerCase()} items for today.</p>
              );
              return (
                <div className="overflow-x-auto border border-gray-100 rounded-lg">
                  <table className="w-full text-sm">
                    <thead className="bg-gray-50">
                      <tr>
                        <th className="px-4 py-2 text-left text-xs font-medium text-gray-500">Booking</th>
                        <th className="px-4 py-2 text-left text-xs font-medium text-gray-500">Customer</th>
                        <th className="px-4 py-2 text-left text-xs font-medium text-gray-500">Phone</th>
                        <th className="px-4 py-2 text-left text-xs font-medium text-gray-500">Product</th>
                        <th className="px-4 py-2 text-left text-xs font-medium text-gray-500">{opsExpanded === 'pickups' ? 'Pickup' : 'Return'} Date</th>
                        {opsExpanded === 'overdue' && <th className="px-4 py-2 text-right text-xs font-medium text-gray-500">Days Late</th>}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-gray-100">
                      {data.items.map((item: any) => (
                        <tr key={item.booking_product_id} className="hover:bg-gray-50">
                          <td className="px-4 py-2 font-mono text-gray-900">
                            <Link href={`/bookings/${item.booking_id}`} className="text-blue-600 hover:underline">#{item.booking_id}</Link>
                          </td>
                          <td className="px-4 py-2 text-gray-900">{item.customer_name}</td>
                          <td className="px-4 py-2">
                            <a href={`tel:${item.customer_phone}`} className="text-blue-600 hover:underline">{item.customer_phone}</a>
                          </td>
                          <td className="px-4 py-2 text-gray-600">{item.product_name}{item.size ? ` (${item.size})` : ''}</td>
                          <td className="px-4 py-2 text-gray-600">
                            {new Date(opsExpanded === 'pickups' ? item.pickup_date : item.drop_date).toLocaleDateString('en-IN', { day: '2-digit', month: 'short' })}
                          </td>
                          {opsExpanded === 'overdue' && (
                            <td className="px-4 py-2 text-right">
                              <span className="px-2 py-0.5 rounded-full text-xs font-medium bg-red-100 text-red-800">{item.days_overdue}d</span>
                            </td>
                          )}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              );
            })()}
          </div>
        )}

        {/* Outstanding Payments Widget */}
        {outstandingData && (
          <div className="bg-white rounded-lg shadow-sm p-6 mb-6">
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-lg font-semibold text-gray-900">💳 Outstanding Payments</h3>
              <Link
                href="/reports?module=outstanding"
                className="text-sm text-blue-600 hover:text-blue-800 font-medium"
              >
                View All →
              </Link>
            </div>
            <div className="grid grid-cols-4 gap-4">
              <Link href="/reports?module=outstanding" className="p-4 rounded-xl bg-gray-50 border border-gray-100 hover:shadow-md transition-shadow">
                <p className="text-xs text-gray-500 font-medium mb-1">Total Due</p>
                <p className="text-xl font-bold text-gray-900">₹{outstandingData.summary.total.toLocaleString('en-IN')}</p>
                <p className="text-xs text-gray-400 mt-1">{outstandingData.summary.count} bookings</p>
              </Link>
              <Link href="/reports?module=outstanding&bucket=recent" className="p-4 rounded-xl bg-green-50 border border-green-100 hover:shadow-md transition-shadow">
                <p className="text-xs text-green-600 font-medium mb-1">🟢 0–7 days</p>
                <p className="text-lg font-bold text-green-800">₹{outstandingData.summary.buckets.recent.amount.toLocaleString('en-IN')}</p>
                <p className="text-xs text-green-500 mt-1">{outstandingData.summary.buckets.recent.count} bookings</p>
              </Link>
              <Link href="/reports?module=outstanding&bucket=medium" className="p-4 rounded-xl bg-yellow-50 border border-yellow-100 hover:shadow-md transition-shadow">
                <p className="text-xs text-yellow-600 font-medium mb-1">🟡 7–30 days</p>
                <p className="text-lg font-bold text-yellow-800">₹{outstandingData.summary.buckets.medium.amount.toLocaleString('en-IN')}</p>
                <p className="text-xs text-yellow-500 mt-1">{outstandingData.summary.buckets.medium.count} bookings</p>
              </Link>
              <Link href="/reports?module=outstanding&bucket=old" className="p-4 rounded-xl bg-red-50 border border-red-100 hover:shadow-md transition-shadow">
                <p className="text-xs text-red-600 font-medium mb-1">🔴 30+ days</p>
                <p className="text-lg font-bold text-red-800">₹{outstandingData.summary.buckets.old.amount.toLocaleString('en-IN')}</p>
                <p className="text-xs text-red-500 mt-1">{outstandingData.summary.buckets.old.count} bookings</p>
              </Link>
            </div>
          </div>
        )}

        {/* Category Breakdown */}
        <div className="bg-white rounded-lg shadow-sm p-6">
          <div className="flex items-center justify-between mb-6">
            <h3 className="text-lg font-semibold text-gray-900">Category</h3>
            <div className="flex gap-2">
              {(['All', 'Men', 'Women'] as const).map(label => (
                <button
                  key={label}
                  onClick={() => setGenderFilter(label)}
                  className={`px-4 py-1.5 rounded-full text-sm font-medium transition-colors ${
                    genderFilter === label
                      ? 'bg-red-500 text-white'
                      : 'bg-gray-200 text-gray-700 hover:bg-gray-300'
                  }`}
                >
                  {label}
                </button>
              ))}
              <select
                value={categoryTimeRange}
                onChange={(e) => setCategoryTimeRange(parseInt(e.target.value) as 7 | 30 | 90)}
                className="px-3 py-1 border border-gray-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-red-500"
              >
                <option value={7}>Past 7 days</option>
                <option value={30}>Past 30 days</option>
                <option value={90}>Past 90 days</option>
              </select>
            </div>
          </div>

          {categoryLoading ? (
            <div className="flex items-center justify-center py-16">
              <div className="inline-block w-6 h-6 border-2 border-red-400 border-t-transparent rounded-full animate-spin"></div>
            </div>
          ) : categoryData.length === 0 ? (
            <div className="flex items-center justify-center py-16">
              <div className="text-center">
                <p className="text-4xl mb-2">📊</p>
                <p className="text-sm text-gray-400">No bookings found for the selected period</p>
              </div>
            </div>
          ) : (
            <div className="flex items-center gap-12">
              {/* Pie Chart */}
              <div className="relative w-64 h-64">
                <svg className="w-full h-full" viewBox="0 0 200 200">
                  {(() => {
                    const total = categoryData.reduce((sum, cat) => sum + cat.count, 0);
                    let currentAngle = -90;

                    return categoryData.map((cat, index) => {
                      const percentage = (cat.count / total) * 100;
                      const angle = (percentage / 100) * 360;
                      const startAngle = currentAngle;
                      const endAngle = currentAngle + angle;

                      const startRad = (startAngle * Math.PI) / 180;
                      const endRad = (endAngle * Math.PI) / 180;

                      const x1 = 100 + 80 * Math.cos(startRad);
                      const y1 = 100 + 80 * Math.sin(startRad);
                      const x2 = 100 + 80 * Math.cos(endRad);
                      const y2 = 100 + 80 * Math.sin(endRad);

                      const largeArcFlag = angle > 180 ? 1 : 0;

                      const pathData = [
                        `M 100 100`,
                        `L ${x1} ${y1}`,
                        `A 80 80 0 ${largeArcFlag} 1 ${x2} ${y2}`,
                        `Z`,
                      ].join(' ');

                      currentAngle = endAngle;

                      return (
                        <path
                          key={index}
                          d={pathData}
                          fill={cat.color}
                          stroke="white"
                          strokeWidth="2"
                        />
                      );
                    });
                  })()}
                </svg>
              </div>

              {/* Legend */}
              <div className="flex-1 space-y-2 max-h-64 overflow-y-auto">
                {(() => {
                  const total = categoryData.reduce((sum, cat) => sum + cat.count, 0);
                  return categoryData.map((cat, index) => {
                    const pct = total > 0 ? ((cat.count / total) * 100).toFixed(1) : '0';
                    return (
                      <div key={index} className="flex items-center justify-between">
                        <div className="flex items-center gap-3">
                          <div
                            className="w-3 h-3 rounded-full flex-shrink-0"
                            style={{ backgroundColor: cat.color }}
                          ></div>
                          <span className="text-sm text-gray-700">{cat.name}</span>
                        </div>
                        <div className="flex items-center gap-2">
                          <span className="text-sm font-semibold text-gray-900">{cat.count}</span>
                          <span className="text-xs text-gray-400">({pct}%)</span>
                        </div>
                      </div>
                    );
                  });
                })()}
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="text-center mt-8 text-sm text-gray-500">
          © {new Date().getFullYear()} Fancyano. All Rights Reserved.
        </div>
      </div>
    </div>
  );
}
