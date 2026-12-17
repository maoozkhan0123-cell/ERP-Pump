import { BadRequestException, Body, Controller, Delete, Get, Injectable, Module, NotFoundException, Param, Post, Put, Query } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { Account, AccountType, Prisma } from '@prisma/client';
import { z } from 'zod';
import { Ctx, Perm, ReqCtx, StationId } from '../../common/auth.decorators';
import { toDateOnly, ymd, addDays } from '../../common/dates';
import { D, Decimal } from '../../common/decimal';
import { ZodPipe, zDate, zDecNonNeg } from '../../common/zod.pipe';
import { AccountsSetupService, DEFAULT_PARENT } from '../../core/accounts-setup.service';
import { AuditService } from '../../core/audit.service';
import { BalancesService } from '../../core/balances.service';
import { PrismaService } from '../../prisma/prisma.service';
import { KhataController, KhataService } from './khata.module';
import { CashVouchersModule } from '../cash-vouchers/cash-vouchers.module';

const ACCOUNT_TYPES = ['GROUP', 'GENERAL', 'CUSTOMER', 'SUPPLIER', 'BANK', 'CASH', 'EMPLOYEE', 'EXPENSE', 'PARTNER', 'INCOME', 'INVENTORY'] as const;

const optStr = z.string().trim().optional().nullable().transform((v) => (v ? v : null));

const accountSchema = z.object({
  name: z.string().trim().min(1),
  type: z.enum(ACCOUNT_TYPES),
  parentId: z.string().uuid().optional().nullable(),
  isGroup: z.boolean().optional(),
  phone: optStr,
  cnic: optStr,
  address: optStr,
  vehicleNumbers: z.array(z.string().trim().min(1)).optional().default([]),
  creditLimit: zDecNonNeg.optional().nullable(),
  bankAccountNo: optStr,
  active: z.boolean().optional(),
});
type AccountBody = z.infer<typeof accountSchema>;

const listSchema = z.object({
  type: z.enum(ACCOUNT_TYPES).optional(),
  search: z.string().trim().optional(),
  leafOnly: z.string().optional().transform((v) => v === 'true'),
  includeInactive: z.string().optional().transform((v) => v === 'true'),
});
const ledgerSchema = z.object({ from: zDate.optional(), to: zDate.optional() });
const finderSchema = z.object({ q: z.string().trim().min(1) });

/** Signed opening balance stored on the account (Dr +). Kept 0 by the app: openings are posted as OPENING journals. */
const openingOf = (a: Pick<Account, 'openingBalance' | 'openingType'>) => D(a.openingBalance).times(a.openingType === 'DR' ? 1 : -1);

@Injectable()
export class AccountsService {
  constructor(private prisma: PrismaService, private setup: AccountsSetupService, private audit: AuditService, private balances: BalancesService) {}

  private view(a: Account, bal: Decimal) {
    return {
      id: a.id, code: a.code, name: a.name, type: a.type, nature: a.nature, isGroup: a.isGroup, isSystem: a.isSystem, systemKey: a.systemKey,
      parentId: a.parentId, phone: a.phone, cnic: a.cnic, address: a.address, vehicleNumbers: a.vehicleNumbers, creditLimit: a.creditLimit,
      bankAccountNo: a.bankAccountNo, active: a.active, balance: bal.toFixed(2),
    };
  }

  /** All live accounts of a station with balances; group balances roll up their children. */
  async list(stationId: string, q: z.infer<typeof listSchema>) {
    const all = await this.prisma.account.findMany({ where: { stationId, deletedAt: null }, orderBy: { code: 'asc' } });
    const sums = await this.balances.allBalances([stationId]);
    const own = new Map<string, Decimal>();
    for (const a of all) {
      const s = sums.get(a.id);
      own.set(a.id, openingOf(a).plus(s ? s.debit.minus(s.credit) : 0));
    }
    const kids = new Map<string, Account[]>();
    for (const a of all) if (a.parentId) kids.set(a.parentId, [...(kids.get(a.parentId) ?? []), a]);
    const memo = new Map<string, Decimal>();
    const total = (a: Account): Decimal => {
      if (memo.has(a.id)) return memo.get(a.id)!;
      const t = (kids.get(a.id) ?? []).reduce((acc, c) => acc.plus(total(c)), own.get(a.id)!);
      memo.set(a.id, t);
      return t;
    };
    const s = q.search?.toLowerCase();
    return all
      .filter((a) => (q.includeInactive ? true : a.active))
      .filter((a) => (q.type ? a.type === q.type : true))
      .filter((a) => (q.leafOnly ? !a.isGroup : true))
      .filter((a) => !s || a.name.toLowerCase().includes(s) || a.code.includes(s) || (a.phone ?? '').includes(s) || a.vehicleNumbers.some((v) => v.toLowerCase().includes(s)))
      .map((a) => this.view(a, total(a)));
  }

