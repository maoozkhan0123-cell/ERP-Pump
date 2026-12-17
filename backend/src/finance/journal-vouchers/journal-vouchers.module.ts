import { BadRequestException, Body, Controller, Delete, Get, Injectable, Module, NotFoundException, Param, Post, Put, Query } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { randomUUID } from 'crypto';
import { z } from 'zod';
import { Ctx, Perm, ReqCtx, StationId } from '../../common/auth.decorators';
import { toDateOnly } from '../../common/dates';
import { Decimal, money } from '../../common/decimal';
import { ZodPipe, zDate, zDecNonNeg, zOptStr } from '../../common/zod.pipe';
import { AuditService } from '../../core/audit.service';
import { PostingService } from '../../core/posting.service';
import { PrismaService, Tx } from '../../prisma/prisma.service';
import { dateWhere, journalWithLines, ledger, ListQuery, listQuerySchema, postOpts } from '../common/doc.helpers';

/**
 * A journal voucher has no document table: it IS its journal(s). All versions share sourceType 'JournalVoucher' and
 * sourceId = the JV id (a uuid fixed at creation). docNo = voucherRef of the first journal; edits reverse + repost.
 */
const SOURCE = 'JournalVoucher';

export const jvSchema = z.object({
  businessDate: zDate,
  narration: zOptStr,
  lines: z
    .array(z.object({ accountId: z.string().uuid(), debit: zDecNonNeg.optional().default('0'), credit: zDecNonNeg.optional().default('0'), narration: zOptStr }))
    .min(2),
});
export type JvBody = z.infer<typeof jvSchema>;

@Injectable()
export class JournalVouchersService {
  constructor(private prisma: PrismaService, private posting: PostingService, private audit: AuditService) {}

  private async docNo(db: Tx, id: string) {
    const first = await db.journal.findFirst({ where: { sourceType: SOURCE, sourceId: id, voucherType: 'JOURNAL' }, orderBy: { createdAt: 'asc' }, select: { voucherRef: true } });
    return first?.voucherRef ?? null;
  }

  async list(stationId: string, q: ListQuery) {
    const bd = dateWhere(q.from, q.to);
    const js = await this.prisma.journal.findMany({
      where: { stationId, sourceType: SOURCE, voucherType: 'JOURNAL', ...(q.includeDeleted ? {} : { isReversed: false }), ...(bd ? { businessDate: bd } : {}) },
      include: { lines: { include: { account: { select: { id: true, code: true, name: true } } } } },
      orderBy: [{ businessDate: 'desc' }, { createdAt: 'desc' }],
    });
    // one row per JV: its latest version
    const seen = new Map<string, (typeof js)[number]>();
    for (const j of js) if (!seen.has(j.sourceId!)) seen.set(j.sourceId!, j);
    const firstRefs = await this.prisma.journal.findMany({
      where: { sourceType: SOURCE, voucherType: 'JOURNAL', sourceId: { in: [...seen.keys()] } }, orderBy: { createdAt: 'asc' }, select: { sourceId: true, voucherRef: true },
    });
    const docNo = new Map<string, string>();
    for (const r of firstRefs) if (!docNo.has(r.sourceId!)) docNo.set(r.sourceId!, r.voucherRef);
    const s = q.search?.toLowerCase();
    return [...seen.values()]
      .map((j) => ({
        id: j.sourceId!, docNo: docNo.get(j.sourceId!) ?? j.voucherRef, businessDate: j.businessDate, narration: j.narration, journalId: j.id,
        status: j.isReversed ? 'DELETED' : 'POSTED', total: j.lines.reduce((t, l) => t.plus(l.debit.toString()), new Decimal(0)).toFixed(2), lines: j.lines,
      }))
      .filter((r) => !s || r.docNo.toLowerCase().includes(s) || (r.narration ?? '').toLowerCase().includes(s));
  }

  async get(stationId: string, id: string, db: Tx = this.prisma) {
    const js = await db.journal.findMany({ where: { stationId, sourceType: SOURCE, sourceId: id, voucherType: 'JOURNAL' }, orderBy: { createdAt: 'desc' } });
    if (!js.length) throw new NotFoundException('Journal voucher not found');
    const live = js.find((j) => !j.isReversed);
    const current = live ?? js[0];
    return {
      id, docNo: await this.docNo(db, id), businessDate: current.businessDate, narration: current.narration, status: live ? 'POSTED' : 'DELETED',
      journalId: current.id, journal: await journalWithLines(db, current.id),
    };
  }

