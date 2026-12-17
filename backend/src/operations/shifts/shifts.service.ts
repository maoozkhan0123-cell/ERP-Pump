import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma, Shift } from '@prisma/client';
import { PrismaService, Tx } from '../../prisma/prisma.service';
import { PostingService, PostingLine } from '../../core/posting.service';
import { InventoryService } from '../../core/inventory.service';
import { AuditService } from '../../core/audit.service';
import { AccountsSetupService, SYS } from '../../core/accounts-setup.service';
import { Ctx } from '../../common/auth.decorators';
import { D, Decimal, liters, money, P, sum } from '../../common/decimal';
import { addDays, pkDateTime, toDateOnly, todayPk, ymd } from '../../common/dates';

export const NOTES = ['5000', '1000', '500', '100', '50', '20', '10'] as const;

export interface OpenShiftInput {
  templateId: string;
  businessDate: string;
  assignments?: { nozzleId: string; employeeId?: string | null }[];
}
export interface ReadingPatch {
  id: string;
  closingMeter?: string | null;
  testLiters?: string;
  employeeId?: string | null;
}
export interface CloseInput {
  counts: Record<string, string | number>;
  remarks?: string | null;
  chargeEmployeeId?: string | null;
}
export interface RateSnapshot {
  nozzleId: string;
  meter: string;
}

const READING_INCLUDE = {
  nozzle: { include: { product: true, tank: true } },
  employee: { select: { id: true, name: true } },
} satisfies Prisma.NozzleReadingInclude;

/** Source keys used for journals / stock movements of a shift. */
const SRC_METER = 'ShiftMeter';
const SRC_CLOSE = 'ShiftClose';

@Injectable()
export class ShiftsService {
  constructor(
    private prisma: PrismaService,
    private posting: PostingService,
    private inventory: InventoryService,
    private audit: AuditService,
    private accounts: AccountsSetupService,
  ) {}

  // ───────────────────────────── helpers ─────────────────────────────

  async getShift(db: Tx | PrismaService, stationId: string, id: string) {
    const s = await db.shift.findFirst({ where: { id, stationId }, include: { template: true } });
    if (!s) throw new NotFoundException('Shift not found');
    return s;
  }

  private async assertDayNotClosed(tx: Tx, stationId: string, businessDate: Date) {
    const dc = await tx.dayClose.findUnique({ where: { stationId_businessDate: { stationId, businessDate } } });
    if (dc?.closed) throw new ForbiddenException(`Date ${ymd(businessDate)} is day-closed`);
  }

  private postOpts(ctx: Ctx) {
    return { userId: ctx.user?.id, userRole: ctx.user?.role };
  }

  // ───────────────────────────── queries ─────────────────────────────

  async list(stationId: string, q: { from?: string; to?: string; status?: string }) {
    const where: Prisma.ShiftWhereInput = { stationId };
    if (q.from || q.to) where.businessDate = { ...(q.from ? { gte: toDateOnly(q.from) } : {}), ...(q.to ? { lte: toDateOnly(q.to) } : {}) };
    if (q.status === 'OPEN' || q.status === 'CLOSED') where.status = q.status;
    const shifts = await this.prisma.shift.findMany({
      where,
      include: { template: { select: { id: true, name: true, sequence: true, startTime: true, endTime: true } } },
      orderBy: [{ businessDate: 'desc' }, { template: { sequence: 'desc' } }],
    });
    const totals = await this.prisma.nozzleReading.groupBy({
      by: ['shiftId'],
      where: { shiftId: { in: shifts.map((s) => s.id) } },
      _sum: { salesLiters: true, amount: true, testLiters: true },
    });
    const tm = new Map(totals.map((t) => [t.shiftId, t._sum]));
    return shifts.map((s) => ({
      ...s,
      businessDate: ymd(s.businessDate),
      templateName: s.template.name,
      totalLiters: liters(tm.get(s.id)?.salesLiters).toFixed(3),
      totalTestLiters: liters(tm.get(s.id)?.testLiters).toFixed(3),
      totalAmount: money(tm.get(s.id)?.amount).toFixed(2),
    }));
  }

  async openShifts(stationId: string) {
    return this.list(stationId, { status: 'OPEN' });
  }

