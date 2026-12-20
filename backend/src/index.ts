import http from 'http';
import { createApp } from './app';
import { env } from './config/env';
import { logger } from './lib/logger';
import { prisma } from './lib/prisma';
import { closeStore } from './lib/store';
import { startJobs, stopJobs } from './jobs';
import { setIo } from './realtime/bus';
import { initSocket } from './realtime/socket';

async function main(): Promise<void> {
  try {
    await prisma.$connect();
    logger.info('Database connection established');
  } catch (error) {
    logger.warn({ err: error instanceof Error ? error.message : String(error) }, 'Database is not reachable yet; the server will start anyway');
  }

  const app = createApp();
  const server = http.createServer(app);
  const io = initSocket(server);
  const timers = startJobs();

  server.listen(env.PORT, '0.0.0.0', () => {
    logger.info({ port: env.PORT, env: env.NODE_ENV }, 'Chat backend is listening');
  });

  let shuttingDown = false;
  const shutdown = (signal: string): void => {
    if (shuttingDown) return;
    shuttingDown = true;
    logger.info({ signal }, 'Shutting down');
    stopJobs(timers);
    setIo(null);
    io.close();
    server.close(() => {
      void (async () => {
        await prisma.$disconnect().catch(() => undefined);
        await closeStore().catch(() => undefined);
        process.exit(0);
      })();
    });
    setTimeout(() => process.exit(1), 10_000).unref();
  };

  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));
}

main().catch((error: unknown) => {
  logger.fatal({ err: error instanceof Error ? error.message : String(error) }, 'Failed to start the server');
  process.exit(1);
});
