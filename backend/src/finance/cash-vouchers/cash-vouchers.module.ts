import {
  BadRequestException, Body, Controller, Delete, Get, Injectable, Module, NotFoundException, Param, Post, Put, Query, Res, UploadedFile, UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiConsumes, ApiTags } from '@nestjs/swagger';
import { CashVoucherType, VoucherType } from '@prisma/client';
import { randomUUID } from 'crypto';
import type { Response } from 'express';
import * as path from 'path';
import { z } from 'zod';
import { Ctx, Perm, ReqCtx, StationId } from '../../common/auth.decorators';
import { toDateOnly, ymd } from '../../common/dates';
import { D, Decimal, money, P } from '../../common/decimal';
import { ZodPipe, zDate, zDecPos, zOptStr } from '../../common/zod.pipe';
import { AccountsSetupService, SYS } from '../../core/accounts-setup.service';
import { AuditService } from '../../core/audit.service';
import { BalancesService } from '../../core/balances.service';
import { InventoryService } from '../../core/inventory.service';
import { PostingService } from '../../core/posting.service';
import { PrismaService, Tx } from '../../prisma/prisma.service';
import { assertFound, assertPosted, docListWhere, journalWithLines, ledger, ListQuery, listQuerySchema, postOpts, reverseDocument, zOptId } from '../common/doc.helpers';

const SOURCE = 'CashVoucher';
const ALLOWED_EXT = new Set(['.jpg', '.jpeg', '.png', '.webp', '.gif', '.pdf']);
const MAX_RECEIPT_BYTES = 4 * 1024 * 1024;

/** Minimal shape of a multer in-memory file (avoids a dependency on @types/multer). */
interface UploadFile {
  originalname: string;
  mimetype: string;
  size: number;
  buffer: Buffer;
}

export const cashVoucherSchema = z.object({
  type: z.enum(['CASH_IN', 'CASH_OUT', 'EXPENSE', 'BANK_DEPOSIT', 'BANK_WITHDRAWAL', 'BANK_TRANSFER']),
  accountId: z.string().uuid(),
  counterAccountId: zOptId,
  amount: zDecPos,
  chequeNo: zOptStr,
  businessDate: zDate,
  shiftId: zOptId,
  narration: zOptStr,
});
export type CashVoucherBody = z.infer<typeof cashVoucherSchema>;

const listSchema = listQuerySchema.extend({ type: z.enum(['CASH_IN', 'CASH_OUT', 'EXPENSE', 'BANK_DEPOSIT', 'BANK_WITHDRAWAL', 'BANK_TRANSFER']).optional() });

const VOUCHER_TYPE: Record<CashVoucherType, VoucherType> = {
  CASH_IN: 'CASH_IN', CASH_OUT: 'CASH_OUT', EXPENSE: 'EXPENSE', BANK_DEPOSIT: 'BANK', BANK_WITHDRAWAL: 'BANK', BANK_TRANSFER: 'BANK',
};
const LABEL: Record<CashVoucherType, string> = {
  CASH_IN: 'Cash in', CASH_OUT: 'Cash out', EXPENSE: 'Expense', BANK_DEPOSIT: 'Bank deposit', BANK_WITHDRAWAL: 'Bank withdrawal', BANK_TRANSFER: 'Bank transfer',
};

const reconQuerySchema = z.object({ bankAccountId: z.string().uuid(), from: zDate.optional(), to: zDate.optional() });
const clearSchema = z.object({ lineIds: z.array(z.string().uuid()).min(1), clearedAt: zDate });
const unclearSchema = z.object({ lineIds: z.array(z.string().uuid()).min(1) });

@Injectable()
export class CashVouchersService {
  constructor(
    private prisma: PrismaService, private posting: PostingService, private inventory: InventoryService,
    private setup: AccountsSetupService, private audit: AuditService, private balances: BalancesService,
  ) {}

  list(stationId: string, q: z.infer<typeof listSchema>) {
    const s = q.search;
    return this.prisma.cashVoucher.findMany({
      where: {
        ...docListWhere(stationId, q), ...(q.type ? { type: q.type } : {}),
        ...(s ? { OR: [{ docNo: { contains: s, mode: 'insensitive' } }, { narration: { contains: s, mode: 'insensitive' } }, { chequeNo: { contains: s, mode: 'insensitive' } }] } : {}),
      },
      orderBy: [{ businessDate: 'desc' }, { createdAt: 'desc' }],
    });
  }