  /** Suggest the next shift to open: the template after the last shift (by date + sequence). */
  async next(stationId: string) {
    const templates = await this.prisma.shiftTemplate.findMany({ where: { stationId, active: true }, orderBy: { sequence: 'asc' } });
    if (!templates.length) throw new BadRequestException('No active shift templates');
    const last = await this.prisma.shift.findFirst({
      where: { stationId },
      include: { template: true },
      orderBy: [{ businessDate: 'desc' }, { template: { sequence: 'desc' } }],
    });
    let templateId = templates[0].id;
    let businessDate = todayPk();
    if (last) {
      const after = templates.find((t) => t.sequence > last.template.sequence);
      if (after) {
        templateId = after.id;
        businessDate = last.businessDate;
      } else {
        templateId = templates[0].id;
        businessDate = addDays(last.businessDate, 1);
      }
    }
    const nozzles = await this.prisma.nozzle.findMany({
      where: { stationId, active: true },
      include: { product: { select: { id: true, name: true, sellingRate: true } }, tank: { select: { id: true, name: true } } },
      orderBy: { unitNo: 'asc' },
    });
    const out = [];
    for (const n of nozzles) {
      const lastReading = await this.prisma.nozzleReading.findFirst({
        where: { nozzleId: n.id, employeeId: { not: null } },
        orderBy: [{ fromAt: 'desc' }, { segmentNo: 'desc' }],
        select: { employeeId: true },
      });
      out.push({
        nozzleId: n.id, unitNo: n.unitNo, name: n.name, product: n.product, tank: n.tank,
        openingMeter: n.currentMeter, lastEmployeeId: lastReading?.employeeId ?? null,
      });
    }
    const openCount = await this.prisma.shift.count({ where: { stationId, status: 'OPEN' } });
    return { templateId, businessDate: ymd(businessDate), hasOpenShift: openCount > 0, nozzles: out };
  }

  async detail(stationId: string, id: string) {
    const shift = await this.getShift(this.prisma, stationId, id);
    const readings = await this.prisma.nozzleReading.findMany({
      where: { shiftId: id },
      include: READING_INCLUDE,
      orderBy: [{ nozzle: { unitNo: 'asc' } }, { segmentNo: 'asc' }],
    });
    const groups = new Map<string, { productId: string; productName: string; readings: unknown[]; liters: Decimal; testLiters: Decimal; amount: Decimal }>();
    for (const r of readings) {
      const p = r.nozzle.product;
      let g = groups.get(p.id);
      if (!g) {
        g = { productId: p.id, productName: p.name, readings: [], liters: new Decimal(0), testLiters: new Decimal(0), amount: new Decimal(0) };
        groups.set(p.id, g);
      }
      g.readings.push({
        id: r.id, nozzleId: r.nozzleId, unitNo: r.nozzle.unitNo, nozzleName: r.nozzle.name, product: p.name,
        tankId: r.nozzle.tankId, tank: r.nozzle.tank.name, employeeId: r.employeeId, employee: r.employee?.name ?? null,
        segmentNo: r.segmentNo, fromAt: r.fromAt, toAt: r.toAt, openingMeter: r.openingMeter, closingMeter: r.closingMeter,
        testLiters: r.testLiters, salesLiters: r.salesLiters, rate: r.rate, amount: r.amount, costRate: r.costRate, journalId: r.journalId,
      });
      g.liters = g.liters.plus(D(r.salesLiters));
      g.testLiters = g.testLiters.plus(D(r.testLiters));
      g.amount = g.amount.plus(D(r.amount));
    }
    const groupList = [...groups.values()].map((g) => ({
      ...g, liters: liters(g.liters).toFixed(3), testLiters: liters(g.testLiters).toFixed(3), amount: money(g.amount).toFixed(2),
    }));
    const dips = await this.prisma.tankDip.findMany({
      where: { shiftId: id, status: 'POSTED' },
      include: { tank: { select: { id: true, name: true } } },
      orderBy: { createdAt: 'asc' },
    });
    const denomination = await this.prisma.denomination.findUnique({ where: { shiftId: id } });
    const reconciliation = await this.reconciliation(this.prisma, shift);
    const journals = await this.prisma.journal.findMany({
      where: { sourceId: id, sourceType: { in: [SRC_METER, SRC_CLOSE] } },
      include: { lines: { include: { account: { select: { id: true, code: true, name: true } } } } },
      orderBy: { createdAt: 'asc' },
    });
    return {
      ...shift,
      businessDate: ymd(shift.businessDate),
      groups: groupList,
      totals: {
        liters: liters(sum(readings.map((r) => r.salesLiters))).toFixed(3),
        testLiters: liters(sum(readings.map((r) => r.testLiters))).toFixed(3),
        amount: money(sum(readings.map((r) => r.amount))).toFixed(2),
      },
      dips,
      denomination,
      reconciliation,
      journals,
    };
  }

