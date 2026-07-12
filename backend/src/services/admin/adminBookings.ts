import type { Request, Response, NextFunction } from 'express';
import prisma from '../../config/prisma';
import { adminVisibleBookingWhere } from '../../lib/bookingVisibility';

function startOfDay(date: Date): Date {
  const d = new Date(date);
  d.setUTCHours(0, 0, 0, 0);
  return d;
}

function endOfDay(date: Date): Date {
  const d = new Date(date);
  d.setUTCHours(23, 59, 59, 999);
  return d;
}

/**
 * GET /api/admin/bookings
 * Returns only confirmed (paid + queue token assigned) bookings for a date.
 * Pending/in-progress bookings are never exposed to admin.
 */
export async function listAdminBookings(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const dateParam = (req.query.date as string | undefined) ?? new Date().toISOString().slice(0, 10);
    const date = new Date(`${dateParam}T00:00:00.000Z`);
    if (Number.isNaN(date.getTime())) {
      res.status(400).json({
        error: { code: 'INVALID_DATE', message: 'Invalid date parameter.', field: 'date' },
      });
      return;
    }

    const statusFilter = req.query.status as string | undefined;
    const doctorId = req.query.doctorId as string | undefined;

    const where = {
      ...adminVisibleBookingWhere,
      slot: {
        slotDate: {
          gte: startOfDay(date),
          lte: endOfDay(date),
        },
      },
      ...(statusFilter ? { appointmentStatus: statusFilter.replace(/-/g, '_') } : {}),
      ...(doctorId ? { doctorId } : {}),
    };

    const bookings = await prisma.booking.findMany({
      where,
      include: {
        patient: { select: { fullName: true, phoneNumber: true, nhisNumberEnc: true } },
        doctor: { select: { name: true } },
        slot: { select: { slotDate: true, slotTime: true } },
        medicalInfo: { select: { symptomsEnc: true } },
      },
      orderBy: { queueToken: 'asc' },
    });

    const items = bookings.map((b) => ({
      id: b.id,
      queueToken: b.queueToken,
      patientName: b.patient.fullName,
      phone: b.patient.phoneNumber,
      nhisMasked: maskNhis(b.patient.nhisNumberEnc),
      symptomsSummary: truncateSymptoms(b.medicalInfo?.symptomsEnc ?? ''),
      paymentStatus: b.paymentStatus,
      appointmentStatus: b.appointmentStatus.replace(/_/g, '-'),
      doctorName: b.doctor.name,
      slotTime: b.slot.slotTime,
      confirmedAt: b.confirmedAt?.toISOString() ?? null,
    }));

    const stats = {
      total: items.length,
      waiting: items.filter((i) => i.appointmentStatus === 'waiting').length,
      withDoctor: items.filter((i) => i.appointmentStatus === 'with-doctor').length,
      completed: items.filter((i) => i.appointmentStatus === 'completed').length,
      noShow: items.filter((i) => i.appointmentStatus === 'no-show').length,
    };

    res.json({ date: dateParam, stats, bookings: items });
  } catch (err) {
    next(err);
  }
}

function maskNhis(_encrypted: string): string {
  // Decryption applied when PHI service is wired; mask placeholder for list view.
  return '****XXXX';
}

function truncateSymptoms(text: string, max = 100): string {
  const plain = text.length > 200 ? '[encrypted]' : text;
  return plain.length <= max ? plain : `${plain.slice(0, max)}…`;
}
