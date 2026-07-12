/**
 * Environment variable validation.
 * Throws at startup if any required variable is absent or malformed.
 * Import this module before any other to ensure config is valid.
 */
import { z } from 'zod';
import dotenv from 'dotenv';

dotenv.config();

const envSchema = z.object({
  // App
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().positive().default(4000),

  // Database
  DATABASE_URL: z.string().url('DATABASE_URL must be a valid connection string'),

  // Redis
  REDIS_URL: z.string().min(1, 'REDIS_URL is required'),

  // PHI encryption key: must be 64 hex chars = 32 bytes
  PHI_ENCRYPTION_KEY: z
    .string()
    .regex(/^[0-9a-fA-F]{64}$/, 'PHI_ENCRYPTION_KEY must be a 64-character hex string (32 bytes)'),

  // JWT
  JWT_SECRET: z.string().min(32, 'JWT_SECRET must be at least 32 characters'),
  JWT_EXPIRES_IN: z.string().default('24h'),

  // Admin session
  ADMIN_SESSION_SECRET: z.string().min(32, 'ADMIN_SESSION_SECRET must be at least 32 characters'),
  ADMIN_SESSION_EXPIRES_IN: z.string().default('8h'),

  // Paystack
  PAYSTACK_SECRET_KEY: z.string().min(1, 'PAYSTACK_SECRET_KEY is required'),
  PAYSTACK_PUBLIC_KEY: z.string().min(1, 'PAYSTACK_PUBLIC_KEY is required'),
  PAYSTACK_WEBHOOK_SECRET: z.string().min(1, 'PAYSTACK_WEBHOOK_SECRET is required'),

  // SMS — Hubtel
  HUBTEL_CLIENT_ID: z.string().min(1, 'HUBTEL_CLIENT_ID is required'),
  HUBTEL_CLIENT_SECRET: z.string().min(1, 'HUBTEL_CLIENT_SECRET is required'),
  HUBTEL_SENDER_ID: z.string().min(1, 'HUBTEL_SENDER_ID is required'),

  // SMS — Twilio
  TWILIO_ACCOUNT_SID: z.string().min(1, 'TWILIO_ACCOUNT_SID is required'),
  TWILIO_AUTH_TOKEN: z.string().min(1, 'TWILIO_AUTH_TOKEN is required'),
  TWILIO_FROM: z
    .string()
    .regex(/^\+[1-9]\d{6,14}$/, 'TWILIO_FROM must be an E.164 phone number'),

  // CORS
  FRONTEND_URL: z.string().url('FRONTEND_URL must be a valid URL').default('http://localhost:3000'),

  // Clinic
  CLINIC_LOCATION_NAME: z.string().default('Hotel Clinic'),
  AVG_CONSULTATION_MINUTES: z.coerce.number().int().min(1).max(120).default(15),
});

const parsed = envSchema.safeParse(process.env);

if (!parsed.success) {
  const issues = parsed.error.issues
    .map((i) => `  • ${i.path.join('.')}: ${i.message}`)
    .join('\n');
  console.error(`\n[Config] Invalid environment variables:\n${issues}\n`);
  process.exit(1);
}

export const env = parsed.data;
export type Env = typeof env;
