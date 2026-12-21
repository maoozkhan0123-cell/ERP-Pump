/** Create an isolated, disposable review database on the bundled local PostgreSQL server. */
const { PrismaClient } = require('@prisma/client');
const { randomBytes } = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');

async function main() {
  const tag = randomBytes(4).toString('hex');
  const database = `pumperp_preview_${tag}`;
  const role = `pumperp_review_${tag}`;
  const password = randomBytes(24).toString('hex');
  const loginPassword = randomBytes(18).toString('base64url');
  const sessionDir = path.join(os.tmpdir(), 'pumperp-preview', `session-${tag}`);
  const admin = new PrismaClient({ datasources: { db: { url: 'postgresql://postgres:postgres@127.0.0.1:5434/postgres?schema=public' } } });
  let createdRole = false;
  try {
    await admin.$connect();
    await admin.$executeRawUnsafe(`CREATE ROLE ${role} WITH LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION PASSWORD '${password}'`);
    createdRole = true;
    await admin.$executeRawUnsafe(`CREATE DATABASE ${database} OWNER ${role}`);
    const url = `postgresql://${role}:${password}@127.0.0.1:5434/${database}?schema=public`;
    fs.mkdirSync(sessionDir, { recursive: true });
    fs.writeFileSync(path.join(sessionDir, '.env'), [
      `DATABASE_URL="${url}"`,
      `JWT_SECRET="${randomBytes(32).toString('hex')}"`,
      `JWT_REFRESH_SECRET="${randomBytes(32).toString('hex')}"`,
      'GROQ_API_KEY=""',
      'PORT=4100',
      'HOST=127.0.0.1',
      'FRONTEND_URL="http://127.0.0.1:3101"',
      'COOKIE_SECURE=true',
      'TRUST_PROXY=false',
      'TZ="Asia/Karachi"',
      'SEED_DEMO=true',
      `SEED_ADMIN_PASSWORD="${loginPassword}"`,
      '',
    ].join('\n'), { flag: 'wx', mode: 0o600 });
    fs.writeFileSync(path.join(sessionDir, 'session.json'), JSON.stringify({ database, role, sessionDir, username: 'preview_reviewer' }, null, 2), { flag: 'wx', mode: 0o600 });
    fs.writeFileSync(path.join(sessionDir, 'credentials.json'), JSON.stringify({ username: 'preview_reviewer', password: loginPassword }, null, 2), { flag: 'wx', mode: 0o600 });
    console.log(JSON.stringify({ database, role, sessionDir }));
  } catch (error) {
    if (createdRole) {
      try { await admin.$executeRawUnsafe(`DROP ROLE ${role}`); } catch { /* Database may already own it. */ }
    }
    throw error;
  } finally {
    await admin.$disconnect();
  }
}

main().catch((error) => {
  console.error('Could not create isolated preview:', error?.code || error?.message || 'unknown error');
  process.exitCode = 1;
});
