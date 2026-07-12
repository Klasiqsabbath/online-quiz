/**
 * Express application factory.
 * Separated from the HTTP server so the app can be imported in tests
 * without binding to a port.
 */
import express from 'express';
import helmet from 'helmet';
import cors from 'cors';
import compression from 'compression';
import cookieParser from 'cookie-parser';
import morgan from 'morgan';

import { env } from './config/env';
import { errorHandler } from './middleware/errorHandler';
import { notFoundHandler } from './middleware/notFoundHandler';
import adminRoutes from './routes/adminRoutes';

export function createApp() {
  const app = express();

  // ── Security headers ─────────────────────────────────────────────
  app.use(helmet());

  // ── CORS ─────────────────────────────────────────────────────────
  app.use(
    cors({
      origin: env.FRONTEND_URL,
      credentials: true,
      methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
      allowedHeaders: ['Content-Type', 'Authorization'],
    })
  );

  // ── Compression ──────────────────────────────────────────────────
  app.use(compression());

  // ── Body parsing ─────────────────────────────────────────────────
  app.use(express.json({ limit: '1mb' }));
  app.use(express.urlencoded({ extended: true, limit: '1mb' }));
  app.use(cookieParser());

  // ── Request logging (skip OTP body values per Requirement 2.7) ───
  if (env.NODE_ENV !== 'test') {
    app.use(
      morgan('combined', {
        skip: (_req, res) => res.statusCode < 400,
      })
    );
  }

  // ── Health check ─────────────────────────────────────────────────
  app.get('/health', (_req, res) => {
    res.json({ status: 'ok', timestamp: new Date().toISOString() });
  });

  // ── Admin routes (only confirmed bookings exposed) ─────────────────
  app.use('/api/admin', adminRoutes);

  // ── 404 + Error handling ──────────────────────────────────────────
  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}
