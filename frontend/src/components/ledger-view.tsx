'use client';
import * as React from 'react';
import { useQuery } from '@tanstack/react-query';
import { FileSpreadsheet, FileText, Printer } from 'lucide-react';
import { api } from '@/lib/api';
import { fmtDate, fmtDrCr, fmtMoney, monthStart, todayKhi } from '@/lib/format';
import { asArray, pick } from '@/lib/utils';
import { DateRange, EmptyState, ErrorState, Stat, TableSkeleton } from './common';
import { Button } from './ui/button';
import { Card } from './ui/card';

interface Ledger {
  account: any;
  opening: string;
  rows: { id?: string; date: string; voucherRef: string; narration?: string | null; chequeNo?: string | null; debit: string; credit: string; balance: string }[];
  totalDebit?: string;
  totalCredit?: string;
  closing: string;
}

/** Account ledger with running balance, print and PDF/Excel via the general-ledger report. */
export function LedgerView({ accountId, toolbar }: { accountId: string; toolbar?: React.ReactNode }) {
  const [from, setFrom] = React.useState(monthStart());
  const [to, setTo] = React.useState(todayKhi());
  const q = useQuery({
    queryKey: ['ledger', accountId, from, to],
    queryFn: () => api.get<Ledger>(`/accounts/${accountId}/ledger`, { from, to }),
    enabled: !!accountId,
  });
  const dl = (format: 'pdf' | 'xlsx') => api.download('/reports/general-ledger', { accountId, from, to, format }, `ledger.${format}`);
  const d = q.data;
  const rows = asArray<Ledger['rows'][number]>(d?.rows);
  return (
    <div className="space-y-3">
      <div className="no-print flex flex-wrap items-end gap-3">
        {toolbar}
        <DateRange from={from} to={to} onChange={(f, t) => (setFrom(f), setTo(t))} />
        <div className="ml-auto flex gap-2">
          <Button variant="outline" size="sm" onClick={() => window.print()} disabled={!d}>
            <Printer /> Print
          </Button>
          <Button variant="outline" size="sm" onClick={() => dl('pdf')} disabled={!accountId}>
            <FileText /> PDF
          </Button>
          <Button variant="outline" size="sm" onClick={() => dl('xlsx')} disabled={!accountId}>
            <FileSpreadsheet /> Excel
          </Button>
        </div>
      </div>
      {q.isLoading && <TableSkeleton />}
      {q.isError && <ErrorState error={q.error} />}
      {d && (
        <>
          <div className="print-only text-center">
            <div className="font-semibold">Ledger: {pick(d, 'account.name')}</div>
            <div className="text-xs">
              {fmtDate(from)} to {fmtDate(to)}
            </div>
          </div>
          <div className="grid grid-cols-2 gap-2 md:grid-cols-4">
            <Stat label="Account" value={<span className="text-base">{pick(d, 'account.name')}</span>} sub={[pick(d, 'account.code'), pick(d, 'account.type')].filter(Boolean).join(' · ')} />
            <Stat label="Opening" value={fmtDrCr(d.opening)} />
            <Stat label="Debit / Credit" value={<span className="text-base">{fmtMoney(d.totalDebit ?? 0)} / {fmtMoney(d.totalCredit ?? 0)}</span>} />
            <Stat label="Closing" value={fmtDrCr(d.closing)} />
          </div>
          <Card className="print-area overflow-auto">
            <table className="w-full text-sm">
              <thead className="bg-muted/70 text-xs uppercase text-muted-foreground">
                <tr>
                  <th className="px-2 py-2 text-left">Date</th>
                  <th className="px-2 py-2 text-left">Voucher</th>
                  <th className="px-2 py-2 text-left">Narration</th>
                  <th className="px-2 py-2 text-right">Debit</th>
                  <th className="px-2 py-2 text-right">Credit</th>
                  <th className="px-2 py-2 text-right">Balance</th>
                </tr>
              </thead>
              <tbody>
                <tr className="border-b bg-muted/30">
                  <td className="px-2 py-1" colSpan={5}>
                    Opening balance
                  </td>
                  <td className="px-2 py-1 text-right tabular-nums">{fmtDrCr(d.opening)}</td>
                </tr>
                {rows.map((r, i) => (
                  <tr key={r.id ?? i} className="border-b">
                    <td className="px-2 py-1 whitespace-nowrap">{fmtDate(r.date)}</td>
                    <td className="px-2 py-1 whitespace-nowrap">{r.voucherRef}</td>
                    <td className="px-2 py-1">
                      {r.narration}
                      {r.chequeNo && <span className="text-xs text-muted-foreground"> · chq {r.chequeNo}</span>}
                    </td>
                    <td className="px-2 py-1 text-right tabular-nums">{r.debit !== '0.00' ? fmtMoney(r.debit) : ''}</td>
                    <td className="px-2 py-1 text-right tabular-nums">{r.credit !== '0.00' ? fmtMoney(r.credit) : ''}</td>
                    <td className="px-2 py-1 text-right tabular-nums">{fmtDrCr(r.balance)}</td>
                  </tr>
                ))}
              </tbody>
              <tfoot className="border-t-2 bg-muted/50 font-semibold">
                <tr>
                  <td className="px-2 py-2" colSpan={3}>
                    Closing
                  </td>
                  <td className="px-2 py-2 text-right tabular-nums">{fmtMoney(d.totalDebit ?? 0)}</td>
                  <td className="px-2 py-2 text-right tabular-nums">{fmtMoney(d.totalCredit ?? 0)}</td>
                  <td className="px-2 py-2 text-right tabular-nums">{fmtDrCr(d.closing)}</td>
                </tr>
              </tfoot>
            </table>
            {rows.length === 0 && <EmptyState title="No transactions in this period" className="py-6" />}
          </Card>
        </>
      )}
    </div>
  );
}
