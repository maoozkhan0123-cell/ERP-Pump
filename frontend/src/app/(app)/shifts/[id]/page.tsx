'use client';
import * as React from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import { toast } from 'sonner';
import { ArrowLeft, CircleAlert, CircleCheck, Gauge, Lock, Unlock } from 'lucide-react';
import { api } from '@/lib/api';
import { useCurrentStation, usePerms } from '@/lib/auth';
import { useEmployees, useInvalidateAll, useNozzles } from '@/lib/queries';
import { normalizeReadings, denominationPayload, denominationTotal } from '@/lib/shift';
import { D, fmtDate, fmtDateTime, fmtMoney } from '@/lib/format';
import { asArray, pick } from '@/lib/utils';
import { useSaveShortcut } from '@/lib/hooks';
import { ErrorState, Money, PageHeader, Stat, StatusBadge, TableSkeleton } from '@/components/common';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Dialog, DialogContent, DialogFooter } from '@/components/ui/dialog';
import { Field, Select, Textarea } from '@/components/ui/input';
import { ConfirmDialog } from '@/components/ui/confirm';
import { DenominationGrid } from '@/components/denomination-grid';
import { ReadingsTable } from '@/components/shifts/readings-table';
import { JournalView } from '@/components/journal-view';

interface Recon {
  meterValue: string;
  creditValue: string;
  cardBankValue: string;
  cashSaleValue: string;
  cashExpected: string;
  cashCounted?: string | null;
  shortExcess?: string | null;
  missing: { nozzles: any[]; tanks: any[]; denomination: boolean };
}

function ReconStats({ r }: { r: Recon }) {
  return (
    <div className="grid grid-cols-2 gap-2 md:grid-cols-5">
      <Stat label="Meter sales value" value={<Money v={r.meterValue} />} />
      <Stat label="Credit sales" value={<Money v={r.creditValue} />} />
      <Stat label="Card / bank" value={<Money v={r.cardBankValue} />} />
      <Stat label="Cash sale collections" value={<Money v={r.cashSaleValue} />} />
      <Stat label="Cash expected" value={<Money v={r.cashExpected} />} tone="default" className="border-primary/40 bg-primary/5" />
    </div>
  );
}

function label(x: any) {
  if (typeof x === 'string') return x;
  return pick<string>(x, 'name', 'unitNo', 'tank.name', 'nozzle.unitNo') ?? JSON.stringify(x);
}

function MissingList({ m }: { m: Recon['missing'] }) {
  const items = [
    { ok: !asArray(m?.nozzles).length, text: asArray(m?.nozzles).length ? `Closing meter missing for: ${asArray(m.nozzles).map((n) => (typeof n === 'object' && n?.unitNo ? `Unit ${n.unitNo}` : label(n))).join(', ')}` : 'All closing meters entered' },
    { ok: !asArray(m?.tanks).length, text: asArray(m?.tanks).length ? `Tank dip missing for: ${asArray(m.tanks).map(label).join(', ')}` : 'All tank dips entered' },
    { ok: !m?.denomination, text: m?.denomination ? 'Cash denomination to be counted (next step)' : 'Denomination counted' },
  ];
  return (
    <ul className="space-y-1.5 text-sm">
      {items.map((i, k) => (
        <li key={k} className="flex items-start gap-2">
          {i.ok ? <CircleCheck className="mt-0.5 size-4 text-success" /> : <CircleAlert className="mt-0.5 size-4 text-amber-500" />}
          {i.text}
        </li>
      ))}
    </ul>
  );
}