  /** Reconciliation of a shift: meter value vs credit/card/bank/cash-sale collections → cash expected. */
  async reconciliation(db: Tx | PrismaService, shift: Shift & { template: { sequence: number } }) {
    const station = await db.station.findUniqueOrThrow({ where: { id: shift.stationId } });
    const readings = await db.nozzleReading.findMany({ where: { shiftId: shift.id }, include: { nozzle: { include: { product: true } } } });
    const meterValue = money(sum(readings.map((r) => r.amount)));
    const credit = await db.creditSale.aggregate({ where: { stationId: shift.stationId, shiftId: shift.id, status: 'POSTED' }, _sum: { amount: true } });
    const cardBank = await db.collection.aggregate({ where: { stationId: shift.stationId, shiftId: shift.id, status: 'POSTED', type: { in: ['CARD', 'BANK'] } }, _sum: { amount: true } });
    const cashSale = await db.collection.aggregate({ where: { stationId: shift.stationId, shiftId: shift.id, status: 'POSTED', type: 'CASH_SALE' }, _sum: { amount: true } });
    const creditValue = money(credit._sum.amount);
    const cardBankValue = money(cardBank._sum.amount);
    const cashSaleValue = money(cashSale._sum.amount);
    const cashExpected = meterValue.minus(creditValue).minus(cardBankValue).minus(cashSaleValue);

    // nozzles whose latest segment has no closing meter
    const lastSeg = new Map<string, (typeof readings)[number]>();
    for (const r of readings) {
      const cur = lastSeg.get(r.nozzleId);
      if (!cur || r.segmentNo > cur.segmentNo) lastSeg.set(r.nozzleId, r);
    }
    const missingNozzles = [...lastSeg.values()]
      .filter((r) => r.nozzle.active && r.closingMeter == null)
      .sort((a, b) => a.nozzle.unitNo - b.nozzle.unitNo)
      .map((r) => ({ nozzleId: r.nozzleId, unitNo: r.nozzle.unitNo, product: r.nozzle.product.name }));

    // dips required
    let dipRequired = station.dipFrequency === 'PER_SHIFT';
    if (station.dipFrequency === 'PER_DAY') {
      const lastTemplate = await db.shiftTemplate.findFirst({ where: { stationId: shift.stationId, active: true }, orderBy: { sequence: 'desc' } });
      dipRequired = !lastTemplate || lastTemplate.sequence <= shift.template.sequence;
    }
    const missingTanks: { tankId: string; name: string }[] = [];
    if (dipRequired) {
      const tanks = await db.tank.findMany({ where: { stationId: shift.stationId, active: true }, orderBy: { name: 'asc' } });
      for (const t of tanks) {
        const where: Prisma.TankDipWhereInput =
          station.dipFrequency === 'PER_SHIFT'
            ? { tankId: t.id, shiftId: shift.id, status: 'POSTED' }
            : { tankId: t.id, businessDate: shift.businessDate, status: 'POSTED' };
        if (!(await db.tankDip.count({ where }))) missingTanks.push({ tankId: t.id, name: t.name });
      }
    }
    const denom = await db.denomination.findUnique({ where: { shiftId: shift.id } });
    const cashCounted = denom ? money(denom.total) : null;
    return {
      meterValue: meterValue.toFixed(2),
      creditValue: creditValue.toFixed(2),
      cardBankValue: cardBankValue.toFixed(2),
      cashSaleValue: cashSaleValue.toFixed(2),
      cashExpected: money(cashExpected).toFixed(2),
      cashCounted: cashCounted ? cashCounted.toFixed(2) : null,
      shortExcess: cashCounted ? money(cashCounted.minus(cashExpected)).toFixed(2) : null,
      dipFrequency: station.dipFrequency,
      dipRequired,
      missing: { nozzles: missingNozzles, tanks: missingTanks, denomination: !denom },
    };
  }

  async reconciliationById(stationId: string, id: string) {
    const shift = await this.getShift(this.prisma, stationId, id);
    return this.reconciliation(this.prisma, shift);
  }

  // ───────────────────────────── open ─────────────────────────────

