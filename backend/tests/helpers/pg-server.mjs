// Standalone helper: starts a temporary PostgreSQL for the integration tests.
// Run by tests/integration/api.test.ts as a child process (embedded-postgres is ESM only).
import fs from 'fs';
import EmbeddedPostgres from 'embedded-postgres';

const [dataDir, portArg, dbName] = process.argv.slice(2);
const port = Number(portArg);

async function main() {
  if (dataDir && fs.existsSync(dataDir)) fs.rmSync(dataDir, { recursive: true, force: true });
  const pg = new EmbeddedPostgres({
    databaseDir: dataDir,
    user: 'postgres',
    password: 'postgres',
    port,
    persistent: true,
  });
  await pg.initialise();
  await pg.start();
  await pg.createDatabase(dbName);
  process.stdout.write('PG_READY\n');

  const stop = async () => {
    try {
      await pg.stop();
    } catch {
      // ignore shutdown errors
    }
    process.exit(0);
  };
  process.on('SIGTERM', () => void stop());
  process.on('SIGINT', () => void stop());
  setInterval(() => undefined, 1 << 30);
}

main().catch((error) => {
  process.stderr.write(`PG_FAILED ${error instanceof Error ? error.message : String(error)}\n`);
  process.exit(1);
});
