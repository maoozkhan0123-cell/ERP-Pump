/**
 * Starts the bundled PostgreSQL server (no Docker / no system install needed).
 * Data lives in backend/.pgdata. Port 5434, user postgres / password postgres.
 * To use your own PostgreSQL instead, just change DATABASE_URL in .env and skip this script.
 */
const path = require('path');
const fs = require('fs');
const EmbeddedPostgres = require('embedded-postgres').default;

const dataDir = path.join(__dirname, '..', '.pgdata');
const pg = new EmbeddedPostgres({
  databaseDir: dataDir,
  user: 'postgres',
  password: 'postgres',
  port: 5434,
  persistent: true,
});

(async () => {
  const fresh = !fs.existsSync(path.join(dataDir, 'PG_VERSION'));
  if (fresh) {
    console.log('Initialising database cluster in', dataDir);
    await pg.initialise();
  }
  await pg.start();
  if (fresh) {
    await pg.createDatabase('petrol_pump_erp');
    await pg.createDatabase('petrol_pump_erp_test');
  }
  console.log('PostgreSQL ready on port 5434');
  const stop = async () => { await pg.stop(); process.exit(0); };
  process.on('SIGINT', stop);
  process.on('SIGTERM', stop);
})().catch((e) => { console.error(e); process.exit(1); });
