import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import cookieParser from 'cookie-parser';
import rateLimit from 'express-rate-limit';
import swaggerUi from 'swagger-ui-express';
import { env } from './config/env.js';
import { errorHandler } from './middleware/error.middleware.js';
import authRoutes from './modules/auth/auth.routes.js';
import institutionRoutes from './modules/institutions/institution.routes.js';
import userRoutes from './modules/users/user.routes.js';
import academicsRoutes from './modules/academics/academics.routes.js';
import peopleRoutes from './modules/academics/people.routes.js';
import attendanceRoutes from './modules/attendance/attendance.routes.js';
import excuseRoutes from './modules/excuses/excuse.routes.js';
import notificationRoutes from './modules/notifications/notification.routes.js';
import reportRoutes from './modules/reports/report.routes.js';

export function createApp() {
  const app = express();

  app.use(helmet({ crossOriginResourcePolicy: { policy: 'cross-origin' } }));
  app.use(
    cors({
      origin: env.clientUrl,
      credentials: true,
    })
  );
  app.use(cookieParser());
  app.use(express.json({ limit: '2mb' }));
  app.use(express.urlencoded({ extended: true }));

  if (env.nodeEnv !== 'test') {
    app.use(
      '/api/v1/auth',
      rateLimit({
        windowMs: 15 * 60 * 1000,
        max: 150,
        standardHeaders: true,
        legacyHeaders: false,
      })
    );
  }

  app.get('/api/v1/health', (_req, res) => {
    res.json({ success: true, service: 'ATTENDIFY API', status: 'healthy' });
  });

  // OpenAPI / Swagger UI
  const openApiSpec = {
    openapi: '3.0.0',
    info: {
      title: 'ATTENDIFY — College Attendance Management API',
      version: '1.0.0',
      description: 'REST API for ATTENDIFY MERN Attendance Management System',
    },
    servers: [{ url: '/api/v1' }],
    paths: {
      '/health': { get: { summary: 'Health check', responses: { 200: { description: 'OK' } } } },
      '/auth/login': { post: { summary: 'Authenticate user & issue HttpOnly cookies', responses: { 200: { description: 'OK' } } } },
      '/auth/me': { get: { summary: 'Get authenticated user & resolved permissions', responses: { 200: { description: 'OK' } } } },
      '/institutions': { get: { summary: 'List institutions (Super Admin)', responses: { 200: { description: 'OK' } } } },
      '/academics/overview': { get: { summary: 'Institution overview stats', responses: { 200: { description: 'OK' } } } },
      '/attendance/sessions': { get: { summary: 'List attendance sessions', responses: { 200: { description: 'OK' } } } },
      '/attendance/scanning/qr': { post: { summary: 'Process QR time-in / time-out scan', responses: { 200: { description: 'OK' } } } },
      '/attendance/manual': { post: { summary: 'Manual attendance / correction with audit trail', responses: { 200: { description: 'OK' } } } },
      '/excuses': { get: { summary: 'List excuse slips', responses: { 200: { description: 'OK' } } } },
      '/reports/export': { get: { summary: 'Export attendance report as CSV or XLSX', responses: { 200: { description: 'File download' } } } },
    },
  };
  app.use('/api/docs', swaggerUi.serve, swaggerUi.setup(openApiSpec));

  // API v1 Routes
  app.use('/api/v1/auth', authRoutes);
  app.use('/api/v1/institutions', institutionRoutes);
  app.use('/api/v1/users', userRoutes);
  app.use('/api/v1/academics', academicsRoutes);
  app.use('/api/v1/people', peopleRoutes);
  app.use('/api/v1/attendance', attendanceRoutes);
  app.use('/api/v1/excuses', excuseRoutes);
  app.use('/api/v1/notifications', notificationRoutes);
  app.use('/api/v1/reports', reportRoutes);

  app.use((_req, res) => {
    res.status(404).json({ success: false, code: 'NOT_FOUND', message: 'API endpoint not found' });
  });

  app.use(errorHandler);
  return app;
}
