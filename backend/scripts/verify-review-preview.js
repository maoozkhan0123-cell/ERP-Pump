/** Confirm the review database role cannot read the live ERP tables. */
const { PrismaClient } = require('@prisma/client');
const fs = require('fs');
const path = require('path');

const sessionDir = process.argv[2];
if (!sessionDir) throw new Error('Preview session directory required');
const lines = fs.readFileSync(path.join(sessionDir, '.env'), 'utf8').split(/\r?\n/);
const databaseLine = lines.find((line) => line.startsWith('DATABASE_URL='));
const url = new URL(databaseLine.slice('DATABASE_URL='.length).replace(/^"|"$/g, ''));
if (!url.pathname.slice(1).startsWith('pumperp_preview_') || !url.username.startsWith('pumperp_review_') || url.hostname !== '127.0.0.1') {
  throw new Error('Invalid preview database scope');
}

async function main() {
  const preview = new PrismaClient({ datasources: { db: { url: url.toString() } } });
  try {
    const [{ database, role }] = await preview.$queryRawUnsafe('SELECT current_database() AS database, current_user AS role');
    if (database !== url.pathname.slice(1) || role !== url.username) throw new Error('Preview database identity mismatch');
    const count = await preview.company.count();
    if (count !== 7) throw new Error(`Expected seven demo businesses, found ${count}`);
    console.log(`Preview database verified: ${count} demo businesses, dedicated role`);
  } finally {
    await preview.$disconnect();
  }

  const liveUrl = new URL(url.toString());
  liveUrl.pathname = '/petrol_pump_erp';
  const live = new PrismaClient({ datasources: { db: { url: liveUrl.toString() } } });
  try {
    await live.$queryRawUnsafe('SELECT id FROM "User" LIMIT 1');
    throw new Error('Preview role unexpectedly read a live ERP table');
  } catch (error) {
    if (error.message === 'Preview role unexpectedly read a live ERP table') throw error;
    console.log('Preview role blocked from live ERP tables');
  } finally {
    await live.$disconnect();
  }
}

main().catch((error) => {
  console.error('Preview isolation failed:', error.message);
  process.exitCode = 1;
});
