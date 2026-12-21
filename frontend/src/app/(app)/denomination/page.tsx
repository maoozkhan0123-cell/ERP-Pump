'use client';
import * as React from 'react';
import { useQuery } from '@tanstack/react-query';
import { toast } from 'sonner';
import { Coins } from 'lucide-react';
import { api } from '@/lib/api';
import { usePerms } from '@/lib/auth';
import { useInvalidateAll } from '@/lib/queries';
import { denominationPayload, denominationTotal, NOTES } from '@/lib/shift';
import { D, fmtDateTime, fmtMoney, todayKhi } from '@/lib/format';
import { asArray } from '@/lib/utils';
import { useSaveShortcut } from '@/lib/hooks';
import { DenominationGrid } from '@/components/denomination-grid';
import { EmptyState, Money, PageHeader, Stat } from '@/components/common';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Field, Input, Textarea } from '@/components/ui/input';

export default function DenominationPage() {
  const { canAdd } = usePerms('denomination');
  const invalidate = useInvalidateAll();
  const [date, setDate] = React.useState(todayKhi());
  const [counts, setCounts] = React.useState<Record<string, string>>({});
  const [remarks, setRemarks] = React.useState('');
  const [busy, setBusy] = React.useState(false);
  const sys = useQuery({ queryKey: ['denominations', 'system-cash', date], queryFn: () => api.get<any>('/denominations/system-cash', { date }) });
  const list = useQuery({ queryKey: ['denominations', date], queryFn: () => api.get<any[]>('/denominations', { date }), select: (r) => asArray(r) });
  const systemCash = typeof sys.data === 'object' && sys.data ? (sys.data.systemCash ?? sys.data.amount) : sys.data;
  const total = denominationTotal(counts);

  const save = async () => {
    if (total.isZero()) return toast.error('Enter the note counts');
    setBusy(true);
    try {
      await api.post('/denominations', { businessDate: date, counts: denominationPayload(counts), remarks: remarks || undefined });
      toast.success('Denomination saved');
      setCounts({});
      setRemarks('');
      invalidate();
    } catch {
      /* toasted */
    } finally {
      setBusy(false);
    }
  };
  useSaveShortcut(save, canAdd);

  return (
    <div className="space-y-4">
      <PageHeader title="Denomination" description="End-of-day cash count compared with the system cash balance." />
      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_320px]">
        <Card>
          <CardHeader className="flex-row items-end justify-between gap-3">
            <CardTitle>Cash count</CardTitle>
            <Field label="Business date">
              <Input type="date" value={date} onChange={(e) => setDate(e.target.value)} />
            </Field>
          </CardHeader>
          <CardContent className="space-y-3">
            <DenominationGrid counts={counts} onChange={setCounts} expected={systemCash ?? undefined} expectedLabel="System cash (Cash in Hand)" disabled={!canAdd} />
            <Field label="Remarks">
              <Textarea value={remarks} onChange={(e) => setRemarks(e.target.value)} disabled={!canAdd} />
            </Field>
            {canAdd && (
              <div className="flex justify-end">
                <Button onClick={save} loading={busy}>
                  <Coins /> Save count (Ctrl+S)
                </Button>
              </div>
            )}
          </CardContent>
        </Card>
        <div className="space-y-2">
          <Stat label="System cash" value={<Money v={systemCash} />} tone={D(systemCash).isNegative() ? 'destructive' : 'default'} />
          {D(systemCash).isNegative() && <p role="alert" className="rounded-md border border-destructive/40 bg-destructive/5 p-3 text-sm text-destructive">The cash book balance is negative. Review opening cash, payments and bank deposits before treating this count as reconciled.</p>}
          <Stat label="Counted" value={<Money v={total} />} />
          <Stat label={D(systemCash).isNegative() ? 'Unreconciled difference' : 'Difference'} value={D(systemCash).isNegative() ? <span className="text-destructive">{fmtMoney(total.minus(D(systemCash)))}</span> : <Money v={total.minus(D(systemCash))} signed />} tone={D(systemCash).isNegative() || total.minus(D(systemCash)).isNegative() ? 'destructive' : 'success'} />
        </div>
      </div>
      <Card>
        <CardHeader>
          <CardTitle>Saved counts for this date</CardTitle>
        </CardHeader>
        <CardContent>
          {list.data?.length ? (
            <table className="w-full text-sm">
              <thead className="text-xs text-muted-foreground">
                <tr>
                  <th className="text-left">Saved</th>
                  <th className="text-left">Shift</th>
                  {NOTES.map((n) => (
                    <th key={n} className="text-right">
                      {n}
                    </th>
                  ))}
                  <th className="text-right">Coins</th>
                  <th className="text-right">Total</th>
                  <th className="text-right">System</th>
                  <th className="text-right">Diff</th>
                </tr>
              </thead>
              <tbody>
                {list.data.map((d: any) => (
                  <tr key={d.id} className="border-t">
                    <td className="py-1">{fmtDateTime(d.createdAt)}</td>
                    <td>{d.shiftId ? 'Shift close' : 'Day end'}</td>
                    {NOTES.map((n) => (
                      <td key={n} className="text-right tabular-nums">
                        {d.counts?.[n] ?? 0}
                      </td>
                    ))}
                    <td className="text-right tabular-nums">{fmtMoney(d.counts?.coins ?? 0)}</td>
                    <td className="text-right tabular-nums">{fmtMoney(d.total)}</td>
                    <td className="text-right tabular-nums">{fmtMoney(d.systemCash)}</td>
                    <td className="text-right">
                      <Money v={d.difference} signed />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <EmptyState title="No denomination saved for this date" className="py-4" />
          )}
        </CardContent>
      </Card>
    </div>
  );
}
