import type { Prisma } from '@prisma/client';

/**
 * A booking is visible to admin only after the patient completes the full
 * booking flow: successful Paystack payment, queue token assigned, and
 * confirmation timestamp recorded.
 */
export function isBookingAdminVisible(booking: {
  paymentStatus: string;
  queueToken: string | null;
  confirmedAt: Date | null;
}): boolean {
  return (
    booking.paymentStatus === 'paid' &&
    booking.queueToken !== null &&
    booking.confirmedAt !== null
  );
}

/** Prisma `where` clause — use on every admin read/export/action query. */
export const adminVisibleBookingWhere: Prisma.BookingWhereInput = {
  paymentStatus: 'paid',
  queueToken: { not: null },
  confirmedAt: { not: null },
};

/** Returns 404-style error code when admin requests an unconfirmed booking. */
export const ADMIN_BOOKING_NOT_FOUND = 'BOOKING_NOT_FOUND';
