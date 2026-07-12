# Design Document: Hotel Clinic Booking System

## Overview

The Hotel Clinic Booking System is a full-stack web application that lets hotel guests and community members book doctor appointments at a hotel clinic. The design prioritises mobile-first performance on 3G networks, strong data privacy (AES-256 encryption at rest, HTTPS everywhere), OTP-based patient authentication, and a real-time admin dashboard for clinic staff.

The system is decomposed into six backend services (Auth, NHIS Validator, Booking, Payment, Queue, SMS, Admin) that communicate over HTTP/REST internally, exposed via a single API gateway to a React single-page application (SPA). Real-time queue updates are delivered via Server-Sent Events (SSE).

---

## Architecture

### High-Level Architecture

```mermaid
graph TD
    subgraph Client Layer
        SPA[React SPA\nVite + TailwindCSS]
        SW[Service Worker\nWorkbox]
    end

    subgraph API Gateway
        GW[Express Gateway / Nginx\nHTTPS, Rate Limiting, CORS]
    end

    subgraph Backend Services
        AUTH[Auth Service\nNode.js/Express]
        BOOKING[Booking Service\nNode.js/Express]
        PAYMENT[Payment Service\nNode.js/Express]
        QUEUE[Queue Service\nNode.js/Express]
        SMS[SMS Service\nNode.js]
        ADMIN[Admin Service\nNode.js/Express]
    end

    subgraph Data Layer
        PG[(PostgreSQL\nPrimary DB)]
        REDIS[(Redis\nSession / OTP / Queue Cache)]
    end

    subgraph External
        PAYSTACK[Paystack API]
        TWILIO[Twilio SMS API]
        HUBTEL[Hubtel SMS API]
    end

    SPA --> GW
    SW --> SPA
    GW --> AUTH
    GW --> BOOKING
    GW --> PAYMENT
    GW --> QUEUE
    GW --> ADMIN
    AUTH --> PG
    AUTH --> REDIS
    BOOKING --> PG
    BOOKING --> REDIS
    PAYMENT --> PAYSTACK
    PAYMENT --> PG
    QUEUE --> PG
    QUEUE --> REDIS
    SMS --> TWILIO
    SMS --> HUBTEL
    ADMIN --> PG
    ADMIN --> REDIS
```

### Technology Stack

| Layer | Choice | Rationale |
|---|---|---|
| Frontend | React 18 + Vite + TailwindCSS | Fast builds, small bundles, responsive utility classes |
| Service Worker | Workbox | Offline caching, background sync |
| Backend runtime | Node.js 20 LTS | Shared JS ecosystem, async I/O suits SSE/webhooks |
| API framework | Express.js | Lightweight, well-understood, easy middleware composition |
| Database | PostgreSQL 15 | ACID transactions, JSON columns for flexible PHI, row-level security |
| Cache / sessions | Redis 7 | Sub-millisecond OTP lookups, distributed rate-limit counters, queue pubsub |
| Encryption | Node.js `crypto` (AES-256-GCM) | Native, no third-party for PHI encryption |
| Password hashing | bcrypt (cost factor 12) | Requirement 12.4 |
| JWT | `jsonwebtoken` | Stateless patient sessions |
| Payments | Paystack | Requirement 5 |
| SMS | Twilio / Hubtel (abstracted) | Requirement 14 |
| ORM | Prisma | Type-safe queries, easy migrations |
| Real-time updates | Server-Sent Events (SSE) | One-directional queue updates; simpler than WebSockets for this use-case |
| Containerisation | Docker + Docker Compose | Dev/prod parity |
| CI/CD | GitHub Actions | Automated test + lint + deploy |

### Deployment Topology

```mermaid
graph LR
    CDN[CDN / Edge Cache\nCloudflare] --> NGINX[Nginx Reverse Proxy\nSSL Termination]
    NGINX --> NODE[Node.js App Cluster\nPM2]
    NODE --> PG
    NODE --> REDIS
```

All services are co-located in a single Node.js monolith during initial deployment (modular monolith). The service boundaries are preserved in code so they can be extracted into microservices later without re-architecting the domain model.

---

## Components and Interfaces

### Auth Service

Responsibilities: registration, OTP generation & delivery, JWT issuance, brute-force protection.

