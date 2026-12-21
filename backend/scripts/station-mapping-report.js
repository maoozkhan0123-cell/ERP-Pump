/* Read-only inventory of legacy stations before legal-company mapping.
 * Run with DATABASE_URL set to a read-only database credential where possible.
 * This script never writes to the database. Output contains business data;
 * store it privately and do not commit it to Git.
 */
const { PrismaClient } = require('@prisma/client');
const db = new PrismaClient();

async function main() {
  const stations = await db.station.findMany({
    select: { id: true, code: true, name: true, ntn: true, address: true },
    orderBy: { code: 'asc' },
  });
  const rows = [];
  for (const station of stations) {
    const stationId = station.id;
    const [accounts, journals, journalLines, products, tanks, attachments, files, audit, users, totals] = await Promise.all([
      db.account.count({ where: { stationId } }),
      db.journal.count({ where: { stationId } }),
      db.journalLine.count({ where: { stationId } }),
      db.product.count({ where: { stationId } }),
      db.tank.count({ where: { stationId } }),
      db.accountAttachment.count({ where: { stationId } }),
      db.storedFile.count({ where: { stationId } }),
      db.auditLog.count({ where: { stationId } }),
      db.userStation.count({ where: { stationId } }),
      db.journalLine.aggregate({ where: { stationId }, _sum: { debit: true, credit: true } }),
    ]);
    rows.push({
      ...station, counts: { accounts, journals, journalLines, products, tanks, attachments, files, audit, users },
      totalDebits: totals._sum.debit?.toString() ?? '0',
      totalCredits: totals._sum.credit?.toString() ?? '0',
      proposedWorkspace: null, proposedCompany: null, proposedBranch: null,
    });
  }
  process.stdout.write(JSON.stringify({ generatedAt: new Date().toISOString(), stations: rows }, null, 2) + '\n');
}

main().catch((error) => { process.stderr.write(`${error.message}\n`); process.exitCode = 1; })
  .finally(async () => { await db.$disconnect(); });
