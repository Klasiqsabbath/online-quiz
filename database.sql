-- ============================================================
--  Hotel Clinic Booking System — PostgreSQL Database Schema
--  All PHI columns marked with  ← AES-256 encrypted at rest
-- ============================================================

-- Enable pgcrypto for UUID generation
CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- ============================================================
-- ENUM TYPES
-- ============================================================

CREATE TYPE appointment_status AS ENUM (
  'confirmed', 'waiting', 'with_doctor', 'completed', 'no_show', 'rescheduled', 'payment_failed'
);

CREATE TYPE payment_status AS ENUM (
  'pending', 'paid', 'failed', 'refunded'
);

CREATE TYPE sms_status AS ENUM (
  'pending', 'sent', 'failed'
);

CREATE TYPE admin_role AS ENUM (
  'clinic_staff', 'clinic_admin'
);

CREATE TYPE export_format AS ENUM (
  'csv', 'pdf'
);

CREATE TYPE audit_action AS ENUM (
  'create', 'update', 'delete', 'export',
  'admin_login', 'status_change', 'notes_update', 'reschedule'
);

-- ============================================================
-- PATIENTS
-- ============================================================

CREATE TABLE patients (
  id              UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  full_name       VARCHAR(100) NOT NULL,
  phone_number    VARCHAR(15)  NOT NULL UNIQUE,        -- E.164 format
  nhis_number_enc TEXT         NOT NULL,               -- ← AES-256 encrypted
  created_at      TIMESTAMPTZ  NOT NULL DEFAULT now(),
  updated_at      TIMESTAMPTZ  NOT NULL DEFAULT now(),
  deleted_at      TIMESTAMPTZ,                         -- soft-delete; hard delete blocked within 5 yr retention
  phi_collected_at TIMESTAMPTZ NOT NULL DEFAULT now()  -- retention clock start
);

CREATE INDEX idx_patients_phone ON patients (phone_number);

-- ============================================================
-- OTP SESSIONS  (login)
-- ============================================================

