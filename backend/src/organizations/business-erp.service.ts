import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { BusinessAccountType, BusinessJobKind, BusinessJobStatus, BusinessOrderKind, BusinessOrderStatus, BusinessStockMoveKind, BusinessType, Prisma } from '@prisma/client';
import { z } from 'zod';
import { PrismaService } from '../prisma/prisma.service';
import { AuditService } from '../core/audit.service';
import { Ctx } from '../common/auth.decorators';
import { D, money, liters, P } from '../common/decimal';
import { toDateOnly, ymd } from '../common/dates';

const zDec = z.union([z.string(), z.number()]).transform((v) => String(v).trim()).refine((v) => /^-?\d+(\.\d+)?$/.test(v), 'Invalid number');
const zDecPos = zDec.refine((v) => D(v).gt(0), 'Must be greater than zero');
const zDecNonNeg = zDec.refine((v) => D(v).gte(0), 'Cannot be negative');
const zDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD date');

export const accountSchema = z.object({
  code: z.string().trim().min(1).max(30).optional(),
  name: z.string().trim().min(2).max(120),
  type: z.nativeEnum(BusinessAccountType),
  phone: z.string().trim().max(50).optional().nullable(),
  address: z.string().trim().max(300).optional().nullable(),
  referenceNo: z.string().trim().max(80).optional().nullable(),
  notes: z.string().trim().max(500).optional().nullable(),
  openingDebit: zDecNonNeg.optional().default('0'),
  openingCredit: zDecNonNeg.optional().default('0'),
});

export const ledgerEntrySchema = z.object({
  branchId: z.string().uuid().optional(),
  accountId: z.string().uuid(),
  counterAccountId: z.string().uuid().optional().nullable(),
  businessDate: zDate,
  category: z.enum(['SALE', 'PURCHASE', 'PAYMENT_IN', 'PAYMENT_OUT', 'EXPENSE', 'TRANSFER', 'ADJUST']),
  amount: zDecPos,
  description: z.string().trim().min(2).max(300),
});

export const itemSchema = z.object({
  sku: z.string().trim().min(1).max(40).optional(),
  name: z.string().trim().min(2).max(140),
  category: z.string().trim().min(1).max(80).default('General'),
  unit: z.string().trim().min(1).max(20).default('Pcs'),
  brand: z.string().trim().max(80).optional().nullable(),
  partNo: z.string().trim().max(80).optional().nullable(),
  vehicleModel: z.string().trim().max(120).optional().nullable(),
  rackLocation: z.string().trim().max(60).optional().nullable(),
  purchaseRate: zDecNonNeg.optional().default('0'),
  sellingRate: zDecNonNeg.optional().default('0'),
  reorderLevel: zDecNonNeg.optional().default('0'),
  openingQty: zDecNonNeg.optional().default('0'),
  openingRate: zDecNonNeg.optional().default('0'),
  notes: z.string().trim().max(400).optional().nullable(),
});

export const stockMoveSchema = z.object({
  branchId: z.string().uuid().optional(),
  itemId: z.string().uuid(),
  accountId: z.string().uuid().optional().nullable(),
  paymentAccountId: z.string().uuid().optional().nullable(),
  kind: z.enum(['IN', 'OUT', 'ADJUST_IN', 'ADJUST_OUT', 'PRODUCE_IN', 'PRODUCE_OUT']),
  businessDate: zDate,
  quantity: zDecPos,
  rate: zDecNonNeg.optional().default('0'),
  discount: zDecNonNeg.optional().default('0'),
  paymentMode: z.enum(['CASH', 'CREDIT', 'BANK', 'INTERNAL']).optional().default('CASH'),
  remarks: z.string().trim().max(400).optional().nullable(),
  jobId: z.string().uuid().optional().nullable(),
});

export const posBillSchema = z.object({
  branchId: z.string().uuid().optional(),
  businessDate: zDate,
  customerAccountId: z.string().uuid().optional().nullable(),
  paymentAccountId: z.string().uuid().optional().nullable(),
  paymentMode: z.enum(['CASH', 'CREDIT', 'BANK']).default('CASH'),
  discount: zDecNonNeg.optional().default('0'),
  remarks: z.string().trim().max(300).optional().nullable(),
  lines: z.array(z.object({
    itemId: z.string().uuid(),
    quantity: zDecPos,
    rate: zDecNonNeg,
  })).min(1),
});

export const jobSchema = z.object({
  branchId: z.string().uuid().optional(),
  kind: z.nativeEnum(BusinessJobKind),
  code: z.string().trim().min(1).max(30).optional(),
  name: z.string().trim().min(2).max(140),
  clientAccountId: z.string().uuid().optional().nullable(),
  location: z.string().trim().max(200).optional().nullable(),
  mixGrade: z.string().trim().max(120).optional().nullable(),
  contractValue: zDecNonNeg.optional().default('0'),
  budgetCost: zDecNonNeg.optional().default('0'),
  targetQty: zDecNonNeg.optional().default('0'),
  unitRate: zDecNonNeg.optional().default('0'),
  status: z.nativeEnum(BusinessJobStatus).optional().default('ACTIVE'),
  startDate: zDate,
  endDate: zDate.optional().nullable(),
  notes: z.string().trim().max(500).optional().nullable(),
});

export const jobEntrySchema = z.object({
  entryType: z.enum(['BILL', 'PAYMENT', 'MATERIAL', 'LABOUR', 'EQUIPMENT', 'EXPENSE', 'PRODUCTION', 'DISPATCH']),
  businessDate: zDate,
  description: z.string().trim().min(2).max(300),
  itemId: z.string().uuid().optional().nullable(),
  accountId: z.string().uuid().optional().nullable(),
  quantity: zDecNonNeg.optional().default('1'),
  unit: z.string().trim().max(20).optional().nullable(),
  rate: zDecNonNeg.optional().default('0'),
  amount: zDecNonNeg.optional(),
  paymentMode: z.enum(['CASH', 'CREDIT', 'BANK', 'INTERNAL']).optional().default('CREDIT'),
  materialsUsed: z.array(z.object({ itemId: z.string().uuid(), quantity: zDecPos })).optional(),
});

export const orderSchema = z.object({
  branchId: z.string().uuid().optional(),
  kind: z.nativeEnum(BusinessOrderKind),
  accountId: z.string().uuid(),
  businessDate: zDate,
  expectedDate: zDate.optional().nullable(),
  notes: z.string().trim().max(500).optional().nullable(),
  lines: z.array(z.object({ itemId: z.string().uuid(), quantity: zDecPos, unitRate: zDecNonNeg })).min(1),
});
export const orderStatusSchema = z.object({ status: z.nativeEnum(BusinessOrderStatus) });
export const progressSchema = z.object({ progressPct: zDecNonNeg.refine((value) => D(value).lte(100), 'Progress cannot exceed 100%') });

const IN_KINDS = new Set<BusinessStockMoveKind>(['OPENING', 'IN', 'ADJUST_IN', 'PRODUCE_IN']);
const RATE4 = (v: string | number | Prisma.Decimal) => new Prisma.Decimal(D(v).toDecimalPlaces(4).toFixed(4));
const QTY3 = (v: string | number | Prisma.Decimal) => new Prisma.Decimal(liters(v));
const AMT2 = (v: string | number | Prisma.Decimal) => new Prisma.Decimal(money(v));

function nextPrefix(type: BusinessAccountType) {
  const map: Record<BusinessAccountType, string> = {
    CASH: 'CSH', BANK: 'BNK', CUSTOMER: 'CUS', SUPPLIER: 'SUP', CLIENT: 'CLI',
    SUBCONTRACTOR: 'SUB', LABOUR: 'LBR', EQUIPMENT: 'EQP', EXPENSE: 'EXP',
    INCOME: 'INC', EQUITY: 'EQT', GENERAL: 'ACC',
  };
  return map[type] || 'ACC';
}

