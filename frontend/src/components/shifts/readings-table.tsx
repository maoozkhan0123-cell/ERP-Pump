'use client';
import { D, fmtMoney, fmtQty, sum } from '@/lib/format';
import type { ReadingGroup } from '@/lib/shift';

/** Read-only meter reading grid grouped by product with subtotals. */
export function ReadingsTable({ groups }: { groups: ReadingGroup[] }) {
  const all = groups.flatMap((g) => g.rows);
  return (
    <div className="overflow-auto">
      <table className="w-full text-sm">
        <thead className="bg-muted/60 text-xs text-muted-foreground">
          <tr>
            {['Unit', 'Product', 'Nozzle man', 'M.Opening', 'M.Closing', 'Test', 'Sales L', 'Rate', 'Amount', 'Tank'].map((h, i) => (
              <th key={h} className={`px-2 py-1.5 font-medium ${i >= 3 && i <= 8 ? 'text-right' : 'text-left'}`}>
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {groups.map((g) => (
            <GroupRows key={g.productId + g.productName} g={g} />
          ))}
        </tbody>
        <tfoot className="border-t-2 bg-muted/50 font-semibold">
          <tr>
            <td className="px-2 py-1.5" colSpan={6}>
              Grand total
            </td>
            <td className="px-2 py-1.5 text-right tabular-nums">{fmtQty(sum(all, (r) => r.salesLiters))}</td>
            <td />
            <td className="px-2 py-1.5 text-right tabular-nums">{fmtMoney(sum(all, (r) => r.amount))}</td>
            <td />
          </tr>
        </tfoot>
      </table>
    </div>
  );
}

function GroupRows({ g }: { g: ReadingGroup }) {
  return (
    <>
      {g.rows.map((r) => (
        <tr key={r.id} className="border-t">
          <td className="px-2 py-1 font-medium">
            {r.unitNo}
            {r.segmentNo > 1 && <span className="text-xs text-muted-foreground"> /{r.segmentNo}</span>}
          </td>
          <td className="px-2 py-1">{r.productName}</td>
          <td className="px-2 py-1">{r.employeeName}</td>
          <td className="px-2 py-1 text-right tabular-nums">{fmtQty(r.openingMeter, 3)}</td>
          <td className="px-2 py-1 text-right tabular-nums">{r.closingMeter ? fmtQty(r.closingMeter, 3) : '—'}</td>
          <td className="px-2 py-1 text-right tabular-nums">{fmtQty(r.testLiters)}</td>
          <td className="px-2 py-1 text-right tabular-nums">{fmtQty(r.salesLiters)}</td>
          <td className="px-2 py-1 text-right tabular-nums">{fmtMoney(r.rate)}</td>
          <td className="px-2 py-1 text-right tabular-nums">{fmtMoney(r.amount)}</td>
          <td className="px-2 py-1">{r.tankName}</td>
        </tr>
      ))}
      <tr className="border-t bg-primary/5 font-semibold">
        <td className="px-2 py-1" colSpan={6}>
          {g.productName} subtotal
        </td>
        <td className="px-2 py-1 text-right tabular-nums">{fmtQty(sum(g.rows, (r) => r.salesLiters))}</td>
        <td />
        <td className="px-2 py-1 text-right tabular-nums">{fmtMoney(sum(g.rows, (r) => D(r.amount)))}</td>
        <td />
      </tr>
    </>
  );
}