```
POST /api/auth/register          — create patient account
POST /api/auth/otp/request       — generate & send OTP
POST /api/auth/otp/verify        — verify OTP, issue JWT
```

### NHIS Validator

A pure validation module (no HTTP endpoints). Exported as `validateNhisNumber(value: string): ValidationResult`. Used by Auth Service during registration.

### Booking Service

Responsibilities: doctor listing, slot availability, booking lifecycle, medical information storage.

```
GET  /api/booking/doctors                      — list active doctors
GET  /api/booking/doctors/:id/slots            — available slots (next 14 days)
POST /api/booking/bookings                     — create booking + hold slot
PUT  /api/booking/bookings/:id/medical-info    — submit PHI form
GET  /api/booking/bookings/:id                 — get booking detail (patient-scoped)
```

### Payment Service

Responsibilities: Paystack session initiation, webhook/callback verification, booking status update.

```
POST /api/payment/initiate        — initiate Paystack session
POST /api/payment/verify/:ref     — verify transaction (called after redirect)
POST /api/payment/webhook         — Paystack server-to-server callback
```

### Queue Service

Responsibilities: queue token assignment, queue position calculation, SSE stream.

```
GET  /api/queue/my-queue          — patient's current queue position + ETA
GET  /api/queue/stream            — SSE endpoint for live queue updates
GET  /api/queue/history           — paginated booking history
```

### SMS Service

Internal module only (no public endpoints). Interface:

```typescript
interface SmsPayload {
  to: string;      // E.164
  body: string;
  bookingId: string;
}

interface SmsResult {
  success: boolean;
  provider: 'twilio' | 'hubtel';
  externalMessageId?: string;
  error?: string;
}

function sendSms(payload: SmsPayload): Promise<SmsResult>
```

### Admin Service

Responsibilities: admin authentication (2FA), booking dashboard, queue management, report export.

```
POST /api/admin/auth/login          — email + password
POST /api/admin/auth/2fa/verify     — TOTP verification, issue session
GET  /api/admin/bookings            — today's bookings (filterable)
GET  /api/admin/bookings/:id        — full booking + PHI
PUT  /api/admin/bookings/:id/status — update appointment status
PUT  /api/admin/bookings/:id/notes  — add/update doctor notes
PUT  /api/admin/bookings/:id/reschedule — reschedule to new slot
GET  /api/admin/reports/export      — generate CSV or PDF report
```

### API Gateway (Nginx + Express middleware)

- TLS termination and HTTP → HTTPS redirect (301)
- JWT authentication middleware (patient routes)
- Admin session authentication middleware
- Rate limiting: 10 OTP requests per phone per hour (Redis sliding window)
- Request logging (excluding OTP values — Requirement 2.7)

---

## Data Models

### Entity Relationship Diagram

```mermaid
erDiagram
    PATIENTS {
        uuid id PK
        varchar full_name
        varchar phone_number UK
        text nhis_number_enc
        varchar role
        timestamptz created_at
    }
    ADMINS {
        uuid id PK
        varchar email UK
        varchar password_hash
        varchar totp_secret_enc
        varchar role
        int failed_login_count
        timestamptz locked_until
        timestamptz created_at
    }
    DOCTORS {
        uuid id PK
        varchar name
        varchar specialisation
        varchar status
        timestamptz created_at
    }
    SLOTS {
        uuid id PK
        uuid doctor_id FK
        date slot_date
        time slot_time
        int max_capacity
        int confirmed_count
        varchar hold_status
        uuid held_by_booking FK
        timestamptz hold_expires_at
        timestamptz created_at
    }
    BOOKINGS {
        uuid id PK
        uuid patient_id FK
        uuid slot_id FK
        uuid doctor_id FK
        varchar queue_token
        varchar payment_status
        varchar appointment_status
        varchar paystack_ref
        numeric amount_ghs
        timestamptz paid_at
        varchar sms_status
        timestamptz created_at
        timestamptz updated_at
    }
    MEDICAL_INFO {
        uuid id PK
        uuid booking_id FK
        int age
        varchar gender
        text symptoms_enc
        jsonb symptom_checklist
        text allergies_enc
        text medications_enc
        text emergency_name_enc
        text emergency_phone_enc
        text doctor_notes_enc
        timestamptz created_at
        timestamptz updated_at
    }
    AUDIT_LOGS {
        uuid id PK
        varchar action_type
        uuid actor_id
        varchar actor_role
        varchar resource_type
        varchar resource_id
        inet ip_address
        jsonb metadata
        timestamptz created_at
    }
    SMS_LOGS {
        uuid id PK
        uuid booking_id FK
        varchar provider
        varchar external_id
        varchar status
        int attempt_count
        timestamptz last_attempted_at
        timestamptz created_at
    }

    PATIENTS ||--o{ BOOKINGS : "places"
    DOCTORS  ||--o{ SLOTS    : "has"
    SLOTS    ||--o{ BOOKINGS : "fills"
    BOOKINGS ||--|| MEDICAL_INFO : "has"
    BOOKINGS ||--o{ SMS_LOGS : "generates"
    DOCTORS  ||--o{ BOOKINGS : "assigned to"
```