@Injectable()
export class BusinessErpService {
  constructor(private prisma: PrismaService, private audit: AuditService) {}

  /** Seeds clean system accounts (no fake transactions) when a business is created. */
  async seedCompanyAccounts(tx: Prisma.TransactionClient, companyId: string, type: BusinessType) {
    const existing = await tx.businessAccount.count({ where: { companyId } });
    if (existing > 0) return;
    const base: { code: string; name: string; type: BusinessAccountType; sysKey: string }[] = [
      { code: 'CSH-01', name: 'Cash in Hand', type: 'CASH', sysKey: 'CASH' },
      { code: 'BNK-01', name: 'Main Bank Account', type: 'BANK', sysKey: 'BANK' },
      { code: 'INC-01', name: 'Sales & Revenue', type: 'INCOME', sysKey: 'SALES' },
      { code: 'EXP-01', name: 'Purchases & Direct Cost', type: 'EXPENSE', sysKey: 'PURCHASES' },
      { code: 'EXP-02', name: 'General Expenses', type: 'EXPENSE', sysKey: 'EXPENSE' },
      { code: 'CUS-00', name: 'Walk-in Customer', type: 'CUSTOMER', sysKey: 'WALKIN' },
    ];
    if (type === 'CONTRACTOR') {
      base.push(
        { code: 'EXP-03', name: 'Labour & Wages', type: 'EXPENSE', sysKey: 'LABOUR_EXP' },
        { code: 'EXP-04', name: 'Equipment & Machinery Rent', type: 'EXPENSE', sysKey: 'EQUIP_EXP' },
      );
    }
    if (type === 'ASPHALT_PLANT') {
      base.push(
        { code: 'EXP-03', name: 'Diesel & Burner Fuel', type: 'EXPENSE', sysKey: 'PLANT_FUEL' },
        { code: 'EXP-04', name: 'Plant Maintenance', type: 'EXPENSE', sysKey: 'PLANT_MAINT' },
        { code: 'EXP-05', name: 'Electricity & Gas', type: 'EXPENSE', sysKey: 'PLANT_UTIL' },
      );
    }
    if (type === 'AUTO_PARTS') {
      base.push(
        { code: 'EXP-03', name: 'Shop Rent & Utilities', type: 'EXPENSE', sysKey: 'SHOP_UTIL' },
      );
    }
    await tx.businessAccount.createMany({
      data: base.map((b) => ({ companyId, code: b.code, name: b.name, type: b.type, isSystem: true, sysKey: b.sysKey })),
      skipDuplicates: true,
    });
  }

  async resolveAccess(userId: string, companyId: string, requestedBranchId?: string) {
    const membership = await this.prisma.companyMembership.findUnique({
      where: { companyId_userId: { companyId, userId } },
      include: { company: true },
    });
    if (!membership || !membership.company.active) throw new ForbiddenException('No access to this business');
    const grants = await this.prisma.branchMembership.findMany({
      where: { userId, branch: { companyId, active: true } },
      include: { branch: true },
      orderBy: { branch: { createdAt: 'asc' } },
    });
    if (!grants.length) throw new ForbiddenException('No active branch access in this business');
    let branch = grants[0].branch;
    if (requestedBranchId) {
      const found = grants.find((g) => g.branchId === requestedBranchId);
      if (!found) throw new ForbiddenException('No access to the selected branch');
      branch = found.branch;
    }
    return { membership, company: membership.company, branch, branches: grants.map((g) => g.branch) };
  }

  private assertCanWrite(role: string, businessType: BusinessType) {
    if (businessType === 'PETROL_PUMP') {
      throw new BadRequestException('Use the linked fuel station modules for petrol pump transactions. The generic business books are read-only pending reconciliation.');
    }
    if (!['ADMIN', 'MANAGER', 'ACCOUNTANT', 'OPERATOR'].includes(role)) {
      throw new ForbiddenException('Write permission required');
    }
  }

  private assertCanDelete(role: string) {
    if (!['ADMIN', 'MANAGER'].includes(role)) {
      throw new ForbiddenException('Manager or administrator access required to reverse entries');
    }
  }

  private async ensureSystemAccounts(tx: Prisma.TransactionClient, companyId: string, type: BusinessType) {
    await this.seedCompanyAccounts(tx, companyId, type);
    const list = await tx.businessAccount.findMany({ where: { companyId, isSystem: true } });
    return new Map(list.filter((a) => a.sysKey).map((a) => [a.sysKey!, a]));
  }

  private async makeDocNo(tx: Prisma.TransactionClient, companyId: string, prefix: string) {
    const count = await tx.businessLedgerEntry.count({ where: { companyId, docNo: { startsWith: `${prefix}-` } } });
    const stockCount = await tx.businessStockMove.count({ where: { companyId, docNo: { startsWith: `${prefix}-` } } });
    const num = Math.max(count, stockCount) + 1;
    return `${prefix}-${String(num).padStart(4, '0')}-${Date.now().toString(36).slice(-3).toUpperCase()}`;
  }

  private async computeItemStocks(companyId: string) {
    const [items, moves] = await Promise.all([
      this.prisma.businessItem.findMany({ where: { companyId, active: true }, orderBy: { name: 'asc' } }),
      this.prisma.businessStockMove.findMany({
        where: { companyId, status: 'POSTED' },
        orderBy: [{ businessDate: 'asc' }, { createdAt: 'asc' }],
      }),
    ]);
    const stats = new Map<string, { qty: ReturnType<typeof D>; value: ReturnType<typeof D>; inQty: ReturnType<typeof D>; outQty: ReturnType<typeof D> }>();
    for (const item of items) {
      const oq = D(item.openingQty);
      const or = D(item.openingRate).gt(0) ? D(item.openingRate) : D(item.purchaseRate);
      stats.set(item.id, { qty: oq, value: oq.times(or), inQty: oq, outQty: D(0) });
    }
    for (const m of moves) {
      const s = stats.get(m.itemId);
      if (!s) continue;
      const q = D(m.quantity);
      const amt = D(m.amount);
      if (IN_KINDS.has(m.kind)) {
        const effVal = amt.gt(0) ? amt : q.times(D(m.rate));
        s.qty = s.qty.plus(q);
        s.value = s.value.plus(effVal);
        s.inQty = s.inQty.plus(q);
      } else {
        const avg = s.qty.gt(0) ? s.value.div(s.qty) : D(0);
        s.qty = s.qty.minus(q);
        s.value = s.value.minus(avg.times(q));
        if (s.value.lt(0) || s.qty.lte(0)) s.value = s.qty.lte(0) ? D(0) : s.value;
        s.outQty = s.outQty.plus(q);
      }
    }
    return items.map((item) => {
      const s = stats.get(item.id)!;
      const avgRate = s.qty.gt(0) ? s.value.div(s.qty) : D(item.purchaseRate);
      return {
        ...item,
        purchaseRate: item.purchaseRate.toString(),
        sellingRate: item.sellingRate.toString(),
        reorderLevel: item.reorderLevel.toString(),
        openingQty: item.openingQty.toString(),
        openingRate: item.openingRate.toString(),
        stockQty: liters(s.qty),
        totalIn: liters(s.inQty),
        totalOut: liters(s.outQty),
        avgRate: avgRate.toDecimalPlaces(2).toFixed(2),
        stockValue: money(s.value.gt(0) ? s.value : D(0)),
        lowStock: s.qty.lte(D(item.reorderLevel)),
      };
    });
  }