  async open(stationId: string, b: OpenShiftInput, ctx: Ctx) {
    return this.prisma.tx(async (tx) => {
      const template = await tx.shiftTemplate.findFirst({ where: { id: b.templateId, stationId } });
      if (!template) throw new BadRequestException('Shift template not found');
      if (!template.active) throw new BadRequestException(`Shift template ${template.name} is inactive`);
      const businessDate = toDateOnly(b.businessDate);
      await this.assertDayNotClosed(tx, stationId, businessDate);
      await this.posting.assertDateOpen(tx, stationId, businessDate, ctx.user.role);

      const dup = await tx.shift.findUnique({ where: { stationId_businessDate_templateId: { stationId, businessDate, templateId: template.id } } });
      if (dup) throw new ConflictException(`${template.name} shift of ${ymd(businessDate)} already exists (${dup.status})`);
      const openNow = await tx.shift.findFirst({ where: { stationId, status: 'OPEN' }, include: { template: true } });
      if (openNow) throw new BadRequestException(`Close the ${openNow.template.name} shift of ${ymd(openNow.businessDate)} before opening a new one`);

      const nozzles = await tx.nozzle.findMany({ where: { stationId, active: true }, include: { product: true }, orderBy: { unitNo: 'asc' } });
      if (!nozzles.length) throw new BadRequestException('No active nozzles to open a shift for');

      const assign = new Map<string, string | null>();
      for (const a of b.assignments ?? []) {
        if (!nozzles.find((n) => n.id === a.nozzleId)) throw new BadRequestException('Assignment refers to an unknown or inactive nozzle');
        assign.set(a.nozzleId, a.employeeId ?? null);
      }
      const empIds = [...new Set([...assign.values()].filter((v): v is string => !!v))];
      if (empIds.length) {
        const found = await tx.employee.count({ where: { id: { in: empIds }, stationId, active: true } });
        if (found !== empIds.length) throw new BadRequestException('Assignment refers to an unknown or inactive employee');
      }

      const openedAt = pkDateTime(businessDate, template.startTime);
      const docNo = await this.posting.nextDocRef(tx, stationId, 'METER_SALE', businessDate);
      const shift = await tx.shift.create({
        data: { stationId, templateId: template.id, docNo, businessDate, openedAt, status: 'OPEN', openedById: ctx.user.id },
      });
      for (const n of nozzles) {
        await tx.nozzleReading.create({
          data: {
            stationId, shiftId: shift.id, nozzleId: n.id, employeeId: assign.get(n.id) ?? null, segmentNo: 1, fromAt: openedAt,
            openingMeter: n.currentMeter, rate: n.product.sellingRate,
          },
        });
      }
      await this.audit.log(tx, ctx, 'CREATE', 'Shift', shift.id, null, { ...shift, template: template.name, nozzles: nozzles.length });
      return { ...shift, businessDate: ymd(shift.businessDate) };
    });
  }

  // ───────────────────────────── readings ─────────────────────────────

