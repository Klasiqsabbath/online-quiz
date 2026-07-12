-- Admin visibility: bookings only appear after payment confirmation
ALTER TABLE "bookings" ADD COLUMN IF NOT EXISTS "confirmed_at" TIMESTAMPTZ;
