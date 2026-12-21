/**
 * Idempotent local setup for the 4 businesses:
 *   1. Petrol Pump
 *   2. Auto Spare Parts Shop
 *   3. Contractor
 *   4. Asphalt Plant
 * Zero fake transactions — only clean structure + system accounts.
 */
import { PrismaClient, BusinessType } from '@prisma/client';
import { DEFAULT_MODULES } from '../src/organizations/module-registry';
import { BusinessErpService } from '../src/organizations/business-erp.service';
import { AuditService } from '../src/core/audit.service';
import { AccountsSetupService } from '../src/core/accounts-setup.service';

const prisma = new PrismaClient();

async function main() {
  const admin = await prisma.user.findUnique({ where: { username: 'admin' } });
  if (!admin) throw new Error('Admin user not found. Run pnpm seed first.');

  let workspace = await prisma.workspace.findFirst({ where: { ownerId: admin.id } });
  if (!workspace) {
    workspace = await prisma.workspace.create({
      data: { name: 'My Business Group', ownerId: admin.id },
    });
  }

  const businessErp = new BusinessErpService(prisma as any, new AuditService());
  const accountSetup = new AccountsSetupService();

  const specs: {
    type: BusinessType;
    name: string;
    legalName: string;
    branchCode: string;
    branchName: string;
  }[] = [
    { type: 'PETROL_PUMP', name: 'Petrol Pump', legalName: 'Petrol Pump Station', branchCode: 'PUMP-01', branchName: 'Main Pump Station' },
    { type: 'AUTO_PARTS', name: 'Auto Spare Parts Shop', legalName: 'Auto Spare Parts Shop', branchCode: 'PARTS-01', branchName: 'Main Spare Parts Shop' },
    { type: 'CONTRACTOR', name: 'Contractor', legalName: 'Construction & Contracting Co.', branchCode: 'CONT-01', branchName: 'Head Office & Sites' },
    { type: 'ASPHALT_PLANT', name: 'Asphalt Plant', legalName: 'Asphalt Mixing Plant', branchCode: 'ASPH-01', branchName: 'Main Plant Unit' },
  ];

  for (const s of specs) {
    let company = await prisma.company.findFirst({
      where: { workspaceId: workspace.id, businessType: s.type },
      include: { branches: true },
    });
    if (!company) {
      company = await prisma.$transaction(async (tx) => {
        const created = await tx.company.create({
          data: {
            workspaceId: workspace!.id,
            businessType: s.type,
            name: s.name,
            legalName: s.legalName,
            currency: 'PKR',
            timezone: 'Asia/Karachi',
            fiscalStartMonth: 7,
            enabledModules: DEFAULT_MODULES[s.type],
          },
          include: { branches: true },
        });
        const branch = await tx.branch.create({
          data: { companyId: created.id, code: s.branchCode, name: s.branchName },
        });
        await tx.companyMembership.create({
          data: { companyId: created.id, userId: admin.id, role: 'ADMIN' },
        });
        await tx.branchMembership.create({
          data: { branchId: branch.id, userId: admin.id },
        });
        await businessErp.seedCompanyAccounts(tx, created.id, s.type);

        if (s.type === 'PETROL_PUMP') {
          const legacyStation = await tx.station.findFirst({ where: { branchId: null }, orderBy: { createdAt: 'asc' } });
          if (legacyStation) {
            await tx.station.update({ where: { id: legacyStation.id }, data: { branchId: branch.id } });
            await tx.userStation.upsert({
              where: { userId_stationId: { userId: admin.id, stationId: legacyStation.id } },
              update: {},
              create: { userId: admin.id, stationId: legacyStation.id },
            });
          } else {
            const st = await tx.station.create({
              data: { code: `${created.id.slice(0, 8)}-${branch.code}`, name: branch.name, branchId: branch.id },
            });
            await accountSetup.seedStation(tx, st.id);
            await accountSetup.seedShiftTemplates(tx, st.id);
            await tx.userStation.create({ data: { userId: admin.id, stationId: st.id } });
          }
        }
        return { ...created, branches: [branch] };
      }, { timeout: 60000 });
      console.log(`Created business: ${s.name} (${s.type})`);
    } else {
      await prisma.$transaction(async (tx) => {
        await businessErp.seedCompanyAccounts(tx, company!.id, s.type);
      });
      console.log(`Already exists: ${s.name} (${s.type})`);
    }
  }
}

main()
  .catch((e) => { console.error(e); process.exitCode = 1; })
  .finally(async () => { await prisma.$disconnect(); });
