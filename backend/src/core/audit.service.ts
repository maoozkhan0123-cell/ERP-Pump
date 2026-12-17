import { Injectable } from '@nestjs/common';
import { PrismaService, Tx } from '../prisma/prisma.service';
import { Ctx } from '../common/auth.decorators';

/** JSON-safe clone (Decimal/Date → string). */
const clean = (v: unknown) => (v === undefined || v === null ? undefined : JSON.parse(JSON.stringify(v)));

@Injectable()
export class AuditService {
  constructor(private prisma: PrismaService) {}

  /** Record create/update/delete/reopen. DELETE rows feed the "Delete History" report. */
  log(tx: Tx | PrismaService | null, ctx: Partial<Ctx>, action: string, entity: string, entityId?: string, before?: unknown, after?: unknown) {
    const db = tx ?? this.prisma;
    return db.auditLog.create({
      data: {
        stationId: ctx.stationId ?? null,
        userId: ctx.user?.id ?? null,
        ip: ctx.ip ?? null,
        action,
        entity,
        entityId: entityId ?? null,
        before: clean(before),
        after: clean(after),
      },
    });
  }
}