### Key Design Decisions

**PHI Encryption at rest** — All sensitive columns (`nhis_number_enc`, `symptoms_enc`, `allergies_enc`, `medications_enc`, `emergency_name_enc`, `emergency_phone_enc`, `doctor_notes_enc`, `totp_secret_enc`) are encrypted with AES-256-GCM before being written to the database. Each encrypted value is stored as `iv:authTag:ciphertext` (base64). The application-level encryption key is stored in an environment variable and never logged.

**Append-only Audit Log** — The `audit_logs` table has no `UPDATE` or `DELETE` grants. A PostgreSQL trigger prevents row modification after insertion.

**Queue Token** — Assigned at the time of payment confirmation. Format: sequential integer per `(doctor_id, slot_date)`. Stored as `varchar` so it can be rendered as `#12` in UI.

**Slot Hold Mechanism** — When a patient reaches the payment step, the slot row is updated with `hold_status = 'held'`, `held_by_booking`, and `hold_expires_at = NOW() + 15 minutes`. A background job (cron every 1 minute) releases expired holds.

---

## API Design

### Authentication Flow

```mermaid
sequenceDiagram
    Patient->>Auth: POST /auth/register (name, phone, nhis)
    Auth->>NHIS_Validator: validateNhisNumber(nhis)
    NHIS_Validator-->>Auth: valid/invalid
    Auth->>DB: INSERT patient (nhis encrypted)
    Auth-->>Patient: 201 Created

    Patient->>Auth: POST /auth/otp/request (phone)
    Auth->>Redis: SET otp:{phone} = {otp, attempts=0} EX 600
    Auth->>SMS: sendSms(phone, otp)
    Auth-->>Patient: 200 OK

    Patient->>Auth: POST /auth/otp/verify (phone, otp)
    Auth->>Redis: GET otp:{phone}
    Auth->>Redis: DEL otp:{phone}  (invalidate immediately)
    Auth-->>Patient: 200 {jwt}
```

### Payment Flow

```mermaid
sequenceDiagram
    Patient->>Booking: POST /booking/bookings (slotId)
    Booking->>DB: hold slot, create booking (status=pending)
    Booking-->>Patient: {bookingId, feeAmountGhs}

    Patient->>Booking: PUT /booking/bookings/:id/medical-info
    Booking->>DB: store encrypted PHI
    Booking-->>Patient: 200 OK

    Patient->>Payment: POST /payment/initiate (bookingId)
    Payment->>Paystack: Initialize transaction
    Paystack-->>Payment: {authorizationUrl, reference}
    Payment-->>Patient: {checkoutUrl}

    Paystack->>Payment: POST /payment/webhook (event=charge.success)
    Payment->>Paystack: GET /transaction/verify/:reference
    Paystack-->>Payment: {status: success}
    Payment->>DB: mark booking confirmed
    Payment->>Queue: assignQueueToken(bookingId)
    Queue->>SMS: sendConfirmationSms(bookingId)
    Queue-->>Patient: SSE event: queue_confirmed
```

### Real-Time Queue Updates (SSE)

```
GET /api/queue/stream
Authorization: Bearer <jwt>

Response: text/event-stream
event: queue_update
data: {"queuePosition":3,"estimatedWaitMinutes":45,"status":"confirmed"}
```

The server broadcasts queue update events to all connected patients whenever:
- An admin changes a booking status
- A patient ahead in the queue completes their appointment
- The estimated wait time is recalculated (every 30 seconds maximum per Requirement 7.4)