  private async computeAccountsWithBalances(companyId: string) {
    const [accounts, sums] = await Promise.all([
      this.prisma.businessAccount.findMany({ where: { companyId, active: true }, orderBy: [{ type: 'asc' }, { name: 'asc' }] }),
      this.prisma.businessLedgerEntry.groupBy({
        by: ['accountId'],
        where: { companyId, status: 'POSTED' },
        _sum: { debit: true, credit: true },
      }),
    ]);
    const map = new Map(sums.map((r) => [r.accountId, { dr: D(r._sum.debit ?? 0), cr: D(r._sum.credit ?? 0) }]));
    return accounts.map((a) => {
      const t = map.get(a.id) ?? { dr: D(0), cr: D(0) };
      const totalDebit = D(a.openingDebit).plus(t.dr);
      const totalCredit = D(a.openingCredit).plus(t.cr);
      const net = totalDebit.minus(totalCredit); // Positive is debit/asset; negative is credit/liability.
      return {
        ...a,
        openingDebit: money(a.openingDebit),
        openingCredit: money(a.openingCredit),
        totalDebit: money(totalDebit),
        totalCredit: money(totalCredit),
        balance: money(net),
        side: net.gt(0) ? 'DR' : net.lt(0) ? 'CR' : 'NIL',
        absBalance: money(net.abs()),
      };
    });
  }

  async getDashboard(companyId: string, userId: string, branchId?: string) {
    const access = await this.resolveAccess(userId, companyId, branchId);
    await this.prisma.tx((tx) => this.ensureSystemAccounts(tx, companyId, access.company.businessType));
    const [accounts, items, jobs, recentLedger, recentStock] = await Promise.all([
      this.computeAccountsWithBalances(companyId),
      this.computeItemStocks(companyId),
      this.prisma.businessJob.findMany({
        where: { companyId },
        include: { entries: { where: { status: 'POSTED' } }, clientAccount: { select: { id: true, name: true } } },
        orderBy: { createdAt: 'desc' },
      }),
      this.prisma.businessLedgerEntry.findMany({
        where: { companyId, status: 'POSTED' },
        include: { account: { select: { id: true, name: true, type: true } } },
        orderBy: [{ businessDate: 'desc' }, { createdAt: 'desc' }],
        take: 10,
      }),
      this.prisma.businessStockMove.findMany({
        where: { companyId, status: 'POSTED' },
        include: { item: { select: { id: true, name: true, unit: true, sku: true } }, account: { select: { id: true, name: true } } },
        orderBy: [{ businessDate: 'desc' }, { createdAt: 'desc' }],
        take: 10,
      }),
    ]);

    const todayStr = ymd(new Date());
    const todayDate = toDateOnly(todayStr);
    const fourteenAgo = new Date(todayDate.getTime() - 13 * 86400000);
    const trendEntries = await this.prisma.businessLedgerEntry.findMany({
      where: { companyId, status: 'POSTED', businessDate: { gte: fourteenAgo }, category: { in: ['SALE', 'PURCHASE', 'EXPENSE'] } },
      select: { businessDate: true, category: true, debit: true, credit: true },
    });

    let cashAndBank = D(0);
    let receivables = D(0);
    let payables = D(0);
    let incomeTotal = D(0);
    let expenseTotal = D(0);
    for (const a of accounts) {
      const bal = D(a.balance);
      if (a.type === 'CASH' || a.type === 'BANK') cashAndBank = cashAndBank.plus(bal);
      else if (['CUSTOMER', 'CLIENT'].includes(a.type)) { if (bal.gt(0)) receivables = receivables.plus(bal); else payables = payables.plus(bal.abs()); }
      else if (['SUPPLIER', 'SUBCONTRACTOR', 'LABOUR', 'EQUIPMENT'].includes(a.type)) { if (bal.lt(0)) payables = payables.plus(bal.abs()); else receivables = receivables.plus(bal); }
      else if (a.type === 'INCOME') incomeTotal = incomeTotal.plus(bal.neg());
      else if (a.type === 'EXPENSE') expenseTotal = expenseTotal.plus(bal);
    }

    const stockValue = items.reduce((acc, i) => acc.plus(D(i.stockValue)), D(0));
    const lowStockItems = items.filter((i) => i.lowStock);

    const trendMap = new Map<string, { date: string; sales: ReturnType<typeof D>; expense: ReturnType<typeof D> }>();
    for (let i = 0; i < 14; i++) {
      const d = ymd(new Date(fourteenAgo.getTime() + i * 86400000));
      trendMap.set(d, { date: d, sales: D(0), expense: D(0) });
    }
    let todaySales = D(0);
    let todayPurchases = D(0);
    let todayExpenses = D(0);
    for (const e of trendEntries) {
      const key = ymd(e.businessDate);
      const bucket = trendMap.get(key);
      if (e.category === 'SALE' && D(e.credit).gt(0)) {
        if (bucket) bucket.sales = bucket.sales.plus(D(e.credit));
        if (key === todayStr) todaySales = todaySales.plus(D(e.credit));
      } else if (e.category === 'PURCHASE' && D(e.debit).gt(0)) {
        if (bucket) bucket.expense = bucket.expense.plus(D(e.debit));
        if (key === todayStr) todayPurchases = todayPurchases.plus(D(e.debit));
      } else if (e.category === 'EXPENSE' && D(e.debit).gt(0)) {
        if (bucket) bucket.expense = bucket.expense.plus(D(e.debit));
        if (key === todayStr) todayExpenses = todayExpenses.plus(D(e.debit));
      }
    }

    let totalContractValue = D(0);
    let totalBilled = D(0);
    let totalJobCost = D(0);
    let totalReceived = D(0);
    let todayProductionTons = D(0);
    let todayDispatchedTons = D(0);
    let totalProductionTons = D(0);
    let totalDispatchedTons = D(0);

    for (const j of jobs) {
      totalContractValue = totalContractValue.plus(D(j.contractValue));
      for (const e of j.entries) {
        const key = ymd(e.businessDate);
        if (e.entryType === 'BILL') totalBilled = totalBilled.plus(D(e.amount));
        else if (e.entryType === 'PAYMENT') totalReceived = totalReceived.plus(D(e.amount));
        else if (['MATERIAL', 'LABOUR', 'EQUIPMENT', 'EXPENSE'].includes(e.entryType)) totalJobCost = totalJobCost.plus(D(e.amount));
        else if (e.entryType === 'PRODUCTION') {
          totalProductionTons = totalProductionTons.plus(D(e.quantity));
          if (key === todayStr) todayProductionTons = todayProductionTons.plus(D(e.quantity));
        } else if (e.entryType === 'DISPATCH') {
          totalDispatchedTons = totalDispatchedTons.plus(D(e.quantity));
          if (key === todayStr) todayDispatchedTons = todayDispatchedTons.plus(D(e.quantity));
        }
      }
    }

    return {
      company: access.company,
      activeBranch: access.branch,
      branches: access.branches,
      role: access.membership.role,
      kpis: {
        cashAndBank: money(cashAndBank),
        receivables: money(receivables),
        payables: money(payables),
        netPosition: money(cashAndBank.plus(receivables).minus(payables)),
        stockValue: money(stockValue),
        itemCount: items.length,
        lowStockCount: lowStockItems.length,
        accountCount: accounts.length,
        incomeTotal: money(incomeTotal),
        expenseTotal: money(expenseTotal),
        netProfit: money(incomeTotal.minus(expenseTotal)),
        todaySales: money(todaySales),
        todayPurchases: money(todayPurchases),
        todayExpenses: money(todayExpenses),
      },
      jobsSummary: {
        totalCount: jobs.length,
        activeCount: jobs.filter((j) => j.status === 'ACTIVE').length,
        totalContractValue: money(totalContractValue),
        totalBilled: money(totalBilled),
        totalReceived: money(totalReceived),
        totalCost: money(totalJobCost),
        profit: money(totalBilled.minus(totalJobCost)),
        todayProductionTons: liters(todayProductionTons),
        todayDispatchedTons: liters(todayDispatchedTons),
        totalProductionTons: liters(totalProductionTons),
        totalDispatchedTons: liters(totalDispatchedTons),
      },
      lowStockItems: lowStockItems.slice(0, 8),
      trend: Array.from(trendMap.values()).map((r) => ({ date: r.date, sales: money(r.sales), expense: money(r.expense) })),
      recentLedger: recentLedger.map((e) => ({ ...e, businessDate: ymd(e.businessDate), debit: money(e.debit), credit: money(e.credit) })),
      recentStock: recentStock.map((m) => ({ ...m, businessDate: ymd(m.businessDate), quantity: liters(m.quantity), rate: m.rate.toString(), discount: money(m.discount), amount: money(m.amount) })),
    };
  }

