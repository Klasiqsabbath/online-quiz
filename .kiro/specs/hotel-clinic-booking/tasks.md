# Implementation Plan: Hotel Clinic Booking System

## Overview

This plan implements the Hotel Clinic Booking System as a Next.js 15 frontend with a Node.js/Express modular monolith backend. Tasks follow the data flow: project scaffolding → shared infrastructure (encryption, NHIS validator, SMS abstraction) → auth → booking core → payment → queue + SSE → admin → frontend pages → PWA/offline → reporting. The Next.js frontend (tasks 20–25) is built mobile-first throughout, with touch-optimised tap targets, bottom navigation, swipe gestures via Framer Motion, and responsive breakpoints (sm → md → lg). An optional React Native (Expo) mobile app in `/mobile` (task 27) mirrors the web flows for patients on native iOS/Android, sharing the same backend API and adding push notifications for queue status updates.

## Tasks

- [~] 1. Scaffold project structure and shared configuration
  - Initialise monorepo: Next.js 15 app (`/frontend`) and Express API (`/backend`) with TypeScript configs
  - Set up Prisma with PostgreSQL connection, create `prisma/schema.prisma` with all entities from the design (Patients, Admins, Doctors, Slots, Bookings, MedicalInfo, AuditLogs, SmsLogs)
  - Configure Redis client (`ioredis`), environment variable validation, and Docker Compose for Postgres + Redis
  - Set up ESLint, Prettier, and Jest/Vitest test runners for both packages
  - _Requirements: 12.1, 12.2, 13.3_

- [ ] 2. Implement shared encryption and NHIS validator libraries
  - [-] 2.1 Build `lib/encryption.ts` — AES-256-GCM `encrypt()`/`decrypt()` helpers using `process.env.PHI_ENCRYPTION_KEY`
    - Store encrypted values as `iv:authTag:ciphertext` (base64)
    - Never log the key or plaintext; throw if key is absent/wrong length
    - _Requirements: 12.1_

  - [~] 2.2 Write unit tests for the encryption module
    - Test round-trip encrypt → decrypt returns original plaintext
    - Test that two encryptions of the same plaintext produce different ciphertexts (random IV)
    - Test that tampering with authTag throws an error
    - _Requirements: 12.1_

  - [-] 2.3 Build `lib/nhisValidator.ts` — `validateNhisNumber(value: string): ValidationResult` enforcing `GH-NNN-NNNNNN`
    - Export regex and typed `ValidationResult` interface
    - _Requirements: 1.2, 1.3_

  - [~] 2.4 Write unit tests for NHIS validator
    - Test valid format `GH-001-123456` passes
    - Test various invalid formats return descriptive errors
    - Test empty/null/non-string inputs return errors
    - _Requirements: 1.2, 1.3_

- [ ] 3. Implement the Audit Log and append-only database constraint
  - [~] 3.1 Create `services/auditLog.ts` — `recordAuditEvent(entry: AuditLogEntry): Promise<void>` that inserts into `audit_logs` via Prisma
    - Include action_type, actor_id, actor_role, resource_type, resource_id, ip_address, metadata, created_at
    - _Requirements: 12.7_

  - [~] 3.2 Add Prisma migration with PostgreSQL trigger that prevents UPDATE/DELETE on `audit_logs`
    - Write raw SQL migration file for the trigger
    - _Requirements: 12.7_

  - [~] 3.3 Write unit test for audit log service
    - Test a valid entry is persisted with correct fields
    - Test that attempting to UPDATE an audit row via raw SQL throws a constraint error
    - _Requirements: 12.7_

- [ ] 4. Implement SMS service with Hubtel primary and Twilio fallback
  - [~] 4.1 Create `lib/sms/smsService.ts` — Hubtel-first delivery with automatic Twilio fallback
    - Implement `HubtelProvider` — calls Hubtel SMS API using `HUBTEL_CLIENT_ID`, `HUBTEL_CLIENT_SECRET`, `HUBTEL_SENDER_ID`
    - Implement `TwilioProvider` — calls Twilio Messaging API using `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `TWILIO_FROM`
    - `sendSms(payload: SmsPayload)` attempts Hubtel first; if Hubtel returns non-2xx, is unreachable, or times out (10s), automatically retries via Twilio
    - Log a warning on fallback including Hubtel error code, message ID, and fallback timestamp
    - If both providers fail: initiate Bull + Redis retry queue (3 more attempts at 60-second intervals, each trying Hubtel then Twilio)
    - Persist each attempt to `sms_logs` with `provider`, `external_id`, `status`, `attempt_count`; mark `status = 'failed'` after all retries exhausted
    - Throw descriptive startup error if any of `HUBTEL_CLIENT_ID`, `HUBTEL_CLIENT_SECRET`, `HUBTEL_SENDER_ID`, `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `TWILIO_FROM` are absent
    - Never log OTP values or provider credentials
    - _Requirements: 14.1, 14.2, 14.3, 14.4, 14.5, 14.6, 14.9, 6.4_

  - [~] 4.2 Write unit tests for SMS service
    - Test Hubtel succeeds → message delivered, `sms_logs.provider = 'hubtel'`, no fallback triggered
    - Test Hubtel fails (non-2xx) → Twilio called automatically, `sms_logs.provider = 'twilio'`, fallback warning logged
    - Test Hubtel timeout (>10s) → Twilio fallback triggered
    - Test both providers fail → Bull retry job created; after 3 retries all exhausted → `status = 'failed'`
    - Test missing any required env var at startup throws with identifying error message
    - Test OTP value is never present in any log output
    - _Requirements: 14.1–14.9, 6.4_

- [~] 5. Checkpoint — Ensure all shared library tests pass
  - Run full test suite; ensure encryption, NHIS validator, audit log, and SMS layer tests are green
  - Ask the user if questions arise before continuing.

