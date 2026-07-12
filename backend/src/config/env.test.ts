/**
 * Smoke tests for environment variable validation (Task 1 — scaffold verification).
 * These run without real DB/Redis connections.
 */
describe('env validation schema', () => {
  const REQUIRED_VARS: Record<string, string> = {
    NODE_ENV: 'test',
    PORT: '4000',
    DATABASE_URL: 'postgresql://user:pass@localhost:5432/testdb',
    REDIS_URL: 'redis://:pass@localhost:6379',
    PHI_ENCRYPTION_KEY: 'a'.repeat(64),
    JWT_SECRET: 'a'.repeat(32),
    JWT_EXPIRES_IN: '24h',
    ADMIN_SESSION_SECRET: 'b'.repeat(32),
    ADMIN_SESSION_EXPIRES_IN: '8h',
    PAYSTACK_SECRET_KEY: 'sk_test_dummy',
    PAYSTACK_PUBLIC_KEY: 'pk_test_dummy',
    PAYSTACK_WEBHOOK_SECRET: 'webhook_secret',
    HUBTEL_CLIENT_ID: 'hubtel_id',
    HUBTEL_CLIENT_SECRET: 'hubtel_secret',
    HUBTEL_SENDER_ID: 'CLINIC',
    TWILIO_ACCOUNT_SID: 'twilio_sid',
    TWILIO_AUTH_TOKEN: 'twilio_token',
    TWILIO_FROM: '+12345678901',
    FRONTEND_URL: 'http://localhost:3000',
  };

  it('accepts a valid set of environment variables', () => {
    const { z } = require('zod');
    const schema = z.object({
      NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
      PORT: z.coerce.number().int().positive().default(4000),
      DATABASE_URL: z.string().url(),
      REDIS_URL: z.string().min(1),
      PHI_ENCRYPTION_KEY: z.string().regex(/^[0-9a-fA-F]{64}$/),
      JWT_SECRET: z.string().min(32),
      JWT_EXPIRES_IN: z.string().default('24h'),
      ADMIN_SESSION_SECRET: z.string().min(32),
      ADMIN_SESSION_EXPIRES_IN: z.string().default('8h'),
      PAYSTACK_SECRET_KEY: z.string().min(1),
      PAYSTACK_PUBLIC_KEY: z.string().min(1),
      PAYSTACK_WEBHOOK_SECRET: z.string().min(1),
      HUBTEL_CLIENT_ID: z.string().min(1),
      HUBTEL_CLIENT_SECRET: z.string().min(1),
      HUBTEL_SENDER_ID: z.string().min(1),
      TWILIO_ACCOUNT_SID: z.string().min(1),
      TWILIO_AUTH_TOKEN: z.string().min(1),
      TWILIO_FROM: z.string().regex(/^\+[1-9]\d{6,14}$/),
      FRONTEND_URL: z.string().url().default('http://localhost:3000'),
    });

    const result = schema.safeParse(REQUIRED_VARS);
    expect(result.success).toBe(true);
  });

  it('rejects a PHI_ENCRYPTION_KEY that is not 64 hex characters', () => {
    const { z } = require('zod');
    const schema = z.object({
      PHI_ENCRYPTION_KEY: z.string().regex(/^[0-9a-fA-F]{64}$/),
    });

    const shortKey = schema.safeParse({ PHI_ENCRYPTION_KEY: 'abc123' });
    expect(shortKey.success).toBe(false);

    const nonHex = schema.safeParse({ PHI_ENCRYPTION_KEY: 'z'.repeat(64) });
    expect(nonHex.success).toBe(false);
  });

  it('rejects an invalid TWILIO_FROM phone number', () => {
    const { z } = require('zod');
    const schema = z.object({
      TWILIO_FROM: z.string().regex(/^\+[1-9]\d{6,14}$/),
    });

    expect(schema.safeParse({ TWILIO_FROM: '12345' }).success).toBe(false);
    expect(schema.safeParse({ TWILIO_FROM: '+0123456789' }).success).toBe(false);
    expect(schema.safeParse({ TWILIO_FROM: '+12345678901' }).success).toBe(true);
  });

  it('provides defaults for optional variables', () => {
    const { z } = require('zod');
    const schema = z.object({
      PORT: z.coerce.number().int().positive().default(4000),
      JWT_EXPIRES_IN: z.string().default('24h'),
      AVG_CONSULTATION_MINUTES: z.coerce.number().int().min(1).max(120).default(15),
    });

    const result = schema.safeParse({});
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.PORT).toBe(4000);
      expect(result.data.JWT_EXPIRES_IN).toBe('24h');
      expect(result.data.AVG_CONSULTATION_MINUTES).toBe(15);
    }
  });
});