  async tree(stationId: string) {
    const flat = await this.list(stationId, { leafOnly: false, includeInactive: true });
    type Node = (typeof flat)[number] & { children: Node[] };
    const byId = new Map<string, Node>(flat.map((a) => [a.id, { ...a, children: [] }]));
    const roots: Node[] = [];
    for (const n of byId.values()) {
      const p = n.parentId ? byId.get(n.parentId) : undefined;
      if (p) p.children.push(n);
      else roots.push(n);
    }
    return roots;
  }

  async get(stationId: string, id: string) {
    const a = await this.prisma.account.findFirst({ where: { id, stationId } });
    if (!a) throw new NotFoundException('Account not found');
    return this.view(a, await this.balances.balance(a.id));
  }

  private async resolveParent(tx: Prisma.TransactionClient, stationId: string, type: AccountType, parentId?: string | null) {
    let pid = parentId ?? null;
    if (!pid) {
      const key = DEFAULT_PARENT[type];
      if (!key) throw new BadRequestException(`parentId is required for accounts of type ${type}`);
      pid = await this.setup.sysId(tx, stationId, key);
    }
    const parent = await tx.account.findFirst({ where: { id: pid, stationId, deletedAt: null } });
    if (!parent) throw new BadRequestException('Parent account not found');
    if (!parent.isGroup) throw new BadRequestException(`Parent ${parent.name} is not a group account`);
    return parent;
  }

  async create(stationId: string, b: AccountBody, ctx: Ctx) {
    return this.prisma.tx(async (tx) => {
      const parent = await this.resolveParent(tx, stationId, b.type, b.parentId);
      const isGroup = b.type === 'GROUP' || !!b.isGroup;
      const code = await this.setup.nextCode(tx, stationId, parent.id);
      const a = await tx.account.create({
        data: {
          stationId, code, name: b.name, type: isGroup ? 'GROUP' : b.type, isGroup, nature: parent.nature, parentId: parent.id,
          phone: b.phone, cnic: b.cnic, address: b.address, vehicleNumbers: b.vehicleNumbers ?? [],
          creditLimit: b.creditLimit != null ? new Prisma.Decimal(b.creditLimit) : null, bankAccountNo: b.bankAccountNo, active: b.active ?? true,
        },
      });
      await this.audit.log(tx, ctx, 'CREATE', 'Account', a.id, null, a);
      return this.view(a, new Decimal(0));
    });
  }

