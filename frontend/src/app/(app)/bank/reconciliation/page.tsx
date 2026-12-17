'use client';
import * as React from 'react';
import { useQuery } from '@tanstack/react-query';
import { toast } from 'sonner';
import { CheckCheck, Undo2 } from 'lucide-react';
import { api } from '@/lib/api';
import { usePerms } from '@/lib/auth';
import { useAccounts, useInvalidateAll } from '@/lib/queries';
import { fmtDate, fmtDrCr, fmtMoney, monthStart, sum, todayKhi } from '@/lib/format';
import { asArray } from '@/lib/utils';
import { DateRange, EmptyState, ErrorState, PageHeader, Stat, TableSkeleton } from '@/components/common';
import { Button } from '@/components/ui/button';
import { Card, CardHeader, CardTitle } from '@/components/ui/card';
import { Checkbox } from '@/components/ui/checkbox';
import { Field, Input, Select } from '@/components/ui/input';

interface Line {
  id: string;
  date: string;
  voucherRef: string;
  narration?: string | null;
  chequeNo?: string | null;
  debit: string;
  credit: string;
  clearedAt: string | null;
}

function LinesTable({ lines, selected, toggle, toggleAll }: { lines: Line[]; selected: Set<string>; toggle: (id: string) => void; toggleAll: (on: boolean) => void }) {
  const all = lines.length > 0 && lines.every((l) => selected.has(l.id));
  return (
    <div className="overflow-auto">
      <table className="w-full text-sm">
        <thead className="bg-muted/60 text-xs text-muted-foreground">
          <tr>
            <th className="w-8 px-2 py-1.5">
              <Checkbox checked={all} onCheckedChange={(v) => toggleAll(v === true)} />
            </th>
            <th className="px-2 py-1.5 text-left">Date</th>
            <th className="px-2 py-1.5 text-left">Voucher</th>
            <th className="px-2 py-1.5 text-left">Cheque</th>
            <th className="px-2 py-1.5 text-left">Narration</th>
            <th className="px-2 py-1.5 text-right">Deposit (Dr)</th>
            <th className="px-2 py-1.5 text-right">Withdrawal (Cr)</th>
            <th className="px-2 py-1.5 text-left">Cleared</th>
          </tr>
        </thead>
        <tbody>
          {lines.map((l) => (
            <tr key={l.id} className="cursor-pointer border-t hover:bg-muted/40" onClick={() => toggle(l.id)}>
              <td className="px-2 py-1" onClick={(e) => e.stopPropagation()}>
                <Checkbox checked={selected.has(l.id)} onCheckedChange={() => toggle(l.id)} />
              </td>
              <td className="px-2 py-1">{fmtDate(l.date)}</td>
              <td className="px-2 py-1">{l.voucherRef}</td>
              <td className="px-2 py-1">{l.chequeNo}</td>
              <td className="px-2 py-1 text-muted-foreground">{l.narration}</td>
              <td className="px-2 py-1 text-right tabular-nums">{l.debit !== '0.00' ? fmtMoney(l.debit) : ''}</td>
              <td className="px-2 py-1 text-right tabular-nums">{l.credit !== '0.00' ? fmtMoney(l.credit) : ''}</td>
              <td className="px-2 py-1">{l.clearedAt ? fmtDate(l.clearedAt) : ''}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {lines.length === 0 && <EmptyState title="No lines" className="py-6" />}
    </div>
  );
}

export default function BankReconciliationPage() {
  const { canEdit } = usePerms('bank');
  const banks = useAccounts({ type: 'BANK' });
  const invalidate = useInvalidateAll();
  const [bankId, setBankId] = React.useState('');
  const [from, setFrom] = React.useState(monthStart());
  const [to, setTo] = React.useState(todayKhi());
  const [clearedAt, setClearedAt] = React.useState(todayKhi());
  const [selU, setSelU] = React.useState<Set<string>>(new Set());
  const [selC, setSelC] = React.useState<Set<string>>(new Set());
  React.useEffect(() => {
    if (!bankId && banks.data?.[0]) setBankId(banks.data[0].id);
  }, [banks.data, bankId]);
  const q = useQuery({ queryKey: ['bank-reconciliation', bankId, from, to], queryFn: () => api.get<any>('/bank-reconciliation', { bankAccountId: bankId, from, to }), enabled: !!bankId });
  const d = q.data;
  const uncleared = asArray<Line>(d?.unclearedLines);
  const cleared = asArray<Line>(d?.lines).filter((l) => l.clearedAt);
  const tog = (set: Set<string>, setter: (s: Set<string>) => void) => (id: string) => {
    const s = new Set(set);
    if (s.has(id)) s.delete(id);
    else s.add(id);
    setter(s);
  };
  const run = async (kind: 'clear' | 'unclear') => {
    try {
      if (kind === 'clear') await api.post('/bank-reconciliation', { lineIds: [...selU], clearedAt });
      else await api.post('/bank-reconciliation/unclear', { lineIds: [...selC] });
      toast.success(kind === 'clear' ? 'Marked as cleared' : 'Marked as uncleared');
      setSelU(new Set());
      setSelC(new Set());
      invalidate();
    } catch {
      /* toasted */
    }
  };
  const selTotal = sum(uncleared.filter((l) => selU.has(l.id)), (l) => l.debit).minus(sum(uncleared.filter((l) => selU.has(l.id)), (l) => l.credit));

  return (
    <div className="space-y-4">
      <PageHeader title="Bank Reconciliation" description="Tick entries that appear on the bank statement to mark them cleared." />
      <Card className="flex flex-wrap items-end gap-3 p-3">
        <Field label="Bank account">
          <Select className="w-60" value={bankId} onChange={(e) => setBankId(e.target.value)}>
            {!bankId && <option value="">Select…</option>}
            {banks.data?.map((b) => (
              <option key={b.id} value={b.id}>
                {b.name}
              </option>
            ))}
          </Select>
        </Field>
        <DateRange from={from} to={to} onChange={(f, t) => (setFrom(f), setTo(t))} />
      </Card>
      {banks.data?.length === 0 && <EmptyState title="No bank accounts" description="Create a BANK account in Accounts Registration." />}
      {q.isLoading && <TableSkeleton />}
      {q.isError && <ErrorState error={q.error} />}
      {d && (
        <>
          <div className="grid grid-cols-2 gap-2 md:grid-cols-5">
            <Stat label="Book balance" value={fmtDrCr(d.bookBalance)} />
            <Stat label="Cleared (bank) balance" value={fmtDrCr(d.clearedBalance)} />
            <Stat label="Difference" value={fmtMoney(d.difference)} />
            <Stat label="Uncleared deposits" value={fmtMoney(d.unclearedDebit)} />
            <Stat label="Uncleared withdrawals" value={fmtMoney(d.unclearedCredit)} />
          </div>
          <Card>
            <CardHeader className="flex-row flex-wrap items-end justify-between gap-2">
              <CardTitle>Uncleared entries</CardTitle>
              {canEdit && (
                <div className="flex items-end gap-2">
                  <Field label="Cleared on">
                    <Input type="date" value={clearedAt} onChange={(e) => setClearedAt(e.target.value)} />
                  </Field>
                  <Button disabled={!selU.size} onClick={() => run('clear')}>
                    <CheckCheck /> Clear {selU.size || ''} ({fmtMoney(selTotal)})
                  </Button>
                </div>
              )}
            </CardHeader>
            <LinesTable lines={uncleared} selected={selU} toggle={tog(selU, setSelU)} toggleAll={(on) => setSelU(on ? new Set(uncleared.map((l) => l.id)) : new Set())} />
          </Card>
          <Card>
            <CardHeader className="flex-row items-center justify-between">
              <CardTitle>Cleared in period</CardTitle>
              {canEdit && (
                <Button variant="outline" disabled={!selC.size} onClick={() => run('unclear')}>
                  <Undo2 /> Unclear {selC.size || ''}
                </Button>
              )}
            </CardHeader>
            <LinesTable lines={cleared} selected={selC} toggle={tog(selC, setSelC)} toggleAll={(on) => setSelC(on ? new Set(cleared.map((l) => l.id)) : new Set())} />
          </Card>
        </>
      )}
    </div>
  );
}