  async saveReadings(stationId: string, id: string, patches: ReadingPatch[], ctx: Ctx) {
    await this.prisma.tx(async (tx) => {
      const shift = await this.getShift(tx, stationId, id);
      if (shift.status !== 'OPEN') throw new BadRequestException('Readings can only be changed while the shift is OPEN');
      const readings = await tx.nozzleReading.findMany({ where: { shiftId: id }, orderBy: [{ nozzleId: 'asc' }, { segmentNo: 'asc' }] });
      const before = readings.map((r) => ({ id: r.id, closingMeter: r.closingMeter, testLiters: r.testLiters, employeeId: r.employeeId }));
      const byId = new Map(readings.map((r) => [r.id, r]));

      const empIds = [...new Set(patches.map((p) => p.employeeId).filter((v): v is string => !!v))];
      if (empIds.length) {
        const found = await tx.employee.count({ where: { id: { in: empIds }, stationId } });
        if (found !== empIds.length) throw new BadRequestException('Unknown employee in readings');
      }

      // working copy
      type W = { id: string; nozzleId: string; segmentNo: number; opening: Decimal; closing: Decimal | null; test: Decimal; employeeId: string | null; rate: Decimal };
      const work = new Map<string, W>();
      for (const r of readings) {
        work.set(r.id, {
          id: r.id, nozzleId: r.nozzleId, segmentNo: r.segmentNo, opening: D(r.openingMeter),
          closing: r.closingMeter == null ? null : D(r.closingMeter), test: D(r.testLiters), employeeId: r.employeeId, rate: D(r.rate),
        });
      }
      for (const p of patches) {
        const w = work.get(p.id);
        if (!w || !byId.has(p.id)) throw new BadRequestException('Reading does not belong to this shift');
        if (p.closingMeter !== undefined) w.closing = p.closingMeter == null || p.closingMeter === '' ? null : liters(p.closingMeter);
        if (p.testLiters !== undefined) w.test = liters(p.testLiters);
        if (p.employeeId !== undefined) w.employeeId = p.employeeId || null;
      }
      // chain segments: segment n+1 opens where segment n closed (rate-change snapshots)
      const perNozzle = new Map<string, W[]>();
      for (const w of work.values()) perNozzle.set(w.nozzleId, [...(perNozzle.get(w.nozzleId) ?? []), w]);
      const nozzleIds = [...perNozzle.keys()];
      const nozzles = await tx.nozzle.findMany({ where: { id: { in: nozzleIds } } });
      const nozzleNo = new Map(nozzles.map((n) => [n.id, n.unitNo]));
      for (const [nozzleId, segs] of perNozzle) {
        segs.sort((a, b) => a.segmentNo - b.segmentNo);
        for (let i = 0; i < segs.length; i++) {
          const s = segs[i];
          const label = `Unit ${nozzleNo.get(nozzleId)}${segs.length > 1 ? ` segment ${s.segmentNo}` : ''}`;
          if (i > 0) {
            const prev = segs[i - 1];
            if (prev.closing == null) throw new BadRequestException(`${label}: the previous rate segment must keep its snapshot closing meter`);
            s.opening = prev.closing;
          }
          if (s.test.isNegative()) throw new BadRequestException(`${label}: test liters cannot be negative`);
          if (s.closing != null) {
            if (s.closing.lt(s.opening)) throw new BadRequestException(`${label}: closing meter ${s.closing.toFixed(3)} is less than opening ${s.opening.toFixed(3)}`);
            if (s.test.gt(s.closing.minus(s.opening))) throw new BadRequestException(`${label}: test liters exceed the metered quantity`);
          } else if (!s.test.isZero()) {
            throw new BadRequestException(`${label}: enter the closing meter before test liters`);
          }
        }
        // nozzle's current meter follows the latest known reading
        const last = segs[segs.length - 1];
        await tx.nozzle.update({ where: { id: nozzleId }, data: { currentMeter: P(last.closing ?? last.opening) } });
      }
      for (const w of work.values()) {
        const salesL = w.closing == null ? new Decimal(0) : liters(w.closing.minus(w.opening).minus(w.test));
        await tx.nozzleReading.update({
          where: { id: w.id },
          data: {
            openingMeter: P(w.opening), closingMeter: w.closing == null ? null : P(w.closing), testLiters: P(w.test),
            salesLiters: P(salesL), amount: P(money(salesL.times(w.rate))), employeeId: w.employeeId,
          },
        });
      }
      await this.repost(tx, shift, ctx);
      const after = await tx.nozzleReading.findMany({ where: { shiftId: id }, select: { id: true, closingMeter: true, testLiters: true, employeeId: true, salesLiters: true, amount: true } });
      await this.audit.log(tx, ctx, 'UPDATE', 'ShiftReadings', id, before, after);
    });
    return this.detail(stationId, id);
  }

