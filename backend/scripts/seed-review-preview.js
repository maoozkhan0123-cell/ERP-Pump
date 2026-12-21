/** Seed ONLY a freshly generated preview database. Never run this against the live database. */
const { spawnSync } = require('child_process');
const { PrismaClient } = require('@prisma/client');
const fs = require('fs');
const path = require('path');
const { DEFAULT_MODULES } = require('../dist/organizations/module-registry');
const { BusinessErpService } = require('../dist/organizations/business-erp.service');

const sessionDir = process.argv[2];
if (!sessionDir || !fs.existsSync(path.join(sessionDir, 'session.json'))) throw new Error('Preview session directory required');
const session = JSON.parse(fs.readFileSync(path.join(sessionDir, 'session.json'), 'utf8'));
const config = Object.fromEntries(fs.readFileSync(path.join(sessionDir, '.env'), 'utf8').split(/\r?\n/).filter((line) => line.includes('=') && !line.startsWith('#')).map((line) => {
  const index = line.indexOf('=');
  return [line.slice(0, index), line.slice(index + 1).replace(/^"|"$/g, '')];
}));
const url = new URL(config.DATABASE_URL);
if (url.hostname !== '127.0.0.1' || url.port !== '5434' || url.pathname.slice(1) !== session.database || url.username !== session.role || !session.database.startsWith('pumperp_preview_') || !session.role.startsWith('pumperp_review_')) {
  throw new Error('Refusing to seed a non-preview database');
}
const env = { ...process.env, ...config };
const backendDir = path.join(__dirname, '..');

function run(label, cli, args) {
  const result = spawnSync(process.execPath, [cli, ...args], { cwd: backendDir, env, encoding: 'utf8', maxBuffer: 10 * 1024 * 1024 });
  const log = path.join(sessionDir, `${label}.log`);
  fs.writeFileSync(log, `${result.stdout || ''}\n${result.stderr || ''}`, { mode: 0o600 });
  if (result.error || result.status !== 0) throw new Error(`${label} failed. See the session log.`);
  console.log(`${label}: complete`);
}

async function main() {
  const prismaCli = path.join(path.dirname(require.resolve('prisma/package.json')), 'build', 'index.js');
  const tsNodeCli = require.resolve('ts-node/dist/bin.js');
  run('migrate', prismaCli, ['migrate', 'deploy']);
  run('pump-demo', tsNodeCli, ['--transpile-only', 'prisma/seed.ts']);
  run('four-businesses', tsNodeCli, ['--transpile-only', 'scripts/seed-four-businesses.ts']);

  const prisma = new PrismaClient({ datasources: { db: { url: config.DATABASE_URL } } });
  try {
    const admin = await prisma.user.findUniqueOrThrow({ where: { username: 'admin' } });
    const workspace = await prisma.workspace.findFirstOrThrow({ where: { ownerId: admin.id } });
    const accountService = new BusinessErpService(prisma, null);
    const extras = [
      { businessType: 'RETAIL', name: 'Demo Retail Store' },
      { businessType: 'WHOLESALE', name: 'Demo Wholesale Business' },
      { businessType: 'SERVICES', name: 'Demo Services Business' },
    ];
    for (const extra of extras) {
      await prisma.$transaction(async (tx) => {
        const company = await tx.company.create({ data: {
          workspaceId: workspace.id, businessType: extra.businessType, name: extra.name, legalName: extra.name,
          currency: 'PKR', timezone: 'Asia/Karachi', fiscalStartMonth: 7,
          enabledModules: DEFAULT_MODULES[extra.businessType],
        } });
        const branch = await tx.branch.create({ data: { companyId: company.id, code: 'MAIN', name: 'Demo Main Branch' } });
        await tx.companyMembership.create({ data: { companyId: company.id, userId: admin.id, role: 'ADMIN' } });
        await tx.branchMembership.create({ data: { branchId: branch.id, userId: admin.id } });
        await accountService.seedCompanyAccounts(tx, company.id, extra.businessType);
      });
    }

    const samples = {
      AUTO_PARTS: { sku: 'DEMO-BRAKE-01', name: 'Demo Brake Pad', category: 'Spare Parts' },
      ASPHALT_PLANT: { sku: 'DEMO-BITUMEN-01', name: 'Demo Bitumen', category: 'Raw Material' },
      RETAIL: { sku: 'DEMO-RETAIL-01', name: 'Demo Retail Item', category: 'General' },
      WHOLESALE: { sku: 'DEMO-WHOLESALE-01', name: 'Demo Bulk Item', category: 'General' },
    };
    const companies = await prisma.company.findMany({ include: { branches: true } });
    for (const company of companies) {
      const sample = samples[company.businessType];
      if (sample) await prisma.businessItem.create({ data: { companyId: company.id, ...sample } });
      const jobKind = company.businessType === 'ASPHALT_PLANT' ? 'BATCH_MIX' : ['CONTRACTOR', 'SERVICES'].includes(company.businessType) ? 'PROJECT' : null;
      if (jobKind) await prisma.businessJob.create({ data: {
        companyId: company.id, branchId: company.branches[0].id, kind: jobKind,
        code: 'DEMO-001', name: jobKind === 'BATCH_MIX' ? 'Demo Mix Order' : 'Demo Project',
        startDate: new Date('2026-12-01T00:00:00Z'),
      } });
    }
    console.log(`businesses: ${companies.length} demo-only businesses ready`);
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((error) => {
  console.error('Preview seed failed:', error.message);
  process.exitCode = 1;
});