- [ ] 6. Implement Auth Service — patient registration
  - [~] 6.1 Create `services/auth/register.ts` — `POST /api/auth/register` handler
    - Validate Full Name (1–100 chars), Phone Number (E.164, 10–13 digits), NHIS Number (via `validateNhisNumber`)
    - Return per-field validation errors for missing/invalid inputs
    - Check phone uniqueness; return `DUPLICATE_PHONE` error if taken
    - Encrypt NHIS Number with `encrypt()` before DB write; store patient with `role = 'patient'`
    - Return 201 with success message
    - _Requirements: 1.1, 1.2, 1.3, 1.4, 1.5, 1.6, 1.7_

  - [~] 6.2 Write unit tests for patient registration
    - Test missing fields each return correct field-level errors
    - Test invalid NHIS format returns expected error message
    - Test duplicate phone returns `DUPLICATE_PHONE`
    - Test successful registration stores encrypted NHIS and returns 201
    - _Requirements: 1.1–1.7_

- [ ] 7. Implement Auth Service — OTP login
  - [~] 7.1 Create `services/auth/otp.ts` — `POST /api/auth/otp/request` handler
    - Verify phone exists; return error if not found (no OTP generated) per Requirement 2.8
    - Generate cryptographically random 6-digit OTP; store hashed OTP record in Redis (`otp:{phone}`) with 10-minute TTL
    - Rate-limit OTP requests: 10 per phone per hour via Redis sliding window
    - Call `sendSms()` to deliver OTP; never log the OTP value
    - _Requirements: 2.1, 2.2, 2.3, 2.7, 2.8_

  - [~] 7.2 Create `services/auth/otpVerify.ts` — `POST /api/auth/otp/verify` handler
    - Fetch OTP record from Redis; return `OTP_EXPIRED` if TTL elapsed
    - Enforce 5-attempt lockout for 15 minutes; return `ACCOUNT_LOCKED` with unlock time
    - On match: DEL OTP from Redis immediately (invalidate after one use); issue signed JWT (24-hour expiry)
    - Return `OTP_ALREADY_USED` if key is absent post-DEL
    - _Requirements: 2.3, 2.4, 2.5, 2.6, 2.9_

  - [~] 7.3 Write unit tests for OTP request and verify handlers
    - Test unregistered phone returns error without generating OTP
    - Test OTP stored hashed in Redis, delivered to correct phone
    - Test expired OTP returns `OTP_EXPIRED`
    - Test second use of same OTP returns `OTP_ALREADY_USED`
    - Test 5 failures trigger lockout; 6th attempt returns `ACCOUNT_LOCKED` with time
    - Test valid OTP returns JWT with 24h expiry
    - _Requirements: 2.1–2.9_

- [ ] 8. Implement JWT middleware and RBAC
  - [~] 8.1 Create `middleware/authenticate.ts` — JWT verification middleware for patient routes
    - Verify `Authorization: Bearer <token>` header; return 401 on missing/invalid/expired token
    - Attach decoded patient payload to `req.patient`
    - _Requirements: 3.2, 12.3_

  - [~] 8.2 Create `middleware/authorize.ts` — role-based access guard
    - Accepts allowed roles list; rejects with 403 if `req.patient.role` or `req.admin.role` not in list
    - Enforce: `patient` role cannot access any `/api/admin/*` endpoint
    - Enforce: `clinic_staff` cannot read PHI outside their assigned booking
    - _Requirements: 12.3_

  - [~] 8.3 Write unit tests for auth middleware
    - Test missing token returns 401
    - Test expired token returns 401
    - Test patient JWT on admin route returns 403
    - Test valid token passes through with correct req.patient
    - _Requirements: 3.2, 12.3_

- [ ] 9. Implement Booking Service — doctor and slot discovery
  - [~] 9.1 Create `services/booking/doctors.ts` — `GET /api/booking/doctors` handler
    - Return all doctors with `status = 'active'`: id, name, speciality, profile_picture_url, bio (≤200 chars)
    - Add `profile_picture_url` and `bio` columns to the `doctors` table via Prisma migration
    - Protected by JWT middleware
    - _Requirements: 3.1, 3.2_

  - [~] 9.2 Create `services/booking/slots.ts` — `GET /api/booking/doctors/:id/slots` handler
    - Return available slots for next 14 calendar days grouped by date: `{ date: string, slots: Slot[] }`
    - Mark slot as unavailable when `confirmed_count >= max_capacity` or `hold_status = 'held'` by another booking
    - Return empty array per date when no slots; return empty list with message when no dates have any slots
    - _Requirements: 3.4, 3.7, 3.8, 3.9_

  - [~] 9.3 Create `services/booking/holdRelease.ts` — cron job (runs every 60 seconds)
    - Query all slots where `hold_status = 'held'` and `hold_expires_at < NOW()`
    - Reset those slots to `hold_status = 'available'`, clear `held_by_booking_id` and `hold_expires_at`
    - _Requirements: 3.10_

  - [~] 9.4 Write unit tests for doctor/slot discovery
    - Test inactive doctors are not returned
    - Test doctor response includes profile_picture_url and bio fields
    - Test slot marked unavailable when at max capacity
    - Test held slot appears unavailable to other patients
    - Test expired hold is released by cron and slot becomes available
    - Test slot response is grouped by date
    - _Requirements: 3.1, 3.7, 3.8, 3.10_

- [ ] 10. Implement Booking Service — booking creation and medical info
  - [~] 10.1 Create `services/booking/createBooking.ts` — `POST /api/booking/bookings` handler
    - Verify slot is available; hold the slot (`hold_status = 'held'`, `hold_expires_at = NOW() + 15m`, `held_by_booking_id`)
    - Create booking record with `payment_status = 'pending'`, `appointment_status = 'waiting'`
    - Return `bookingId` and `feeAmountGhs`
    - _Requirements: 3.4, 3.5, 5.1_

  - [~] 10.2 Create `services/booking/medicalInfo.ts` — `PUT /api/booking/bookings/:id/medical-info` handler
    - Validate: Age (0–120), Gender (required), at least one symptom (free-text ≤500 chars or checklist)
    - Validate Allergies (≤300 chars), Medications (≤300 chars), Emergency Contact (name + E.164 phone)
    - Return per-field validation errors; preserve form data in error response (Requirement 4.5)
    - Encrypt all PHI fields with `encrypt()` before DB write
    - Associate `MedicalInfo` record with `booking_id`
    - _Requirements: 4.1, 4.2, 4.3, 4.4, 4.5_

  - [~] 10.3 Write unit tests for booking creation and medical info
    - Test creating booking holds the slot correctly
    - Test creating booking on unavailable slot returns `SLOT_UNAVAILABLE`
    - Test medical info missing age/gender/symptoms returns per-field errors
    - Test server error preserves form data in error response
    - Test all PHI fields are stored encrypted (assert raw DB value ≠ plaintext)
    - _Requirements: 3.4, 3.5, 4.1–4.5_

