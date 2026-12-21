/** Replace the temporary seed login with one preview-only reviewer login. */
const { PrismaClient } = require('@prisma/client');
const bcrypt = require('bcryptjs');
const { randomBytes } = require('crypto');
const fs = require('fs');
const path = require('path');

async function main() {
  const sessionDir = process.argv[2];
  if (!sessionDir) throw new Error('Preview session directory required');
  const envPath = path.join(sessionDir, '.env');
  const content = fs.readFileSync(envPath, 'utf8');
  const line = content.split(/\r?\n/).find((value) => value.startsWith('DATABASE_URL='));
  const databaseUrl = line.slice('DATABASE_URL='.length).replace(/^"|"$/g, '');
  const url = new URL(databaseUrl);
  if (!url.pathname.slice(1).startsWith('pumperp_preview_') || !url.username.startsWith('pumperp_review_') || url.hostname !== '127.0.0.1') throw new Error('Refusing to change a non-preview login');
  const prisma = new PrismaClient({ datasources: { db: { url: databaseUrl } } });
  try {
    if (await prisma.user.count() !== 1) throw new Error('Preview must have exactly one user');
    const password = randomBytes(20).toString('base64url');
    await prisma.user.update({ where: { username: 'admin' }, data: {
      username: 'preview_reviewer', name: 'Preview Reviewer', passwordHash: await bcrypt.hash(password, 12),
    } });
    fs.writeFileSync(path.join(sessionDir, 'credentials.json'), JSON.stringify({ username: 'preview_reviewer', password }, null, 2), { mode: 0o600 });
    fs.writeFileSync(envPath, content.split(/\r?\n/).filter((value) => !value.startsWith('SEED_ADMIN_PASSWORD=') && !value.startsWith('SEED_DEMO=')).join('\n'), { mode: 0o600 });
    console.log('Preview reviewer login ready; seed login replaced.');
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((error) => {
  console.error('Preview finalization failed:', error.message);
  process.exitCode = 1;
});