function CloseWizard({ shift, open, onOpenChange }: { shift: any; open: boolean; onOpenChange: (o: boolean) => void }) {
  const [step, setStep] = React.useState(0);
  const [counts, setCounts] = React.useState<Record<string, string>>({});
  const [remarks, setRemarks] = React.useState('');
  const [chargeEmployeeId, setCharge] = React.useState('');
  const [busy, setBusy] = React.useState(false);
  const station = useCurrentStation();
  const employees = useEmployees();
  const invalidate = useInvalidateAll();
  const recon = useQuery({ queryKey: ['shift-recon', shift.id], queryFn: () => api.get<Recon>(`/shifts/${shift.id}/reconciliation`), enabled: open });
  React.useEffect(() => {
    if (open) {
      setStep(0);
      setCounts({});
      setRemarks('');
      setCharge('');
    }
  }, [open]);
  const r = recon.data;
  const blocking = r ? asArray(r.missing?.nozzles).length > 0 || asArray(r.missing?.tanks).length > 0 : true;
  const total = denominationTotal(counts);
  const diff = r ? total.minus(D(r.cashExpected)) : D(0);
  const nozzleMode = station.data?.shortExcessMode === 'NOZZLE_MAN_ACCOUNT';

  const close = async () => {
    if (step < 2) return setStep(step + 1);
    if (nozzleMode && !diff.isZero() && !chargeEmployeeId) return toast.error('Select the nozzle man to charge the short/excess to');
    setBusy(true);
    try {
      await api.post(`/shifts/${shift.id}/close`, { counts: denominationPayload(counts), remarks: remarks || undefined, chargeEmployeeId: chargeEmployeeId || undefined });
      toast.success('Shift closed');
      invalidate();
      onOpenChange(false);
    } catch {
      /* toasted */
    } finally {
      setBusy(false);
    }
  };
  useSaveShortcut(close, open && step === 2);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent title={`Close shift · ${shift.docNo ?? ''}`} description={['1. Reconciliation', '2. Cash count', '3. Confirm'][step]} size="lg">
        {recon.isLoading && <TableSkeleton rows={3} cols={4} />}
        {recon.isError && <ErrorState error={recon.error} />}
        {r && step === 0 && (
          <div className="space-y-4">
            <ReconStats r={r} />
            <Card>
              <CardHeader>
                <CardTitle>Checklist</CardTitle>
              </CardHeader>
              <CardContent>
                <MissingList m={r.missing} />
              </CardContent>
            </Card>
          </div>
        )}
        {r && step === 1 && (
          <div className="grid gap-4 md:grid-cols-2">
            <DenominationGrid counts={counts} onChange={setCounts} expected={r.cashExpected} />
            <div className="space-y-2">
              <Stat label="Cash expected" value={<Money v={r.cashExpected} />} />
              <Stat label="Cash counted" value={<Money v={total} />} />
              <Stat label={diff.isNegative() ? 'Short' : 'Excess'} value={<Money v={diff} signed />} tone={diff.isNegative() ? 'destructive' : diff.isZero() ? 'default' : 'success'} />
            </div>
          </div>
        )}
        {r && step === 2 && (
          <div className="space-y-3">
            <div className="grid grid-cols-3 gap-2">
              <Stat label="Cash expected" value={<Money v={r.cashExpected} />} />
              <Stat label="Cash counted" value={<Money v={total} />} />
              <Stat label={diff.isNegative() ? 'Short' : 'Excess'} value={<Money v={diff} signed />} tone={diff.isNegative() ? 'destructive' : 'success'} />
            </div>
            {!diff.isZero() && (
              <p className="text-sm text-muted-foreground">
                {nozzleMode
                  ? 'Station setting: short/excess is charged to the responsible nozzle man’s account.'
                  : 'Station setting: short/excess is posted to the Cash Short/Excess account.'}
              </p>
            )}
            {nozzleMode && !diff.isZero() && (
              <Field label="Charge to nozzle man" required>
                <Select value={chargeEmployeeId} onChange={(e) => setCharge(e.target.value)}>
                  <option value="">Select…</option>
                  {employees.data?.map((e) => (
                    <option key={e.id} value={e.id}>
                      {e.name}
                    </option>
                  ))}
                </Select>
              </Field>
            )}
            <Field label="Remarks">
              <Textarea value={remarks} onChange={(e) => setRemarks(e.target.value)} />
            </Field>
          </div>
        )}
        <DialogFooter>
          {step > 0 && (
            <Button variant="outline" onClick={() => setStep(step - 1)}>
              Back
            </Button>
          )}
          <Button onClick={close} loading={busy} disabled={!r || (step === 0 && blocking)}>
            {step < 2 ? 'Next' : `Close shift (${fmtMoney(diff)})`}
          </Button>
        </DialogFooter>
        {step === 0 && blocking && r && <p className="text-right text-xs text-amber-600">Complete the missing items before closing.</p>}
      </DialogContent>
    </Dialog>
  );
}

