/** Read-only pump cash, control-account, and ownership inventory. Keep output private. */
const { PrismaClient, Prisma } = require('@prisma/client');
const db = new PrismaClient();
const D = (value) => new Prisma.Decimal(value ?? 0);
const amount = (value) => D(value).toFixed(2);

async function accountReconciliation(stationId, systemKey) {
  const account = await db.account.findFirst({ where: { stationId, systemKey } });
  if (!account) return null;
  const lines = await db.journalLine.findMany({
    where: { stationId, accountId: account.id },
    include: { journal: { select: { voucherRef: true, voucherType: true, sourceType: true, businessDate: true, narration: true } } },
    orderBy: [{ businessDate: 'asc' }, { journal: { date: 'asc' } }],
  });
  const opening = D(account.openingBalance).times(account.openingType === 'DR' ? 1 : -1);
  const movements = lines.map((line) => ({
    date: line.businessDate.toISOString().slice(0, 10),
    voucher: line.journal.voucherRef,
    type: line.journal.voucherType,
    source: line.journal.sourceType,
    debit: amount(line.debit), credit: amount(line.credit),
    net: amount(D(line.debit).minus(line.credit)),
  }));
  const closing = movements.reduce((sum, row) => sum.plus(row.net), opening);
  return { accountCode: account.code, opening: amount(opening), movements, closing: amount(closing) };
}

async function main() {
  const stations = await db.station.findMany({
    include: { branch: { include: { company: { select: { id: true, name: true, businessType: true } } } } },
    orderBy: { code: 'asc' },
  });
  const companies = await db.company.findMany({ where: { businessType: 'PETROL_PUMP' }, select: { id: true, name: true } });
  const result = [];
  for (const station of stations) {
    const cash = await accountReconciliation(station.id, 'CASH_IN_HAND');
    const pumpSalesControl = await accountReconciliation(station.id, 'PUMP_SALES_CONTROL');
    const latestCount = await db.denomination.findFirst({ where: { stationId: station.id }, orderBy: [{ businessDate: 'desc' }, { createdAt: 'desc' }] });
    result.push({
      station: { id: station.id, code: station.code, name: station.name },
      mappedCompany: station.branch ? { id: station.branch.company.id, name: station.branch.company.name, type: station.branch.company.businessType, branchId: station.branchId } : null,
      cash, pumpSalesControl,
      latestPhysicalCount: latestCount ? { date: latestCount.businessDate.toISOString().slice(0, 10), total: amount(latestCount.total), expectedAtCount: amount(latestCount.systemCash), differenceAtCount: amount(latestCount.difference) } : null,
    });
  }
  const genericPumpBooks = [];
  for (const company of companies) {
    genericPumpBooks.push({ id: company.id, name: company.name,
      accounts: await db.businessAccount.count({ where: { companyId: company.id } }),
      entries: await db.businessLedgerEntry.count({ where: { companyId: company.id } }),
      stockMoves: await db.businessStockMove.count({ where: { companyId: company.id } }),
    });
  }
  process.stdout.write(JSON.stringify({ generatedAt: new Date().toISOString(), stations: result, genericPumpBooks }, null, 2) + '\n');
}

main().catch((error) => { process.stderr.write(`${error.message}\n`); process.exitCode = 1; })
  .finally(async () => { await db.$disconnect(); });