  async get(stationId: string, id: string, db: Tx = this.prisma) {
    const doc = assertFound(await db.cashVoucher.findFirst({ where: { id, stationId } }), 'Cash voucher');
    const accts = await db.account.findMany({ where: { id: { in: [doc.fromAccountId, doc.toAccountId] } }, select: { id: true, code: true, name: true } });
    const byId = new Map(accts.map((a) => [a.id, a]));
    return { ...doc, fromAccount: byId.get(doc.fromAccountId) ?? null, toAccount: byId.get(doc.toAccountId) ?? null, journal: await journalWithLines(db, doc.journalId) };
  }

  /** Resolve debit (to) and credit (from) accounts per voucher type. */
  private async resolve(tx: Tx, stationId: string, b: CashVoucherBody) {
    const cash = await this.setup.sysId(tx, stationId, SYS.CASH_IN_HAND);
    const acc = await ledger(tx, stationId, b.accountId, 'Account');
    let toAccountId: string;
    let fromAccountId: string;
    switch (b.type) {
      case 'CASH_IN':
        toAccountId = cash;
        fromAccountId = acc.id;
        break;
      case 'CASH_OUT':
        toAccountId = acc.id;
        fromAccountId = cash;
        break;
      case 'EXPENSE': {
        if (acc.nature !== 'EXPENSE') throw new BadRequestException(`${acc.name} is not an expense head`);
        toAccountId = acc.id;
        fromAccountId = b.counterAccountId ? (await ledger(tx, stationId, b.counterAccountId, 'Paid from', ['CASH', 'BANK'])).id : cash;
        break;
      }
      case 'BANK_DEPOSIT':
        if (acc.type !== 'BANK') throw new BadRequestException(`${acc.name} is not a bank account`);
        toAccountId = acc.id;
        fromAccountId = cash;
        break;
      case 'BANK_WITHDRAWAL':
        if (acc.type !== 'BANK') throw new BadRequestException(`${acc.name} is not a bank account`);
        toAccountId = cash;
        fromAccountId = acc.id;
        break;
      case 'BANK_TRANSFER': {
        if (acc.type !== 'BANK') throw new BadRequestException(`${acc.name} is not a bank account`);
        if (!b.counterAccountId) throw new BadRequestException('counterAccountId (from bank) is required for a bank transfer');
        toAccountId = acc.id;
        fromAccountId = (await ledger(tx, stationId, b.counterAccountId, 'From bank', ['BANK'])).id;
        break;
      }
    }
    if (toAccountId === fromAccountId) throw new BadRequestException('Debit and credit accounts must differ');
    if (b.shiftId && !(await tx.shift.findFirst({ where: { id: b.shiftId, stationId } }))) throw new BadRequestException('Shift not found');
    return { toAccountId, fromAccountId, amount: money(b.amount) };
  }

  private async post(tx: Tx, stationId: string, docId: string, b: CashVoucherBody, r: { toAccountId: string; fromAccountId: string; amount: Decimal }, ctx: Ctx) {
    const cheque = b.chequeNo ?? undefined;
    return this.posting.post(tx, {
      stationId, voucherType: VOUCHER_TYPE[b.type], businessDate: toDateOnly(b.businessDate), sourceType: SOURCE, sourceId: docId, ...postOpts(ctx),
      narration: b.narration ?? LABEL[b.type],
      lines: [
        { accountId: r.toAccountId, debit: r.amount, chequeNo: cheque, narration: b.narration ?? undefined },
        { accountId: r.fromAccountId, credit: r.amount, chequeNo: cheque, narration: b.narration ?? undefined },
      ],
    });
  }

  private async saveReceipt(tx: Tx, stationId: string, file?: UploadFile): Promise<string | undefined> {
    if (!file) return undefined;
    const ext = path.extname(file.originalname || '').toLowerCase();
    if (!ALLOWED_EXT.has(ext)) throw new BadRequestException('Receipt must be an image (jpg, png, webp, gif) or a PDF');
    if (!file.buffer?.length || file.size > MAX_RECEIPT_BYTES) throw new BadRequestException('Receipt file must be 4 MB or smaller');
    const mimeType = ext === '.pdf' ? 'application/pdf' : ext === '.jpg' || ext === '.jpeg' ? 'image/jpeg' : `image/${ext.slice(1)}`;
    const id = randomUUID();
    await tx.storedFile.create({ data: { id, stationId, mimeType, data: Uint8Array.from(file.buffer) } });
    return `stored:${id}`;
  }