- [ ] 11. Implement Payment Service
  - [~] 11.1 Create `services/payment/initiate.ts` — `POST /api/payment/initiate` handler
    - Accept `bookingId` and optional `preferredChannel` (`mobile_money` | `bank` | `card`) from the client
    - Call Paystack Initialize Transaction API with: amount, email, booking reference, and `channels: ['mobile_money', 'bank', 'card']`
    - When `preferredChannel` is `mobile_money`, include the patient's registered phone number as `mobile_number` in the Paystack charge body so the MoMo prompt is sent directly to their phone
    - If Paystack API is unreachable/errors: return error to patient, retain held slot unchanged
    - Return `checkoutUrl` (Paystack `authorization_url`) and `reference` to client
    - _Requirements: 5.3, 5.4, 5.5, 5.10, 5.11_

  - [~] 11.2 Create `services/payment/webhook.ts` — `POST /api/payment/webhook` handler
    - Validate Paystack webhook signature (HMAC-SHA512)
    - On `charge.success`: call Paystack `/transaction/verify/:reference` to confirm
    - If verification succeeds: mark booking `payment_status = 'paid'`, call `assignQueueToken()`, trigger confirmation SMS
    - If verification fails/unreachable: release held slot, set `payment_status = 'payment_failed'`
    - Record `paystack_ref`, `amount_ghs`, `currency`, `payment_channel` (mobile_money/bank/card), `paid_at` (UTC) on the booking
    - _Requirements: 5.6, 5.7, 5.8, 5.9_

  - [~] 11.3 Create `services/payment/verify.ts` — `POST /api/payment/verify/:ref` handler (client-side redirect fallback)
    - Same verification logic as webhook; idempotent — if booking already confirmed, return confirmed state
    - _Requirements: 5.6, 5.7, 5.8_

  - [~] 11.4 Build payment method selection UI component — `components/PaymentMethodSelector.tsx`
    - Display three payment options as selectable cards: MTN MoMo, Vodafone Cash / AirtelTigo Money (grouped as "Mobile Money"), and Bank/Card
    - Each card shows the provider logo, name, and a brief description (e.g., "Pay via MoMo prompt on your phone")
    - On selection, pass the chosen `preferredChannel` to the payment initiation call
    - _Requirements: 5.2, 5.3_

  - [~] 11.5 Write unit tests for payment service
    - Test Paystack init with `mobile_money` channel includes patient phone number in request
    - Test Paystack init failure returns error with slot status unchanged
    - Test webhook with valid signature + Paystack success → booking confirmed, queue token assigned, channel recorded
    - Test webhook with Paystack failure → slot released, payment_failed
    - Test duplicate webhook call is idempotent (no double queue token)
    - Test payment records transaction reference, amount, currency, channel, UTC timestamp
    - _Requirements: 5.2–5.11_

- [ ] 12. Implement Queue Service — token assignment, position, and history
  - [~] 12.1 Create `services/queue/assignToken.ts` — `assignQueueToken(bookingId, tx)` function
    - Count paid bookings for same `(doctor_id, slot_date)` within the same DB transaction
    - Set `queue_token = count + 1`; runs atomically with payment confirmation
    - _Requirements: 6.1_

  - [~] 12.2 Create `services/queue/myQueue.ts` — `GET /api/queue/my-queue` handler
    - Return current queue position for the patient's active booking on today's date (`confirmed` or `checked-in`)
    - Calculate estimated wait time: `position × avg_consultation_minutes` (config: 1–120 min, default 15)
    - Return "no active booking for today" message when none exists
    - _Requirements: 7.1, 7.2, 7.3_

  - [~] 12.3 Create `services/queue/history.ts` — `GET /api/queue/history` handler
    - Return paginated booking history (20 per page): date, doctor name, queue_token, payment_status, appointment_status
    - Return "no booking history" message when empty
    - _Requirements: 7.5_

  - [~] 12.4 Write unit tests for queue service
    - Test queue token increments correctly per (doctor, date) pair
    - Test concurrent payment confirmations produce unique tokens (transaction isolation)
    - Test estimated wait time calculation with various positions and avg durations
    - Test avg_consultation_duration is clamped to 1–120 range
    - Test history pagination returns correct page sizes and metadata
    - _Requirements: 6.1, 7.1–7.5_

- [ ] 13. Implement SSE queue update stream
  - [~] 13.1 Create `services/queue/stream.ts` — `GET /api/queue/stream` SSE endpoint
    - Authenticate via JWT; open SSE connection with heartbeat every 25 seconds
    - Subscribe to Redis Pub/Sub channel for `(doctor_id, slot_date)` queue events
    - Publish `queue_update` event with `{queuePosition, estimatedWaitMinutes, status}` when any status changes
    - Broadcast updates within 30 seconds of a status change
    - _Requirements: 7.4_

  - [~] 13.2 Wire Redis Pub/Sub publisher into admin status-update handlers
    - After any `PUT /api/admin/bookings/:id/status` call, publish a queue change event to Redis
    - _Requirements: 7.4_

  - [~] 13.3 Write integration test for SSE stream
    - Test that updating a booking status triggers an SSE event to connected patient within 30 seconds
    - Test unauthenticated SSE request returns 401
    - _Requirements: 7.4_

- [~] 14. Checkpoint — Ensure backend core tests pass
  - Run full test suite covering auth, booking, payment, and queue services
  - Ask the user if questions arise before continuing.

