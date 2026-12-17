'use client';
import * as React from 'react';
import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import type { ColumnDef } from '@tanstack/react-table';
import { toast } from 'sonner';
import { CalendarCheck, CircleAlert, CircleCheck, Unlock } from 'lucide-react';
import { api } from '@/lib/api';
import { usePerms } from '@/lib/auth';
import { useInvalidateAll } from '@/lib/queries';
import { D, addDays, fmtDate, fmtDateTime, fmtMoney, todayKhi } from '@/lib/format';
import { asArray, pick } from '@/lib/utils';
import { DataTable } from '@/components/data-table';
import { ErrorState, Money, PageHeader, Stat, TableSkeleton } from '@/components/common';
import { Button } from '@/components/ui/button';
import { Badge, Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Field, Input, Textarea } from '@/components/ui/input';
import { ConfirmDialog } from '@/components/ui/confirm';

export default function DayClosePage() {
  const { canAdd, isAdmin } = usePerms('dayClose');
  const invalidate = useInvalidateAll();
  const [date, setDate] = React.useState(todayKhi());
  const [remarks, setRemarks] = React.useState('');
  const [busy, setBusy] = React.useState(false);
  const [reopen, setReopen] = React.useState(false);
  const status = useQuery({ queryKey: ['day-close', 'status', date], queryFn: () => api.get<any>('/day-close/status', { date }) });
  const hist = useQuery({ queryKey: ['day-close', 'list'], queryFn: () => api.get<any[]>('/day-close', { from: addDays(todayKhi(), -60), to: todayKhi() }), select: (r) => asArray(r) });
  const st = status.data;
  const psc = D(st?.pumpSalesControl);

  const close = async () => {
    if (!psc.isZero() && remarks.trim().length < 3) return toast.error('Pump Sales Control is not zero — enter remarks explaining the difference');
    setBusy(true);
    try {
      await api.post('/day-close', { businessDate: date, remarks: remarks || undefined });
      toast.success(`Day ${fmtDate(date)} closed`);
      setRemarks('');
      invalidate();
    } catch {
      /* toasted */
    } finally {
      setBusy(false);
    }
  };

  const cols: ColumnDef<any, any>[] = [
    { header: 'Date', accessorKey: 'businessDate', cell: (c) => fmtDate(c.getValue()) },
    { header: 'Status', accessorKey: 'closed', cell: (c) => (c.getValue() ? <Badge variant="secondary">Closed</Badge> : <Badge variant="warning">Reopened</Badge>) },
    { header: 'Closed at', accessorKey: 'closedAt', cell: (c) => fmtDateTime(c.getValue()) },
    { header: 'PSC difference', accessorKey: 'pumpControlDiff', meta: { align: 'right' }, cell: (c) => <Money v={c.getValue()} signed /> },
    { header: 'Remarks', accessorKey: 'remarks' },
    { header: 'Reopened', accessorKey: 'reopenedAt', cell: (c) => fmtDateTime(c.getValue()) },
  ];

  return (
    <div className="space-y-4">
      <PageHeader title="Day Close" description="Locks the business date once all shifts are closed and Pump Sales Control is zero." />
      <Card>
        <CardHeader className="flex-row flex-wrap items-end justify-between gap-3">
          <CardTitle className="flex items-center gap-2">
            Status
            {st && (st.closed ? <Badge variant="secondary">Closed</Badge> : <Badge variant="success">Open</Badge>)}
          </CardTitle>
          <Field label="Business date">
            <Input type="date" value={date} onChange={(e) => setDate(e.target.value)} />
          </Field>
        </CardHeader>
        <CardContent className="space-y-4">
          {status.isLoading && <TableSkeleton rows={2} cols={3} />}
          {status.isError && <ErrorState error={status.error} />}
          {st && (
            <>
              <div className="grid grid-cols-2 gap-2 md:grid-cols-4">
                <Stat label="Shifts on this date" value={st.shiftCount ?? '—'} />
                <Stat label="Open shifts" value={asArray(st.openShifts).length} tone={asArray(st.openShifts).length ? 'warning' : 'success'} />
                <Stat label="Pump Sales Control" value={<Money v={st.pumpSalesControl} />} tone={psc.isZero() ? 'success' : 'destructive'} />
                <Stat label="Closed at" value={<span className="text-sm">{st.closedAt ? fmtDateTime(st.closedAt) : '—'}</span>} />
              </div>
              <ul className="space-y-1.5 text-sm">
                <li className="flex items-center gap-2">
                  {asArray(st.openShifts).length ? <CircleAlert className="size-4 text-amber-500" /> : <CircleCheck className="size-4 text-success" />}
                  {asArray(st.openShifts).length ? (
                    <span>
                      Open shifts:{' '}
                      {asArray(st.openShifts).map((s: any) => (
                        <Link key={s.id} href={`/shifts/${s.id}`} className="mr-2 text-primary underline">
                          {pick(s, 'template.name')} {s.docNo}
                        </Link>
                      ))}
                    </span>
                  ) : (
                    'All shifts of this date are closed'
                  )}
                </li>
                <li className="flex items-center gap-2">
                  {psc.isZero() ? <CircleCheck className="size-4 text-success" /> : <CircleAlert className="size-4 text-amber-500" />}
                  {psc.isZero() ? 'Pump Sales Control is zero' : `Pump Sales Control difference ${fmtMoney(psc)} will be posted with your remarks`}
                </li>
              </ul>
              {!st.closed && canAdd && (
                <div className="space-y-3">
                  <Field label={psc.isZero() ? 'Remarks' : 'Remarks (required)'}>
                    <Textarea value={remarks} onChange={(e) => setRemarks(e.target.value)} />
                  </Field>
                  <div className="flex justify-end">
                    <Button onClick={close} loading={busy} disabled={!st.canClose}>
                      <CalendarCheck /> Close day {fmtDate(date)}
                    </Button>
                  </div>
                </div>
              )}
              {st.closed && isAdmin && (
                <div className="flex justify-end">
                  <Button variant="destructive" onClick={() => setReopen(true)}>
                    <Unlock /> Reopen day
                  </Button>
                </div>
              )}
            </>
          )}
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle>Recent day closes</CardTitle>
        </CardHeader>
        <DataTable columns={cols} data={hist.data} loading={hist.isLoading} emptyTitle="No days closed yet" onRowClick={(r) => setDate(String(r.businessDate).slice(0, 10))} />
      </Card>
      <ConfirmDialog
        open={reopen}
        onOpenChange={setReopen}
        title={`Reopen ${fmtDate(date)}?`}
        description="The date is unlocked for posting. Recorded in the audit log."
        confirmLabel="Reopen"
        requireReason
        onConfirm={async (reason) => {
          await api.post('/day-close/reopen', { businessDate: date, reason });
          toast.success('Day reopened');
          invalidate();
        }}
      />
    </div>
  );
}