  private data(b: CashVoucherBody, r: { toAccountId: string; fromAccountId: string; amount: Decimal }) {
    return {
      type: b.type, fromAccountId: r.fromAccountId, toAccountId: r.toAccountId, amount: P(r.amount), chequeNo: b.chequeNo,
      businessDate: toDateOnly(b.businessDate), shiftId: b.shiftId ?? null, narration: b.narration,
    };
  }

  async create(stationId: string, b: CashVoucherBody, file: UploadFile | undefined, ctx: Ctx) {
    if (file && b.type !== 'EXPENSE') throw new BadRequestException('A receipt can only be attached to an expense');
    return this.prisma.tx(async (tx) => {
      const receiptUrl = await this.saveReceipt(tx, stationId, file);
      const r = await this.resolve(tx, stationId, b);
      const doc = await tx.cashVoucher.create({ data: { stationId, docNo: '', createdById: ctx.user.id, receiptUrl: receiptUrl ?? null, ...this.data(b, r) } });
      const j = await this.post(tx, stationId, doc.id, b, r, ctx);
      await tx.cashVoucher.update({ where: { id: doc.id }, data: { docNo: j.voucherRef, journalId: j.id } });
      const after = await this.get(stationId, doc.id, tx);
      await this.audit.log(tx, ctx, 'CREATE', SOURCE, doc.id, null, after);
      return after;
    });
  }

  async update(stationId: string, id: string, b: CashVoucherBody, file: UploadFile | undefined, ctx: Ctx) {
    if (file && b.type !== 'EXPENSE') throw new BadRequestException('A receipt can only be attached to an expense');
    return this.prisma.tx(async (tx) => {
      const before = await this.get(stationId, id, tx);
      assertPosted(before, 'Cash voucher');
      const receiptUrl = await this.saveReceipt(tx, stationId, file);
      await reverseDocument(tx, this.posting, this.inventory, SOURCE, id, ctx, `Edit of ${before.docNo}`);
      const r = await this.resolve(tx, stationId, b);
      await tx.cashVoucher.update({ where: { id }, data: { ...this.data(b, r), ...(receiptUrl ? { receiptUrl } : b.type !== 'EXPENSE' ? { receiptUrl: null } : {}) } });
      const j = await this.post(tx, stationId, id, b, r, ctx);
      await tx.cashVoucher.update({ where: { id }, data: { journalId: j.id } });
      const after = await this.get(stationId, id, tx);
      await this.audit.log(tx, ctx, 'UPDATE', SOURCE, id, before, after);
      if (before.receiptUrl?.startsWith('stored:') && (receiptUrl || b.type !== 'EXPENSE')) {
        await tx.storedFile.deleteMany({ where: { id: before.receiptUrl.slice(7), stationId } });
      }
      return after;
    });
  }

  remove(stationId: string, id: string, reason: string | undefined, ctx: Ctx) {
    return this.prisma.tx(async (tx) => {
      const before = await this.get(stationId, id, tx);
      assertPosted(before, 'Cash voucher');
      await reverseDocument(tx, this.posting, this.inventory, SOURCE, id, ctx, `Deletion of ${before.docNo}${reason ? `: ${reason}` : ''}`);
      await tx.cashVoucher.update({ where: { id }, data: { status: 'DELETED', deletedAt: new Date() } });
      await this.audit.log(tx, ctx, 'DELETE', SOURCE, id, before, reason ? { reason } : null);
      return { ok: true, id };
    });
  }

  async receiptData(stationId: string, id: string) {
    const doc = await this.prisma.cashVoucher.findFirst({ where: { id, stationId }, select: { receiptUrl: true } });
    if (!doc?.receiptUrl) throw new NotFoundException('No receipt attached');
    if (!/^stored:[0-9a-f-]{36}$/.test(doc.receiptUrl)) throw new NotFoundException('Receipt file not found');
    const file = await this.prisma.storedFile.findFirst({ where: { id: doc.receiptUrl.slice(7), stationId } });
    if (!file) throw new NotFoundException('Receipt file not found');
    return { data: Buffer.from(file.data), mimeType: file.mimeType };
  }

