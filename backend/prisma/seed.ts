/** Fresh buyer installation: admin + empty station. Set SEED_DEMO=true for sample masters. */
import { PrismaClient, Prisma } from '@prisma/client';
import * as bcrypt from 'bcryptjs';
import { randomBytes } from 'crypto';
import { writeFileSync } from 'fs';
import { join } from 'path';
import { AccountsSetupService, SYS } from '../src/core/accounts-setup.service';

const prisma = new PrismaClient();
const setup = new AccountsSetupService();
const P = (v: string | number) => new Prisma.Decimal(String(v));

/** Horizontal cylindrical tank calibration (mm → liters) every 50 mm. */
function cylinderChart(capacityL: number, diameterMm: number) {
  const r = diameterMm / 2;
  const fullArea = Math.PI * r * r;
  const rows: { mm: number; liters: string }[] = [];
  for (let h = 0; h <= diameterMm; h += 50) {
    const seg = r * r * Math.acos((r - h) / r) - (r - h) * Math.sqrt(2 * r * h - h * h);
    rows.push({ mm: h, liters: ((capacityL * seg) / fullArea).toFixed(3) });
  }
  if (rows[rows.length - 1].mm !== diameterMm) rows.push({ mm: diameterMm, liters: capacityL.toFixed(3) });
  return rows;
}

