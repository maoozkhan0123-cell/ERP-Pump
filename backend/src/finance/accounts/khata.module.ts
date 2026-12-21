import { BadRequestException, Body, Controller, Delete, Get, Injectable, NotFoundException, Param, Post, Query, Res, UploadedFile, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiConsumes, ApiTags } from '@nestjs/swagger';
import { randomUUID } from 'crypto';
import type { Response } from 'express';
import * as path from 'path';
import { z } from 'zod';
import { Ctx, Perm, ReqCtx, StationId } from '../../common/auth.decorators';
import { addDays, toDateOnly, todayPk, ymd } from '../../common/dates';
import { D, Decimal } from '../../common/decimal';
import { ZodPipe, zDate, zDecPos } from '../../common/zod.pipe';
import { AccountsSetupService, SYS } from '../../core/accounts-setup.service';
import { AuditService } from '../../core/audit.service';
import { BalancesService } from '../../core/balances.service';
import { PrismaService } from '../../prisma/prisma.service';
import { CashVouchersService } from '../cash-vouchers/cash-vouchers.module';

const datesSchema = z.object({ from: zDate.optional(), to: zDate.optional() });
const personSchema = z.object({
  name: z.string().trim().min(1), phone: z.string().trim().optional(),
  vehicleNo: z.string().trim().optional(),
});
const uploadSchema = z.object({ businessDate: zDate, note: z.string().trim().max(250).optional() });
const paymentSchema = z.object({ businessDate: zDate, amount: zDecPos, note: z.string().trim().max(250).optional() });
const MAX_FILE_BYTES = 4 * 1024 * 1024;
type UploadFile = { originalname: string; buffer: Buffer; size: number };

function fileType(buffer: Buffer): { ext: string; mime: string } | null {
  if (buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) return { ext: '.jpg', mime: 'image/jpeg' };
  if (buffer.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))) return { ext: '.png', mime: 'image/png' };
  if (buffer.subarray(0, 4).toString() === 'RIFF' && buffer.subarray(8, 12).toString() === 'WEBP') return { ext: '.webp', mime: 'image/webp' };
  if (buffer.subarray(0, 5).toString() === '%PDF-') return { ext: '.pdf', mime: 'application/pdf' };
  return null;
}

@Injectable()
export class KhataService {
  constructor(
    private prisma: PrismaService, private balances: BalancesService,
    private setup: AccountsSetupService, private audit: AuditService, private cashVouchers: CashVouchersService,
  ) {}

  private async person(stationId: string, accountId: string) {
    const account = await this.prisma.account.findFirst({
      where: { id: accountId, stationId, type: { in: ['CUSTOMER', 'EMPLOYEE'] }, isGroup: false, deletedAt: null },
    });
    if (!account) throw new NotFoundException('Customer ledger not found in this station');
    return account;
  }

  async list(stationId: string) {
    const accounts = await this.prisma.account.findMany({
      where: { stationId, type: { in: ['CUSTOMER', 'EMPLOYEE'] }, isGroup: false, deletedAt: null },
      orderBy: { name: 'asc' },
    });
    const sums = await this.balances.allBalances([stationId], todayPk());
    return accounts.map((a) => {
      const s = sums.get(a.id);
      const balance = D(a.openingBalance).times(a.openingType === 'DR' ? 1 : -1).plus(D(s?.debit)).minus(D(s?.credit));
      return { id: a.id, name: a.name, code: a.code, type: a.type, phone: a.phone, active: a.active,
        vehicleNumbers: a.vehicleNumbers, balance: balance.toFixed(2), due: Decimal.max(balance, 0).toFixed(2) };
    });
  }

  addPerson(stationId: string, body: z.infer<typeof personSchema>, ctx: Ctx) {
    return this.prisma.tx(async (tx) => {
      const parent = await this.setup.sys(tx, stationId, SYS.GRP_CUSTOMERS);
      const account = await tx.account.create({ data: {
        stationId, code: await this.setup.nextCode(tx, stationId, parent.id), name: body.name,
        nature: 'ASSET', type: 'CUSTOMER', parentId: parent.id, phone: body.phone || null,
        vehicleNumbers: body.vehicleNo ? [body.vehicleNo.toUpperCase()] : [],
      } });
      await this.audit.log(tx, ctx, 'CREATE', 'Account', account.id, null, account);
      return { id: account.id, name: account.name, code: account.code, type: account.type };
    });
  }