  /**
   * Reverse and re-post the shift's meter sale: stock issues per reading (test liters excluded)
   * and ONE METER_SALE journal (Dr PSC / Cr Fuel Sales; Dr COGS / Cr Fuel Inventory).
   */
  async repost(tx: Tx, shift: Shift, ctx: Ctx) {
    const opts = this.postOpts(ctx);
    await this.posting.reverseSource(tx, SRC_METER, shift.id, { ...opts, narration: `Reversal of meter sale ${shift.docNo}` });
    // InventoryService.reverseSource only reverses a source once, so each re-post issues stock under a new generation id.
    const gens = await tx.stockMovement.findMany({
      where: { sourceType: SRC_METER, OR: [{ sourceId: shift.id }, { sourceId: { startsWith: `${shift.id}:` } }] },
      distinct: ['sourceId'],
      select: { sourceId: true },
    });
    for (const g of gens) await this.inventory.reverseSource(tx, SRC_METER, g.sourceId);
    const invSourceId = gens.length ? `${shift.id}:${gens.length + 1}` : shift.id;

    const readings = await tx.nozzleReading.findMany({ where: { shiftId: shift.id }, include: { nozzle: { include: { product: true } } }, orderBy: [{ nozzleId: 'asc' }, { segmentNo: 'asc' }] });
    const perProduct = new Map<string, { name: string; amount: Decimal; cost: Decimal }>();
    for (const r of readings) {
      const salesL = D(r.salesLiters);
      const { costRate, value } = await this.inventory.issue(tx, {
        stationId: shift.stationId, productId: r.nozzle.productId, tankId: r.nozzle.tankId, qty: salesL, businessDate: shift.businessDate,
        type: 'METER_SALE', sourceType: SRC_METER, sourceId: invSourceId, allowNegative: true,
      });
      await tx.nozzleReading.update({ where: { id: r.id }, data: { costRate: P(costRate) } });
      const g = perProduct.get(r.nozzle.productId) ?? { name: r.nozzle.product.name, amount: new Decimal(0), cost: new Decimal(0) };
      g.amount = g.amount.plus(D(r.amount));
      g.cost = g.cost.plus(salesL.isZero() ? 0 : value);
      perProduct.set(r.nozzle.productId, g);
    }
    const totalAmount = money(sum([...perProduct.values()].map((g) => g.amount)));
    const totalCost = money(sum([...perProduct.values()].map((g) => g.cost)));
    let journalId: string | null = null;
    if (!totalAmount.isZero() || !totalCost.isZero()) {
      const lines: PostingLine[] = [];
      lines.push({ accountId: await this.accounts.sysId(tx, shift.stationId, SYS.PUMP_SALES_CONTROL), debit: totalAmount, narration: `Meter sales ${shift.docNo}` });
      for (const [productId, g] of perProduct) {
        lines.push({ accountId: await this.accounts.fuelSalesId(tx, shift.stationId, productId), credit: money(g.amount), narration: `${g.name} meter sales` });
      }
      lines.push({ accountId: await this.accounts.sysId(tx, shift.stationId, SYS.COGS), debit: totalCost, narration: `Cost of meter sales ${shift.docNo}` });
      for (const [productId, g] of perProduct) {
        lines.push({ accountId: await this.accounts.fuelInventoryId(tx, shift.stationId, productId), credit: money(g.cost), narration: `${g.name} issued` });
      }
      const j = await this.posting.post(tx, {
        stationId: shift.stationId, voucherType: 'METER_SALE', businessDate: shift.businessDate,
        narration: `Meter reading ${shift.docNo}`, sourceType: SRC_METER, sourceId: shift.id, ...opts, lines,
      });
      journalId = j.id;
    }
    await tx.nozzleReading.updateMany({ where: { shiftId: shift.id }, data: { journalId } });
    return journalId;
  }

  // ───────────────────────────── close / reopen ─────────────────────────────

