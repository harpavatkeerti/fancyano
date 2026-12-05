// Helper functions for booking-related operations
import { PENDING_BOOKING_TIMEOUT_MINUTES } from './timerConstants';

/**
 * Calculate time remaining before auto-cancellation (15 minutes from creation)
 * @param createdAt - ISO timestamp of booking creation
 * @returns Object with minutes, seconds, and isExpired flag
 */
export function getAutoCancelTimeRemaining(createdAt: string): {
  minutes: number;
  seconds: number;
  totalSeconds: number;
  isExpired: boolean;
} {
  const created = new Date(createdAt).getTime();
  const now = Date.now();
  const timeoutMs = PENDING_BOOKING_TIMEOUT_MINUTES * 60 * 1000;
  const elapsed = now - created;
  const remaining = timeoutMs - elapsed;
  
  if (remaining <= 0) {
    return {
      minutes: 0,
      seconds: 0,
      totalSeconds: 0,
      isExpired: true
    };
  }
  
  const totalSeconds = Math.floor(remaining / 1000);
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  
  return {
    minutes,
    seconds,
    totalSeconds,
    isExpired: false
  };
}

/**
 * Check if booking should be auto-cancelled
 * @param createdAt - ISO timestamp of booking creation
 * @param paidAmount - Amount paid for the booking
 * @param totalDue - Total amount due for the booking
 * @returns true if booking should be auto-cancelled
 */
export function shouldAutoCancelBooking(createdAt: string): boolean {
  if (PENDING_BOOKING_TIMEOUT_MINUTES < 0) return false; // timer disabled
  const { isExpired } = getAutoCancelTimeRemaining(createdAt);
  return isExpired;
}

// ── Urgent booking helpers (data comes from backend API) ────────────────────

/** Map of booking IDs to their urgent status, as returned by availabilityApi.getUrgentBulk */
export type UrgentBookingsMap = Record<number, { is_urgent: boolean; reasons: string[]; conflicts: any[] }>;

/**
 * Check if a booking is marked urgent in the backend-provided map.
 */
export function isBookingUrgent(bookingId: number, urgentMap: UrgentBookingsMap): boolean {
  return urgentMap[bookingId]?.is_urgent ?? false;
}

/**
 * Get a human-readable urgent reason string for a booking.
 */
export function getUrgentReason(bookingId: number, urgentMap: UrgentBookingsMap): string {
  const reasons = urgentMap[bookingId]?.reasons ?? [];
  return reasons.length > 0 ? reasons.join(', ') : 'Tight schedule';
}

/**
 * Check if a booking is in pending status.
 */
export function isPending(status: string): boolean {
  return status === 'pending';
}

// ── Distinct date-range helpers ─────────────────────────────────────────────

export interface DateRange {
  from: string;
  to: string;
}

/**
 * Extract distinct, sorted date ranges from a booking's products.
 *
 * When multiple products share the same `booked_from / booked_to` pair they
 * are de-duplicated.  Cancelled / exchanged / discarded products are excluded.
 * Falls back to the booking-level envelope dates when the products array is
 * empty or unavailable.
 */
export function getDistinctDateRanges(booking: {
  booked_from: string;
  booked_to: string;
  products?: Array<{
    booked_from?: string;
    booked_to?: string;
    status?: string;
  }>;
}): DateRange[] {
  const products = (booking.products || []).filter(
    (p) =>
      p.status !== 'cancelled' &&
      p.status !== 'exchanged' &&
      p.status !== 'discarded',
  );

  const seen = new Set<string>();
  const ranges: DateRange[] = [];

  for (const p of products) {
    const from = (p.booked_from || booking.booked_from).split('T')[0];
    const to = (p.booked_to || booking.booked_to).split('T')[0];
    const key = `${from}_${to}`;
    if (!seen.has(key)) {
      seen.add(key);
      ranges.push({ from, to });
    }
  }

  // Sort chronologically by start date
  ranges.sort((a, b) => a.from.localeCompare(b.from));

  // Fallback when no product-level data is available
  if (ranges.length === 0) {
    return [{ from: booking.booked_from, to: booking.booked_to }];
  }

  return ranges;
}

/**
 * Format distinct date ranges into a compact, comma-separated string.
 *
 * Single range  → "21/11/2026 - 23/11/2026"
 * Multiple      → "21/11/2026 - 23/11/2026, 25/11/2026 - 28/11/2026"
 */
export function formatDateRanges(ranges: DateRange[]): string {
  return ranges
    .map(
      (r) =>
        `${new Date(r.from).toLocaleDateString('en-GB')} - ${new Date(r.to).toLocaleDateString('en-GB')}`,
    )
    .join(', ');
}

/**
 * Calculate total rental days across all distinct date ranges.
 */
export function getTotalRentalDays(ranges: DateRange[]): number {
  return ranges.reduce((sum, r) => {
    const days =
      Math.ceil(
        (new Date(r.to).getTime() - new Date(r.from).getTime()) /
          (1000 * 60 * 60 * 24),
      ) + 1;
    return sum + days;
  }, 0);
}