- [ ] 15. Implement Admin Service — authentication with 2FA
  - [~] 15.1 Create `services/admin/adminAuth.ts` — `POST /api/admin/auth/login` handler
    - Verify email + bcrypt password (cost 12); return generic error on invalid credentials (no field hint)
    - Enforce 5-attempt lockout for 30 minutes; send alert email on lockout; return locked message with unlock time
    - On success: prompt for TOTP (do not issue session yet)
    - _Requirements: 8.1, 8.3, 8.4_

  - [~] 15.2 Create `services/admin/adminTwoFactor.ts` — `POST /api/admin/auth/2fa/verify` handler
    - Validate TOTP code (±30-second window via `otplib` or `speakeasy`); return error on invalid/expired
    - On valid TOTP: issue admin session token (8-hour expiry), record login event in Audit_Log (timestamp, IP, admin ID)
    - _Requirements: 8.2, 8.5, 8.6_

  - [~] 15.3 Create `middleware/adminAuth.ts` — session token validation middleware
    - Return 401 when session token is absent, invalid, or expired (8h idle)
    - Attach `req.admin` with id and role
    - _Requirements: 8.6, 12.3_

  - [~] 15.4 Write unit tests for admin auth
    - Test invalid credentials return generic error
    - Test 5 failed attempts trigger lockout and alert email
    - Test locked account returns unlock time
    - Test invalid TOTP returns error
    - Test valid credentials + valid TOTP issue session and write audit log
    - Test expired session (>8h) returns 401
    - _Requirements: 8.1–8.6_

- [ ] 16. Implement Admin Service — booking dashboard and queue management
  - [~] 16.1 Create `services/admin/adminBookings.ts` — `GET /api/admin/bookings` handler
    - Return today's **confirmed** bookings only (`payment_status = 'paid'`, `queue_token` set, `confirmed_at` set); exclude pending/in-progress/failed bookings
    - Support filter by appointment_status; return empty state when no matches
    - List view fields: Patient Full Name, Phone, NHIS Number (masked last 4), Symptoms summary (truncated to 100 chars), Queue_Token, Payment Status, Appointment Status
    - On load failure: return error preserving applied filters
    - _Requirements: 9.1, 9.2, 9.3, 9.4, 9.6, 9.7_

  - [~] 16.2 Create `services/admin/adminBookingDetail.ts` — `GET /api/admin/bookings/:id` handler
    - Decrypt and return full PHI for the booking; return 404 if booking is not confirmed
    - Enforce `clinic_staff` and `clinic_admin` roles only
    - _Requirements: 9.5, 12.3_

  - [~] 16.3 Create `services/admin/adminStatusUpdate.ts` — `PUT /api/admin/bookings/:id/status` handler
    - Accept status transitions: `called → with_doctor`, `with_doctor → completed`, `no_show`
    - Record action timestamp and actor in Audit_Log for each transition
    - Publish Redis queue event after status change (wires to SSE in task 13.2)
    - Restrict to `clinic_staff` and `clinic_admin` roles
    - _Requirements: 10.1, 10.2, 10.4, 10.9_

  - [~] 16.4 Create `services/admin/adminNotes.ts` — `PUT /api/admin/bookings/:id/notes` handler
    - Accept doctor notes (≤2000 chars); encrypt with `encrypt()` before DB write
    - Record action in Audit_Log; restrict to `clinic_staff` and `clinic_admin`
    - _Requirements: 10.3, 10.8, 10.9_

  - [~] 16.5 Create `services/admin/adminReschedule.ts` — `PUT /api/admin/bookings/:id/reschedule` handler
    - Validate target slot is available; update booking record with new slot, date, time, doctor
    - Send reschedule SMS to patient; if SMS fails: retain booking update, log failure in Audit_Log, return error to admin
    - If target slot unavailable: reject with error, leave original booking unchanged
    - _Requirements: 10.5, 10.6, 10.7_

  - [~] 16.6 Write unit tests for admin dashboard and queue management
    - Test bookings returned sorted by queue_token
    - Test NHIS masking shows only last 4 characters
    - Test symptoms truncated to 100 chars in list view
    - Test status filter returns matching bookings only
    - Test status update writes correct Audit_Log entry
    - Test reschedule to unavailable slot is rejected
    - Test reschedule SMS failure retains booking update and logs failure
    - _Requirements: 9.1–9.7, 10.1–10.9_

- [ ] 17. Implement Report Export
  - [~] 17.1 Create `services/admin/adminReport.ts` — `GET /api/admin/reports/export` handler
    - Accept `date` and `format` (csv | pdf) query params
    - Reject future dates with error (no Audit_Log entry on rejection)
    - For `clinic_staff` role: exclude raw PHI fields (Allergies, Medications, Emergency Contact)
    - For `clinic_admin` role: include all PHI fields
    - Generate within 30 seconds; return empty report with headers for dates with no bookings
    - Record export action in Audit_Log (timestamp, admin ID, format, selected date)
    - _Requirements: 11.1, 11.2, 11.3, 11.4, 11.5, 11.6, 11.7_

  - [~] 17.2 Write unit tests for report export
    - Test CSV export contains expected columns and data rows
    - Test PDF export generates valid PDF buffer
    - Test `clinic_staff` export excludes PHI fields
    - Test `clinic_admin` export includes PHI fields
    - Test future date returns error without Audit_Log entry
    - Test empty date generates report with headers only and records audit event
    - _Requirements: 11.1–11.7_

- [~] 18. Implement Nginx gateway — HTTPS redirect and rate limiting
  - Create `nginx.conf` with HTTP → HTTPS 301 redirect for all routes
  - Configure rate limiting for OTP endpoints (10 req/phone/hour via Redis lua script or `express-rate-limit` with Redis store)
  - Configure CORS headers for frontend origin
  - _Requirements: 12.2, 2.7_

- [~] 19. Checkpoint — Ensure all backend tests pass
  - Run complete backend test suite; all admin, payment, queue, and export tests must be green
  - Ask the user if questions arise before continuing.

