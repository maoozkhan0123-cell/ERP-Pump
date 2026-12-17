/** Prepare the isolated test database before running the API acceptance tests. */
const { spawnSync } = require('node:child_process');
const path = require('node:path');

const databaseUrl = process.env.DATABASE_URL_TEST || 'postgresql://postgres:postgres@localhost:5434/petrol_pump_erp_test?schema=public';
let databaseName;
try {
  databaseName = decodeURIComponent(new URL(databaseUrl).pathname.slice(1));
} catch {
  console.error('DATABASE_URL_TEST must be a valid PostgreSQL URL.');
  process.exit(1);
}
if (!databaseName.endsWith('_test')) {
  console.error(`Refusing to run tests against ${databaseName}: the database name must end in _test.`);
  process.exit(1);
}

const env = { ...process.env, DATABASE_URL: databaseUrl, DATABASE_URL_TEST: databaseUrl };
const prismaCli = path.join(path.dirname(require.resolve('prisma/package.json')), 'build', 'index.js');
const jestCli = path.join(path.dirname(require.resolve('jest/package.json')), 'bin', 'jest.js');
for (const args of [[prismaCli, 'migrate', 'deploy'], [jestCli, '--runInBand', ...process.argv.slice(2)]]) {
  const result = spawnSync(process.execPath, args, { cwd: path.join(__dirname, '..'), env, stdio: 'inherit' });
  if (result.error) {
    console.error(result.error);
    process.exit(1);
  }
  if (result.status !== 0) process.exit(result.status || 1);
}
