import { BadRequestException, Body, Controller, Delete, Get, Module, NotFoundException, Param, Post, Put, Query } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { Prisma } from '@prisma/client';
import { z } from 'zod';
import { PrismaService } from '../../prisma/prisma.service';
import { AuditService } from '../../core/audit.service';
import { AccountsSetupService, SYS } from '../../core/accounts-setup.service';
import { Ctx, Perm, ReqCtx, StationId } from '../../common/auth.decorators';
import { ZodPipe, zDecNonNeg, zId, zOptStr } from '../../common/zod.pipe';
import { D, money, P } from '../../common/decimal';
import { ShiftsModule } from '../shifts/shifts.module';
import { ShiftsService } from '../shifts/shifts.service';

const productSchema = z.object({
  name: z.string().trim().min(1),
  code: zOptStr,
  category: z.enum(['FUEL', 'LUBRICANT']),
  unit: z.string().trim().min(1).default('Ltr'),
  brand: zOptStr,
  packSize: zOptStr,
  barcode: zOptStr,
  reorderLevel: zDecNonNeg.optional(),
  sellingRate: zDecNonNeg.optional(),
  purchaseRate: zDecNonNeg.optional(),
  active: z.boolean().default(true),
});
const productUpdateSchema = productSchema.omit({ category: true, sellingRate: true, purchaseRate: true }).extend({ category: z.enum(['FUEL', 'LUBRICANT']).optional() });

const isoInstant = z.string().refine((v) => !Number.isNaN(Date.parse(v)), 'must be an ISO date-time');
const rateSchema = z.object({
  productId: zId,
  sellingRate: zDecNonNeg,
  purchaseRate: zDecNonNeg.optional(),
  effectiveAt: isoInstant.optional(),
  remarks: zOptStr,
  snapshots: z.array(z.object({ nozzleId: zId, meter: zDecNonNeg })).default([]),
});

@ApiTags('masters')
@Controller('products')
export class ProductsController {
  constructor(private prisma: PrismaService, private audit: AuditService, private accounts: AccountsSetupService) {}

  @Perm('masters', 'view')
  @Get()
  list(@StationId() stationId: string, @Query('category') category?: string, @Query('active') active?: string) {
    const where: Prisma.ProductWhereInput = { stationId };
    if (category === 'FUEL' || category === 'LUBRICANT') where.category = category;
    if (active === 'true') where.active = true;
    return this.prisma.product.findMany({ where, orderBy: [{ category: 'asc' }, { name: 'asc' }] });
  }

  @Perm('masters', 'add')
  @Post()
  create(@StationId() stationId: string, @Body(new ZodPipe(productSchema)) b: z.infer<typeof productSchema>, @ReqCtx() ctx: Ctx) {
    return this.prisma.tx(async (tx) => {
      const p = await tx.product.create({
        data: {
          stationId, name: b.name, code: b.code, category: b.category, unit: b.category === 'FUEL' ? b.unit || 'Ltr' : b.unit, brand: b.brand,
          packSize: b.packSize, barcode: b.barcode, reorderLevel: P(b.reorderLevel), sellingRate: P(money(b.sellingRate)),
          purchaseRate: P(money(b.purchaseRate)), active: b.active,
        },
      });
      if (p.category === 'FUEL') await this.accounts.ensureFuelAccounts(tx, stationId, p);
      if (b.sellingRate !== undefined || b.purchaseRate !== undefined) {
        await tx.rateHistory.create({
          data: { stationId, productId: p.id, sellingRate: p.sellingRate, purchaseRate: p.purchaseRate, effectiveAt: new Date(), remarks: 'Initial rate', createdById: ctx.user.id },
        });
      }
      await this.audit.log(tx, ctx, 'CREATE', 'Product', p.id, null, p);
      return p;
    });
  }

  @Perm('masters', 'edit')
  @Put(':id')
  update(@StationId() stationId: string, @Param('id') id: string, @Body(new ZodPipe(productUpdateSchema)) b: z.infer<typeof productUpdateSchema>, @ReqCtx() ctx: Ctx) {
    return this.prisma.tx(async (tx) => {
      const before = await tx.product.findFirst({ where: { id, stationId } });
      if (!before) throw new NotFoundException('Product not found');
      if (b.category && b.category !== before.category) throw new BadRequestException('Product category cannot be changed');
      const after = await tx.product.update({
        where: { id },
        data: {
          name: b.name, code: b.code, unit: b.unit, brand: b.brand, packSize: b.packSize, barcode: b.barcode,
          ...(b.reorderLevel !== undefined ? { reorderLevel: P(b.reorderLevel) } : {}), active: b.active,
        },
      });
      if (after.category === 'FUEL' && after.name !== before.name) {
        // keep the per-product ledger names in step
        for (const [key, suffix] of [[SYS.FUEL_SALES, 'Sales'], [SYS.FUEL_INVENTORY, 'Inventory']] as const) {
          await tx.account.updateMany({ where: { stationId, systemKey: `${key}:${id}` }, data: { name: `${after.name} ${suffix}` } });
        }
      }
      await this.audit.log(tx, ctx, 'UPDATE', 'Product', id, before, after);
      return after;
    });
  }

