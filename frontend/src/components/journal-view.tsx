'use client';
import { Money } from './common';
import { D, sum } from '@/lib/format';
import { fmtDate } from '@/lib/format';
import { asArray, pick } from '@/lib/utils';
import { Badge } from './ui/card';

/** Journal lines with account names, as returned in GET /x/:id → journal. */
export function JournalView({ journal, title = 'Journal' }: { journal: any; title?: string }) {
  const journals = Array.isArray(journal) ? journal : journal ? [journal] : [];
  if (!journals.length) return <p className="text-xs text-muted-foreground">No journal posted.</p>;
  return (
    <div className="space-y-3">
      {journals.map((j: any, idx: number) => {
        const lines = asArray(j.lines);
        const dr = sum(lines, (l: any) => l.debit);
        const cr = sum(lines, (l: any) => l.credit);
        return (
          <div key={j.id ?? idx} className="rounded-md border">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b bg-muted/40 px-3 py-1.5 text-xs">
              <span className="font-semibold">
                {title}: {j.voucherRef ?? ''}
              </span>
              <span className="flex items-center gap-2 text-muted-foreground">
                {j.businessDate && fmtDate(j.businessDate)}
                {j.isReversed && <Badge variant="destructive">Reversed</Badge>}
                {j.reversalOfId && <Badge variant="warning">Reversal</Badge>}
              </span>
            </div>
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b text-xs text-muted-foreground">
                  <th className="px-3 py-1 text-left font-medium">Account</th>
                  <th className="px-3 py-1 text-left font-medium">Narration</th>
                  <th className="px-3 py-1 text-right font-medium">Debit</th>
                  <th className="px-3 py-1 text-right font-medium">Credit</th>
                </tr>
              </thead>
              <tbody>
                {lines.map((l: any, i: number) => (
                  <tr key={l.id ?? i} className="border-b last:border-0">
                    <td className="px-3 py-1">
                      {pick(l, 'account.name', 'accountName') ?? l.accountId}
                      {pick(l, 'account.code') && <span className="ml-1 text-xs text-muted-foreground">({pick(l, 'account.code')})</span>}
                    </td>
                    <td className="px-3 py-1 text-xs text-muted-foreground">{l.narration ?? ''}</td>
                    <td className="px-3 py-1 text-right">{D(l.debit).isZero() ? '' : <Money v={l.debit} />}</td>
                    <td className="px-3 py-1 text-right">{D(l.credit).isZero() ? '' : <Money v={l.credit} />}</td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr className="border-t bg-muted/30 font-semibold">
                  <td className="px-3 py-1" colSpan={2}>
                    Total
                  </td>
                  <td className="px-3 py-1 text-right">
                    <Money v={dr} />
                  </td>
                  <td className="px-3 py-1 text-right">
                    <Money v={cr} />
                  </td>
                </tr>
              </tfoot>
            </table>
          </div>
        );
      })}
    </div>
  );
}