  // ───────────── bank reconciliation ─────────────

  async reconciliation(stationId: string, q: z.infer<typeof reconQuerySchema>) {
    const bank = await ledger(this.prisma, stationId, q.bankAccountId, 'Bank account', ['BANK']);
    const from = q.from ? toDateOnly(q.from) : undefined;
    const to = q.to ? toDateOnly(q.to) : undefined;
    const upTo = to ? { lte: to } : undefined;
    const bookBalance = await this.balances.balance(bank.id, { to });
    const opening = D(bank.openingBalance).times(bank.openingType === 'DR' ? 1 : -1);
    const cleared = await this.prisma.journalLine.aggregate({
      where: { accountId: bank.id, clearedAt: { not: null, ...(upTo ?? {}) } },
      _sum: { debit: true, credit: true },
    });
    const clearedBalance = opening.plus(D(cleared._sum.debit)).minus(D(cleared._sum.credit));
    const include = { journal: { select: { voucherRef: true, voucherType: true, narration: true } } } as const;
    const map = (l: { id: string; businessDate: Date; debit: unknown; credit: unknown; chequeNo: string | null; clearedAt: Date | null; narration: string | null; journal: { voucherRef: string; voucherType: string; narration: string | null } }) => ({
      id: l.id, date: ymd(l.businessDate), voucherRef: l.journal.voucherRef, voucherType: l.journal.voucherType, narration: l.narration ?? l.journal.narration,
      chequeNo: l.chequeNo, debit: D(l.debit as string).toFixed(2), credit: D(l.credit as string).toFixed(2), clearedAt: l.clearedAt ? ymd(l.clearedAt) : null,
    });
    const lines = await this.prisma.journalLine.findMany({
      where: { accountId: bank.id, ...(from || to ? { businessDate: { ...(from ? { gte: from } : {}), ...(to ? { lte: to } : {}) } } : {}) },
      include, orderBy: [{ businessDate: 'asc' }, { journal: { date: 'asc' } }],
    });
    const uncleared = await this.prisma.journalLine.findMany({
      where: { accountId: bank.id, clearedAt: null, ...(to ? { businessDate: { lte: to } } : {}) },
      include, orderBy: [{ businessDate: 'asc' }, { journal: { date: 'asc' } }],
    });
    const unDr = uncleared.reduce((s, l) => s.plus(D(l.debit)), new Decimal(0));
    const unCr = uncleared.reduce((s, l) => s.plus(D(l.credit)), new Decimal(0));
    return {
      account: { id: bank.id, code: bank.code, name: bank.name, bankAccountNo: bank.bankAccountNo },
      from: q.from ?? null, to: q.to ?? null,
      bookBalance: bookBalance.toFixed(2), clearedBalance: clearedBalance.toFixed(2), difference: bookBalance.minus(clearedBalance).toFixed(2),
      unclearedDebit: unDr.toFixed(2), unclearedCredit: unCr.toFixed(2),
      lines: lines.map(map), unclearedLines: uncleared.map(map),
    };
  }

  private async bankLines(tx: Tx, stationId: string, lineIds: string[]) {
    const lines = await tx.journalLine.findMany({ where: { id: { in: lineIds }, stationId }, include: { account: { select: { type: true, name: true } } } });
    if (lines.length !== new Set(lineIds).size) throw new BadRequestException('Some journal lines were not found');
    for (const l of lines) if (l.account.type !== 'BANK') throw new BadRequestException(`Line on ${l.account.name} is not a bank line`);
    return lines;
  }

  clear(stationId: string, b: z.infer<typeof clearSchema>, ctx: Ctx) {
    return this.prisma.tx(async (tx) => {
      const clearedAt = toDateOnly(b.clearedAt);
      const lines = await this.bankLines(tx, stationId, b.lineIds);
      for (const l of lines) if (clearedAt < l.businessDate) throw new BadRequestException(`Clearing date is before the entry date ${ymd(l.businessDate)}`);
      await tx.journalLine.updateMany({ where: { id: { in: b.lineIds } }, data: { clearedAt } });
      await this.audit.log(tx, ctx, 'UPDATE', 'BankReconciliation', lines[0].accountId, lines.map((l) => ({ id: l.id, clearedAt: l.clearedAt })), { lineIds: b.lineIds, clearedAt: b.clearedAt });
      return { ok: true, count: lines.length };
    });
  }

