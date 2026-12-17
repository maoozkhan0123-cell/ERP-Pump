import { BadRequestException, Injectable } from '@nestjs/common';
import { StockMoveType } from '@prisma/client';
import { Tx } from '../prisma/prisma.service';
import { D, Decimal, DecimalLike, liters, money, P, rate4 } from '../common/decimal';

export interface StockIn {
  stationId: string;
  productId: string;
  tankId?: string | null;
  qty: DecimalLike;
  totalCost: DecimalLike; // includes capitalised freight
  businessDate: Date;
  type: StockMoveType;
  sourceType: string;
  sourceId: string;
}

export interface StockOut {
  stationId: string;
  productId: string;
  tankId?: string | null;
  qty: DecimalLike;
  businessDate: Date;
  type: StockMoveType;
  sourceType: string;
  sourceId: string;
  /** Allow stock to go negative (fuel meters can run ahead of book stock). Default true for fuel. */
  allowNegative?: boolean;
}

/**
 * Weighted-average costing per product per station.
 * Keeps Product.stockQty / Product.avgCost and Tank.stockQty in step and writes StockMovement rows.
 * Does NOT post journals — callers pass the returned value to PostingService.
 */
@Injectable()
export class InventoryService {
  async receive(tx: Tx, s: StockIn): Promise<{ costRate: Decimal; value: Decimal }> {
    const qty = liters(s.qty);
    if (qty.lte(0)) throw new BadRequestException('Received quantity must be positive');
    const cost = money(s.totalCost);
    const p = await tx.product.findUniqueOrThrow({ where: { id: s.productId } });
    const oldQty = D(p.stockQty);
    const oldVal = oldQty.gt(0) ? oldQty.times(D(p.avgCost)) : new Decimal(0);
    const newQty = oldQty.plus(qty);
    const newAvg = oldQty.gt(0) ? rate4(oldVal.plus(cost).div(newQty)) : rate4(cost.div(qty));
    await tx.product.update({ where: { id: p.id }, data: { stockQty: P(newQty), avgCost: P(newAvg) } });
    if (s.tankId) await tx.tank.update({ where: { id: s.tankId }, data: { stockQty: { increment: P(qty) } } });
    const costRate = rate4(cost.div(qty));
    await tx.stockMovement.create({
      data: {
        stationId: s.stationId, productId: s.productId, tankId: s.tankId ?? null, businessDate: s.businessDate,
        type: s.type, qty: P(qty), costRate: P(costRate), value: P(cost), sourceType: s.sourceType, sourceId: s.sourceId,
      },
    });
    return { costRate, value: cost };
  }

  /** Issue stock at current weighted-average cost. Returns cost rate and value (for COGS posting). */
  async issue(tx: Tx, s: StockOut): Promise<{ costRate: Decimal; value: Decimal }> {
    const qty = liters(s.qty);
    if (qty.lt(0)) throw new BadRequestException('Issued quantity cannot be negative');
    const p = await tx.product.findUniqueOrThrow({ where: { id: s.productId } });
    const allowNeg = s.allowNegative ?? p.category === 'FUEL';
    if (!allowNeg && D(p.stockQty).lt(qty)) {
      throw new BadRequestException(`Insufficient stock for ${p.name}: available ${D(p.stockQty).toFixed(3)}, required ${qty.toFixed(3)}`);
    }
    const costRate = rate4(p.avgCost);
    const value = money(qty.times(costRate));
    if (qty.isZero()) return { costRate, value };
    await tx.product.update({ where: { id: p.id }, data: { stockQty: { decrement: P(qty) } } });
    if (s.tankId) await tx.tank.update({ where: { id: s.tankId }, data: { stockQty: { decrement: P(qty) } } });
    await tx.stockMovement.create({
      data: {
        stationId: s.stationId, productId: s.productId, tankId: s.tankId ?? null, businessDate: s.businessDate,
        type: s.type, qty: P(qty.neg()), costRate: P(costRate), value: P(value.neg()), sourceType: s.sourceType, sourceId: s.sourceId,
      },
    });
    return { costRate, value };
  }

  /** Adjust stock by a signed qty at average cost (dip gain/loss). */
  async adjust(tx: Tx, s: StockOut & { qty: DecimalLike }): Promise<{ costRate: Decimal; value: Decimal }> {
    const q = liters(s.qty);
    const p = await tx.product.findUniqueOrThrow({ where: { id: s.productId } });
    const costRate = rate4(p.avgCost);
    const value = money(q.times(costRate));
    await tx.product.update({ where: { id: p.id }, data: { stockQty: { increment: P(q) } } });
    if (s.tankId) await tx.tank.update({ where: { id: s.tankId }, data: { stockQty: { increment: P(q) } } });
    await tx.stockMovement.create({
      data: {
        stationId: s.stationId, productId: s.productId, tankId: s.tankId ?? null, businessDate: s.businessDate,
        type: s.type, qty: P(q), costRate: P(costRate), value: P(value), sourceType: s.sourceType, sourceId: s.sourceId,
      },
    });
    return { costRate, value };
  }

  /**
   * Undo all stock movements of a source document (used on delete / edit).
   * Receipts are removed at their own cost so the weighted average is restored.
   */
  async reverseSource(tx: Tx, sourceType: string, sourceId: string) {
    // Only reverse movements not yet reversed: each REVERSAL row cancels the earliest unmatched
    // original with the same product, tank and opposite qty (supports post → reverse → repost → reverse).
    const all = await tx.stockMovement.findMany({ where: { sourceType, sourceId }, orderBy: { createdAt: 'asc' } });
    const originals = all.filter((m) => m.type !== 'REVERSAL');
    const reversals = all.filter((m) => m.type === 'REVERSAL');
    const matched = new Set<string>();
    for (const r of reversals) {
      const o = originals.find(
        (m) => !matched.has(m.id) && m.productId === r.productId && m.tankId === r.tankId && D(m.qty).neg().equals(D(r.qty)),
      );
      if (o) matched.add(o.id);
    }
    const moves = originals.filter((m) => !matched.has(m.id));
    for (const m of moves) {
      const p = await tx.product.findUniqueOrThrow({ where: { id: m.productId } });
      const q = D(m.qty);
      const curQty = D(p.stockQty);
      const newQty = curQty.minus(q);
      let newAvg = D(p.avgCost);
      if (q.gt(0) && m.type !== 'DIP_ADJUSTMENT') {
        // removing a receipt: take its value out of the pool
        const curVal = curQty.times(D(p.avgCost));
        newAvg = newQty.gt(0) ? rate4(curVal.minus(D(m.value)).div(newQty)) : D(p.avgCost);
        if (newAvg.lt(0)) newAvg = D(p.avgCost);
      }
      await tx.product.update({ where: { id: p.id }, data: { stockQty: P(newQty), avgCost: P(newAvg) } });
      if (m.tankId) await tx.tank.update({ where: { id: m.tankId }, data: { stockQty: { decrement: P(q) } } });
      await tx.stockMovement.create({
        data: {
          stationId: m.stationId, productId: m.productId, tankId: m.tankId, businessDate: m.businessDate, type: 'REVERSAL',
          qty: P(q.neg()), costRate: m.costRate, value: P(D(m.value).neg()), sourceType, sourceId,
        },
      });
    }
  }
}
