import {
  adminVisibleBookingWhere,
  isBookingAdminVisible,
} from '../lib/bookingVisibility';

describe('bookingVisibility', () => {
  describe('isBookingAdminVisible', () => {
    it('returns true when payment succeeded and booking is confirmed', () => {
      expect(
        isBookingAdminVisible({
          paymentStatus: 'paid',
          queueToken: '12',
          confirmedAt: new Date('2026-06-25T10:00:00Z'),
        })
      ).toBe(true);
    });

    it('returns false while payment is pending', () => {
      expect(
        isBookingAdminVisible({
          paymentStatus: 'pending',
          queueToken: null,
          confirmedAt: null,
        })
      ).toBe(false);
    });

    it('returns false when paid but queue token not yet assigned', () => {
      expect(
        isBookingAdminVisible({
          paymentStatus: 'paid',
          queueToken: null,
          confirmedAt: new Date(),
        })
      ).toBe(false);
    });

    it('returns false when payment failed', () => {
      expect(
        isBookingAdminVisible({
          paymentStatus: 'payment_failed',
          queueToken: null,
          confirmedAt: null,
        })
      ).toBe(false);
    });

    it('returns false when paid with queue token but not confirmed', () => {
      expect(
        isBookingAdminVisible({
          paymentStatus: 'paid',
          queueToken: '5',
          confirmedAt: null,
        })
      ).toBe(false);
    });
  });

  describe('adminVisibleBookingWhere', () => {
    it('requires paid status, queue token, and confirmedAt', () => {
      expect(adminVisibleBookingWhere).toEqual({
        paymentStatus: 'paid',
        queueToken: { not: null },
        confirmedAt: { not: null },
      });
    });
  });
});