  async close(stationId: string, id: string, b: CloseInput, ctx: Ctx) {
    await this.prisma.tx(async (tx) => {
      const shift = await this.getShift(tx, stationId, id);
      if (shift.status !== 'OPEN') throw new BadRequestException('Shift is already closed');
      await this.assertDayNotClosed(tx, stationId, shift.businessDate);
      const rec = await this.reconciliation(tx, shift);
      if (rec.missing.nozzles.length) throw new BadRequestException(`Closing meter missing for unit(s): ${rec.missing.nozzles.map((n) => n.unitNo).join(', ')}`);
      if (rec.missing.tanks.length) throw new BadRequestException(`Tank dip missing for: ${rec.missing.tanks.map((t) => t.name).join(', ')}`);

      // denomination
      const counts: Record<string, string | number> = {};
      let total = new Decimal(0);
      for (const [k, v] of Object.entries(b.counts ?? {})) {
        if (k === 'coins') {
          const c = money(v);
          if (c.isNegative()) throw new BadRequestException('Coins amount cannot be negative');
          counts.coins = c.toFixed(2);
          total = total.plus(c);
        } else if ((NOTES as readonly string[]).includes(k)) {
          const n = D(v);
          if (!n.isInteger() || n.isNegative()) throw new BadRequestException(`Count for ${k} must be a whole number ≥ 0`);
          counts[k] = n.toNumber();
          total = total.plus(n.times(k));
        } else {
          throw new BadRequestException(`Unknown denomination ${k}`);
        }
      }
      const cashCounted = money(total);
      const cashExpected = D(rec.cashExpected);
      const diff = money(cashCounted.minus(cashExpected)); // + excess, − short

      const station = await tx.station.findUniqueOrThrow({ where: { id: stationId } });
      let targetAccountId = await this.accounts.sysId(tx, stationId, SYS.CASH_SHORT_EXCESS);
      let chargedEmployeeId: string | null = null;
      if (station.shortExcessMode === 'NOZZLE_MAN_ACCOUNT') {
        let empId = b.chargeEmployeeId ?? null;
        if (!empId) {
          const grp = await tx.nozzleReading.groupBy({ by: ['employeeId'], where: { shiftId: id, employeeId: { not: null } }, _count: { _all: true } });
          grp.sort((a, b2) => b2._count._all - a._count._all);
          empId = grp[0]?.employeeId ?? null;
        }
        if (empId) {
          const emp = await tx.employee.findFirst({ where: { id: empId, stationId } });
          if (!emp) throw new BadRequestException('Employee to charge not found');
          targetAccountId = emp.accountId;
          chargedEmployeeId = emp.id;
        } else if (!diff.isZero()) {
          throw new BadRequestException('No nozzle man assigned to this shift; pass chargeEmployeeId to charge the short/excess');
        }
      }

      const denomination = await tx.denomination.upsert({
        where: { shiftId: id },
        update: { counts, total: P(cashCounted), systemCash: P(cashExpected), difference: P(diff), remarks: b.remarks ?? null, businessDate: shift.businessDate, createdById: ctx.user.id },
        create: {
          stationId, shiftId: id, businessDate: shift.businessDate, counts, total: P(cashCounted), systemCash: P(cashExpected),
          difference: P(diff), remarks: b.remarks ?? null, createdById: ctx.user.id,
        },
      });

      // signed amounts: + debit, − credit. Cash +counted, PSC −expected, target −diff  (Σ = 0)
      const signed: { accountId: string; amt: Decimal; narration: string }[] = [
        { accountId: await this.accounts.sysId(tx, stationId, SYS.CASH_IN_HAND), amt: cashCounted, narration: `Cash handover ${shift.docNo}` },
        { accountId: await this.accounts.sysId(tx, stationId, SYS.PUMP_SALES_CONTROL), amt: cashExpected.neg(), narration: `Shift close ${shift.docNo}` },
        { accountId: targetAccountId, amt: diff.neg(), narration: diff.isNegative() ? `Cash short ${shift.docNo}` : `Cash excess ${shift.docNo}` },
      ];
      const lines: PostingLine[] = signed
        .filter((l) => !l.amt.isZero())
        .map((l) => (l.amt.isPositive() ? { accountId: l.accountId, debit: l.amt, narration: l.narration } : { accountId: l.accountId, credit: l.amt.abs(), narration: l.narration }));
      let closeJournalId: string | null = null;
      if (lines.length >= 2) {
        const j = await this.posting.post(tx, {
          stationId, voucherType: 'SHIFT_CLOSE', businessDate: shift.businessDate, narration: `Shift close ${shift.template.name} ${ymd(shift.businessDate)} (${shift.docNo})`,
          sourceType: SRC_CLOSE, sourceId: id, ...this.postOpts(ctx), lines,
        });
        closeJournalId = j.id;
      }
      const updated = await tx.shift.update({
        where: { id },
        data: {
          status: 'CLOSED', closedAt: new Date(), closedById: ctx.user.id,
          meterValue: P(rec.meterValue), creditValue: P(rec.creditValue), cardBankValue: P(rec.cardBankValue), directValue: P(rec.cashSaleValue),
          cashExpected: P(cashExpected), cashCounted: P(cashCounted), shortExcess: P(diff), shortExcessMode: station.shortExcessMode,
          chargedEmployeeId, closeJournalId, remarks: b.remarks ?? null,
        },
      });
      await this.audit.log(tx, ctx, 'CLOSE', 'Shift', id, { status: shift.status }, { ...updated, denomination });
    });
    return this.detail(stationId, id);
  }