async function main() {
  // Demo data is only for a fresh database. Do not recreate it if a station
  // has since been renamed or another station has been configured.
  const existingStation = await prisma.station.findFirst({ select: { id: true } });
  if (existingStation) {
    console.log('Seed already applied (a station exists).');
    return;
  }
  const demo = process.env.SEED_DEMO === 'true';
  const generatedPassword = !process.env.SEED_ADMIN_PASSWORD && !demo;
  const adminPass = process.env.SEED_ADMIN_PASSWORD || (demo ? 'admin123' : randomBytes(12).toString('base64url'));
  if (!demo) {
    const stationName = process.env.SEED_STATION_NAME?.trim() || 'New Filling Station';
    const stationCode = process.env.SEED_STATION_CODE?.trim().toUpperCase() || 'PUMP';
    if (!/^[A-Z0-9_-]{1,20}$/.test(stationCode)) throw new Error('SEED_STATION_CODE must be 1-20 letters, numbers, _ or -');
    await prisma.$transaction(async (tx) => {
      const admin = await tx.user.upsert({
        where: { username: 'admin' },
        update: { role: 'ADMIN', passwordHash: await bcrypt.hash(adminPass, 10) },
        create: { username: 'admin', name: 'Administrator', role: 'ADMIN', passwordHash: await bcrypt.hash(adminPass, 10) },
      });
      const st = await tx.station.create({ data: { code: stationCode, name: stationName } });
      await setup.seedStation(tx, st.id);
      await setup.seedShiftTemplates(tx, st.id);
      await tx.userStation.create({ data: { userId: admin.id, stationId: st.id } });
    }, { timeout: 60000 });
    if (generatedPassword) {
      const credentialsPath = join(process.cwd(), 'setup-credentials.txt');
      writeFileSync(credentialsPath, `Pump ERP first login\nURL: http://localhost:3001\nUsername: admin\nPassword: ${adminPass}\nChange this password in Users & Permissions, then delete this file.\n`, { mode: 0o600 });
      console.log(`Clean station created. First-login credentials saved to ${credentialsPath}`);
    } else console.log('Clean station created. Sign in as admin using SEED_ADMIN_PASSWORD.');
    return;
  }
  const admin = await prisma.user.upsert({
    where: { username: 'admin' },
    update: {},
    create: { username: 'admin', name: 'Administrator', role: 'ADMIN', passwordHash: await bcrypt.hash(adminPass, 10) },
  });

  await prisma.$transaction(
    async (tx) => {
      const st = await tx.station.create({ data: { code: 'LUCKY', name: 'Lucky Filling Station', address: 'National Highway, Sanghar', phone: '0300-0000000' } });
      const stationId = st.id;
      await setup.seedStation(tx, stationId);
      await setup.seedShiftTemplates(tx, stationId);
      await tx.userStation.create({ data: { userId: admin.id, stationId } });

      const fuels = [
        { name: 'Super (Premium)', code: 'PMG', sell: '263.45', buy: '255.10' },
        { name: 'Hi-Octane', code: 'HOBC', sell: '298.00', buy: '286.50' },
        { name: 'HSD (Diesel)', code: 'HSD', sell: '270.65', buy: '262.00' },
      ];
      const prod: Record<string, string> = {};
      for (const f of fuels) {
        const p = await tx.product.create({
          data: { stationId, name: f.name, code: f.code, category: 'FUEL', unit: 'Ltr', sellingRate: P(f.sell), purchaseRate: P(f.buy) },
        });
        prod[f.code] = p.id;
        await setup.ensureFuelAccounts(tx, stationId, p);
        await tx.rateHistory.create({
          data: { stationId, productId: p.id, sellingRate: P(f.sell), purchaseRate: P(f.buy), effectiveAt: new Date('2026-11-01T00:00:00+05:00'), remarks: 'Initial rate', createdById: admin.id },
        });
      }
      const lubes = [
        { name: 'Shell Helix HX7 10W-40 4L', brand: 'Shell', pack: '4 L', unit: 'Can', sell: '6950', buy: '6200', reorder: 6 },
        { name: 'Total Quartz 7000 20W-50 1L', brand: 'Total', pack: '1 L', unit: 'Bottle', sell: '1650', buy: '1420', reorder: 12 },
        { name: 'PSO Deo 8000 15W-40 10L', brand: 'PSO', pack: '10 L', unit: 'Can', sell: '14500', buy: '13100', reorder: 4 },
        { name: 'Brake Oil DOT-3 250ml', brand: 'Havoline', pack: '250 ml', unit: 'Bottle', sell: '650', buy: '520', reorder: 10 },
      ];
      for (const l of lubes) {
        const p = await tx.product.create({
          data: { stationId, name: l.name, category: 'LUBRICANT', unit: l.unit, brand: l.brand, packSize: l.pack, reorderLevel: P(l.reorder), sellingRate: P(l.sell), purchaseRate: P(l.buy) },
        });
        await tx.rateHistory.create({ data: { stationId, productId: p.id, sellingRate: P(l.sell), purchaseRate: P(l.buy), effectiveAt: new Date('2026-11-01T00:00:00+05:00'), createdById: admin.id } });
      }

      const tanks = [
        { name: 'Tank-1 Super', code: 'PMG', cap: 25000, dia: 2400 },
        { name: 'Tank-2 HOBC', code: 'HOBC', cap: 10000, dia: 1800 },
        { name: 'Tank-3 Diesel', code: 'HSD', cap: 40000, dia: 2700 },
      ];
      const tankIds: Record<string, string> = {};
      for (const t of tanks) {
        const tk = await tx.tank.create({ data: { stationId, name: t.name, productId: prod[t.code], capacity: P(t.cap), deadStock: P(t.cap * 0.02) } });
        tankIds[t.code] = tk.id;
        await tx.tankCalibration.createMany({ data: cylinderChart(t.cap, t.dia).map((r) => ({ tankId: tk.id, mm: P(r.mm), liters: P(r.liters) })) });
      }

      const nozzles = [
        { unitNo: 1, code: 'PMG' }, { unitNo: 2, code: 'PMG' }, { unitNo: 3, code: 'HOBC' },
        { unitNo: 4, code: 'HSD' }, { unitNo: 5, code: 'HSD' },
      ];
      for (const n of nozzles) {
        await tx.nozzle.create({ data: { stationId, unitNo: n.unitNo, name: `Unit ${n.unitNo}`, productId: prod[n.code], tankId: tankIds[n.code] } });
      }

      const empGroup = await setup.sys(tx, stationId, SYS.GRP_EMPLOYEES);
      for (const name of ['Ali Raza', 'Ghulam Hussain', 'Imran Khan', 'Sajid Mehmood']) {
        const acct = await tx.account.create({
          data: { stationId, code: await setup.nextCode(tx, stationId, empGroup.id), name, nature: 'ASSET', type: 'EMPLOYEE', parentId: empGroup.id },
        });
        await tx.employee.create({ data: { stationId, name, designation: 'Nozzle Man', accountId: acct.id } });
      }

      const parties: { type: 'CUSTOMER' | 'SUPPLIER' | 'BANK'; name: string; group: string; nature: 'ASSET' | 'LIABILITY'; extra?: object }[] = [
        { type: 'SUPPLIER', name: 'Pakistan State Oil (PSO)', group: SYS.GRP_SUPPLIERS, nature: 'LIABILITY' },
        { type: 'BANK', name: 'Meezan Bank - Current A/C', group: SYS.GRP_BANKS, nature: 'ASSET', extra: { bankAccountNo: '0101-0000000000' } },
        { type: 'CUSTOMER', name: 'Al-Madina Goods Transport', group: SYS.GRP_CUSTOMERS, nature: 'ASSET', extra: { phone: '0301-1111111', vehicleNumbers: ['TLE-421', 'TLE-788'], creditLimit: P(500000) } },
        { type: 'CUSTOMER', name: 'Sanghar Sugar Mills', group: SYS.GRP_CUSTOMERS, nature: 'ASSET', extra: { phone: '0302-2222222', vehicleNumbers: ['SGR-101'], creditLimit: P(1000000) } },
      ];
      for (const p of parties) {
        const g = await setup.sys(tx, stationId, p.group);
        await tx.account.create({ data: { stationId, code: await setup.nextCode(tx, stationId, g.id), name: p.name, nature: p.nature, type: p.type, parentId: g.id, ...(p.extra || {}) } });
      }
    },
    { timeout: 60000 },
  );
  console.log(`Seeded: admin / ${adminPass}, station Lucky with products, tanks, nozzles, employees.`);
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