Redis Pub/Sub is used to fan out queue change events from the admin service to all Queue Service SSE connections.

### Error Response Format

All API errors follow a consistent envelope:

```json
{
  "error": {
    "code": "OTP_EXPIRED",
    "message": "The OTP has expired. Please request a new one.",
    "field": null
  }
}
```

Standard error codes: `VALIDATION_ERROR`, `DUPLICATE_PHONE`, `INVALID_NHIS_FORMAT`, `OTP_EXPIRED`, `OTP_ALREADY_USED`, `OTP_RATE_LIMITED`, `ACCOUNT_LOCKED`, `SLOT_UNAVAILABLE`, `PAYMENT_FAILED`, `UNAUTHORIZED`, `FORBIDDEN`, `NOT_FOUND`, `SERVER_ERROR`.

---

## Data Models (TypeScript Interfaces)

```typescript
// Patient account
interface Patient {
  id: string;            // UUID
  fullName: string;
  phoneNumber: string;   // E.164
  nhisNumberEnc: string; // AES-256-GCM encrypted
  role: 'patient';
  createdAt: Date;
}

// Doctor
interface Doctor {
  id: string;
  name: string;
  specialisation: string;
  status: 'active' | 'inactive';
}

// Appointment slot
interface Slot {
  id: string;
  doctorId: string;
  slotDate: string;      // ISO date
  slotTime: string;      // HH:mm
  maxCapacity: number;
  confirmedCount: number;
  holdStatus: 'available' | 'held' | 'full';
  heldByBookingId?: string;
  holdExpiresAt?: Date;
}

// Booking
interface Booking {
  id: string;
  patientId: string;
  slotId: string;
  doctorId: string;
  queueToken?: string;
  paymentStatus: 'pending' | 'paid' | 'payment_failed' | 'refunded';
  appointmentStatus: 'waiting' | 'with_doctor' | 'completed' | 'no_show';
  paystackRef?: string;
  amountGhs?: number;
  paidAt?: Date;
  smsStatus: 'pending' | 'sent' | 'failed';
  createdAt: Date;
  updatedAt: Date;
}

// Medical / PHI information (all sensitive fields encrypted before DB write)
interface MedicalInfo {
  id: string;
  bookingId: string;
  age: number;           // 0–120
  gender: string;
  symptomsEnc: string;   // encrypted free-text (≤500 chars)
  symptomChecklist: string[]; // up to 20 values
  allergiesEnc: string;  // encrypted (≤300 chars)
  medicationsEnc: string;// encrypted (≤300 chars)
  emergencyNameEnc: string;
  emergencyPhoneEnc: string;
  doctorNotesEnc?: string; // encrypted (≤2000 chars)
}

// OTP record stored in Redis
interface OtpRecord {
  otp: string;            // 6-digit, hashed with bcrypt before storage
  attempts: number;
  expiresAt: number;      // Unix timestamp
  lockedUntil?: number;
}

// Audit log entry
interface AuditLogEntry {
  id: string;
  actionType: string;
  actorId: string;
  actorRole: string;
  resourceType: string;
  resourceId: string;
  ipAddress: string;
  metadata: Record<string, unknown>;
  createdAt: Date;
}
```

---

## Encryption Design

### PHI Encryption Helper

```typescript
// lib/encryption.ts
import { randomBytes, createCipheriv, createDecipheriv } from 'crypto';

const ALGORITHM = 'aes-256-gcm';
const KEY = Buffer.from(process.env.PHI_ENCRYPTION_KEY!, 'hex'); // 32 bytes

export function encrypt(plaintext: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv(ALGORITHM, KEY, iv);
  const encrypted = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const authTag = cipher.getAuthTag();
  return `${iv.toString('base64')}:${authTag.toString('base64')}:${encrypted.toString('base64')}`;
}

export function decrypt(stored: string): string {
  const [ivB64, tagB64, dataB64] = stored.split(':');
  const decipher = createDecipheriv(ALGORITHM, KEY, Buffer.from(ivB64, 'base64'));
  decipher.setAuthTag(Buffer.from(tagB64, 'base64'));
  return decipher.update(Buffer.from(dataB64, 'base64')) + decipher.final('utf8');
}
```