- [ ] 20. Build Next.js frontend — layout, design system, and shared components with enhanced animations
  - [~] 20.1 Configure Next.js 15 app router with Tailwind CSS, ShadCN UI, and Framer Motion
    - Set up global layout with mobile-first responsive shell; all breakpoints use mobile-first ordering: base (mobile) → `sm` → `md` → `lg`
    - All interactive tap targets (buttons, links, inputs) must be a minimum of 44×44px to meet touch usability standards
    - Implement a bottom navigation bar for mobile viewports (hidden on `md` and above) using a sticky, fixed-to-bottom component with ShadCN-compatible sizing
    - Add comprehensive animation system using Framer Motion throughout the entire application:
      - Page transitions: fade + slide animations (≤300ms) between all pages with `AnimatePresence`
      - Button interactions: hover scale, tap feedback, and ripple effects for all interactive elements
      - Form animations: smooth focus transitions, error state animations, success confirmations
      - Loading states: skeleton loaders, spinner animations, and progress indicators
      - Micro-interactions: card hover effects, icon animations, and subtle feedback on user actions
    - Add swipe gesture support on booking flow steps using Framer Motion's `drag` or `useSwipeable` (horizontal swipe to advance/retreat steps)
    - Implement advanced motion design patterns:
      - Staggered animations for lists and grids (doctors list, booking history)
      - Parallax scrolling effects on hero sections
      - Morphing animations between related elements (card expansions, modal transitions)
      - Elastic animations for important actions (booking confirmations, payment success)
    - Ensure all ShadCN UI components use mobile-friendly sizes: minimum `h-11` inputs, `text-base` labels, large touch areas on selects and checkboxes
    - Configure `next.config.js` with PWA plugin (`next-pwa`), bundle analyser, and image optimisation
    - Create animated reusable components: `AnimatedButton`, `AnimatedInput`, `PhoneInput`, `FormError`, `LoadingSpinner`, `OfflineBanner`, `BottomNav`
    - Add CSS custom properties for consistent animation timing and easing curves throughout the app
    - Respect `prefers-reduced-motion` accessibility preference by providing minimal fallback animations
    - _Requirements: 13.1, 13.3, 16.7_

  - [~] 20.2 Set up Next.js API client (`lib/api.ts`)
    - Typed fetch wrapper with JWT header injection, 5-second timeout detection, and offline mode activation
    - Centralized error parsing using the standard `{error: {code, message, field}}` envelope
    - _Requirements: 13.5_

  - [~] 20.3 Write unit tests for API client
    - Test timeout after 5 seconds triggers offline mode
    - Test JWT header is injected when token exists
    - Test error envelope is parsed into typed error objects
    - _Requirements: 13.5_

- [ ] 21. Build patient registration and OTP login pages
  - [~] 21.1 Create `/app/register/page.tsx` — registration form
    - Fields: Full Name, Phone Number, NHIS Number with inline format hint and real-time NHIS validation
    - Display per-field validation errors from API; show success message on 201
    - _Requirements: 1.1, 1.2, 1.3, 1.6, 1.7_

  - [~] 21.2 Create `/app/login/page.tsx` — OTP login flow (two-step: phone entry → OTP entry)
    - Phone step: submit phone, show "OTP sent" confirmation
    - OTP step: 6-digit input, show expiry countdown, lock message with unlock time on lockout
    - Store JWT in httpOnly cookie or secure localStorage on success; redirect to cinematic welcome screen (`/welcome`) for personalized movie-like greeting
    - _Requirements: 2.1, 2.5, 2.6, 2.8, 2.9_

  - [~] 21.3 Write component tests for registration and login pages
    - Test NHIS field shows format error before submission
    - Test duplicate phone API error is rendered
    - Test OTP lock message shows correct unlock time
    - _Requirements: 1.2, 1.6, 2.5_

  - [~] 21.4 Create `/app/welcome/page.tsx` — cinematic welcome screen after login
    - Display full-screen cinematic welcome screen like a movie opening with patient's actual name from JWT token
    - Implement movie-style presentation with fade-in from black, elegant typography, and sophisticated transitions
    - Show personalized welcome message: "Welcome, {Patient Full Name}" with dramatic text animation:
      - Start with complete black screen (1 second)
      - Fade in "Welcome," text with elegant serif font and gentle glow effect
      - Apply typewriter/reveal effect to patient's full name character by character
      - Add subtle background animation: floating medical icons, heartbeat line, or particle effects
      - Include animated progress bar that fills to 100% during the sequence
    - Display for exactly 2-3 seconds like movie credits or title screen, then auto-transition to dashboard with smooth fade-out
    - Include healthcare-themed background elements: subtle medical cross patterns, soft gradients, or animated pulse lines
    - Add "Continue" button that appears after 1 second for immediate navigation to dashboard
    - Use Framer Motion for cinematic animations: fade-in from black, text reveal effects, and smooth transitions (respecting `prefers-reduced-motion`)
    - Ensure the name displayed is the patient's actual registered full name retrieved from their profile/JWT token
    - Store welcome screen completion in localStorage to show only once per session
    - Make it feel like a premium, movie-like experience that creates anticipation and engagement while maintaining healthcare professionalism
    - _Requirements: User Experience Enhancement, 16.1, 16.2, 16.3, 16.4, 16.5, 16.6, 16.7, 16.8_

  - [~] 21.5 Write component tests for cinematic welcome screens
    - Test patient welcome screen displays correct patient name from JWT token
    - Test cinematic fade-in animation from black background completes properly
    - Test welcome screen auto-transitions to dashboard after 2-3 seconds
    - Test "Continue" button becomes visible after 1 second and immediately redirects to dashboard
    - Test welcome screen shows only once per session (localStorage check)
    - Test admin welcome screen displays correct admin name and transitions to admin dashboard
    - Test reduced motion preference disables animations but preserves functionality
    - Test typewriter or text reveal animation completes before auto-transition begins
    - Test movie-like presentation styling renders correctly across different screen sizes
    - Test background gradient or animation effects don't impact performance
    - _Requirements: User Experience Enhancement_

