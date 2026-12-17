import type { ColumnDef } from '@tanstack/react-table';
import { D, fmtMoney, fmtQty } from './format';

const total = (key: string, f: (v: any) => string) => (rows: any[]) => f(rows.filter((r) => r.status !== 'DELETED').reduce((a, r) => a.plus(D(r[key])), D(0)));

export function moneyCol(header: string, key: string, withTotal = true): ColumnDef<any, any> {
  return { header, accessorKey: key, meta: { align: 'right', footer: withTotal ? total(key, (v) => fmtMoney(v)) : undefined }, cell: (c) => fmtMoney(c.getValue()) };
}
export function qtyCol(header: string, key: string, withTotal = true): ColumnDef<any, any> {
  return { header, accessorKey: key, meta: { align: 'right', footer: withTotal ? total(key, (v) => fmtQty(v)) : undefined }, cell: (c) => fmtQty(c.getValue()) };
}
export function textCol(header: string, id: string, fn: (r: any) => string | undefined | null): ColumnDef<any, any> {
  return { header, id, accessorFn: (r) => fn(r) ?? '' };
}