  unclear(stationId: string, b: z.infer<typeof unclearSchema>, ctx: Ctx) {
    return this.prisma.tx(async (tx) => {
      const lines = await this.bankLines(tx, stationId, b.lineIds);
      await tx.journalLine.updateMany({ where: { id: { in: b.lineIds } }, data: { clearedAt: null } });
      await this.audit.log(tx, ctx, 'UPDATE', 'BankReconciliation', lines[0].accountId, lines.map((l) => ({ id: l.id, clearedAt: l.clearedAt })), { lineIds: b.lineIds, clearedAt: null });
      return { ok: true, count: lines.length };
    });
  }
}

const receiptInterceptor = FileInterceptor('receipt', { limits: { fileSize: MAX_RECEIPT_BYTES } });

@ApiTags('cash-vouchers')
@Controller('cash-vouchers')
export class CashVouchersController {
  constructor(private svc: CashVouchersService) {}

  @Perm('cashVouchers', 'view')
  @Get()
  list(@StationId() st: string, @Query(new ZodPipe(listSchema)) q: z.infer<typeof listSchema>) {
    return this.svc.list(st, q);
  }

  @Perm('cashVouchers', 'view')
  @Get(':id/receipt')
  async receipt(@StationId() st: string, @Param('id') id: string, @Res() res: Response) {
    const file = await this.svc.receiptData(st, id);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.type(file.mimeType).send(file.data);
  }

  @Perm('cashVouchers', 'view')
  @Get(':id')
  get(@StationId() st: string, @Param('id') id: string) {
    return this.svc.get(st, id);
  }

  @Perm('cashVouchers', 'add')
  @Post()
  @ApiConsumes('application/json', 'multipart/form-data')
  @UseInterceptors(receiptInterceptor)
  create(@StationId() st: string, @Body(new ZodPipe(cashVoucherSchema)) b: CashVoucherBody, @UploadedFile() file: UploadFile | undefined, @ReqCtx() ctx: Ctx) {
    return this.svc.create(st, b, file, ctx);
  }

  @Perm('cashVouchers', 'edit')
  @Put(':id')
  @ApiConsumes('application/json', 'multipart/form-data')
  @UseInterceptors(receiptInterceptor)
  update(@StationId() st: string, @Param('id') id: string, @Body(new ZodPipe(cashVoucherSchema)) b: CashVoucherBody, @UploadedFile() file: UploadFile | undefined, @ReqCtx() ctx: Ctx) {
    return this.svc.update(st, id, b, file, ctx);
  }

  @Perm('cashVouchers', 'delete')
  @Delete(':id')
  remove(@StationId() st: string, @Param('id') id: string, @Query('reason') reason: string | undefined, @ReqCtx() ctx: Ctx) {
    return this.svc.remove(st, id, reason, ctx);
  }
}

@ApiTags('bank-reconciliation')
@Controller('bank-reconciliation')
export class BankReconciliationController {
  constructor(private svc: CashVouchersService) {}

  @Perm('bank', 'view')
  @Get()
  get(@StationId() st: string, @Query(new ZodPipe(reconQuerySchema)) q: z.infer<typeof reconQuerySchema>) {
    return this.svc.reconciliation(st, q);
  }

  @Perm('bank', 'edit')
  @Post()
  clear(@StationId() st: string, @Body(new ZodPipe(clearSchema)) b: z.infer<typeof clearSchema>, @ReqCtx() ctx: Ctx) {
    return this.svc.clear(st, b, ctx);
  }

  @Perm('bank', 'edit')
  @Post('unclear')
  unclear(@StationId() st: string, @Body(new ZodPipe(unclearSchema)) b: z.infer<typeof unclearSchema>, @ReqCtx() ctx: Ctx) {
    return this.svc.unclear(st, b, ctx);
  }
}

@Module({ controllers: [CashVouchersController, BankReconciliationController], providers: [CashVouchersService], exports: [CashVouchersService] })
export class CashVouchersModule {}