- [ ] 22. Build appointment booking flow pages with enhanced animations
  - [~] 22.1 Create `/app/booking/page.tsx` — animated doctor selection page
    - Fetch and display active doctors as animated cards with staggered entrance animations
    - Each card: circular profile picture (fallback to initials avatar), full name, specialty badge, short bio, and animated "Book" button
    - Implement card hover animations: gentle lift, shadow expansion, and subtle glow effects
    - Add loading state with skeleton animations while doctors are being fetched
    - Use Framer Motion for smooth card entrance animations (fade + slide up with stagger delay)
    - Guard with JWT redirect to login if unauthenticated
    - _Requirements: 3.1, 3.2, 3.3_

  - [~] 22.2 Create `/app/booking/[doctorId]/slots/page.tsx` — animated date and slot selection page
    - Display doctor header with animated entrance: profile picture, name, specialty
    - Horizontal scrollable date strip for next 14 days with smooth scroll animations
    - Grey out dates with no available slots with subtle animation transitions
    - Animate date selection: highlight selected date with smooth color transitions and scale effects
    - Show available time slots as animated tap grid with staggered entrance animations
    - Animate slot selection: selected slots get highlighted with smooth transitions and micro-feedback
    - Disabled/greyed slots have subtle shake animation on tap attempt
    - Show "No availability in the next 14 days" message with gentle fade-in animation
    - Add loading animations for slot fetching with skeleton placeholders
    - _Requirements: 3.4, 3.5, 3.6, 3.7, 3.8, 3.9_

  - [~] 22.3 Create `/app/booking/[doctorId]/medical/page.tsx` — animated medical information form
    - All fields from Requirement 4.1 with smooth focus animations and error state transitions
    - Client-side validation with animated error messages that slide in/out
    - Persist form state in React state to survive API errors (Requirement 4.5)
    - Show appointment fee with animated counter effect before proceeding to payment
    - Add progress indicator showing form completion percentage with smooth fill animation
    - Implement form field animations: focus ring expansion, label floating effects, success checkmarks
    - Add animated form submission: button loading state, success confirmation, error handling
    - _Requirements: 4.1, 4.2, 4.5, 5.1_

  - [~] 22.4 Create `/app/booking/[doctorId]/payment/page.tsx` — animated payment method selection page
    - Display `PaymentMethodSelector` component with animated card entrance (MTN MoMo, Vodafone/AirtelTigo, Bank/Card)
    - Each payment method card has hover animations: scale, glow, and selection feedback
    - On selection, animate card selection state and initiate Paystack session with loading animation
    - Add payment processing animations: loading spinner, progress indication, success/error states
    - Redirect to Paystack checkout with smooth transition animation
    - _Requirements: 5.2, 5.3, 5.4_

  - [~] 22.5 Create `/app/booking/[doctorId]/confirmation/page.tsx` — animated booking confirmation page
    - Display Queue_Token, doctor name, date/time, clinic location with celebratory animations within 5 seconds of payment callback
    - Implement success animation sequence: checkmark animation, confetti effect, information reveal with stagger
    - Show SMS confirmation notice with animated status indicator
    - Display error banner with attention-grabbing animation if SMS failed
    - Add subtle background celebration animation for successful booking
    - _Requirements: 6.2, 6.3, 6.5, 6.6_

  - [~] 22.6 Write component tests for booking flow
    - Test unauthenticated doctor list access redirects to login
    - Test doctor card renders profile picture and specialty badge
    - Test dates with no slots are greyed out and non-selectable
    - Test unavailable time slot is visually disabled and not tappable
    - Test medical form preserves data on server error response
    - Test confirmation page shows queue token and doctor name
    - _Requirements: 3.2, 3.5, 3.6, 4.5, 6.5_

- [ ] 23. Build patient queue tracking dashboard
  - [~] 23.1 Create `/app/dashboard/page.tsx` — patient dashboard
    - Show current queue position and estimated wait time for active today booking
    - Show "no active booking" message when none
    - Show paginated booking history (20/page) with status badges
    - Connect to SSE stream (`/api/queue/stream`) for live updates; auto-reconnect on disconnect
    - _Requirements: 7.1, 7.2, 7.3, 7.4, 7.5_

  - [~] 23.2 Implement offline banner and cached queue display
    - Show persistent offline banner when `navigator.onLine === false` or 5-second timeout fires
    - Cache queue position and wait time in `localStorage` for offline display
    - Show "not yet available offline" message if service worker cache not primed
    - _Requirements: 7.6, 13.5, 13.6_

  - [~] 23.3 Write component tests for dashboard
    - Test SSE event updates queue position without page reload
    - Test offline banner appears when network unavailable
    - Test cached queue data is displayed when offline
    - Test "not yet available offline" message shown before first online load
    - _Requirements: 7.4, 7.6, 13.5, 13.6_

