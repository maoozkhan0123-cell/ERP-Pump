'use client';
import * as React from 'react';
import { Suspense } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import { toast } from 'sonner';
import { Lock, RotateCcw, Save } from 'lucide-react';
import { api } from '@/lib/api';
import { usePerms } from '@/lib/auth';
import { shiftLabel, useEmployees, useInvalidateAll, useNozzles, useOpenShifts, useShiftsRange } from '@/lib/queries';
import { computeReading, normalizeReadings, type ReadingRow } from '@/lib/shift';
import { addDays, D, fmtDate, fmtMoney, fmtQty, todayKhi } from '@/lib/format';
import { useSaveShortcut } from '@/lib/hooks';
import { cn, pick } from '@/lib/utils';
import Decimal from 'decimal.js';
import { EmptyState, ErrorState, PageHeader, StatusBadge, TableSkeleton } from '@/components/common';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { DecimalInput, Field, Input, Select } from '@/components/ui/input';

type Edit = { closingMeter: string; testLiters: string; employeeId: string };

function MeterReadingInner() {
  const router = useRouter();
  const params = useSearchParams();
  const { canEdit, canAdd } = usePerms('meterReading');
  const open = useOpenShifts();
  const recent = useShiftsRange(addDays(todayKhi(), -10), todayKhi());
  const nozzles = useNozzles();
  const employees = useEmployees();
  const invalidate = useInvalidateAll();
  const paramShift = params.get('shift');
  const shiftId = paramShift || open.data?.[0]?.id || '';

  const shiftQ = useQuery({ queryKey: ['shift', shiftId], queryFn: () => api.get<any>(`/shifts/${shiftId}`), enabled: !!shiftId });
  const shift = shiftQ.data;
  const groups = React.useMemo(() => normalizeReadings(shift, nozzles.data, employees.data), [shift, nozzles.data, employees.data]);
  const rows = React.useMemo(() => groups.flatMap((g) => g.rows), [groups]);

  const [edits, setEdits] = React.useState<Record<string, Edit>>({});
  const reset = React.useCallback(() => {
    const e: Record<string, Edit> = {};
    for (const r of rows) e[r.id] = { closingMeter: r.closingMeter, testLiters: D(r.testLiters).isZero() ? '0' : r.testLiters, employeeId: r.employeeId };
    setEdits(e);
  }, [rows]);
  React.useEffect(() => reset(), [reset]);

  const readOnly = !shift || shift.status !== 'OPEN' || !(canEdit || canAdd);
  const [saving, setSaving] = React.useState(false);
  const gridRef = React.useRef<HTMLTableElement>(null);

  const calc = (r: ReadingRow) => {
    const e = edits[r.id] ?? { closingMeter: r.closingMeter, testLiters: r.testLiters, employeeId: r.employeeId };
    if (r.lockedSegment) return { e, sales: D(r.salesLiters), amount: D(r.amount), error: '' };
    return { e, ...computeReading(r.openingMeter, e.closingMeter, e.testLiters || '0', r.rate) };
  };

  const dirty = rows.some((r) => {
    const e = edits[r.id];
    return e && (e.closingMeter !== r.closingMeter || D(e.testLiters).cmp(D(r.testLiters)) !== 0 || (e.employeeId || '') !== (r.employeeId || ''));
  });
  const errors = rows.filter((r) => !r.lockedSegment && calc(r).error);

  const save = async () => {
    if (readOnly) return;
    if (errors.length) return toast.error(`Fix ${errors.length} invalid row(s): closing must be ≥ opening and test ≤ dispensed.`);
    const readings = rows
      .filter((r) => !r.lockedSegment)
      .map((r) => ({ r, e: edits[r.id] }))
      .filter(({ e }) => e && e.closingMeter.trim() !== '')
      .map(({ r, e }) => ({ id: r.id, closingMeter: D(e.closingMeter).toFixed(3), testLiters: D(e.testLiters || '0').toFixed(3), employeeId: e.employeeId || null }));
    if (!readings.length) return toast.error('Enter at least one closing meter');
    setSaving(true);
    try {
      await api.put(`/shifts/${shift.id}/readings`, { readings });
      toast.success('Meter reading saved and posted');
      invalidate();
    } catch {
      /* toasted */
    } finally {
      setSaving(false);
    }
  };
  useSaveShortcut(save, !readOnly);

  const onKey = (e: React.KeyboardEvent<HTMLElement>) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      const els = Array.from(gridRef.current?.querySelectorAll<HTMLElement>('[data-cell]:not([disabled])') ?? []);
      const i = els.indexOf(e.currentTarget);
      const next = els[i + 1] ?? els[0];
      next?.focus();
      if (next instanceof HTMLInputElement) next.select();
    } else if (e.key === 'Escape') {
      e.preventDefault();
      reset();
      toast.info('Changes discarded');
    }
  };

  const setEdit = (id: string, patch: Partial<Edit>) => setEdits((s) => ({ ...s, [id]: { ...s[id], ...patch } }));

  const shiftChoices = React.useMemo(() => {
    const m = new Map<string, any>();
    for (const s of [...(open.data ?? []), ...(recent.data ?? [])]) m.set(s.id, s);
    if (shift && !m.has(shift.id)) m.set(shift.id, shift);
    return Array.from(m.values()).sort((a, b) => String(b.businessDate).localeCompare(String(a.businessDate)));
  }, [open.data, recent.data, shift]);

  let grandL = new Decimal(0);
  let grandA = new Decimal(0);

  return (
    <div>
      <PageHeader
        title="Meter Reading"
        description="Enter → next cell · Ctrl+S save · Esc discard changes"
        actions={
          !readOnly && (
            <>
              <Button variant="outline" onClick={reset} disabled={!dirty}>
                <RotateCcw /> Reset
              </Button>
              <Button onClick={save} loading={saving} disabled={!!errors.length}>
                <Save /> Save (Ctrl+S)
              </Button>
            </>
          )
        }
      />
      <Card className="mb-3 grid gap-3 p-3 sm:grid-cols-4">
        <Field label="Date">
          <Input readOnly value={shift ? fmtDate(shift.businessDate) : ''} />
        </Field>
        <Field label="Shift" className="sm:col-span-2">
          <Select value={shiftId} onChange={(e) => router.replace(`/meter-reading?shift=${e.target.value}`)}>
            {!shiftId && <option value="">Select a shift…</option>}
            {shiftChoices.map((s) => (
              <option key={s.id} value={s.id}>
                {shiftLabel(s)}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Invoice No">
          <div className="flex items-center gap-2">
            <Input readOnly value={shift?.docNo ?? ''} />
            {shift && <StatusBadge status={shift.status} />}
          </div>
        </Field>
      </Card>
      {shift?.status === 'CLOSED' && (
        <div className="mb-3 flex items-center gap-2 rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-800 dark:border-amber-700 dark:bg-amber-950/40 dark:text-amber-200">
          <Lock className="size-4" /> This shift is closed — readings are read-only. An admin can reopen it from the shift page.
        </div>
      )}
      <Card className="overflow-hidden">
        {!shiftId && !open.isLoading && (
          <EmptyState title="No open shift" description="Open a shift first to enter meter readings." action={<Button asChild size="sm"><Link href="/shifts">Go to shifts</Link></Button>} />
        )}
        {shiftQ.isLoading && <TableSkeleton rows={8} cols={10} />}
        {shiftQ.isError && <ErrorState error={shiftQ.error} className="m-3" />}
        {shift && (
          <div className="overflow-auto">
            <table ref={gridRef} className="w-full min-w-[960px] text-sm">
              <thead className="bg-muted/70 text-xs uppercase tracking-wide text-muted-foreground">
                <tr>
                  <th className="px-2 py-2 text-left">Unit</th>
                  <th className="px-2 py-2 text-left">Product</th>
                  <th className="px-2 py-2 text-left">Nozzle Man</th>
                  <th className="px-2 py-2 text-right">M.Opening</th>
                  <th className="w-36 px-2 py-2 text-right">M.Closing</th>
                  <th className="w-24 px-2 py-2 text-right">Test</th>
                  <th className="px-2 py-2 text-right">Sales L</th>
                  <th className="px-2 py-2 text-right">Rate</th>
                  <th className="px-2 py-2 text-right">Amount</th>
                  <th className="px-2 py-2 text-left">Tank</th>
                </tr>
              </thead>
              <tbody>
                {groups.map((g) => {
                  let subL = new Decimal(0);
                  let subA = new Decimal(0);
                  const body = g.rows.map((r) => {
                    const c = calc(r);
                    if (c.sales) subL = subL.plus(c.sales);
                    if (c.amount) subA = subA.plus(c.amount);
                    const locked = readOnly || r.lockedSegment;
                    return (
                      <tr key={r.id} className={cn('border-t', c.error && 'bg-destructive/5')}>
                        <td className="px-2 py-1 font-semibold">
                          {r.unitNo}
                          {r.segmentNo > 1 || r.lockedSegment ? <span className="ml-1 text-xs font-normal text-muted-foreground">seg {r.segmentNo}</span> : null}
                        </td>
                        <td className="px-2 py-1">{r.productName}</td>
                        <td className="px-2 py-1">
                          {locked ? (
                            employees.data?.find((x) => x.id === c.e.employeeId)?.name ?? r.employeeName
                          ) : (
                            <Select data-cell className="h-8 min-w-36" value={c.e.employeeId ?? ''} onKeyDown={onKey} onChange={(e) => setEdit(r.id, { employeeId: e.target.value })}>
                              <option value="">—</option>
                              {employees.data?.filter((x) => x.active !== false || x.id === c.e.employeeId).map((x) => (
                                <option key={x.id} value={x.id}>
                                  {x.name}
                                </option>
                              ))}
                            </Select>
                          )}
                        </td>
                        <td className="px-2 py-1 text-right tabular-nums">{fmtQty(r.openingMeter, 3)}</td>
                        <td className="px-2 py-1">
                          {locked ? (
                            <div className="text-right tabular-nums">{c.e.closingMeter ? fmtQty(c.e.closingMeter, 3) : '—'}</div>
                          ) : (
                            <DecimalInput data-cell className={cn('h-8', c.error && 'border-destructive')} value={c.e.closingMeter} onKeyDown={onKey} onFocus={(e) => e.target.select()} onChange={(e) => setEdit(r.id, { closingMeter: e.target.value })} title={c.error || undefined} />
                          )}
                        </td>
                        <td className="px-2 py-1">
                          {locked ? (
                            <div className="text-right tabular-nums">{fmtQty(c.e.testLiters)}</div>
                          ) : (
                            <DecimalInput data-cell className="h-8" value={c.e.testLiters} onKeyDown={onKey} onFocus={(e) => e.target.select()} onChange={(e) => setEdit(r.id, { testLiters: e.target.value })} />
                          )}
                        </td>
                        <td className="px-2 py-1 text-right font-medium tabular-nums">{c.error ? <span className="text-xs text-destructive">{c.error}</span> : c.sales ? fmtQty(c.sales) : '—'}</td>
                        <td className="px-2 py-1 text-right tabular-nums">{fmtMoney(r.rate)}</td>
                        <td className="px-2 py-1 text-right font-medium tabular-nums">{c.amount ? fmtMoney(c.amount) : '—'}</td>
                        <td className="px-2 py-1 text-muted-foreground">{r.tankName}</td>
                      </tr>
                    );
                  });
                  grandL = grandL.plus(subL);
                  grandA = grandA.plus(subA);
                  return (
                    <React.Fragment key={g.productId + g.productName}>
                      {body}
                      <tr className="border-t bg-primary/5 font-semibold">
                        <td className="px-2 py-1.5" colSpan={6}>
                          {g.productName} — subtotal
                        </td>
                        <td className="px-2 py-1.5 text-right tabular-nums">{fmtQty(subL)}</td>
                        <td />
                        <td className="px-2 py-1.5 text-right tabular-nums">{fmtMoney(subA)}</td>
                        <td />
                      </tr>
                    </React.Fragment>
                  );
                })}
              </tbody>
              <tfoot className="border-t-2 bg-muted/60 font-bold">
                <tr>
                  <td className="px-2 py-2" colSpan={6}>
                    Total
                  </td>
                  <td className="px-2 py-2 text-right tabular-nums">{fmtQty(grandL)}</td>
                  <td />
                  <td className="px-2 py-2 text-right tabular-nums">{fmtMoney(grandA)}</td>
                  <td />
                </tr>
              </tfoot>
            </table>
            {rows.length === 0 && <EmptyState title="No readings in this shift" />}
          </div>
        )}
      </Card>
      {shift && (
        <p className="mt-2 text-xs text-muted-foreground">
          Sales L = Closing − Opening − Test. Test liters go back to the tank (no stock reduction, no revenue). Earlier rate segments (after a rate change) are locked.
          {pick(shift, 'template.name') ? '' : ''}
        </p>
      )}
    </div>
  );
}

export default function MeterReadingPage() {
  return (
    <Suspense>
      <MeterReadingInner />
    </Suspense>
  );
}