  @Perm('masters', 'delete')
  @Delete(':id')
  remove(@StationId() stationId: string, @Param('id') id: string, @ReqCtx() ctx: Ctx) {
    return this.prisma.tx(async (tx) => {
      const before = await tx.product.findFirst({ where: { id, stationId } });
      if (!before) throw new NotFoundException('Product not found');
      const fuelKeys = [`${SYS.FUEL_SALES}:${id}`, `${SYS.FUEL_INVENTORY}:${id}`];
      const counts = await Promise.all([
        tx.tank.count({ where: { productId: id } }),
        tx.nozzle.count({ where: { productId: id } }),
        tx.stockMovement.count({ where: { productId: id } }),
        tx.purchaseLine.count({ where: { productId: id } }),
        tx.creditSale.count({ where: { productId: id } }),
        tx.lubeSaleLine.count({ where: { productId: id } }),
        tx.directSale.count({ where: { productId: id } }),
        tx.supplyLot.count({ where: { productId: id } }),
        tx.journalLine.count({ where: { account: { stationId, systemKey: { in: fuelKeys } } } }),
      ]);
      if (counts.some((c) => c > 0)) {
        const after = await tx.product.update({ where: { id }, data: { active: false } });
        await this.audit.log(tx, ctx, 'UPDATE', 'Product', id, before, after);
        return { id, deleted: false, deactivated: true };
      }
      await tx.rateHistory.deleteMany({ where: { productId: id } });
      await tx.account.deleteMany({ where: { stationId, systemKey: { in: fuelKeys } } });
      await tx.product.delete({ where: { id } });
      await this.audit.log(tx, ctx, 'DELETE', 'Product', id, before, null);
      return { id, deleted: true, deactivated: false };
    });
  }
}

@ApiTags('masters')
@Controller('rates')
export class RatesController {
  constructor(private prisma: PrismaService, private audit: AuditService, private shifts: ShiftsService) {}

  @Perm('masters', 'view')
  @Get()
  history(@StationId() stationId: string, @Query('productId') productId?: string) {
    return this.prisma.rateHistory.findMany({
      where: { stationId, ...(productId ? { productId } : {}) },
      include: { product: { select: { id: true, name: true, category: true } } },
      orderBy: [{ effectiveAt: 'desc' }, { createdAt: 'desc' }],
    });
  }

  @Perm('masters', 'view')
  @Get('current')
  async current(@StationId() stationId: string) {
    const products = await this.prisma.product.findMany({ where: { stationId, active: true }, orderBy: [{ category: 'asc' }, { name: 'asc' }] });
    const out = [];
    for (const p of products) {
      const last = await this.prisma.rateHistory.findFirst({ where: { productId: p.id }, orderBy: [{ effectiveAt: 'desc' }, { createdAt: 'desc' }] });
      out.push({ productId: p.id, name: p.name, category: p.category, sellingRate: p.sellingRate, purchaseRate: p.purchaseRate, effectiveAt: last?.effectiveAt ?? null });
    }
    return out;
  }

  /**
   * Rate update. Inserts a history row, updates the product's current-rate mirror (when it is the latest entry),
   * and splits the reading segments of any OPEN shift at the given meter snapshots.
   */
  @Perm('masters', 'edit')
  @Post()
  create(@StationId() stationId: string, @Body(new ZodPipe(rateSchema)) b: z.infer<typeof rateSchema>, @ReqCtx() ctx: Ctx) {
    return this.prisma.tx(async (tx) => {
      const product = await tx.product.findFirst({ where: { id: b.productId, stationId } });
      if (!product) throw new BadRequestException('Product not found');
      const effectiveAt = b.effectiveAt ? new Date(b.effectiveAt) : new Date();
      const sellingRate = money(b.sellingRate);
      const purchaseRate = b.purchaseRate !== undefined ? money(b.purchaseRate) : D(product.purchaseRate);
      const latest = await tx.rateHistory.findFirst({ where: { productId: product.id }, orderBy: { effectiveAt: 'desc' } });
      const isLatest = !latest || latest.effectiveAt.getTime() <= effectiveAt.getTime();

      const rate = await tx.rateHistory.create({
        data: { stationId, productId: product.id, sellingRate: P(sellingRate), purchaseRate: P(purchaseRate), effectiveAt, remarks: b.remarks, createdById: ctx.user.id },
      });
      let splitShifts: string[] = [];
      if (isLatest) {
        await tx.product.update({ where: { id: product.id }, data: { sellingRate: P(sellingRate), purchaseRate: P(purchaseRate) } });
        if (product.category === 'FUEL' && !sellingRate.equals(D(product.sellingRate))) {
          splitShifts = await this.shifts.applyRateChange(tx, stationId, product.id, sellingRate, effectiveAt, b.snapshots, ctx);
        }
      }
      await this.audit.log(tx, ctx, 'CREATE', 'RateHistory', rate.id, { sellingRate: product.sellingRate, purchaseRate: product.purchaseRate }, { ...rate, splitShifts });
      return { ...rate, appliedToProduct: isLatest, splitShifts };
    });
  }
}

@Module({ imports: [ShiftsModule], controllers: [ProductsController, RatesController] })
export class ProductsModule {}
