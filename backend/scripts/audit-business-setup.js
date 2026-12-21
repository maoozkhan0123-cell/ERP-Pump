/** Read-only structural audit of local business workspaces. */
require('dotenv').config();
const { PrismaClient } = require('@prisma/client');

async function main() {
  const prisma = new PrismaClient();
  try {
    const companies = await prisma.company.findMany({
      select: {
        id: true, name: true, businessType: true, enabledModules: true,
        branches: { select: {
          id: true, code: true, active: true,
          station: { select: { id: true, code: true } },
          memberships: { select: { userId: true } },
        } },
        memberships: { select: { userId: true, role: true } },
        _count: { select: { businessAccounts: true, businessItems: true, jobs: true } },
      },
      orderBy: { name: 'asc' },
    });
    const unmappedStations = await prisma.station.count({ where: { branchId: null } });
    console.log(JSON.stringify({
      companies: companies.map((company) => ({
        id: company.id,
        name: company.name,
        type: company.businessType,
        modules: company.enabledModules,
        accounts: company._count.businessAccounts,
        items: company._count.businessItems,
        jobs: company._count.jobs,
        memberCount: company.memberships.length,
        branches: company.branches.map((branch) => ({
          id: branch.id,
          code: branch.code,
          active: branch.active,
          stationId: branch.station?.id ?? null,
          memberCount: branch.memberships.length,
        })),
      })),
      unmappedStationCount: unmappedStations,
    }, null, 2));
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((error) => { console.error(error); process.exitCode = 1; });