CREATE TABLE otp_sessions (
  id            UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  patient_id    UUID        NOT NULL REFERENCES patients(id) ON DELETE CASCADE,
  otp_hash      TEXT        NOT NULL,                  -- bcrypt hash of 6-digit OTP
  attempts      SMALLINT    NOT NULL DEFAULT 0,
  locked_until  TIMESTAMPTZ,                           -- set after 5 failed attempts
  expires_at    TIMESTAMPTZ NOT NULL,                  -- now() + 10 minutes
  used_at       TIMESTAMPTZ,                           -- invalidated on first valid use
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX idx_otp_patient ON otp_sessions (patient_id, created_at DESC);

-- ============================================================
-- DOCTORS
-- ============================================================

CREATE TABLE doctors (
  id             UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  full_name      VARCHAR(100) NOT NULL,
  specialisation VARCHAR(100) NOT NULL,
  status         VARCHAR(20)  NOT NULL DEFAULT 'active' CHECK (status IN ('active','inactive')),
  created_at     TIMESTAMPTZ  NOT NULL DEFAULT now()
);

-- ============================================================
-- SLOTS  (available time blocks per doctor)
-- ============================================================

CREATE TABLE slots (
  id           UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  doctor_id    UUID        NOT NULL REFERENCES doctors(id) ON DELETE CASCADE,
  slot_date    DATE        NOT NULL,
  start_time   TIME        NOT NULL,
  end_time     TIME        NOT NULL,
  max_capacity SMALLINT    NOT NULL DEFAULT 1 CHECK (max_capacity >= 1),
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (doctor_id, slot_date, start_time)
);

CREATE INDEX idx_slots_doctor_date ON slots (doctor_id, slot_date);

-- ============================================================
-- BOOKINGS
-- ============================================================

CREATE TABLE bookings (
  id                    UUID               PRIMARY KEY DEFAULT gen_random_uuid(),
  patient_id            UUID               NOT NULL REFERENCES patients(id),
  slot_id               UUID               NOT NULL REFERENCES slots(id),
  doctor_id             UUID               NOT NULL REFERENCES doctors(id),
  queue_token           SMALLINT,                       -- assigned after payment confirmed
  appointment_status    appointment_status NOT NULL DEFAULT 'confirmed',
  payment_status        payment_status     NOT NULL DEFAULT 'pending',
  hold_expires_at       TIMESTAMPTZ,                    -- slot hold for 15 min during payment
  confirmed_at          TIMESTAMPTZ,
  -- PHI fields (AES-256 encrypted)
  age                   TEXT,                           -- ← encrypted integer
  gender                TEXT,                           -- ← encrypted
  symptoms_text_enc     TEXT,                           -- ← encrypted (free-text, ≤500 chars)
  symptoms_checklist_enc TEXT,                          -- ← encrypted (JSON array)
  allergies_enc         TEXT,                           -- ← encrypted (≤300 chars)
  medications_enc       TEXT,                           -- ← encrypted (≤300 chars)
  emergency_name_enc    TEXT,                           -- ← encrypted
  emergency_phone_enc   TEXT,                           -- ← encrypted (E.164)
  doctor_notes_enc      TEXT,                           -- ← encrypted (≤2000 chars, admin only)
  sms_status            sms_status         NOT NULL DEFAULT 'pending',
  sms_retry_count       SMALLINT           NOT NULL DEFAULT 0,
  created_at            TIMESTAMPTZ        NOT NULL DEFAULT now(),
  updated_at            TIMESTAMPTZ        NOT NULL DEFAULT now()
);

CREATE INDEX idx_bookings_patient    ON bookings (patient_id);
CREATE INDEX idx_bookings_slot       ON bookings (slot_id);
CREATE INDEX idx_bookings_doctor_date ON bookings (doctor_id, (created_at::date));

-- Enforce unique queue_token per doctor per day
CREATE UNIQUE INDEX idx_queue_token_unique
  ON bookings (doctor_id, (created_at::date), queue_token)
  WHERE queue_token IS NOT NULL;

-- ============================================================
-- PAYMENTS
-- ============================================================

CREATE TABLE payments (
  id                  UUID          PRIMARY KEY DEFAULT gen_random_uuid(),
  booking_id          UUID          NOT NULL UNIQUE REFERENCES bookings(id),
  paystack_reference  VARCHAR(100)  NOT NULL UNIQUE,
  amount_ghs          NUMERIC(10,2) NOT NULL CHECK (amount_ghs > 0),
  currency            CHAR(3)       NOT NULL DEFAULT 'GHS',
  status              payment_status NOT NULL DEFAULT 'pending',
  verified_at         TIMESTAMPTZ,
  created_at          TIMESTAMPTZ   NOT NULL DEFAULT now()
);

CREATE INDEX idx_payments_booking ON payments (booking_id);
CREATE INDEX idx_payments_ref     ON payments (paystack_reference);

-- ============================================================
-- ADMIN USERS
-- ============================================================

CREATE TABLE admin_users (
  id              UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  email           VARCHAR(254) NOT NULL UNIQUE,
  password_hash   TEXT         NOT NULL,               -- bcrypt cost ≥ 12
  role            admin_role   NOT NULL DEFAULT 'clinic_staff',
  totp_secret_enc TEXT         NOT NULL,               -- ← encrypted TOTP seed
  failed_attempts SMALLINT     NOT NULL DEFAULT 0,
  locked_until    TIMESTAMPTZ,
  last_login_at   TIMESTAMPTZ,
  created_at      TIMESTAMPTZ  NOT NULL DEFAULT now()
);

-- ============================================================
-- ADMIN SESSIONS
-- ============================================================

CREATE TABLE admin_sessions (
  id           UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  admin_id     UUID        NOT NULL REFERENCES admin_users(id) ON DELETE CASCADE,
  token_hash   TEXT        NOT NULL,                   -- hash of issued JWT
  ip_address   INET        NOT NULL,
  issued_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  expires_at   TIMESTAMPTZ NOT NULL,                   -- 8-hour inactivity window
  revoked_at   TIMESTAMPTZ
);

CREATE INDEX idx_admin_sessions_admin ON admin_sessions (admin_id);

-- ============================================================
-- AUDIT LOG  (append-only; no UPDATE or DELETE permitted)
-- ============================================================

CREATE TABLE audit_log (
  id                  BIGSERIAL   PRIMARY KEY,
  action              audit_action NOT NULL,
  actor_type          VARCHAR(20)  NOT NULL CHECK (actor_type IN ('admin', 'system')),
  actor_id            UUID         NOT NULL,           -- admin_users.id or system UUID
  affected_resource   VARCHAR(60)  NOT NULL,           -- e.g. 'bookings', 'patients'
  affected_resource_id UUID,
  ip_address          INET,
  metadata            JSONB,                           -- extra context (export format, date, etc.)
  created_at          TIMESTAMPTZ  NOT NULL DEFAULT now()
);

CREATE INDEX idx_audit_actor    ON audit_log (actor_id, created_at DESC);
CREATE INDEX idx_audit_resource ON audit_log (affected_resource, affected_resource_id);

-- Prevent any mutation of audit rows
CREATE RULE no_audit_update AS ON UPDATE TO audit_log DO INSTEAD NOTHING;
CREATE RULE no_audit_delete AS ON DELETE TO audit_log DO INSTEAD NOTHING;

-- ============================================================
-- SMS LOG
-- ============================================================

CREATE TABLE sms_log (
  id           UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  booking_id   UUID        NOT NULL REFERENCES bookings(id),
  provider     VARCHAR(20) NOT NULL CHECK (provider IN ('twilio','hubtel')),
  message_type VARCHAR(40) NOT NULL,                   -- e.g. 'confirmation', 'reschedule', 'otp'
  status       sms_status  NOT NULL DEFAULT 'pending',
  provider_msg_id VARCHAR(100),
  error_code   VARCHAR(50),
  attempt_num  SMALLINT    NOT NULL DEFAULT 1,
  sent_at      TIMESTAMPTZ,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX idx_sms_booking ON sms_log (booking_id);

-- ============================================================
-- SYSTEM CONFIG  (runtime settings like avg consultation time)
-- ============================================================

CREATE TABLE system_config (
  key        VARCHAR(80)  PRIMARY KEY,
  value      TEXT         NOT NULL,
  updated_at TIMESTAMPTZ  NOT NULL DEFAULT now()
);

INSERT INTO system_config (key, value) VALUES
  ('avg_consultation_minutes', '15'),
  ('slot_hold_minutes',         '15'),
  ('otp_expiry_minutes',        '10'),
  ('otp_max_attempts',          '5'),
  ('otp_lock_minutes',          '15'),
  ('admin_lock_minutes',        '30'),
  ('admin_session_hours',       '8'),
  ('phi_retention_years',       '5');

-- ============================================================
-- SAMPLE DATA (doctors)
-- ============================================================

INSERT INTO doctors (id, full_name, specialisation, status) VALUES
  (gen_random_uuid(), 'Dr. Daniel Mensah',    'General Practitioner', 'active'),
  (gen_random_uuid(), 'Dr. Esi Asante',       'Internal Medicine',    'active'),
  (gen_random_uuid(), 'Dr. Kwame Ofori',      'Family Medicine',      'active');