All PHI fields are passed through `encrypt()` before `INSERT`/`UPDATE` and through `decrypt()` after `SELECT`. The encryption key is never logged or exposed in API responses.

---

## Frontend Architecture

### Bundle Strategy (Requirement 13.3 — ≤200 KB gzipped)

```
src/
  pages/
    Register.tsx          ~8 KB
    Login.tsx             ~6 KB
    BookingFlow.tsx       ~20 KB  (lazy loaded)
    QueueDashboard.tsx    ~15 KB  (lazy loaded + SW cached)
    admin/
      AdminLogin.tsx      ~6 KB
      AdminDashboard.tsx  ~25 KB  (lazy loaded, admin bundle)
  components/
    ...shared UI          ~30 KB
  lib/
    api.ts                ~5 KB
    encryption.ts         ~2 KB (client-side OTP only)
  sw/
    queue-sw.ts           ~5 KB  (Workbox service worker)
```

Vite code-splitting ensures the booking flow and admin panel are loaded on-demand. The critical path (register + login) stays under 50 KB gzipped.

### Service Worker (Workbox)

Strategy: **StaleWhileRevalidate** for queue page assets, **NetworkFirst** for API calls, **CacheFirst** for static assets.

On first successful load of the queue tracking page, the service worker pre-caches the HTML shell, JS bundle, and CSS. Queue position data is cached in `localStorage` so it survives a service worker cache miss.

Offline banner is shown when `navigator.onLine === false` or a network request times out after 5 seconds (Requirement 13.5).

---

## NHIS Number Validation

The `NHIS_Validator` module enforces the format `GH-NNN-NNNNNN`:

```typescript
// lib/nhisValidator.ts
const NHIS_REGEX = /^GH-\d{3}-\d{6}$/;

interface ValidationResult {
  valid: boolean;
  error?: string;
}

export function validateNhisNumber(value: string): ValidationResult {
  if (!value || typeof value !== 'string') {
    return { valid: false, error: 'NHIS number is required.' };
  }
  if (!NHIS_REGEX.test(value.trim())) {
    return {
      valid: false,
      error: 'NHIS number must be in the format GH-NNN-NNNNNN (e.g., GH-001-123456).'
    };
  }
  return { valid: true };
}
```

Validation runs on both the frontend (immediate feedback) and backend (authoritative check before DB write).

---

## SMS Abstraction Layer

```typescript
// lib/sms/smsService.ts
interface SmsProvider {
  send(to: string, body: string): Promise<{ externalId: string }>;
}

class TwilioProvider implements SmsProvider { ... }
class HubtelProvider implements SmsProvider { ... }

function createProvider(): SmsProvider {
  const p = process.env.SMS_PROVIDER;
  if (p === 'twilio') return new TwilioProvider();
  if (p === 'hubtel') return new HubtelProvider();
  throw new Error(`Invalid or missing SMS_PROVIDER: "${p}". Must be "twilio" or "hubtel".`);
}

// Instantiated at startup — throws if misconfigured (Requirement 14.5)
export const smsProvider = createProvider();
```

The retry logic (3 attempts at 60-second intervals, Requirement 6.4) is implemented as a job queue using Bull + Redis:

```
SMS job created → attempt 1 → failure → delay 60s → attempt 2 → failure → delay 60s → attempt 3 → failure → mark failed
```

---

## Queue Token Assignment

Queue tokens are assigned at booking confirmation time:

```typescript
async function assignQueueToken(bookingId: string, tx: PrismaTransaction): Promise<string> {
  const booking = await tx.booking.findUniqueOrThrow({ where: { id: bookingId }, include: { slot: true } });
  const count = await tx.booking.count({
    where: {
      doctorId: booking.doctorId,
      slot: { slotDate: booking.slot.slotDate },
      paymentStatus: 'paid',
    }
  });
  const token = String(count + 1); // "1", "2", ... "12"
  await tx.booking.update({ where: { id: bookingId }, data: { queueToken: token } });
  return token;
}
```

The assignment runs inside the same database transaction as the payment confirmation to prevent duplicate tokens under concurrent confirmations.

---

## Correctness Properties

*A property is a characteristic or behavior that should hold true across all valid executions of a system — essentially, a formal statement about what the system should do. Properties serve as the bridge between human-readable specifications and machine-verifiable correctness guarantees.*

