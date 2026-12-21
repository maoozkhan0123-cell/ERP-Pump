'use client';
import * as React from 'react';
import { D, fmtMoney, type DecLike } from '@/lib/format';
import { NOTES, denominationTotal } from '@/lib/shift';
import { navKeyDown } from '@/lib/hooks';
import { DecimalInput } from './ui/input';
import { cn } from '@/lib/utils';

/** Note counts (5000…10) + coins, with live total and short/excess against an expected amount. */
export function DenominationGrid({
  counts,
  onChange,
  expected,
  expectedLabel = 'Cash expected',
  disabled,
}: {
  counts: Record<string, string>;
  onChange: (c: Record<string, string>) => void;
  expected?: DecLike;
  expectedLabel?: string;
  disabled?: boolean;
}) {
  const total = denominationTotal(counts);
  const diff = expected !== undefined && expected !== null ? total.minus(D(expected)) : null;
  const invalidExpected = expected !== undefined && expected !== null && D(expected).isNegative();
  return (
    <div data-nav-root className="rounded-md border">
      <table className="w-full text-sm">
        <thead className="bg-muted/60 text-xs text-muted-foreground">
          <tr>
            <th className="px-3 py-1.5 text-left font-medium">Note</th>
            <th className="w-32 px-3 py-1.5 text-right font-medium">Count</th>
            <th className="px-3 py-1.5 text-right font-medium">Amount</th>
          </tr>
        </thead>
        <tbody>
          {NOTES.map((n) => (
            <tr key={n} className="border-t">
              <td className="px-3 py-1 font-medium">Rs {fmtMoney(n, 0)}</td>
              <td className="px-3 py-1">
                <DecimalInput
                  data-nav
                  disabled={disabled}
                  className="h-8"
                  value={counts[n] ?? ''}
                  onKeyDown={navKeyDown}
                  onChange={(e) => onChange({ ...counts, [n]: e.target.value.replace(/\..*/, '') })}
                />
              </td>
              <td className="px-3 py-1 text-right tabular-nums">{fmtMoney(D(n).times(D(counts[n] || '0')))}</td>
            </tr>
          ))}
          <tr className="border-t">
            <td className="px-3 py-1 font-medium">Coins / loose</td>
            <td className="px-3 py-1">
              <DecimalInput data-nav disabled={disabled} className="h-8" value={counts.coins ?? ''} onKeyDown={navKeyDown} onChange={(e) => onChange({ ...counts, coins: e.target.value })} />
            </td>
            <td className="px-3 py-1 text-right tabular-nums">{fmtMoney(counts.coins || '0')}</td>
          </tr>
        </tbody>
        <tfoot className="border-t-2 bg-muted/40 font-semibold">
          <tr>
            <td className="px-3 py-1.5" colSpan={2}>
              Total counted
            </td>
            <td className="px-3 py-1.5 text-right tabular-nums">{fmtMoney(total)}</td>
          </tr>
          {expected !== undefined && expected !== null && (
            <tr>
              <td className="px-3 py-1.5 font-normal" colSpan={2}>
                {expectedLabel}
              </td>
              <td className="px-3 py-1.5 text-right font-normal tabular-nums">{fmtMoney(expected)}</td>
            </tr>
          )}
          {diff && (
            <tr>
              <td className="px-3 py-1.5" colSpan={2}>
                {invalidExpected ? 'Unreconciled difference' : diff.isNegative() ? 'Short' : diff.isZero() ? 'Balanced' : 'Excess'}
              </td>
              <td className={cn('px-3 py-1.5 text-right tabular-nums', invalidExpected || diff.isNegative() ? 'text-destructive' : !diff.isZero() && 'text-success')}>{fmtMoney(diff)}</td>
            </tr>
          )}
        </tfoot>
      </table>
    </div>
  );
}