  async listAccounts(companyId: string, userId: string) {
    const access = await this.resolveAccess(userId, companyId);
    await this.prisma.tx((tx) => this.ensureSystemAccounts(tx, companyId, access.company.businessType));
    return this.computeAccountsWithBalances(companyId);
  }

  async createAccount(companyId: string, userId: string, body: z.infer<typeof accountSchema>, ctx: Ctx) {
    const access = await this.resolveAccess(userId, companyId);
    this.assertCanWrite(access.membership.role, access.company.businessType);
    return this.prisma.tx(async (tx) => {
      const count = await tx.businessAccount.count({ where: { companyId, type: body.type } });
      const code = body.code?.toUpperCase() || `${nextPrefix(body.type)}-${String(count + 1).padStart(3, '0')}`;
      if (await tx.businessAccount.findUnique({ where: { companyId_code: { companyId, code } } })) {
        throw new BadRequestException(`Account code ${code} already exists`);
      }
      const row = await tx.businessAccount.create({
        data: {
          companyId, code, name: body.name, type: body.type,
          phone: body.phone || null, address: body.address || null,
          referenceNo: body.referenceNo || null, notes: body.notes || null,
          openingDebit: AMT2(body.openingDebit), openingCredit: AMT2(body.openingCredit),
        },
      });
      await this.audit.log(tx, ctx, 'CREATE', 'BusinessAccount', row.id, null, { companyId, code, name: body.name, type: body.type });
      return row;
    });
  }

  async getAccountDetail(companyId: string, accountId: string, userId: string) {
    await this.resolveAccess(userId, companyId);
    const account = await this.prisma.businessAccount.findFirst({ where: { id: accountId, companyId } });
    if (!account) throw new NotFoundException('Account not found');
    const entries = await this.prisma.businessLedgerEntry.findMany({
      where: { companyId, accountId, status: 'POSTED' },
      include: { counterAccount: { select: { id: true, name: true, code: true } }, branch: { select: { id: true, name: true } } },
      orderBy: [{ businessDate: 'asc' }, { createdAt: 'asc' }],
    });
    let running = D(account.openingDebit).minus(D(account.openingCredit));
    let totalDr = D(account.openingDebit);
    let totalCr = D(account.openingCredit);
    const lines = entries.map((e) => {
      totalDr = totalDr.plus(D(e.debit));
      totalCr = totalCr.plus(D(e.credit));
      running = running.plus(D(e.debit)).minus(D(e.credit));
      return {
        ...e,
        businessDate: ymd(e.businessDate),
        debit: money(e.debit),
        credit: money(e.credit),
        runningBalance: money(running),
        side: running.gt(0) ? 'DR' : running.lt(0) ? 'CR' : 'NIL',
      };
    });
    return {
      account: {
        ...account,
        openingDebit: money(account.openingDebit),
        openingCredit: money(account.openingCredit),
        totalDebit: money(totalDr),
        totalCredit: money(totalCr),
        balance: money(running),
        absBalance: money(running.abs()),
        side: running.gt(0) ? 'DR' : running.lt(0) ? 'CR' : 'NIL',
      },
      lines,
    };
  }

  async postLedgerEntry(companyId: string, userId: string, body: z.infer<typeof ledgerEntrySchema>, ctx: Ctx) {
    const access = await this.resolveAccess(userId, companyId, body.branchId);
    this.assertCanWrite(access.membership.role, access.company.businessType);
    const amount = AMT2(body.amount);
    const date = toDateOnly(body.businessDate);
    return this.prisma.tx(async (tx) => {
      const sys = await this.ensureSystemAccounts(tx, companyId, access.company.businessType);
      const primary = await tx.businessAccount.findFirst({ where: { id: body.accountId, companyId, active: true } });
      if (!primary) throw new BadRequestException('Account not found in this business');
      let counterId = body.counterAccountId || null;
      if (!counterId) {
        if (body.category === 'PAYMENT_IN' || body.category === 'PAYMENT_OUT' || body.category === 'EXPENSE') counterId = sys.get('CASH')?.id ?? null;
        else if (body.category === 'SALE') counterId = sys.get('SALES')?.id ?? null;
        else if (body.category === 'PURCHASE') counterId = sys.get('PURCHASES')?.id ?? null;
        else if (body.category === 'TRANSFER') counterId = sys.get('BANK')?.id ?? null;
      }
      if (!counterId || counterId === primary.id) throw new BadRequestException('Select a different counter account');
      const counter = await tx.businessAccount.findFirst({ where: { id: counterId, companyId, active: true } });
      if (!counter) throw new BadRequestException('Counter account not found in this business');

      const docNo = await this.makeDocNo(tx, companyId, body.category.slice(0, 3).toUpperCase());
      // Debit/Credit side logic:
      // PAYMENT_IN: Dr Cash/Bank (counter), Cr Customer (primary)
      // PAYMENT_OUT: Dr Supplier/Party (primary), Cr Cash/Bank (counter)
      // SALE: Dr Customer (primary), Cr Sales/Income (counter)
      // PURCHASE: Dr Purchases/Expense (counter), Cr Supplier (primary)
      // EXPENSE: Dr Expense (primary), Cr Cash/Bank (counter)
      // TRANSFER: Dr primary, Cr counter
      let drId = primary.id;
      let crId = counter.id;
      if (body.category === 'PAYMENT_IN' || body.category === 'PURCHASE') {
        drId = counter.id;
        crId = primary.id;
      }
      const pairId = `${docNo}`;
      const rows = await Promise.all([
        tx.businessLedgerEntry.create({
          data: {
            companyId, branchId: access.branch.id, accountId: drId, counterAccountId: crId,
            businessDate: date, docNo, category: body.category, description: body.description,
            debit: amount, credit: AMT2(0), sourceType: 'MANUAL_ENTRY', sourceId: pairId, createdById: ctx.user.id,
          },
        }),
        tx.businessLedgerEntry.create({
          data: {
            companyId, branchId: access.branch.id, accountId: crId, counterAccountId: drId,
            businessDate: date, docNo, category: body.category, description: body.description,
            debit: AMT2(0), credit: amount, sourceType: 'MANUAL_ENTRY', sourceId: pairId, createdById: ctx.user.id,
          },
        }),
      ]);
      await this.audit.log(tx, ctx, 'CREATE', 'BusinessLedgerEntry', docNo, null, { companyId, category: body.category, amount: money(amount) });
      return { docNo, entries: rows };
    });
  }