  async update(stationId: string, id: string, b: AccountBody, ctx: Ctx) {
    return this.prisma.tx(async (tx) => {
      const before = await tx.account.findFirst({ where: { id, stationId, deletedAt: null } });
      if (!before) throw new NotFoundException('Account not found');
      const data: Prisma.AccountUncheckedUpdateInput = {
        name: b.name, phone: b.phone, cnic: b.cnic, address: b.address, vehicleNumbers: b.vehicleNumbers ?? [],
        creditLimit: b.creditLimit != null ? new Prisma.Decimal(b.creditLimit) : null, bankAccountNo: b.bankAccountNo,
      };
      if (!before.isSystem) {
        if (b.active !== undefined) data.active = b.active;
        const wantGroup = b.type === 'GROUP' || (b.isGroup ?? before.isGroup);
        if (wantGroup !== before.isGroup) {
          if (wantGroup && ((await tx.journalLine.count({ where: { accountId: id } })) || (await tx.accountAttachment.count({ where: { accountId: id } })))) throw new BadRequestException('An account with postings or bills cannot become a group');
          if (!wantGroup && (await tx.account.count({ where: { parentId: id, deletedAt: null } }))) throw new BadRequestException('A group with child accounts cannot become a ledger');
        }
        data.isGroup = wantGroup;
        data.type = wantGroup ? 'GROUP' : b.type;
        if (b.parentId && b.parentId !== before.parentId) {
          const parent = await this.resolveParent(tx, stationId, b.type, b.parentId);
          // refuse cycles: the new parent must not be this account or one of its descendants
          let cur: string | null = parent.id;
          while (cur) {
            if (cur === id) throw new BadRequestException('An account cannot be moved under itself');
            cur = (await tx.account.findUnique({ where: { id: cur }, select: { parentId: true } }))?.parentId ?? null;
          }
          data.parentId = parent.id;
          if (parent.nature !== before.nature) {
            if (await tx.journalLine.count({ where: { accountId: id } })) throw new BadRequestException('Cannot move an account with postings to a different nature');
            data.nature = parent.nature;
          }
          data.code = await this.setup.nextCode(tx, stationId, parent.id);
        }
      }
      const after = await tx.account.update({ where: { id }, data });
      await this.audit.log(tx, ctx, 'UPDATE', 'Account', id, before, after);
      return this.view(after, await this.balances.balance(id, { db: tx }));
    });
  }

  async remove(stationId: string, id: string, ctx: Ctx) {
    return this.prisma.tx(async (tx) => {
      const before = await tx.account.findFirst({ where: { id, stationId, deletedAt: null } });
      if (!before) throw new NotFoundException('Account not found');
      if (before.isSystem) throw new BadRequestException('System accounts cannot be deleted');
      if (await tx.journalLine.count({ where: { accountId: id } })) throw new BadRequestException('Account has postings and cannot be deleted');
      if (await tx.accountAttachment.count({ where: { accountId: id } })) throw new BadRequestException('Account has bills and cannot be deleted');
      if (await tx.account.count({ where: { parentId: id, deletedAt: null } })) throw new BadRequestException('Account has child accounts');
      if (await tx.employee.count({ where: { accountId: id, active: true } })) throw new BadRequestException('Account is linked to an active employee');
      const after = await tx.account.update({ where: { id }, data: { deletedAt: new Date(), active: false } });
      await this.audit.log(tx, ctx, 'DELETE', 'Account', id, before, after);
      return { ok: true };
    });
  }

  async ledger(stationId: string, id: string, q: z.infer<typeof ledgerSchema>) {
    const a = await this.prisma.account.findFirst({ where: { id, stationId } });
    if (!a) throw new NotFoundException('Account not found');
    const from = q.from ? toDateOnly(q.from) : undefined;
    const to = q.to ? toDateOnly(q.to) : undefined;
    const opening = from ? await this.balances.balanceAsOf(id, addDays(from, -1)) : openingOf(a);
    const lines = await this.prisma.journalLine.findMany({
      where: { accountId: id, ...(from || to ? { businessDate: { ...(from ? { gte: from } : {}), ...(to ? { lte: to } : {}) } } : {}) },
      include: { journal: { select: { id: true, voucherRef: true, voucherType: true, narration: true, date: true, sourceType: true, sourceId: true } } },
      orderBy: [{ businessDate: 'asc' }, { journal: { date: 'asc' } }, { journal: { voucherNo: 'asc' } }],
    });
    let bal = opening;
    const rows = lines.map((l) => {
      bal = bal.plus(D(l.debit)).minus(D(l.credit));
      return {
        id: l.id, date: ymd(l.businessDate), journalId: l.journalId, voucherRef: l.journal.voucherRef, voucherType: l.journal.voucherType,
        sourceType: l.journal.sourceType, sourceId: l.journal.sourceId, narration: l.narration ?? l.journal.narration, chequeNo: l.chequeNo,
        debit: D(l.debit).toFixed(2), credit: D(l.credit).toFixed(2), balance: bal.toFixed(2),
      };
    });
    const totalDebit = lines.reduce((s, l) => s.plus(D(l.debit)), new Decimal(0));
    const totalCredit = lines.reduce((s, l) => s.plus(D(l.credit)), new Decimal(0));
    return {
      account: this.view(a, bal), opening: opening.toFixed(2), rows, totalDebit: totalDebit.toFixed(2), totalCredit: totalCredit.toFixed(2), closing: bal.toFixed(2),
    };
  }

