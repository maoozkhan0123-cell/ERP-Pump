'use client';
import * as React from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import type { ColumnDef } from '@tanstack/react-table';
import { Clock, Gauge, Plus } from 'lucide-react';
import { useOpenShifts, useShiftsRange } from '@/lib/queries';
import { usePerms } from '@/lib/auth';
import { addDays, fmtDate, fmtDateTime, todayKhi } from '@/lib/format';
import { pick } from '@/lib/utils';
import type { Shift } from '@/lib/types';
import { DateRange, EmptyState, Money, PageHeader, StatusBadge } from '@/components/common';
import { DataTable } from '@/components/data-table';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle, Skeleton } from '@/components/ui/card';
import { Select } from '@/components/ui/input';
import { OpenShiftDialog } from '@/components/shifts/open-shift-dialog';

export default function ShiftsPage() {
  const router = useRouter();
  const { canAdd } = usePerms('shifts');
  const open = useOpenShifts();
  const [from, setFrom] = React.useState(addDays(todayKhi(), -14));
  const [to, setTo] = React.useState(todayKhi());
  const [status, setStatus] = React.useState('');
  const list = useShiftsRange(from, to, status || undefined);
  const [dlg, setDlg] = React.useState(false);

  const columns: ColumnDef<Shift, any>[] = [
    { header: 'Date', accessorKey: 'businessDate', cell: (c) => fmtDate(c.getValue()) },
    { header: 'Shift', id: 'tpl', accessorFn: (r) => pick(r, 'template.name', 'templateName') ?? '' },
    { header: 'Doc No', accessorKey: 'docNo' },
    { header: 'Status', accessorKey: 'status', cell: (c) => <StatusBadge status={c.getValue()} /> },
    { header: 'Opened', accessorKey: 'openedAt', cell: (c) => fmtDateTime(c.getValue()) },
    { header: 'Closed', accessorKey: 'closedAt', cell: (c) => fmtDateTime(c.getValue()) },
    { header: 'Meter value', id: 'mv', accessorFn: (r) => pick(r, 'meterValue', 'totals.meterValue', 'totals.amount') ?? '', meta: { align: 'right' }, cell: (c) => (c.getValue() !== '' ? <Money v={c.getValue()} /> : '') },
    { header: 'Short/Excess', accessorKey: 'shortExcess', meta: { align: 'right' }, cell: (c) => (c.getValue() != null ? <Money v={c.getValue()} signed /> : '') },
  ];

  return (
    <div>
      <PageHeader
        title="Shift Open / Close"
        description="Open shifts, enter readings, reconcile cash and close."
        actions={
          canAdd && (
            <Button onClick={() => setDlg(true)}>
              <Plus /> Open next shift
            </Button>
          )
        }
      />
      <div className="mb-4 grid gap-3 md:grid-cols-2 xl:grid-cols-3">
        {open.isLoading && <Skeleton className="h-28" />}
        {open.data?.map((s) => (
          <Card key={s.id} className="border-success/40">
            <CardHeader>
              <CardTitle className="flex items-center justify-between">
                <span className="flex items-center gap-2">
                  <Clock className="size-4 text-success" /> {pick(s, 'template.name', 'templateName')} · {fmtDate(s.businessDate)}
                </span>
                <StatusBadge status={s.status} />
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-2 text-sm">
              <div className="text-muted-foreground">
                Doc {s.docNo} · opened {fmtDateTime(s.openedAt)}
              </div>
              <div className="flex flex-wrap gap-2">
                <Button size="sm" asChild>
                  <Link href={`/meter-reading?shift=${s.id}`}>
                    <Gauge /> Meter reading
                  </Link>
                </Button>
                <Button size="sm" variant="outline" asChild>
                  <Link href={`/shifts/${s.id}`}>Reconcile & close</Link>
                </Button>
              </div>
            </CardContent>
          </Card>
        ))}
        {open.data && open.data.length === 0 && (
          <Card className="md:col-span-2 xl:col-span-3">
            <EmptyState icon={Clock} title="No shift is open" description="Open the next shift to start entering meter readings and sales." />
          </Card>
        )}
      </div>
      <Card>
        <div className="flex flex-wrap items-end gap-3 border-b p-3">
          <DateRange from={from} to={to} onChange={(f, t) => (setFrom(f), setTo(t))} />
          <Select value={status} onChange={(e) => setStatus(e.target.value)} className="w-36">
            <option value="">All statuses</option>
            <option value="OPEN">Open</option>
            <option value="CLOSED">Closed</option>
          </Select>
        </div>
        <DataTable columns={columns} data={list.data} loading={list.isLoading} onRowClick={(r) => router.push(`/shifts/${r.id}`)} emptyTitle="No shifts in this period" />
      </Card>
      <OpenShiftDialog open={dlg} onOpenChange={setDlg} onOpened={(id) => router.push(`/meter-reading?shift=${id}`)} />
    </div>
  );
}