  async deleteLedgerByDoc(companyId: string, docNo: string, userId: string, ctx: Ctx) {
    const access = await this.resolveAccess(userId, companyId);
    this.assertCanDelete(access.membership.role);
    return this.prisma.tx(async (tx) => {
      const updated = await tx.businessLedgerEntry.updateMany({
        where: { companyId, docNo, status: 'POSTED' },
        data: { status: 'DELETED', deletedAt: new Date() },
      });
      if (updated.count === 0) throw new NotFoundException('Ledger document not found or already deleted');
      await tx.businessStockMove.updateMany({
        where: { companyId, docNo, status: 'POSTED' },
        data: { status: 'DELETED', deletedAt: new Date() },
      });
      await this.audit.log(tx, ctx, 'DELETE', 'BusinessLedgerDoc', docNo, null, { companyId, count: updated.count });
      return { docNo, reversed: updated.count };
    });
  }

  async listItems(companyId: string, userId: string) {
    await this.resolveAccess(userId, companyId);
    return this.computeItemStocks(companyId);
  }

  async createItem(companyId: string, userId: string, body: z.infer<typeof itemSchema>, ctx: Ctx) {
    const access = await this.resolveAccess(userId, companyId);
    this.assertCanWrite(access.membership.role, access.company.businessType);
    return this.prisma.tx(async (tx) => {
      const count = await tx.businessItem.count({ where: { companyId } });
      const sku = body.sku?.toUpperCase() || `ITM-${String(count + 1).padStart(4, '0')}`;
      if (await tx.businessItem.findUnique({ where: { companyId_sku: { companyId, sku } } })) {
        throw new BadRequestException(`SKU ${sku} already exists`);
      }
      const row = await tx.businessItem.create({
        data: {
          companyId, sku, name: body.name, category: body.category, unit: body.unit,
          brand: body.brand || null, partNo: body.partNo || null, vehicleModel: body.vehicleModel || null,
          rackLocation: body.rackLocation || null,
          purchaseRate: RATE4(body.purchaseRate), sellingRate: RATE4(body.sellingRate),
          reorderLevel: QTY3(body.reorderLevel), openingQty: QTY3(body.openingQty),
          openingRate: RATE4(D(body.openingRate).gt(0) ? body.openingRate : body.purchaseRate),
          notes: body.notes || null,
        },
      });
      await this.audit.log(tx, ctx, 'CREATE', 'BusinessItem', row.id, null, { companyId, sku, name: body.name });
      return row;
    });
  }

  async listStockMoves(companyId: string, userId: string) {
    await this.resolveAccess(userId, companyId);
    const rows = await this.prisma.businessStockMove.findMany({
      where: { companyId, status: 'POSTED' },
      include: {
        item: { select: { id: true, sku: true, name: true, unit: true, category: true } },
        account: { select: { id: true, name: true, code: true, type: true } },
        job: { select: { id: true, code: true, name: true } },
      },
      orderBy: [{ businessDate: 'desc' }, { createdAt: 'desc' }],
      take: 300,
    });
    return rows.map((m) => ({
      ...m, businessDate: ymd(m.businessDate), quantity: liters(m.quantity),
      rate: m.rate.toString(), discount: money(m.discount), amount: money(m.amount),
    }));
  }

  private async getStockQtyTx(tx: Prisma.TransactionClient, companyId: string, itemId: string) {
    const item = await tx.businessItem.findFirst({ where: { id: itemId, companyId } });
    if (!item) throw new BadRequestException('Item not found');
    const moves = await tx.businessStockMove.findMany({ where: { companyId, itemId, status: 'POSTED' }, select: { kind: true, quantity: true } });
    let qty = D(item.openingQty);
    for (const m of moves) qty = IN_KINDS.has(m.kind) ? qty.plus(D(m.quantity)) : qty.minus(D(m.quantity));
    return { item, qty };
  }

  async createStockMove(companyId: string, userId: string, body: z.infer<typeof stockMoveSchema>, ctx: Ctx) {
    const access = await this.resolveAccess(userId, companyId, body.branchId);
    this.assertCanWrite(access.membership.role, access.company.businessType);
    const date = toDateOnly(body.businessDate);
    return this.prisma.tx(async (tx) => {
      const { item, qty: currentQty } = await this.getStockQtyTx(tx, companyId, body.itemId);
      for (const accountId of [body.accountId, body.paymentAccountId].filter((id): id is string => !!id)) {
        const account = await tx.businessAccount.findFirst({ where: { id: accountId, companyId, active: true } });
        if (!account) throw new BadRequestException('Selected account does not belong to this business');
      }
      if (body.jobId && !await tx.businessJob.findFirst({ where: { id: body.jobId, companyId } })) {
        throw new BadRequestException('Selected job does not belong to this business');
      }
      const isOut = !IN_KINDS.has(body.kind);
      const moveQty = D(body.quantity);
      if (isOut && currentQty.lt(moveQty)) {
        throw new BadRequestException(`Insufficient stock for ${item.name}: available ${liters(currentQty)} ${item.unit}`);
      }
      const effRate = D(body.rate).gt(0) ? D(body.rate) : (isOut ? D(item.sellingRate) : D(item.purchaseRate));
      const gross = moveQty.times(effRate);
      const disc = D(body.discount);
      const net = gross.minus(disc);
      if (net.lt(0)) throw new BadRequestException('Discount cannot exceed total amount');

      const prefix = body.kind === 'IN' ? 'SIN' : body.kind === 'OUT' ? 'SOT' : body.kind === 'PRODUCE_IN' ? 'BPR' : 'ADJ';
      const docNo = await this.makeDocNo(tx, companyId, prefix);
      const move = await tx.businessStockMove.create({
        data: {
          companyId, branchId: access.branch.id, itemId: item.id, accountId: body.accountId || null,
          kind: body.kind, businessDate: date, docNo,
          quantity: QTY3(moveQty), rate: RATE4(effRate), discount: AMT2(disc), amount: AMT2(net),
          paymentMode: body.paymentMode, remarks: body.remarks || null, jobId: body.jobId || null,
          createdById: ctx.user.id,
        },
      });

      // Auto-post to Accounts ledger when money is involved (IN purchase / OUT sale)
      if (net.gt(0) && (body.kind === 'IN' || body.kind === 'OUT') && body.paymentMode !== 'INTERNAL') {
        const sys = await this.ensureSystemAccounts(tx, companyId, access.company.businessType);
        const cashOrBank = body.paymentAccountId
          || (body.paymentMode === 'BANK' ? sys.get('BANK')?.id : sys.get('CASH')?.id)
          || sys.get('CASH')?.id;
        const partyId = body.accountId || (body.kind === 'OUT' ? sys.get('WALKIN')?.id : null);
        const desc = `${body.kind === 'IN' ? 'Stock IN' : 'Stock OUT'}: ${item.name} (${liters(moveQty)} ${item.unit} × ${effRate.toDecimalPlaces(2).toFixed(2)})${body.remarks ? ` — ${body.remarks}` : ''}`;

        if (body.kind === 'IN') {
          const purAcc = sys.get('PURCHASES')?.id;
          const creditTarget = body.paymentMode === 'CREDIT' && partyId ? partyId : cashOrBank;
          if (purAcc && creditTarget) {
            await tx.businessLedgerEntry.createMany({
              data: [
                { companyId, branchId: access.branch.id, accountId: purAcc, counterAccountId: creditTarget, businessDate: date, docNo, category: 'PURCHASE', description: desc, debit: AMT2(net), credit: AMT2(0), sourceType: 'STOCK_MOVE', sourceId: move.id, createdById: ctx.user.id },
                { companyId, branchId: access.branch.id, accountId: creditTarget, counterAccountId: purAcc, businessDate: date, docNo, category: 'PURCHASE', description: desc, debit: AMT2(0), credit: AMT2(net), sourceType: 'STOCK_MOVE', sourceId: move.id, createdById: ctx.user.id },
              ],
            });
          }
        } else {
          const saleAcc = sys.get('SALES')?.id;
          const debitTarget = body.paymentMode === 'CREDIT' && partyId ? partyId : cashOrBank;
          if (saleAcc && debitTarget) {
            await tx.businessLedgerEntry.createMany({
              data: [
                { companyId, branchId: access.branch.id, accountId: debitTarget, counterAccountId: saleAcc, businessDate: date, docNo, category: 'SALE', description: desc, debit: AMT2(net), credit: AMT2(0), sourceType: 'STOCK_MOVE', sourceId: move.id, createdById: ctx.user.id },
                { companyId, branchId: access.branch.id, accountId: saleAcc, counterAccountId: debitTarget, businessDate: date, docNo, category: 'SALE', description: desc, debit: AMT2(0), credit: AMT2(net), sourceType: 'STOCK_MOVE', sourceId: move.id, createdById: ctx.user.id },
              ],
            });
          }
        }
      }
      await this.audit.log(tx, ctx, 'CREATE', 'BusinessStockMove', move.id, null, { companyId, docNo, kind: body.kind, qty: liters(moveQty), amount: money(net) });
      return { ...move, businessDate: ymd(move.businessDate), quantity: liters(move.quantity), rate: move.rate.toString(), amount: money(move.amount), newStock: liters(isOut ? currentQty.minus(moveQty) : currentQty.plus(moveQty)) };
    });
  }