  /** Search by name / phone / CNIC / vehicle number → balance + last 10 transactions. */
  async finder(stationId: string, q: string) {
    const like = `%${q}%`;
    const byVehicle = await this.prisma.$queryRaw<{ id: string }[]>`
      SELECT id FROM "Account" WHERE "stationId" = ${stationId} AND "deletedAt" IS NULL
      AND EXISTS (SELECT 1 FROM unnest("vehicleNumbers") v WHERE v ILIKE ${like})`;
    const accts = await this.prisma.account.findMany({
      where: {
        stationId, deletedAt: null, isGroup: false,
        OR: [
          { name: { contains: q, mode: 'insensitive' } },
          { phone: { contains: q, mode: 'insensitive' } },
          { cnic: { contains: q, mode: 'insensitive' } },
          { code: { startsWith: q } },
          { id: { in: byVehicle.map((r) => r.id) } },
        ],
      },
      orderBy: { name: 'asc' },
      take: 50,
    });
    const out = [];
    for (const a of accts) {
      const bal = await this.balances.balance(a.id);
      const last = await this.prisma.journalLine.findMany({
        where: { accountId: a.id },
        include: { journal: { select: { voucherRef: true, voucherType: true, narration: true } } },
        orderBy: [{ businessDate: 'desc' }, { journal: { date: 'desc' } }],
        take: 10,
      });
      out.push({
        account: this.view(a, bal),
        balance: bal.toFixed(2),
        lastTransactions: last.map((l) => ({
          date: ymd(l.businessDate), voucherRef: l.journal.voucherRef, voucherType: l.journal.voucherType, narration: l.narration ?? l.journal.narration,
          debit: D(l.debit).toFixed(2), credit: D(l.credit).toFixed(2),
        })),
      });
    }
    return out;
  }
}

@ApiTags('accounts')
@Controller('accounts')
export class AccountsController {
  constructor(private svc: AccountsService) {}

  @Perm('accounts', 'view')
  @Get()
  list(@StationId() st: string, @Query(new ZodPipe(listSchema)) q: z.infer<typeof listSchema>) {
    return this.svc.list(st, q);
  }

  @Perm('accounts', 'view')
  @Get('tree')
  tree(@StationId() st: string) {
    return this.svc.tree(st);
  }

  @Perm('accounts', 'view')
  @Get('finder')
  finder(@StationId() st: string, @Query(new ZodPipe(finderSchema)) q: z.infer<typeof finderSchema>) {
    return this.svc.finder(st, q.q);
  }

  @Perm('accounts', 'view')
  @Get(':id/ledger')
  ledger(@StationId() st: string, @Param('id') id: string, @Query(new ZodPipe(ledgerSchema)) q: z.infer<typeof ledgerSchema>) {
    return this.svc.ledger(st, id, q);
  }

  @Perm('accounts', 'view')
  @Get(':id')
  get(@StationId() st: string, @Param('id') id: string) {
    return this.svc.get(st, id);
  }

  @Perm('accounts', 'add')
  @Post()
  create(@StationId() st: string, @Body(new ZodPipe(accountSchema)) b: AccountBody, @ReqCtx() ctx: Ctx) {
    return this.svc.create(st, b, ctx);
  }

  @Perm('accounts', 'edit')
  @Put(':id')
  update(@StationId() st: string, @Param('id') id: string, @Body(new ZodPipe(accountSchema)) b: AccountBody, @ReqCtx() ctx: Ctx) {
    return this.svc.update(st, id, b, ctx);
  }

  @Perm('accounts', 'delete')
  @Delete(':id')
  remove(@StationId() st: string, @Param('id') id: string, @ReqCtx() ctx: Ctx) {
    return this.svc.remove(st, id, ctx);
  }
}

@Module({ imports: [CashVouchersModule], controllers: [AccountsController, KhataController], providers: [AccountsService, KhataService], exports: [AccountsService] })
export class AccountsModule {}