- [~] 24. Build admin frontend — login with 2FA and dashboard
  - [~] 24.1 Create `/app/admin/login/page.tsx` — admin login (email + password → TOTP step)
    - Show generic error on invalid credentials; show lockout message with unlock time
    - TOTP step: 6-digit input with ±30-second hint; redirect to admin cinematic welcome screen (`/admin/welcome`) on success
    - _Requirements: 8.1, 8.2, 8.3, 8.4, 8.5_

  - [ ] 24.1a Create `/app/admin/welcome/page.tsx` — admin cinematic welcome screen
    - Display professional cinematic welcome screen with admin's name from session token
    - Implement elegant movie-style presentation suitable for healthcare professionals
    - Show welcome message: "Welcome, Dr./Admin {Name}" with sophisticated fade-in animation
    - Display for 2 seconds like a refined movie opening, then auto-transition to admin dashboard
    - Include subtle professional styling with healthcare-appropriate color scheme
    - Add "Proceed to Dashboard" button that appears after 1 second for immediate access
    - Use understated cinematic animations suitable for professional environment (fade transitions, gentle typography effects)
    - Ensure the name displayed comes from the admin's actual profile information from session
    - Store welcome completion in sessionStorage to show only once per login session
    - Create polished, engaging experience while maintaining professional healthcare aesthetic
    - _Requirements: Admin User Experience Enhancement_
    - _Requirements: 8.1, 8.3, 8.4_

  - [~] 24.2 Create `/app/admin/dashboard/page.tsx` — admin booking dashboard
    - Summary header: total bookings today, waiting, with doctor, completed, no-show — all live via SSE
    - Live queue progress bar showing completed/total ratio
    - Date picker in header to switch between dates (past dates = read-only mode, action buttons disabled)
    - Doctor filter dropdown to view bookings for a specific doctor; summary stats update accordingly
    - Booking queue list: patient cards sorted by Queue_Token with Queue_Token badge, patient name, doctor name, appointment time, payment status chip, appointment status chip
    - Action buttons on each card: "Call Next" → With Doctor, "Mark Completed", "Mark No-show", "Reschedule"
    - "Export Report" button in header opens modal with date picker + CSV/PDF selector
    - Error banner with "Retry" button on load failure; preserve all filters and date on retry
    - _Requirements: 9.1, 9.2, 9.3, 9.4, 9.6, 9.7, 15.1, 15.2, 15.6, 15.7, 15.8, 15.10, 15.11_

  - [~] 24.3 Create `/app/admin/bookings/[id]/page.tsx` — booking detail side panel / modal
    - Full PHI display (decrypted by backend): Age, Gender, Symptoms, Allergies, Medications, Emergency Contact
    - Doctor name, slot date/time, Queue_Token, payment channel used
    - Status action buttons: Call Next, Completed, No-show, Reschedule slot picker
    - Doctor notes textarea (≤2000 chars) with save button; notes encrypted on backend
    - _Requirements: 9.5, 10.1–10.8, 15.3, 15.4, 15.5, 15.9_

  - [~] 24.4 Implement report export UI in admin dashboard
    - Date picker, format selector (CSV/PDF), export button; show inline error for future dates
    - _Requirements: 11.1, 11.2, 11.7, 15.10_

  - [~] 24.5 Write component tests for admin UI
    - Test generic error shown (no field hint) on bad credentials
    - Test summary header counts update when SSE status event received
    - Test NHIS masking in table shows only last 4 chars
    - Test "Call Next" button fires status update and updates card chip
    - Test past date view disables all action buttons
    - Test doctor filter updates summary stats
    - Test filter retains state after load error
    - Test future date export shows error
    - _Requirements: 8.1, 9.2, 9.7, 11.7, 15.1, 15.5, 15.7, 15.8, 15.11_

- [ ] 25. Implement PWA service worker and offline support
  - [~] 25.1 Configure `next-pwa` service worker with Workbox strategies
    - `CacheFirst` for static assets; `StaleWhileRevalidate` for queue page HTML/JS/CSS; `NetworkFirst` for API calls
    - Pre-cache queue tracking page assets on first successful load
    - _Requirements: 13.2, 13.4_

  - [~] 25.2 Configure HTTP caching headers in Next.js for static assets
    - Set `Cache-Control: public, max-age=31536000, immutable` for hashed static assets
    - Ensure return visits use <20% of initial transfer size
    - _Requirements: 13.2_

  - [~] 25.3 Write service worker tests
    - Test queue page is served from cache when network is unavailable after first load
    - Test static assets served from cache on return visit
    - _Requirements: 13.4_

- [~] 26. Final checkpoint — full suite and bundle size verification
  - Run complete test suite (backend + frontend); all tests must pass
  - Run `next build` and verify booking flow JS bundle ≤ 200 KB gzipped
  - Ask the user if questions arise before proceeding to deployment.

- [ ] 26. Implement comprehensive animation system and micro-interactions
  - [~] 26.1 Create animation utility library (`lib/animations.ts`)
    - Define consistent animation variants for Framer Motion: fade, slide, scale, stagger, bounce, elastic
    - Create reusable animation presets: pageTransition, cardHover, buttonPress, formFocus, successFeedback
    - Define easing curves and timing constants for consistent feel across the app
    - Export animation utilities for common patterns: staggerChildren, parallaxScroll, morphingShapes
    - _Requirements: 16.7, User Experience Enhancement_

  - [~] 26.2 Enhance all existing components with micro-interactions
    - Add hover animations to all buttons: scale, glow, color transitions
    - Implement form field animations: focus rings, floating labels, validation feedback
    - Add loading state animations: skeleton loaders, spinners, progress bars
    - Create success/error feedback animations: checkmarks, shake effects, color pulses
    - Implement navigation animations: menu slide-ins, page transitions, breadcrumb updates
    - Add data visualization animations: chart draws, counter animations, progress fills
    - _Requirements: 16.3, 16.4, 16.5, 16.7_

  - [~] 26.3 Create animated dashboard components
    - Queue position counter with smooth number transitions and pulse effects
    - Booking history list with staggered entrance animations
    - Status indicators with color transitions and icon morphing
    - Real-time updates with attention-grabbing but subtle notification animations
    - Empty states with engaging illustrations and gentle animations
    - _Requirements: 7.1, 7.4, 7.5, 16.1, 16.5_

  - [~] 26.4 Implement accessibility-aware animations
    - Respect `prefers-reduced-motion` setting by providing minimal fallback animations
    - Ensure all animations can be disabled without breaking functionality
    - Provide alternative feedback methods for users who disable animations
    - Test animation performance on lower-end devices and adjust accordingly
    - Add animation performance monitoring to ensure 60fps target
    - _Requirements: 13.1, 16.8_

  - [~] 26.5 Write animation performance tests
    - Test all animations maintain 60fps on target devices
    - Verify reduced motion preferences are respected
    - Test animation memory usage and cleanup
    - Ensure animations don't block user interactions
    - Performance test animation bundle size impact
    - _Requirements: 13.1, 13.3, 16.8_

