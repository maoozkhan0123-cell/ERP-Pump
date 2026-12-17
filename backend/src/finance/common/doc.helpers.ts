import { BadRequestException, NotFoundException } from '@nestjs/common';
import { AccountType, PaymentMode, Prisma } from '@prisma/client';
import { z } from 'zod';
import { Ctx } from '../../common/auth.decorators';
import { toDateOnly } from '../../common/dates';
import { AccountsSetupService, SYS } from '../../core/accounts-setup.service';
import { InventoryService } from '../../core/inventory.service';
import { PostingService } from '../../core/posting.service';
import { Tx } from '../../prisma/prisma.service';
import { zDate } from '../../common/zod.pipe';

/** Posting options carrying the acting user (PostingService enforces closed days for non-admins). */
export const postOpts = (ctx: Ctx) => ({ userId: ctx.user.id, userRole: ctx.user.role });

/** Query string of every document list: ?from&to&search&includeDeleted. */
export const listQuerySchema = z.object({
  from: zDate.optional(),
  to: zDate.optional(),
  search: z.string().trim().optional(),
  includeDeleted: z
    .union([z.literal('true'), z.literal('false'), z.boolean()])
    .optional()
    .transform((v) => v === true || v === 'true'),
});
export type ListQuery = z.infer<typeof listQuerySchema>;

/** businessDate filter from an optional from/to pair. */
export function dateWhere(from?: string, to?: string): Prisma.DateTimeFilter | undefined {
  if (!from && !to) return undefined;
  return { ...(from ? { gte: toDateOnly(from) } : {}), ...(to ? { lte: toDateOnly(to) } : {}) };
}

/** Standard where-clause pieces for a document list. */
export function docListWhere(stationId: string, q: ListQuery) {
  return {
    stationId,
    ...(q.includeDeleted ? {} : { status: 'POSTED' as const }),
    ...(dateWhere(q.from, q.to) ? { businessDate: dateWhere(q.from, q.to) } : {}),
  };
}

/** A journal with its lines and account names (the `journal` field of GET /x/:id). */
export function journalWithLines(db: Tx, journalId: string | null | undefined) {
  if (!journalId) return Promise.resolve(null);
  return db.journal.findUnique({
    where: { id: journalId },
    include: { lines: { include: { account: { select: { id: true, code: true, name: true } } }, orderBy: [{ debit: 'desc' }] } },
  });
}

/**
 * Load a posting (non-group, live) ledger of this station, optionally restricted to some types.
 * Throws 400 with a readable label when it doesn't qualify.
 */
export async function ledger(tx: Tx, stationId: string, id: string, label: string, types?: AccountType[]) {
  const a = await tx.account.findFirst({ where: { id, stationId, deletedAt: null } });
  if (!a) throw new BadRequestException(`${label}: account not found`);
  if (a.isGroup) throw new BadRequestException(`${label}: ${a.name} is a group account`);
  if (!a.active) throw new BadRequestException(`${label}: ${a.name} is inactive`);
  if (types && !types.includes(a.type)) throw new BadRequestException(`${label}: ${a.name} must be of type ${types.join('/')}`);
  return a;
}

/** Load a live document of this station or 404. */
export function assertFound<T>(doc: T | null | undefined, what: string): T {
  if (!doc) throw new NotFoundException(`${what} not found`);
  return doc;
}

export function assertPosted(doc: { status: string }, what: string) {
  if (doc.status !== 'POSTED') throw new BadRequestException(`${what} is deleted and cannot be changed`);
}

/**
 * Stock movements of a document are keyed by sourceId = docId (first version), docId#2, docId#3 … for later edits.
 * InventoryService.reverseSource is idempotent per (sourceType, sourceId), so each edit needs a fresh key.
 * This reverses every live version and returns the key to use for the next stock movements.
 */
export async function reverseStock(tx: Tx, inventory: InventoryService, sourceType: string, docId: string): Promise<string> {
  const keys = await tx.stockMovement.findMany({
    where: { sourceType, OR: [{ sourceId: docId }, { sourceId: { startsWith: `${docId}#` } }] },
    distinct: ['sourceId'],
    select: { sourceId: true },
  });
  for (const k of keys) await inventory.reverseSource(tx, sourceType, k.sourceId);
  return keys.length === 0 ? docId : `${docId}#${keys.length + 1}`;
}

/** Reverse every live journal + stock of a document (edit / delete). Returns the next stock key. */
export async function reverseDocument(
  tx: Tx,
  posting: PostingService,
  inventory: InventoryService,
  sourceType: string,
  docId: string,
  ctx: Ctx,
  narration?: string,
): Promise<string> {
  await posting.reverseSource(tx, sourceType, docId, { ...postOpts(ctx), narration });
  return reverseStock(tx, inventory, sourceType, docId);
}

/** Optional id in query/body: empty string → undefined. */
export const zOptId = z
  .string()
  .optional()
  .nullable()
  .transform((v) => (v ? v : undefined))
  .refine((v) => v === undefined || /^[0-9a-f-]{36}$/i.test(v), 'must be a valid id');

/** Debit side of a sale by payment mode: CASH → Cash in Hand, CREDIT → customer, BANK → bank account. */
export async function paymentAccount(
  tx: Tx,
  setup: AccountsSetupService,
  stationId: string,
  mode: PaymentMode,
  customerId?: string | null,
  bankAccountId?: string | null,
): Promise<string> {
  if (mode === 'CASH') return setup.sysId(tx, stationId, SYS.CASH_IN_HAND);
  if (mode === 'CREDIT') {
    if (!customerId) throw new BadRequestException('customerId is required for a credit sale');
    return (await ledger(tx, stationId, customerId, 'Customer')).id;
  }
  if (!bankAccountId) throw new BadRequestException('bankAccountId is required for a bank sale');
  return (await ledger(tx, stationId, bankAccountId, 'Bank account', ['BANK'])).id;
}
