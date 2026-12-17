'use client';
import * as React from 'react';
import { useQuery } from '@tanstack/react-query';
import type { ColumnDef } from '@tanstack/react-table';
import { toast } from 'sonner';
import { Droplets, Trash2, TriangleAlert } from 'lucide-react';
import { api } from '@/lib/api';
import { usePerms } from '@/lib/auth';
import { shiftLabel, useInvalidateAll, useOpenShifts, useShiftsRange, useTanks } from '@/lib/queries';
import { D, fmtDate, fmtQty, monthStart, todayKhi } from '@/lib/format';
import { asArray, pick } from '@/lib/utils';
import { navKeyDown, useSaveShortcut } from '@/lib/hooks';
import { DateRange, PageHeader, Stat } from '@/components/common';
import { DataTable } from '@/components/data-table';
import { Button } from '@/components/ui/button';
import { Badge, Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { DecimalInput, Field, Input, Select } from '@/components/ui/input';
import { ConfirmDialog } from '@/components/ui/confirm';
import { MmLiters } from '@/components/mm-converter';

interface DipResult {
  dipLiters: string;
  bookStock: string;
  varianceL: string;
  variancePct: string;
  flagged: boolean;
}

export default function TankDipPage() {
  const { canAdd, canDelete } = usePerms('tankDip');
  const tanks = useTanks();
  const open = useOpenShifts();
  const invalidate = useInvalidateAll();
  const [tankId, setTankId] = React.useState('');
  const [date, setDate] = React.useState(todayKhi());
  const [shiftId, setShiftId] = React.useState('');
  const [mm, setMm] = React.useState('');
  const [busy, setBusy] = React.useState(false);
  const [result, setResult] = React.useState<DipResult | null>(null);
  const [from, setFrom] = React.useState(monthStart());
  const [to, setTo] = React.useState(todayKhi());
  const [filterTank, setFilterTank] = React.useState('');
  const [del, setDel] = React.useState<any>(null);
  const dayShifts = useShiftsRange(date, date);

  React.useEffect(() => {
    if (!shiftId && open.data?.[0]) {
      setShiftId(open.data[0].id);
      setDate(String(open.data[0].businessDate).slice(0, 10));
    }
  }, [open.data, shiftId]);

  const list = useQuery({
    queryKey: ['tank-dips', from, to, filterTank],
    queryFn: () => api.get<any[]>('/tank-dips', { from, to, tankId: filterTank || undefined }),
    select: (r) => asArray(r),
  });

  const shiftChoices = React.useMemo(() => {
    const m = new Map<string, any>();
    for (const s of [...(open.data ?? []), ...(dayShifts.data ?? [])]) m.set(s.id, s);
    return Array.from(m.values());
  }, [open.data, dayShifts.data]);

  const save = async () => {
    if (!tankId || !mm) return toast.error('Select a tank and enter the dip in mm');
    setBusy(true);
    try {
      const r = await api.post<DipResult>('/tank-dips', { tankId, businessDate: date, shiftId: shiftId || undefined, dipMm: mm });
      setResult(r);
      toast.success('Tank dip saved');
      setMm('');
      invalidate();
    } catch {
      /* toasted */
    } finally {
      setBusy(false);
    }
  };
  useSaveShortcut(save, canAdd);

  const tankName = (r: any) => pick<string>(r, 'tank.name', 'tankName') ?? tanks.data?.find((t) => t.id === r.tankId)?.name ?? '';
  const columns: ColumnDef<any, any>[] = [
    { header: 'Date', accessorKey: 'businessDate', cell: (c) => fmtDate(c.getValue()) },
    { header: 'Tank', id: 'tank', accessorFn: tankName },
    { header: 'Shift', id: 'shift', accessorFn: (r) => (r.shift ? shiftLabel(r.shift) : '') },
    { header: 'Dip mm', accessorKey: 'dipMm', meta: { align: 'right' } },
    { header: 'Dip L', accessorKey: 'dipLiters', meta: { align: 'right' }, cell: (c) => fmtQty(c.getValue()) },
    { header: 'Book L', accessorKey: 'bookStock', meta: { align: 'right' }, cell: (c) => fmtQty(c.getValue()) },
    { header: 'Variance L', accessorKey: 'varianceL', meta: { align: 'right' }, cell: (c) => <span className={D(c.getValue()).isNegative() ? 'text-destructive' : ''}>{fmtQty(c.getValue())}</span> },
    { header: 'Var %', accessorKey: 'variancePct', meta: { align: 'right' }, cell: (c) => `${fmtQty(c.getValue(), 3)}%` },
    { header: 'Flag', accessorKey: 'flagged', cell: (c) => (c.getValue() ? <Badge variant="destructive">Over tolerance</Badge> : <Badge variant="success">OK</Badge>) },
    {
      id: 'actions',
      header: '',
      enableSorting: false,
      cell: (c) =>
        canDelete && c.row.original.status !== 'DELETED' ? (
          <Button variant="ghost" size="iconSm" onClick={() => setDel(c.row.original)} aria-label="Delete">
            <Trash2 className="text-destructive" />
          </Button>
        ) : null,
    },
  ];

  return (
    <div className="space-y-4">
      <PageHeader title="Tank Dip" description="Dip in mm → liters by calibration chart; variance against book stock." />
      <div className="grid gap-4 lg:grid-cols-3">
        {canAdd && (
          <Card className="lg:col-span-2">
            <CardHeader>
              <CardTitle>New dip</CardTitle>
            </CardHeader>
            <CardContent data-nav-root className="grid gap-3 sm:grid-cols-2">
              <Field label="Tank" required>
                <Select data-nav autoFocus value={tankId} onKeyDown={navKeyDown} onChange={(e) => setTankId(e.target.value)}>
                  <option value="">Select…</option>
                  {tanks.data?.filter((t) => t.active !== false).map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.name} — {pick(t, 'product.name')}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label="Business date" required>
                <Input data-nav type="date" value={date} onKeyDown={navKeyDown} onChange={(e) => setDate(e.target.value)} />
              </Field>
              <Field label="Shift" hint="Required when the station dips per shift.">
                <Select data-nav value={shiftId} onKeyDown={navKeyDown} onChange={(e) => setShiftId(e.target.value)}>
                  <option value="">— day dip —</option>
                  {shiftChoices.map((s) => (
                    <option key={s.id} value={s.id}>
                      {shiftLabel(s)}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label="Dip (mm)" required hint={<MmLiters tankId={tankId} mm={mm} />}>
                <DecimalInput
                  data-nav
                  value={mm}
                  onChange={(e) => setMm(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      save();
                    }
                  }}
                />
              </Field>
              <div className="sm:col-span-2 flex justify-end">
                <Button onClick={save} loading={busy}>
                  <Droplets /> Save dip (Ctrl+S)
                </Button>
              </div>
            </CardContent>
          </Card>
        )}
        <Card>
          <CardHeader>
            <CardTitle>Last result</CardTitle>
          </CardHeader>
          <CardContent className="grid grid-cols-2 gap-2">
            {result ? (
              <>
                <Stat label="Dip liters" value={fmtQty(result.dipLiters)} />
                <Stat label="Book stock" value={fmtQty(result.bookStock)} />
                <Stat label="Variance L" value={fmtQty(result.varianceL)} tone={D(result.varianceL).isNegative() ? 'destructive' : 'success'} />
                <Stat label="Variance %" value={`${fmtQty(result.variancePct, 3)}%`} tone={result.flagged ? 'destructive' : 'default'} />
                {result.flagged && (
                  <div className="col-span-2 flex items-center gap-2 rounded-md bg-destructive/10 px-3 py-2 text-sm text-destructive">
                    <TriangleAlert className="size-4" /> Variance exceeds the station tolerance.
                  </div>
                )}
              </>
            ) : (
              <p className="col-span-2 text-sm text-muted-foreground">Save a dip to see liters, book stock and variance.</p>
            )}
          </CardContent>
        </Card>
      </div>
      <Card>
        <div className="flex flex-wrap items-end gap-3 border-b p-3">
          <DateRange from={from} to={to} onChange={(f, t) => (setFrom(f), setTo(t))} />
          <Select className="w-48" value={filterTank} onChange={(e) => setFilterTank(e.target.value)}>
            <option value="">All tanks</option>
            {tanks.data?.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name}
              </option>
            ))}
          </Select>
        </div>
        <DataTable columns={columns} data={list.data} loading={list.isLoading} emptyTitle="No dips in this period" rowClassName={(r) => (r.status === 'DELETED' ? 'line-through opacity-60' : undefined)} />
      </Card>
      <ConfirmDialog
        open={!!del}
        onOpenChange={(o) => !o && setDel(null)}
        title="Delete tank dip?"
        description={del && `${tankName(del)} · ${fmtDate(del.businessDate)} · ${del.dipMm} mm. Any variance posting is reversed.`}
        confirmLabel="Delete"
        onConfirm={async () => {
          await api.del(`/tank-dips/${del.id}`);
          toast.success('Dip deleted');
          invalidate();
        }}
      />
    </div>
  );
}