  private async post(tx: Tx, stationId: string, id: string, b: JvBody, ctx: Ctx) {
    let dr = new Decimal(0);
    let cr = new Decimal(0);
    for (const l of b.lines) {
      await ledger(tx, stationId, l.accountId, 'JV line');
      const d = money(l.debit);
      const c = money(l.credit);
      if (d.gt(0) && c.gt(0)) throw new BadRequestException('A line cannot have both debit and credit');
      if (d.isZero() && c.isZero()) throw new BadRequestException('Every line needs a debit or a credit amount');
      dr = dr.plus(d);
      cr = cr.plus(c);
    }
    if (!dr.equals(cr)) throw new BadRequestException(`Voucher is not balanced: Dr ${dr.toFixed(2)} ≠ Cr ${cr.toFixed(2)}`);
    return this.posting.post(tx, {
      stationId, voucherType: 'JOURNAL', businessDate: toDateOnly(b.businessDate), sourceType: SOURCE, sourceId: id, ...postOpts(ctx),
      narration: b.narration ?? 'Journal voucher',
      lines: b.lines.map((l) => ({ accountId: l.accountId, debit: l.debit, credit: l.credit, narration: l.narration ?? undefined })),
    });
  }

  create(stationId: string, b: JvBody, ctx: Ctx) {
    return this.prisma.tx(async (tx) => {
      const id = randomUUID();
      await this.post(tx, stationId, id, b, ctx);
      const after = await this.get(stationId, id, tx);
      await this.audit.log(tx, ctx, 'CREATE', SOURCE, id, null, after);
      return after;
    });
  }

  update(stationId: string, id: string, b: JvBody, ctx: Ctx) {
    return this.prisma.tx(async (tx) => {
      const before = await this.get(stationId, id, tx);
      if (before.status !== 'POSTED') throw new BadRequestException('Journal voucher is deleted and cannot be changed');
      await this.posting.reverseSource(tx, SOURCE, id, { ...postOpts(ctx), narration: `Edit of ${before.docNo}` });
      await this.post(tx, stationId, id, b, ctx);
      const after = await this.get(stationId, id, tx);
      await this.audit.log(tx, ctx, 'UPDATE', SOURCE, id, before, after);
      return after;
    });
  }

  remove(stationId: string, id: string, reason: string | undefined, ctx: Ctx) {
    return this.prisma.tx(async (tx) => {
      const before = await this.get(stationId, id, tx);
      if (before.status !== 'POSTED') throw new BadRequestException('Journal voucher is already deleted');
      await this.posting.reverseSource(tx, SOURCE, id, { ...postOpts(ctx), narration: `Deletion of ${before.docNo}${reason ? `: ${reason}` : ''}` });
      await this.audit.log(tx, ctx, 'DELETE', SOURCE, id, before, reason ? { reason } : null);
      return { ok: true, id };
    });
  }
}

@ApiTags('journal-vouchers')
@Controller('journal-vouchers')
export class JournalVouchersController {
  constructor(private svc: JournalVouchersService) {}

  @Perm('journalVouchers', 'view')
  @Get()
  list(@StationId() st: string, @Query(new ZodPipe(listQuerySchema)) q: ListQuery) {
    return this.svc.list(st, q);
  }

  @Perm('journalVouchers', 'view')
  @Get(':id')
  get(@StationId() st: string, @Param('id') id: string) {
    return this.svc.get(st, id);
  }

  @Perm('journalVouchers', 'add')
  @Post()
  create(@StationId() st: string, @Body(new ZodPipe(jvSchema)) b: JvBody, @ReqCtx() ctx: Ctx) {
    return this.svc.create(st, b, ctx);
  }

  @Perm('journalVouchers', 'edit')
  @Put(':id')
  update(@StationId() st: string, @Param('id') id: string, @Body(new ZodPipe(jvSchema)) b: JvBody, @ReqCtx() ctx: Ctx) {
    return this.svc.update(st, id, b, ctx);
  }

  @Perm('journalVouchers', 'delete')
  @Delete(':id')
  remove(@StationId() st: string, @Param('id') id: string, @Query('reason') reason: string | undefined, @ReqCtx() ctx: Ctx) {
    return this.svc.remove(st, id, reason, ctx);
  }
}

@Module({ controllers: [JournalVouchersController], providers: [JournalVouchersService], exports: [JournalVouchersService] })
export class JournalVouchersModule {}