export default function ShiftDetailPage() {
  const { id } = useParams<{ id: string }>();
  const { isAdmin, canEdit } = usePerms('shifts');
  const nozzles = useNozzles();
  const employees = useEmployees();
  const invalidate = useInvalidateAll();
  const q = useQuery({ queryKey: ['shift', id], queryFn: () => api.get<any>(`/shifts/${id}`) });
  const recon = useQuery({ queryKey: ['shift-recon', id], queryFn: () => api.get<Recon>(`/shifts/${id}/reconciliation`), enabled: q.data?.status === 'OPEN' });
  const [closing, setClosing] = React.useState(false);
  const [reopen, setReopen] = React.useState(false);
  const s = q.data;
  const groups = React.useMemo(() => normalizeReadings(s, nozzles.data, employees.data), [s, nozzles.data, employees.data]);
  const dips = asArray(s?.dips);
  const r: Recon | undefined = s?.status === 'OPEN' ? recon.data : (s?.reconciliation ?? s);

  return (
    <div className="space-y-4">
      <PageHeader
        title={
          <span className="flex items-center gap-2">
            <Link href="/shifts" className="text-muted-foreground hover:text-foreground">
              <ArrowLeft className="size-5" />
            </Link>
            {s ? `${pick(s, 'template.name', 'templateName') ?? 'Shift'} · ${fmtDate(s.businessDate)}` : 'Shift'}
            {s && <StatusBadge status={s.status} />}
          </span>
        }
        description={s && `Doc ${s.docNo} · opened ${fmtDateTime(s.openedAt)}${s.closedAt ? ` · closed ${fmtDateTime(s.closedAt)}` : ''}`}
        actions={
          s && (
            <>
              <Button variant="outline" asChild>
                <Link href={`/meter-reading?shift=${s.id}`}>
                  <Gauge /> Meter reading
                </Link>
              </Button>
              {s.status === 'OPEN' && canEdit !== false && (
                <Button onClick={() => setClosing(true)}>
                  <Lock /> Close shift
                </Button>
              )}
              {s.status === 'CLOSED' && isAdmin && (
                <Button variant="destructive" onClick={() => setReopen(true)}>
                  <Unlock /> Reopen
                </Button>
              )}
            </>
          )
        }
      />
      {q.isLoading && <TableSkeleton />}
      {q.isError && <ErrorState error={q.error} />}
      {s && (
        <>
          {r && <ReconStats r={r} />}
          {s.status === 'CLOSED' && (
            <div className="grid grid-cols-3 gap-2">
              <Stat label="Cash counted" value={<Money v={s.cashCounted} />} />
              <Stat label="Short / excess" value={<Money v={s.shortExcess} signed />} tone={D(s.shortExcess).isNegative() ? 'destructive' : 'success'} />
              <Stat label="Remarks" value={<span className="text-sm font-normal">{s.remarks || '—'}</span>} />
            </div>
          )}
          {s.status === 'OPEN' && recon.data && (
            <Card>
              <CardHeader>
                <CardTitle>Close checklist</CardTitle>
              </CardHeader>
              <CardContent>
                <MissingList m={recon.data.missing} />
              </CardContent>
            </Card>
          )}
          <Card>
            <CardHeader>
              <CardTitle>Meter readings</CardTitle>
            </CardHeader>
            <CardContent>
              <ReadingsTable groups={groups} />
            </CardContent>
          </Card>
          {dips.length > 0 && (
            <Card>
              <CardHeader>
                <CardTitle>Tank dips</CardTitle>
              </CardHeader>
              <CardContent>
                <table className="w-full text-sm">
                  <thead className="text-xs text-muted-foreground">
                    <tr>
                      <th className="text-left">Tank</th>
                      <th className="text-right">Dip mm</th>
                      <th className="text-right">Dip L</th>
                      <th className="text-right">Book L</th>
                      <th className="text-right">Variance L</th>
                    </tr>
                  </thead>
                  <tbody>
                    {dips.map((d: any) => (
                      <tr key={d.id} className="border-t">
                        <td className="py-1">{pick(d, 'tank.name', 'tankName')}</td>
                        <td className="text-right tabular-nums">{d.dipMm}</td>
                        <td className="text-right tabular-nums">{fmtMoney(d.dipLiters)}</td>
                        <td className="text-right tabular-nums">{fmtMoney(d.bookStock)}</td>
                        <td className="text-right tabular-nums">{fmtMoney(d.varianceL)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </CardContent>
            </Card>
          )}
          {asArray(s.journals).length > 0 && (
            <Card>
              <CardContent className="pt-4">
                <JournalView journal={s.journals} />
              </CardContent>
            </Card>
          )}
          <CloseWizard shift={s} open={closing} onOpenChange={setClosing} />
          <ConfirmDialog
            open={reopen}
            onOpenChange={setReopen}
            title="Reopen shift?"
            description="The shift-close journal will be reversed. This is recorded in the audit log."
            confirmLabel="Reopen"
            requireReason
            onConfirm={async (reason) => {
              await api.post(`/shifts/${id}/reopen`, { reason });
              toast.success('Shift reopened');
              invalidate();
            }}
          />
        </>
      )}
    </div>
  );
}