  async createPosBill(companyId: string, userId: string, body: z.infer<typeof posBillSchema>, ctx: Ctx) {
    const access = await this.resolveAccess(userId, companyId, body.branchId);
    this.assertCanWrite(access.membership.role, access.company.businessType);
    const date = toDateOnly(body.businessDate);
    return this.prisma.tx(async (tx) => {
      const sys = await this.ensureSystemAccounts(tx, companyId, access.company.businessType);
      for (const accountId of [body.customerAccountId, body.paymentAccountId].filter((id): id is string => !!id)) {
        const account = await tx.businessAccount.findFirst({ where: { id: accountId, companyId, active: true } });
        if (!account) throw new BadRequestException('Selected account does not belong to this business');
      }
      const docNo = await this.makeDocNo(tx, companyId, 'POS');
      let subtotal = D(0);
      const summaryParts: string[] = [];
      for (const line of body.lines) {
        const { item, qty: available } = await this.getStockQtyTx(tx, companyId, line.itemId);
        const q = D(line.quantity);
        if (available.lt(q)) throw new BadRequestException(`Insufficient stock for ${item.name}: available ${liters(available)} ${item.unit}`);
        const rate = D(line.rate).gt(0) ? D(line.rate) : D(item.sellingRate);
        const lineAmt = q.times(rate);
        subtotal = subtotal.plus(lineAmt);
        summaryParts.push(`${item.name} × ${liters(q)}`);
        await tx.businessStockMove.create({
          data: {
            companyId, branchId: access.branch.id, itemId: item.id, accountId: body.customerAccountId || null,
            kind: 'OUT', businessDate: date, docNo, quantity: QTY3(q), rate: RATE4(rate),
            discount: AMT2(0), amount: AMT2(lineAmt), paymentMode: body.paymentMode,
            remarks: body.remarks || `POS Bill ${docNo}`, createdById: ctx.user.id,
          },
        });
      }
      const disc = D(body.discount);
      const net = subtotal.minus(disc);
      if (net.lte(0)) throw new BadRequestException('Bill total must be greater than zero');
      const saleAcc = sys.get('SALES')?.id;
      const targetAcc = body.paymentMode === 'CREDIT'
        ? (body.customerAccountId || sys.get('WALKIN')?.id)
        : (body.paymentAccountId || (body.paymentMode === 'BANK' ? sys.get('BANK')?.id : sys.get('CASH')?.id));
      const desc = `POS Bill (${summaryParts.join(', ')})${body.remarks ? ` — ${body.remarks}` : ''}`;
      if (saleAcc && targetAcc) {
        await tx.businessLedgerEntry.createMany({
          data: [
            { companyId, branchId: access.branch.id, accountId: targetAcc, counterAccountId: saleAcc, businessDate: date, docNo, category: 'SALE', description: desc, debit: AMT2(net), credit: AMT2(0), sourceType: 'POS_BILL', sourceId: docNo, createdById: ctx.user.id },
            { companyId, branchId: access.branch.id, accountId: saleAcc, counterAccountId: targetAcc, businessDate: date, docNo, category: 'SALE', description: desc, debit: AMT2(0), credit: AMT2(net), sourceType: 'POS_BILL', sourceId: docNo, createdById: ctx.user.id },
          ],
        });
      }
      await this.audit.log(tx, ctx, 'CREATE', 'BusinessPosBill', docNo, null, { companyId, lines: body.lines.length, total: money(net) });
      return { docNo, subtotal: money(subtotal), discount: money(disc), total: money(net) };
    });
  }

  async deleteStockMove(companyId: string, moveId: string, userId: string, ctx: Ctx) {
    const access = await this.resolveAccess(userId, companyId);
    this.assertCanDelete(access.membership.role);
    return this.prisma.tx(async (tx) => {
      const move = await tx.businessStockMove.findFirst({ where: { id: moveId, companyId, status: 'POSTED' } });
      if (!move) throw new NotFoundException('Stock movement not found');
      await tx.businessStockMove.update({ where: { id: move.id }, data: { status: 'DELETED', deletedAt: new Date() } });
      await tx.businessLedgerEntry.updateMany({ where: { companyId, docNo: move.docNo, status: 'POSTED' }, data: { status: 'DELETED', deletedAt: new Date() } });
      await this.audit.log(tx, ctx, 'DELETE', 'BusinessStockMove', move.id, null, { docNo: move.docNo });
      return { id: move.id, docNo: move.docNo };
    });
  }

  async listJobs(companyId: string, userId: string) {
    await this.resolveAccess(userId, companyId);
    const jobs = await this.prisma.businessJob.findMany({
      where: { companyId },
      include: {
        clientAccount: { select: { id: true, name: true, code: true } },
        entries: { where: { status: 'POSTED' }, orderBy: [{ businessDate: 'desc' }, { createdAt: 'desc' }] },
      },
      orderBy: { createdAt: 'desc' },
    });
    return jobs.map((j) => {
      let billed = D(0), received = D(0), cost = D(0), produced = D(0), dispatched = D(0);
      for (const e of j.entries) {
        if (e.entryType === 'BILL') billed = billed.plus(D(e.amount));
        else if (e.entryType === 'PAYMENT') received = received.plus(D(e.amount));
        else if (['MATERIAL', 'LABOUR', 'EQUIPMENT', 'EXPENSE'].includes(e.entryType)) cost = cost.plus(D(e.amount));
        else if (e.entryType === 'PRODUCTION') produced = produced.plus(D(e.quantity));
        else if (e.entryType === 'DISPATCH') dispatched = dispatched.plus(D(e.quantity));
      }
      return {
        ...j,
        startDate: ymd(j.startDate),
        endDate: j.endDate ? ymd(j.endDate) : null,
        contractValue: money(j.contractValue),
        budgetCost: money(j.budgetCost),
        targetQty: liters(j.targetQty),
        unitRate: j.unitRate.toString(),
        totals: {
          billed: money(billed),
          received: money(received),
          due: money(billed.minus(received)),
          cost: money(cost),
          profit: money(billed.minus(cost)),
          budgetRemaining: money(D(j.budgetCost).minus(cost)),
          produced: liters(produced),
          dispatched: liters(dispatched),
        },
        entries: j.entries.map((e) => ({ ...e, businessDate: ymd(e.businessDate), quantity: liters(e.quantity), rate: e.rate.toString(), amount: money(e.amount) })),
      };
    });
  }