  async detail(stationId: string, accountId: string, query: z.infer<typeof datesSchema>) {
    const account = await this.person(stationId, accountId);
    const to = query.to ? toDateOnly(query.to) : todayPk();
    const from = query.from ? toDateOnly(query.from) : new Date(Date.UTC(to.getUTCFullYear(), to.getUTCMonth(), 1));
    if (from > to) throw new BadRequestException('from date cannot be after to date');
    const period = { gte: from, lte: to };
    const [opening, closing, slips, direct, cash, attachments, journalLines] = await Promise.all([
      this.balances.balanceAsOf(accountId, addDays(from, -1)),
      this.balances.balanceAsOf(accountId, to),
      this.prisma.creditSale.findMany({ where: { stationId, customerId: accountId, status: 'POSTED', businessDate: period }, orderBy: [{ businessDate: 'asc' }, { slipNo: 'asc' }] }),
      this.prisma.directSale.findMany({ where: { stationId, customerId: accountId, paymentMode: 'CREDIT', status: 'POSTED', businessDate: period }, orderBy: { businessDate: 'asc' } }),
      this.prisma.cashVoucher.findMany({ where: { stationId, fromAccountId: accountId, type: 'CASH_IN', status: 'POSTED', businessDate: period }, orderBy: { businessDate: 'asc' } }),
      this.prisma.accountAttachment.findMany({ where: { stationId, accountId }, orderBy: [{ businessDate: 'desc' }, { createdAt: 'desc' }] }),
      this.prisma.journalLine.findMany({
        where: { stationId, accountId, businessDate: period },
        include: { journal: { select: { voucherRef: true, narration: true, date: true } } },
        orderBy: [{ businessDate: 'asc' }, { journal: { date: 'asc' } }, { journal: { voucherNo: 'asc' } }],
      }),
    ]);
    const productIds = [...new Set([...slips.map((s) => s.productId), ...direct.map((s) => s.productId)])];
    const products = await this.prisma.product.findMany({ where: { stationId, id: { in: productIds } }, select: { id: true, name: true } });
    const productNames = new Map(products.map((p) => [p.id, p.name]));
    const fuel = [
      ...slips.map((s) => ({ id: s.id, date: ymd(s.businessDate), kind: 'Credit slip', ref: `${s.slipBookNo}/${s.slipNo}`, docNo: s.docNo,
        productId: s.productId, product: productNames.get(s.productId) ?? '', vehicleNo: s.vehicleNo ?? '', liters: D(s.liters).toFixed(3), amount: D(s.amount).toFixed(2) })),
      ...direct.map((s) => ({ id: s.id, date: ymd(s.businessDate), kind: 'Direct sale', ref: s.docNo, docNo: s.docNo,
        productId: s.productId, product: productNames.get(s.productId) ?? '', vehicleNo: s.vehicleNo ?? '', liters: D(s.liters).toFixed(3), amount: D(s.amount).toFixed(2) })),
    ].sort((a, b) => a.date.localeCompare(b.date) || a.ref.localeCompare(b.ref));
    const byDay = new Map<string, { date: string; product: string; liters: Decimal; amount: Decimal }>();
    for (const row of fuel) {
      const key = `${row.date}|${row.productId}`;
      const item = byDay.get(key) ?? { date: row.date, product: row.product, liters: new Decimal(0), amount: new Decimal(0) };
      item.liters = item.liters.plus(D(row.liters));
      item.amount = item.amount.plus(D(row.amount));
      byDay.set(key, item);
    }
    const daily = [...byDay.values()].map((v) => ({ date: v.date, product: v.product, liters: v.liters.toFixed(3), amount: v.amount.toFixed(2) }))
      .sort((a, b) => a.date.localeCompare(b.date) || a.product.localeCompare(b.product));
    const payments = cash.map((c) => ({ id: c.id, date: ymd(c.businessDate), docNo: c.docNo, amount: D(c.amount).toFixed(2), narration: c.narration ?? '' }));
    let running = opening;
    const ledger = journalLines.map((line) => {
      running = running.plus(D(line.debit)).minus(D(line.credit));
      return { id: line.id, date: ymd(line.businessDate), voucher: line.journal.voucherRef,
        narration: line.narration ?? line.journal.narration ?? '', debit: D(line.debit).toFixed(2),
        credit: D(line.credit).toFixed(2), balance: running.toFixed(2) };
    });
    return {
      account: { id: account.id, name: account.name, code: account.code, type: account.type, phone: account.phone, vehicleNumbers: account.vehicleNumbers },
      from: ymd(from), to: ymd(to), opening: opening.toFixed(2), closing: closing.toFixed(2),
      due: Decimal.max(closing, 0).toFixed(2), advance: Decimal.max(closing.neg(), 0).toFixed(2),
      fuelLiters: fuel.reduce((sum, row) => sum.plus(D(row.liters)), new Decimal(0)).toFixed(3),
      fuelAmount: fuel.reduce((sum, row) => sum.plus(D(row.amount)), new Decimal(0)).toFixed(2),
      received: cash.reduce((sum, row) => sum.plus(D(row.amount)), new Decimal(0)).toFixed(2),
      fuel, daily, payments, ledger,
      attachments: attachments.map((a) => ({ id: a.id, originalName: a.originalName, mimeType: a.mimeType, size: a.size,
        note: a.note, businessDate: ymd(a.businessDate), createdAt: a.createdAt })),
    };
  }

  async addPayment(stationId: string, accountId: string, body: z.infer<typeof paymentSchema>, ctx: Ctx) {
    const account = await this.person(stationId, accountId);
    return this.cashVouchers.create(stationId, {
      type: 'CASH_IN', accountId, amount: body.amount, businessDate: body.businessDate,
      counterAccountId: undefined, chequeNo: null, shiftId: undefined,
      narration: body.note || `Payment from ${account.name}`,
    }, undefined, ctx);
  }