  async reopen(stationId: string, id: string, reason: string, ctx: Ctx) {
    await this.prisma.tx(async (tx) => {
      const shift = await this.getShift(tx, stationId, id);
      if (shift.status !== 'CLOSED') throw new BadRequestException('Shift is not closed');
      await this.assertDayNotClosed(tx, stationId, shift.businessDate);
      const otherOpen = await tx.shift.findFirst({ where: { stationId, status: 'OPEN', id: { not: id } }, include: { template: true } });
      if (otherOpen) throw new BadRequestException(`Close the ${otherOpen.template.name} shift of ${ymd(otherOpen.businessDate)} before reopening another shift`);
      await this.posting.reverseSource(tx, SRC_CLOSE, id, { ...this.postOpts(ctx), narration: `Shift reopened: ${reason}` });
      const denom = await tx.denomination.findUnique({ where: { shiftId: id } });
      if (denom) {
        await tx.denomination.delete({ where: { id: denom.id } });
        await this.audit.log(tx, ctx, 'DELETE', 'Denomination', denom.id, denom, { reason: `Shift reopened: ${reason}` });
      }
      const updated = await tx.shift.update({
        where: { id },
        data: {
          status: 'OPEN', closedAt: null, closedById: null, meterValue: null, creditValue: null, cardBankValue: null, directValue: null,
          cashExpected: null, cashCounted: null, shortExcess: null, shortExcessMode: null, chargedEmployeeId: null, closeJournalId: null,
          reopenCount: { increment: 1 },
        },
      });
      await this.audit.log(tx, ctx, 'REOPEN', 'Shift', id, shift, { ...updated, reason });
    });
    return this.detail(stationId, id);
  }

  // ───────────────────────────── rate change ─────────────────────────────

  /**
   * Mid-shift rate change: for every OPEN shift with readings of the product, close the current segment
   * at the snapshot meter / effectiveAt and open a new segment at the new rate. Re-posts affected shifts.
   */
  async applyRateChange(tx: Tx, stationId: string, productId: string, newRate: Decimal, effectiveAt: Date, snapshots: RateSnapshot[], ctx: Ctx) {
    const openShifts = await tx.shift.findMany({ where: { stationId, status: 'OPEN' } });
    const snap = new Map(snapshots.map((s) => [s.nozzleId, liters(s.meter)]));
    const touched: string[] = [];
    for (const shift of openShifts) {
      const readings = await tx.nozzleReading.findMany({
        where: { shiftId: shift.id, nozzle: { productId } },
        include: { nozzle: true },
        orderBy: [{ nozzleId: 'asc' }, { segmentNo: 'desc' }],
      });
      const current = new Map<string, (typeof readings)[number]>();
      for (const r of readings) if (!current.has(r.nozzleId)) current.set(r.nozzleId, r);
      let changed = false;
      for (const seg of current.values()) {
        if (effectiveAt.getTime() <= seg.fromAt.getTime()) {
          // the segment starts at/after the new rate: it simply carries the new rate
          const salesL = D(seg.salesLiters);
          await tx.nozzleReading.update({ where: { id: seg.id }, data: { rate: P(newRate), amount: P(money(salesL.times(newRate))) } });
          changed = true;
          continue;
        }
        const meter = snap.get(seg.nozzleId);
        if (meter == null) throw new BadRequestException(`Meter snapshot required for unit ${seg.nozzle.unitNo} (open shift ${shift.docNo})`);
        const opening = D(seg.openingMeter);
        if (meter.lt(opening)) throw new BadRequestException(`Unit ${seg.nozzle.unitNo}: snapshot ${meter.toFixed(3)} is below the opening meter ${opening.toFixed(3)}`);
        const closing = seg.closingMeter == null ? null : D(seg.closingMeter);
        if (closing && meter.gt(closing)) throw new BadRequestException(`Unit ${seg.nozzle.unitNo}: snapshot ${meter.toFixed(3)} is above the entered closing meter ${closing.toFixed(3)}`);
        const test = D(seg.testLiters);
        if (test.gt(meter.minus(opening))) throw new BadRequestException(`Unit ${seg.nozzle.unitNo}: test liters exceed the quantity before the rate change`);
        const oldSales = liters(meter.minus(opening).minus(test));
        await tx.nozzleReading.update({
          where: { id: seg.id },
          data: { closingMeter: P(meter), toAt: effectiveAt, salesLiters: P(oldSales), amount: P(money(oldSales.times(D(seg.rate)))) },
        });
        const newSales = closing ? liters(closing.minus(meter)) : new Decimal(0);
        await tx.nozzleReading.create({
          data: {
            stationId, shiftId: shift.id, nozzleId: seg.nozzleId, employeeId: seg.employeeId, segmentNo: seg.segmentNo + 1, fromAt: effectiveAt,
            openingMeter: P(meter), closingMeter: closing ? P(closing) : null, salesLiters: P(newSales), rate: P(newRate),
            amount: P(money(newSales.times(newRate))),
          },
        });
        changed = true;
      }
      if (changed) {
        await this.repost(tx, shift, ctx);
        touched.push(shift.id);
      }
    }
    return touched;
  }
}