  async createJob(companyId: string, userId: string, body: z.infer<typeof jobSchema>, ctx: Ctx) {
    const access = await this.resolveAccess(userId, companyId, body.branchId);
    this.assertCanWrite(access.membership.role, access.company.businessType);
    return this.prisma.tx(async (tx) => {
      if (body.clientAccountId && !await tx.businessAccount.findFirst({ where: { id: body.clientAccountId, companyId, active: true } })) {
        throw new BadRequestException('Selected client account does not belong to this business');
      }
      const count = await tx.businessJob.count({ where: { companyId, kind: body.kind } });
      const prefix = body.kind === 'BATCH_MIX' ? 'BMX' : 'PRJ';
      const code = body.code?.toUpperCase() || `${prefix}-${String(count + 1).padStart(3, '0')}`;
      const row = await tx.businessJob.create({
        data: {
          companyId, branchId: access.branch.id, kind: body.kind, code, name: body.name,
          clientAccountId: body.clientAccountId || null, location: body.location || null,
          mixGrade: body.mixGrade || null, contractValue: AMT2(body.contractValue),
          budgetCost: AMT2(body.budgetCost), targetQty: QTY3(body.targetQty),
          unitRate: RATE4(body.unitRate), status: body.status,
          startDate: toDateOnly(body.startDate), endDate: body.endDate ? toDateOnly(body.endDate) : null,
          notes: body.notes || null,
        },
      });
      await this.audit.log(tx, ctx, 'CREATE', 'BusinessJob', row.id, null, { companyId, code, name: body.name, kind: body.kind });
      return row;
    });
  }

  async addJobEntry(companyId: string, jobId: string, userId: string, body: z.infer<typeof jobEntrySchema>, ctx: Ctx) {
    const access = await this.resolveAccess(userId, companyId);
    this.assertCanWrite(access.membership.role, access.company.businessType);
    const date = toDateOnly(body.businessDate);
    return this.prisma.tx(async (tx) => {
      const job = await tx.businessJob.findFirst({ where: { id: jobId, companyId } });
      if (!job) throw new NotFoundException('Site / batch not found');
      if (body.accountId && !await tx.businessAccount.findFirst({ where: { id: body.accountId, companyId, active: true } })) {
        throw new BadRequestException('Selected account does not belong to this business');
      }
      const sys = await this.ensureSystemAccounts(tx, companyId, access.company.businessType);
      const q = D(body.quantity);
      const r = D(body.rate);
      const amt = body.amount !== undefined && D(body.amount).gt(0) ? D(body.amount) : q.times(r);
      const docNo = await this.makeDocNo(tx, companyId, body.entryType.slice(0, 3).toUpperCase());

      // Auto stock updates when item is attached
      if (body.itemId && q.gt(0) && (body.entryType === 'MATERIAL' || body.entryType === 'PRODUCTION' || body.entryType === 'DISPATCH')) {
        const moveKind: BusinessStockMoveKind = body.entryType === 'PRODUCTION' ? 'PRODUCE_IN' : 'OUT';
        const { item, qty: avail } = await this.getStockQtyTx(tx, companyId, body.itemId);
        if (moveKind === 'OUT' && avail.lt(q)) {
          throw new BadRequestException(`Insufficient stock for ${item.name}: available ${liters(avail)} ${item.unit}`);
        }
        await tx.businessStockMove.create({
          data: {
            companyId, branchId: job.branchId, itemId: item.id, accountId: body.accountId || job.clientAccountId || null,
            kind: moveKind, businessDate: date, docNo, quantity: QTY3(q), rate: RATE4(r),
            discount: AMT2(0), amount: AMT2(amt), paymentMode: 'INTERNAL', remarks: `${job.name}: ${body.description}`,
            jobId: job.id, createdById: ctx.user.id,
          },
        });
      }

      // Raw materials consumed during Asphalt Plant batch production
      if (body.materialsUsed?.length) {
        for (const mat of body.materialsUsed) {
          const { item, qty: avail } = await this.getStockQtyTx(tx, companyId, mat.itemId);
          const mq = D(mat.quantity);
          if (avail.lt(mq)) throw new BadRequestException(`Insufficient ${item.name}: available ${liters(avail)} ${item.unit}`);
          await tx.businessStockMove.create({
            data: {
              companyId, branchId: job.branchId, itemId: item.id, kind: 'PRODUCE_OUT',
              businessDate: date, docNo, quantity: QTY3(mq), rate: RATE4(item.purchaseRate),
              discount: AMT2(0), amount: AMT2(mq.times(D(item.purchaseRate))),
              paymentMode: 'INTERNAL', remarks: `Used in ${job.name}`, jobId: job.id, createdById: ctx.user.id,
            },
          });
        }
      }

      const entry = await tx.businessJobEntry.create({
        data: {
          companyId, jobId: job.id, itemId: body.itemId || null, accountId: body.accountId || job.clientAccountId || null,
          entryType: body.entryType, businessDate: date, docNo, description: body.description,
          quantity: QTY3(q), unit: body.unit || null, rate: RATE4(r), amount: AMT2(amt), createdById: ctx.user.id,
        },
      });

      // Auto-post to Accounts ledger
      if (amt.gt(0) && body.entryType !== 'PRODUCTION') {
        const cashOrBank = body.paymentMode === 'BANK' ? sys.get('BANK')?.id : sys.get('CASH')?.id;
        const clientAcc = body.accountId || job.clientAccountId || sys.get('WALKIN')?.id;
        const desc = `${job.name} — ${body.description}`;
        if (body.entryType === 'BILL' || body.entryType === 'DISPATCH') {
          const dr = body.paymentMode === 'CREDIT' ? clientAcc : cashOrBank;
          const cr = sys.get('SALES')?.id;
          if (dr && cr) {
            await tx.businessLedgerEntry.createMany({
              data: [
                { companyId, branchId: job.branchId, accountId: dr, counterAccountId: cr, businessDate: date, docNo, category: 'SALE', description: desc, debit: AMT2(amt), credit: AMT2(0), sourceType: 'JOB_ENTRY', sourceId: entry.id, createdById: ctx.user.id },
                { companyId, branchId: job.branchId, accountId: cr, counterAccountId: dr, businessDate: date, docNo, category: 'SALE', description: desc, debit: AMT2(0), credit: AMT2(amt), sourceType: 'JOB_ENTRY', sourceId: entry.id, createdById: ctx.user.id },
              ],
            });
          }
        } else if (body.entryType === 'PAYMENT') {
          const dr = cashOrBank;
          const cr = clientAcc;
          if (dr && cr) {
            await tx.businessLedgerEntry.createMany({
              data: [
                { companyId, branchId: job.branchId, accountId: dr, counterAccountId: cr, businessDate: date, docNo, category: 'PAYMENT_IN', description: desc, debit: AMT2(amt), credit: AMT2(0), sourceType: 'JOB_ENTRY', sourceId: entry.id, createdById: ctx.user.id },
                { companyId, branchId: job.branchId, accountId: cr, counterAccountId: dr, businessDate: date, docNo, category: 'PAYMENT_IN', description: desc, debit: AMT2(0), credit: AMT2(amt), sourceType: 'JOB_ENTRY', sourceId: entry.id, createdById: ctx.user.id },
              ],
            });
          }
        } else if (['MATERIAL', 'LABOUR', 'EQUIPMENT', 'EXPENSE'].includes(body.entryType)) {
          const expKey = body.entryType === 'LABOUR' ? 'LABOUR_EXP' : body.entryType === 'EQUIPMENT' ? 'EQUIP_EXP' : 'EXPENSE';
          const dr = sys.get(expKey)?.id ?? sys.get('EXPENSE')?.id;
          const cr = body.paymentMode === 'CREDIT' && body.accountId ? body.accountId : cashOrBank;
          if (dr && cr && body.paymentMode !== 'INTERNAL') {
            await tx.businessLedgerEntry.createMany({
              data: [
                { companyId, branchId: job.branchId, accountId: dr, counterAccountId: cr, businessDate: date, docNo, category: 'EXPENSE', description: desc, debit: AMT2(amt), credit: AMT2(0), sourceType: 'JOB_ENTRY', sourceId: entry.id, createdById: ctx.user.id },
                { companyId, branchId: job.branchId, accountId: cr, counterAccountId: dr, businessDate: date, docNo, category: 'EXPENSE', description: desc, debit: AMT2(0), credit: AMT2(amt), sourceType: 'JOB_ENTRY', sourceId: entry.id, createdById: ctx.user.id },
              ],
            });
          }
        }
      }

      await this.audit.log(tx, ctx, 'CREATE', 'BusinessJobEntry', entry.id, null, { jobId, entryType: body.entryType, amount: money(amt) });
      return { ...entry, businessDate: ymd(entry.businessDate), quantity: liters(entry.quantity), rate: entry.rate.toString(), amount: money(entry.amount) };
    });
  }

