import { BadRequestException, Body, Controller, Delete, Get, Injectable, Module, Param, Post, Put, Query } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { z } from 'zod';
import { Ctx, Perm, ReqCtx, StationId } from '../../common/auth.decorators';
import { toDateOnly } from '../../common/dates';
import { money, P } from '../../common/decimal';
import { ZodPipe, zDate, zDecPos, zOptStr } from '../../common/zod.pipe';
import { AccountsSetupService, SYS } from '../../core/accounts-setup.service';
import { AuditService } from '../../core/audit.service';
import { InventoryService } from '../../core/inventory.service';
import { PostingService } from '../../core/posting.service';
import { PrismaService, Tx } from '../../prisma/prisma.service';
import { assertFound, assertPosted, docListWhere, journalWithLines, ledger, ListQuery, listQuerySchema, postOpts, reverseDocument } from '../common/doc.helpers';

const SOURCE = 'Collection';

export const collectionSchema = z.object({
  type: z.enum(['CASH_SALE', 'CARD', 'BANK']),
  accountId: z.string().uuid().optional().nullable(),
  amount: zDecPos,
  reference: zOptStr,
  shiftId: z.string().uuid().optional().nullable(),
  businessDate: zDate,
  remarks: zOptStr,
});
export type CollectionBody = z.infer<typeof collectionSchema>;

const LABEL = { CASH_SALE: 'Cash sale', CARD: 'Card collection', BANK: 'Bank collection' } as const;

@Injectable()
export class CollectionsService {
  constructor(
    private prisma: PrismaService, private posting: PostingService, private inventory: InventoryService,
    private setup: AccountsSetupService, private audit: AuditService,
  ) {}

  list(stationId: string, q: ListQuery) {
    const s = q.search;
    return this.prisma.collection.findMany({
      where: { ...docListWhere(stationId, q), ...(s ? { OR: [{ docNo: { contains: s, mode: 'insensitive' } }, { reference: { contains: s, mode: 'insensitive' } }] } : {}) },
      orderBy: [{ businessDate: 'desc' }, { createdAt: 'desc' }],
    });
  }

  async get(stationId: string, id: string, db: Tx = this.prisma) {
    const doc = assertFound(await db.collection.findFirst({ where: { id, stationId } }), 'Collection');
    const account = await db.account.findUnique({ where: { id: doc.accountId }, select: { id: true, code: true, name: true } });
    return { ...doc, account, journal: await journalWithLines(db, doc.journalId) };
  }

  /** CASH_SALE defaults to Cash in Hand; CARD/BANK need a bank (or cash) ledger. */
  private async build(tx: Tx, stationId: string, b: CollectionBody) {
    let accountId = b.accountId ?? null;
    if (!accountId) {
      if (b.type !== 'CASH_SALE') throw new BadRequestException('accountId (bank / card account) is required');
      accountId = await this.setup.sysId(tx, stationId, SYS.CASH_IN_HAND);
    }
    await ledger(tx, stationId, accountId, 'Collection account', b.type === 'CASH_SALE' ? ['CASH', 'BANK'] : ['BANK', 'CASH', 'GENERAL']);
    if (b.shiftId && !(await tx.shift.findFirst({ where: { id: b.shiftId, stationId } }))) throw new BadRequestException('Shift not found');
    return { accountId, amount: money(b.amount) };
  }

  private async post(tx: Tx, stationId: string, docId: string, b: CollectionBody, built: { accountId: string; amount: ReturnType<typeof money> }, ctx: Ctx) {
    return this.posting.post(tx, {
      stationId, voucherType: 'COLLECTION', businessDate: toDateOnly(b.businessDate), sourceType: SOURCE, sourceId: docId, ...postOpts(ctx),
      narration: `${LABEL[b.type]}${b.reference ? ` ref ${b.reference}` : ''}`,
      lines: [
        { accountId: built.accountId, debit: built.amount, chequeNo: b.reference ?? undefined },
        { accountId: await this.setup.sysId(tx, stationId, SYS.PUMP_SALES_CONTROL), credit: built.amount },
      ],
    });
  }

