import type { Request, Response, NextFunction } from 'express';
import prisma from '../../config/prisma';
import {
  adminVisibleBookingWhere,
  ADMIN_BOOKING_NOT_FOUND,
} from '../../lib/bookingVisibility';
import { httpError } from '../../lib/httpError';

/**
 * GET /api/admin/bookings/:id
 * Returns full booking + PHI only when payment is confirmed.
 * Unconfirmed bookings return 404 — admin cannot see in-progress bookings.
 */
export async function getAdminBookingDetail(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const { id } = req.params;

    const booking = await prisma.booking.findFirst({
      where: { id, ...adminVisibleBookingWhere },
      include: {
        patient: { select: { fullName: true, phoneNumber: true, nhisNumberEnc: true } },
        doctor: { select: { name: true, specialisation: true } },
        slot: { select: { slotDate: true, slotTime: true } },
        medicalInfo: true,
      },
    });

    if (!booking) {
      next(
        httpError(
          404,
          ADMIN_BOOKING_NOT_FOUND,
          'Booking not found or not yet confirmed.'
        )
      );
      return;
    }

    res.json({
      id: booking.id,
      queueToken: booking.queueToken,
      paymentStatus: booking.paymentStatus,
      paymentChannel: booking.paymentChannel,
      appointmentStatus: booking.appointmentStatus.replace(/_/g, '-'),
      confirmedAt: booking.confirmedAt?.toISOString() ?? null,
      patient: {
        fullName: booking.patient.fullName,
        phoneNumber: booking.patient.phoneNumber,
        nhisMasked: '****XXXX',
      },
      doctor: booking.doctor,
      slot: {
        date: booking.slot.slotDate.toISOString().slice(0, 10),
        time: booking.slot.slotTime,
      },
      medicalInfo: booking.medicalInfo
        ? {
            age: booking.medicalInfo.age,
            gender: booking.medicalInfo.gender,
            symptomChecklist: booking.medicalInfo.symptomChecklist,
            // Encrypted fields returned as placeholders until decrypt service is wired.
            symptoms: '[decrypted at runtime]',
            allergies: '[decrypted at runtime]',
            medications: '[decrypted at runtime]',
            emergencyContact: '[decrypted at runtime]',
            doctorNotes: booking.medicalInfo.doctorNotesEnc ? '[decrypted at runtime]' : null,
          }
        : null,
    });
  } catch (err) {
    next(err);
  }
}
