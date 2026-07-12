import { Router } from 'express';
import { listAdminBookings } from '../services/admin/adminBookings';
import { getAdminBookingDetail } from '../services/admin/adminBookingDetail';

const router = Router();

// TODO: authenticateAdmin + authorize(['clinic_staff', 'clinic_admin']) middleware
router.get('/bookings', listAdminBookings);
router.get('/bookings/:id', getAdminBookingDetail);

export default router;