  private data(b: CollectionBody, built: { accountId: string; amount: ReturnType<typeof money> }) {
    return { type: b.type, accountId: built.accountId, amount: P(built.amount), reference: b.reference, shiftId: b.shiftId ?? null, businessDate: toDateOnly(b.businessDate), remarks: b.remarks };
  }

  create(stationId: string, b: CollectionBody, ctx: Ctx) {
    return this.prisma.tx(async (tx) => {
      const built = await this.build(tx, stationId, b);
      const doc = await tx.collection.create({ data: { stationId, docNo: '', createdById: ctx.user.id, ...this.data(b, built) } });
      const j = await this.post(tx, stationId, doc.id, b, built, ctx);
      await tx.collection.update({ where: { id: doc.id }, data: { docNo: j.voucherRef, journalId: j.id } });
      const after = await this.get(stationId, doc.id, tx);
      await this.audit.log(tx, ctx, 'CREATE', SOURCE, doc.id, null, after);
      return after;
    });
  }

  update(stationId: string, id: string, b: CollectionBody, ctx: Ctx) {
    return this.prisma.tx(async (tx) => {
      const before = await this.get(stationId, id, tx);
      assertPosted(before, 'Collection');
      await reverseDocument(tx, this.posting, this.inventory, SOURCE, id, ctx, `Edit of ${before.docNo}`);
      const built = await this.build(tx, stationId, b);
      await tx.collection.update({ where: { id }, data: this.data(b, built) });
      const j = await this.post(tx, stationId, id, b, built, ctx);
      await tx.collection.update({ where: { id }, data: { journalId: j.id } });
      const after = await this.get(stationId, id, tx);
      await this.audit.log(tx, ctx, 'UPDATE', SOURCE, id, before, after);
      return after;
    });
  }

  remove(stationId: string, id: string, reason: string | undefined, ctx: Ctx) {
    return this.prisma.tx(async (tx) => {
      const before = await this.get(stationId, id, tx);
      assertPosted(before, 'Collection');
      await reverseDocument(tx, this.posting, this.inventory, SOURCE, id, ctx, `Deletion of ${before.docNo}${reason ? `: ${reason}` : ''}`);
      await tx.collection.update({ where: { id }, data: { status: 'DELETED', deletedAt: new Date() } });
      await this.audit.log(tx, ctx, 'DELETE', SOURCE, id, before, reason ? { reason } : null);
      return { ok: true, id };
    });
  }
}

@ApiTags('collections')
@Controller('collections')
export class CollectionsController {
  constructor(private svc: CollectionsService) {}

  @Perm('collections', 'view')
  @Get()
  list(@StationId() st: string, @Query(new ZodPipe(listQuerySchema)) q: ListQuery) {
    return this.svc.list(st, q);
  }

  @Perm('collections', 'view')
  @Get(':id')
  get(@StationId() st: string, @Param('id') id: string) {
    return this.svc.get(st, id);
  }

  @Perm('collections', 'add')
  @Post()
  create(@StationId() st: string, @Body(new ZodPipe(collectionSchema)) b: CollectionBody, @ReqCtx() ctx: Ctx) {
    return this.svc.create(st, b, ctx);
  }

  @Perm('collections', 'edit')
  @Put(':id')
  update(@StationId() st: string, @Param('id') id: string, @Body(new ZodPipe(collectionSchema)) b: CollectionBody, @ReqCtx() ctx: Ctx) {
    return this.svc.update(st, id, b, ctx);
  }

  @Perm('collections', 'delete')
  @Delete(':id')
  remove(@StationId() st: string, @Param('id') id: string, @Query('reason') reason: string | undefined, @ReqCtx() ctx: Ctx) {
    return this.svc.remove(st, id, reason, ctx);
  }
}

@Module({ controllers: [CollectionsController], providers: [CollectionsService], exports: [CollectionsService] })
export class CollectionsModule {}