- [ ] 27. (Optional) React Native mobile app with enhanced animations — `/mobile` workspace
  - [~] 27.1 Scaffold React Native (Expo) app in `/mobile` with TypeScript, React Navigation, and NativeWind
    - Initialise Expo managed workflow with TypeScript template: `npx create-expo-app mobile --template expo-template-blank-typescript`
    - Install and configure React Navigation (stack + bottom tabs) and NativeWind (Tailwind for React Native)
    - Set up `tsconfig.json`, ESLint, Prettier, and Jest with React Native Testing Library
    - _Requirements: 13.1_

  - [~] 27.2 Implement shared API client for React Native
    - Create `mobile/src/lib/api.ts` — typed fetch wrapper mirroring `/frontend/lib/api.ts` patterns
    - Implement JWT token storage and retrieval using `expo-secure-store` (replaces browser cookie/localStorage)
    - Handle 401 responses by clearing stored token and navigating to the login screen
    - _Requirements: 12.3, 13.5_

  - [~] 27.3 Build React Native patient registration and OTP login screens
    - Create `RegistrationScreen.tsx` — mirrors web registration form; Full Name, Phone (with country prefix picker), NHIS Number with format hint
    - Create `OtpRequestScreen.tsx` and `OtpVerifyScreen.tsx` — phone entry → 6-digit OTP input with countdown timer and lockout message
    - Store JWT on successful verify via `expo-secure-store`; navigate to Dashboard
    - _Requirements: 1.1, 1.2, 1.3, 2.1, 2.5, 2.6, 2.8, 2.9_

  - [~] 27.4 Build React Native booking flow screens
    - `DoctorListScreen.tsx` — fetch and display active doctors list
    - `SlotPickerScreen.tsx` — calendar/list view of available slots for next 14 days; unavailable slots visually disabled
    - `MedicalFormScreen.tsx` — all PHI fields from Requirement 4.1 with client-side validation
    - `PaymentScreen.tsx` — initiate Paystack; use Paystack React Native SDK if available, otherwise open `WebView` pointing to `checkoutUrl`; handle redirect callback to confirm payment
    - `BookingConfirmationScreen.tsx` — display Queue_Token, doctor name, date/time, clinic location
    - _Requirements: 3.1, 3.3, 3.4, 4.1, 4.5, 5.2, 6.2, 6.5_

  - [~] 27.5 Build React Native queue dashboard screens
    - `DashboardScreen.tsx` — live queue position card, estimated wait time, "no active booking" empty state
    - Connect to the SSE `/api/queue/stream` endpoint using an `EventSource` polyfill (`react-native-event-source` or equivalent) for live queue updates
    - `BookingHistoryScreen.tsx` — paginated list (20/page) of past bookings with status badges
    - _Requirements: 7.1, 7.2, 7.3, 7.4, 7.5_

  - [~] 27.6 Implement push notifications via Expo Notifications for queue status changes
    - Register for push notifications on app launch using `expo-notifications`; store Expo push token on the backend against the patient record
    - Extend the backend queue SSE publisher (task 13.2) to also send an Expo Push Notification when a patient's queue status changes (e.g., "called", "completed")
    - Handle foreground and background notification receipt in the React Native app; tapping the notification navigates to `DashboardScreen`
    - This acts as a native alternative to SSE polling on mobile when the app is backgrounded
    - _Requirements: 7.4_

  - [~] 27.7 Write component tests for React Native screens using Jest + React Native Testing Library
    - Test `OtpVerifyScreen` shows lockout message after 5 failed attempts
    - Test `DoctorListScreen` renders doctors from mocked API response
    - Test `SlotPickerScreen` disables unavailable slots
    - Test `DashboardScreen` updates queue position when SSE event is received
    - _Requirements: 2.5, 3.1, 3.5, 7.4_

## Notes

- Tasks marked with `*` are optional and can be skipped for a faster MVP
- All PHI fields must go through `encrypt()`/`decrypt()` — never write plaintext to DB
- The `audit_logs` table is append-only; no UPDATE or DELETE is permitted by any service
- Queue token assignment must run inside the same DB transaction as payment confirmation
- SMS provider is selected at startup via `SMS_PROVIDER` env var — the app will not start without a valid value
- The booking flow JS bundle target is ≤200 KB gzipped (Requirement 13.3); use lazy imports for admin and booking chunks
- Each task references specific requirements for traceability

## Task Dependency Graph

```json
{
  "waves": [
    { "id": 0, "tasks": ["2.1", "2.3", "3.1", "3.2"] },
    { "id": 1, "tasks": ["2.2", "2.4", "3.3", "4.1"] },
    { "id": 2, "tasks": ["4.2", "6.1", "8.1", "8.2"] },
    { "id": 3, "tasks": ["6.2", "7.1", "8.3", "9.1", "9.2", "9.3"] },
    { "id": 4, "tasks": ["7.2", "7.3", "9.4", "10.1", "10.2", "15.1", "15.2", "15.3"] },
    { "id": 5, "tasks": ["10.3", "11.1", "11.2", "11.3", "12.1", "12.2", "12.3", "15.4"] },
    { "id": 6, "tasks": ["11.4", "12.4", "13.1", "13.2", "16.1", "16.2", "16.3", "16.4", "16.5", "17.1"] },
    { "id": 7, "tasks": ["13.3", "16.6", "17.2", "20.1", "20.2"] },
    { "id": 8, "tasks": ["20.3", "21.1", "21.2"] },
    { "id": 9, "tasks": ["21.3", "21.4", "22.1", "22.2", "22.3", "23.1", "23.2", "24.1", "24.1a", "24.2"] },
    { "id": 10, "tasks": ["21.5", "22.4", "22.5", "23.3", "24.3", "24.4", "25.1", "25.2"] },
    { "id": 11, "tasks": ["24.5", "25.3"] },
    { "id": 12, "tasks": ["27.1"] },
    { "id": 13, "tasks": ["27.2"] },
    { "id": 14, "tasks": ["27.3", "27.4", "27.5"] },
    { "id": 15, "tasks": ["27.6"] },
    { "id": 16, "tasks": ["27.7"] }
  ]
}
```
