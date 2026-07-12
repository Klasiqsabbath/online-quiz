import type { Prisma } from '@prisma/client';
import prisma from '../../config/prisma';

export interface ConfirmBookingInput {
  bookingId: string;
  paystackRef: string;
  amountGhs: number;
  paymentChannel: string;
  queueToken: string;
}

type TxClient = Prisma.TransactionClient;

/**
 * Marks a booking as fully confirmed after successful payment.
 * Sets confirmedAt atomically — admin visibility depends on this field.
 */
export async function confirmBooking(
  input: ConfirmBookingInput,
  tx: TxClient = prisma
) {
  const now = new Date();

  return tx.booking.update({
    where: { id: input.bookingId },
    data: {
      paymentStatus: 'paid',
      paystackRef: input.paystackRef,
      amountGhs: input.amountGhs,
      paymentChannel: input.paymentChannel,
      paidAt: now,
      confirmedAt: now,
      queueToken: input.queueToken,
    },
  });
}