  async addAttachment(stationId: string, accountId: string, body: z.infer<typeof uploadSchema>, file: UploadFile | undefined, ctx: Ctx) {
    await this.person(stationId, accountId);
    if (!file?.buffer?.length) throw new BadRequestException('Choose a bill image or PDF');
    if (file.size > MAX_FILE_BYTES) throw new BadRequestException('File must be 4 MB or smaller');
    const type = fileType(file.buffer);
    if (!type) throw new BadRequestException('Only JPG, PNG, WebP images or PDF bills are allowed');
    const fileId = randomUUID();
    const fileName = `${fileId}${type.ext}`;
    return this.prisma.tx(async (tx) => {
        await tx.storedFile.create({ data: { id: fileId, stationId, mimeType: type.mime, data: Uint8Array.from(file.buffer) } });
        const saved = await tx.accountAttachment.create({ data: {
          stationId, accountId, fileName, originalName: path.basename(file.originalname || 'bill'),
          mimeType: type.mime, size: file.size, note: body.note || null, businessDate: toDateOnly(body.businessDate), createdById: ctx.user.id,
        } });
        await this.audit.log(tx, ctx, 'CREATE', 'AccountAttachment', saved.id, null, saved);
        return { id: saved.id, originalName: saved.originalName, businessDate: ymd(saved.businessDate) };
    });
  }

  async attachmentData(stationId: string, accountId: string, id: string) {
    await this.person(stationId, accountId);
    const attachment = await this.prisma.accountAttachment.findFirst({ where: { id, stationId, accountId } });
    if (!attachment || !/^[0-9a-f-]{36}\.(jpg|png|webp|pdf)$/.test(attachment.fileName)) throw new NotFoundException('Bill file not found');
    const file = await this.prisma.storedFile.findFirst({ where: { id: attachment.fileName.slice(0, 36), stationId } });
    if (!file) throw new NotFoundException('Bill file not found');
    return { data: Buffer.from(file.data), mimeType: attachment.mimeType };
  }

  async removeAttachment(stationId: string, accountId: string, id: string, ctx: Ctx) {
    await this.person(stationId, accountId);
    const attachment = await this.prisma.accountAttachment.findFirst({ where: { id, stationId, accountId } });
    if (!attachment) throw new NotFoundException('Bill not found');
    await this.prisma.tx(async (tx) => {
      await tx.accountAttachment.delete({ where: { id } });
      await this.audit.log(tx, ctx, 'DELETE', 'AccountAttachment', id, attachment, null);
      await tx.storedFile.deleteMany({ where: { id: attachment.fileName.slice(0, 36), stationId } });
    });
    return { ok: true };
  }
}

@ApiTags('khata')
@Controller('khata')
export class KhataController {
  constructor(private service: KhataService) {}

  @Perm('creditSales', 'view')
  @Get()
  list(@StationId() stationId: string) { return this.service.list(stationId); }

  @Perm('creditSales', 'add')
  @Post('people')
  addPerson(@StationId() stationId: string, @Body(new ZodPipe(personSchema)) body: z.infer<typeof personSchema>, @ReqCtx() ctx: Ctx) {
    return this.service.addPerson(stationId, body, ctx);
  }

  @Perm('creditSales', 'view')
  @Get(':accountId')
  detail(@StationId() stationId: string, @Param('accountId') accountId: string, @Query(new ZodPipe(datesSchema)) query: z.infer<typeof datesSchema>) {
    return this.service.detail(stationId, accountId, query);
  }

  @Perm('creditSales', 'add')
  @Post(':accountId/payments')
  addPayment(@StationId() stationId: string, @Param('accountId') accountId: string,
    @Body(new ZodPipe(paymentSchema)) body: z.infer<typeof paymentSchema>, @ReqCtx() ctx: Ctx) {
    return this.service.addPayment(stationId, accountId, body, ctx);
  }

  @Perm('creditSales', 'add')
  @Post(':accountId/attachments')
  @ApiConsumes('multipart/form-data')
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: MAX_FILE_BYTES } }))
  addAttachment(@StationId() stationId: string, @Param('accountId') accountId: string,
    @Body(new ZodPipe(uploadSchema)) body: z.infer<typeof uploadSchema>, @UploadedFile() file: UploadFile | undefined, @ReqCtx() ctx: Ctx) {
    return this.service.addAttachment(stationId, accountId, body, file, ctx);
  }

  @Perm('creditSales', 'view')
  @Get(':accountId/attachments/:id/file')
  async file(@StationId() stationId: string, @Param('accountId') accountId: string, @Param('id') id: string, @Res() res: Response) {
    const attachment = await this.service.attachmentData(stationId, accountId, id);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.type(attachment.mimeType).send(attachment.data);
  }

  @Perm('creditSales', 'delete')
  @Delete(':accountId/attachments/:id')
  removeAttachment(@StationId() stationId: string, @Param('accountId') accountId: string, @Param('id') id: string, @ReqCtx() ctx: Ctx) {
    return this.service.removeAttachment(stationId, accountId, id, ctx);
  }
}
