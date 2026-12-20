import express, { type NextFunction, type Request, type Response } from 'express';
import cors from 'cors';
import helmet from 'helmet';
import multer from 'multer';
import pinoHttp from 'pino-http';
import swaggerUi from 'swagger-ui-express';
import { ZodError } from 'zod';
import { Prisma } from '@prisma/client';
import { corsOrigins, isProduction, isTest } from './config/env';
import { AppError, isAppError } from './lib/errors';
import { logger } from './lib/logger';
import { authRouter } from './routes/auth';
import { callsRouter } from './routes/calls';
import { chatsRouter } from './routes/chats';
import { mediaRouter, serveLocalUpload } from './routes/media';
import { messagesRouter } from './routes/messages';
import { notesRouter } from './routes/notes';
import { notificationsRouter } from './routes/notifications';
import { searchRouter } from './routes/search';
import { gifsRouter, stickersRouter } from './routes/stickers';
import { storiesRouter } from './routes/stories';
import { usersRouter } from './routes/users';
import { openApiDocument } from './openapi';

export function createApp(): express.Express {
  const app = express();
  app.set('trust proxy', 1);
  app.disable('x-powered-by');

  app.use(
    helmet({
      contentSecurityPolicy: false,
      crossOriginResourcePolicy: { policy: 'cross-origin' },
    }),
  );

  const origins = corsOrigins();
  app.use(
    cors({
      origin: origins === '*' ? true : origins,
      methods: ['GET', 'POST', 'PATCH', 'PUT', 'DELETE', 'OPTIONS'],
      allowedHeaders: ['Content-Type', 'Authorization'],
      maxAge: 600,
    }),
  );

  if (!isTest) {
    app.use(
      pinoHttp({
        logger,
        autoLogging: { ignore: (req) => req.url === '/health' || req.url.startsWith('/api/docs') },
        serializers: {
          req(req: Request) {
            return { id: req.id, method: req.method, url: req.url.split('?')[0] };
          },
          res(res: Response) {
            return { statusCode: res.statusCode };
          },
        },
      }),
    );
  }

  app.use(express.json({ limit: '1mb' }));

  app.get('/health', (_req, res) => {
    res.json({ ok: true, service: 'chat-backend', time: new Date().toISOString() });
  });

  app.get('/api/openapi.json', (_req, res) => {
    res.json(openApiDocument);
  });
  app.use('/api/docs', swaggerUi.serve, swaggerUi.setup(openApiDocument, { customSiteTitle: 'Chat API documentation' }));

  app.get('/uploads/*', serveLocalUpload);

  app.use('/api/auth', authRouter);
  app.use('/api/users', usersRouter);
  app.use('/api/chats', chatsRouter);
  app.use('/api/messages', messagesRouter);
  app.use('/api/media', mediaRouter);
  app.use('/api/stickers', stickersRouter);
  app.use('/api/gifs', gifsRouter);
  app.use('/api/stories', storiesRouter);
  app.use('/api/notes', notesRouter);
  app.use('/api/calls', callsRouter);
  app.use('/api/notifications', notificationsRouter);
  app.use('/api/search', searchRouter);

  app.use((_req, _res, next) => {
    next(new AppError(404, 'NOT_FOUND', 'Route not found'));
  });

  app.use(errorHandler);
  return app;
}

/** Central error handler. Never leaks stack traces or sensitive data to clients. */
export function errorHandler(error: unknown, _req: Request, res: Response, _next: NextFunction): void {
  if (res.headersSent) return;

  if (isAppError(error)) {
    res.status(error.status).json({ error: { code: error.code, message: error.message, ...(error.details !== undefined && !isProduction ? { details: error.details } : {}) } });
    return;
  }
  if (error instanceof multer.MulterError) {
    if (error.code === 'LIMIT_FILE_SIZE') {
      res.status(413).json({ error: { code: 'UPLOAD_TOO_LARGE', message: 'The file is too large' } });
    } else {
      res.status(400).json({ error: { code: 'VALIDATION_ERROR', message: 'The upload could not be processed' } });
    }
    return;
  }
  if (error instanceof ZodError) {
    res.status(400).json({ error: { code: 'VALIDATION_ERROR', message: 'Invalid input', details: error.issues } });
    return;
  }
  if (error instanceof SyntaxError && 'status' in error && (error as SyntaxError & { status?: number }).status === 400) {
    res.status(400).json({ error: { code: 'VALIDATION_ERROR', message: 'Invalid JSON body' } });
    return;
  }
  if (error instanceof Prisma.PrismaClientKnownRequestError) {
    if (error.code === 'P2002') {
      res.status(409).json({ error: { code: 'CONFLICT', message: 'This already exists' } });
      return;
    }
    if (error.code === 'P2025') {
      res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Resource not found' } });
      return;
    }
  }

  logger.error({ err: error instanceof Error ? error.message : String(error), stack: error instanceof Error ? error.stack : undefined }, 'Unhandled request error');
  res.status(500).json({ error: { code: 'INTERNAL_ERROR', message: 'Something went wrong. Please try again.' } });
}