  async deleteJobEntry(companyId: string, jobId: string, entryId: string, userId: string, ctx: Ctx) {
    const access = await this.resolveAccess(userId, companyId);
    this.assertCanDelete(access.membership.role);
    return this.prisma.tx(async (tx) => {
      const entry = await tx.businessJobEntry.findFirst({ where: { id: entryId, jobId, companyId, status: 'POSTED' } });
      if (!entry) throw new NotFoundException('Entry not found');
      await tx.businessJobEntry.update({ where: { id: entry.id }, data: { status: 'DELETED', deletedAt: new Date() } });
      await tx.businessLedgerEntry.updateMany({ where: { companyId, docNo: entry.docNo, status: 'POSTED' }, data: { status: 'DELETED', deletedAt: new Date() } });
      await tx.businessStockMove.updateMany({ where: { companyId, docNo: entry.docNo, status: 'POSTED' }, data: { status: 'DELETED', deletedAt: new Date() } });
      await this.audit.log(tx, ctx, 'DELETE', 'BusinessJobEntry', entry.id, null, { docNo: entry.docNo });
      return { id: entry.id, docNo: entry.docNo };
    });
  }

  /** Orders are operational commitments. Stock and the ledger change only through posted transactions. */
  async listOrders(companyId: string, userId: string, branchId?: string) {
    const access = await this.resolveAccess(userId, companyId, branchId);
    const allowedBranches = branchId ? [access.branch.id] : access.branches.map((branch) => branch.id);
    const rows = await this.prisma.businessOrder.findMany({
      where: { companyId, branchId: { in: allowedBranches } },
      include: { account: { select: { id: true, name: true, code: true } }, lines: { include: { item: { select: { id: true, name: true, sku: true, unit: true } } } } },
      orderBy: [{ businessDate: 'desc' }, { createdAt: 'desc' }],
      take: 100,
    });
    return rows.map((row) => ({
      ...row,
      businessDate: ymd(row.businessDate),
      expectedDate: row.expectedDate ? ymd(row.expectedDate) : null,
      total: money(row.lines.reduce((sum, line) => sum.plus(D(line.quantity).times(D(line.unitRate))), D(0))),
      lines: row.lines.map((line) => ({ ...line, quantity: liters(line.quantity), unitRate: line.unitRate.toString() })),
    }));
  }

  async createOrder(companyId: string, userId: string, body: z.infer<typeof orderSchema>, ctx: Ctx) {
    const access = await this.resolveAccess(userId, companyId, body.branchId);
    this.assertCanWrite(access.membership.role, access.company.businessType);
    if (!['AUTO_PARTS', 'WHOLESALE', 'RETAIL'].includes(access.company.businessType)) throw new BadRequestException('Orders are available to inventory businesses');
    return this.prisma.tx(async (tx) => {
      const account = await tx.businessAccount.findFirst({ where: { id: body.accountId, companyId, active: true } });
      if (!account || (body.kind === 'SALE' && !['CUSTOMER', 'CLIENT'].includes(account.type)) || (body.kind === 'PURCHASE' && account.type !== 'SUPPLIER')) {
        throw new BadRequestException('Select an account of the correct type from this business');
      }
      const uniqueIds = [...new Set(body.lines.map((line) => line.itemId))];
      const items = await tx.businessItem.findMany({ where: { companyId, id: { in: uniqueIds }, active: true }, select: { id: true } });
      if (items.length !== uniqueIds.length) throw new BadRequestException('One or more items do not belong to this business');
      const count = await tx.businessOrder.count({ where: { companyId, kind: body.kind } });
      const code = `${body.kind === 'SALE' ? 'SO' : 'PO'}-${String(count + 1).padStart(4, '0')}-${Date.now().toString(36).slice(-4).toUpperCase()}`;
      const row = await tx.businessOrder.create({
        data: {
          companyId, branchId: access.branch.id, kind: body.kind, code, accountId: account.id,
          businessDate: toDateOnly(body.businessDate), expectedDate: body.expectedDate ? toDateOnly(body.expectedDate) : null,
          notes: body.notes || null,
          lines: { create: body.lines.map((line) => ({ itemId: line.itemId, quantity: QTY3(line.quantity), unitRate: RATE4(line.unitRate) })) },
        },
        include: { lines: true },
      });
      await this.audit.log(tx, ctx, 'CREATE', 'BusinessOrder', row.id, null, { companyId, code, kind: body.kind, accountId: account.id });
      return { id: row.id, code: row.code };
    });
  }

  async updateOrderStatus(companyId: string, orderId: string, userId: string, body: z.infer<typeof orderStatusSchema>, ctx: Ctx) {
    const access = await this.resolveAccess(userId, companyId);
    this.assertCanWrite(access.membership.role, access.company.businessType);
    const row = await this.prisma.businessOrder.findFirst({ where: { id: orderId, companyId, branchId: { in: access.branches.map((branch) => branch.id) } } });
    if (!row) throw new NotFoundException('Order not found');
    if (row.status !== 'OPEN' || body.status === 'OPEN') throw new BadRequestException('Only open orders can be completed or cancelled');
    return this.prisma.tx(async (tx) => {
      const updated = await tx.businessOrder.update({ where: { id: orderId }, data: { status: body.status } });
      await this.audit.log(tx, ctx, 'UPDATE', 'BusinessOrder', row.id, { status: row.status }, { status: updated.status });
      return { id: updated.id, status: updated.status };
    });
  }

  async updateJobProgress(companyId: string, jobId: string, userId: string, body: z.infer<typeof progressSchema>, ctx: Ctx) {
    const access = await this.resolveAccess(userId, companyId);
    this.assertCanWrite(access.membership.role, access.company.businessType);
    if (access.company.businessType !== 'CONTRACTOR') throw new BadRequestException('Progress tracking applies to contractor projects');
    const job = await this.prisma.businessJob.findFirst({ where: { id: jobId, companyId, kind: 'PROJECT', branchId: { in: access.branches.map((branch) => branch.id) } } });
    if (!job) throw new NotFoundException('Project not found');
    return this.prisma.tx(async (tx) => {
      const updated = await tx.businessJob.update({ where: { id: job.id }, data: { progressPct: new Prisma.Decimal(body.progressPct) } });
      await this.audit.log(tx, ctx, 'UPDATE', 'BusinessJob', job.id, { progressPct: job.progressPct?.toString() ?? null }, { progressPct: updated.progressPct?.toString() ?? null });
      return { id: updated.id, progressPct: updated.progressPct?.toString() };
    });
  }
}
