'use client';
import * as React from 'react';
import { useQuery } from '@tanstack/react-query';
import { toast } from 'sonner';
import { Plus, Ruler, Trash2, Upload } from 'lucide-react';
import { MasterPage } from '@/components/master-page';
import { blanksToNull, dropEmpty } from '@/components/config-form';
import { Badge } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogFooter } from '@/components/ui/dialog';
import { DecimalInput, Field } from '@/components/ui/input';
import { TableSkeleton } from '@/components/common';
import { api } from '@/lib/api';
import { useInvalidateAll, useProducts } from '@/lib/queries';
import { D, fmtQty } from '@/lib/format';
import { asArray, pick } from '@/lib/utils';
import { useSaveShortcut } from '@/lib/hooks';
import { useMmToLiters } from '@/components/mm-converter';
import type { Tank } from '@/lib/types';

type Row = { mm: string; liters: string };

function CalibrationDialog({ tank, onClose }: { tank: Tank; onClose: () => void }) {
  const invalidate = useInvalidateAll();
  const q = useQuery({ queryKey: ['tank-calibration', tank.id], queryFn: () => api.get<any>(`/tanks/${tank.id}/calibration`) });
  const [rows, setRows] = React.useState<Row[]>([]);
  const [busy, setBusy] = React.useState(false);
  const [mm, setMm] = React.useState('');
  const conv = useMmToLiters(tank.id, mm);
  const fileRef = React.useRef<HTMLInputElement>(null);

  React.useEffect(() => {
    if (q.data) setRows(asArray<any>(q.data, 'rows').map((r) => ({ mm: String(r.mm), liters: String(r.liters) })));
  }, [q.data]);

  const errors = React.useMemo(() => {
    const e: string[] = [];
    const sorted = rows.filter((r) => r.mm !== '' && r.liters !== '');
    const seen = new Set<string>();
    for (const r of sorted) {
      const k = D(r.mm).toString();
      if (seen.has(k)) e.push(`Duplicate mm ${r.mm}`);
      seen.add(k);
    }
    return e;
  }, [rows]);

  const save = async () => {
    if (errors.length) return toast.error(errors[0]);
    const clean = rows
      .filter((r) => r.mm !== '' && r.liters !== '')
      .sort((a, b) => D(a.mm).cmp(D(b.mm)))
      .map((r) => ({ mm: r.mm, liters: r.liters }));
    setBusy(true);
    try {
      await api.put(`/tanks/${tank.id}/calibration`, { rows: clean });
      toast.success(`Calibration saved (${clean.length} rows)`);
      invalidate();
      q.refetch();
    } catch {
      /* toasted */
    } finally {
      setBusy(false);
    }
  };
  useSaveShortcut(save, true);

  const importFile = async (f: File) => {
    const fd = new FormData();
    fd.append('file', f);
    try {
      const r = await api.upload<any>(`/tanks/${tank.id}/calibration/import`, fd);
      toast.success(`Imported ${pick(r, 'count', 'imported') ?? asArray(r, 'rows').length ?? ''} rows`);
      invalidate();
      q.refetch();
    } catch {
      /* toasted */
    } finally {
      if (fileRef.current) fileRef.current.value = '';
    }
  };

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent title={`Calibration chart · ${tank.name}`} description="mm → liters rows; dips are converted by linear interpolation." size="lg">
        <div className="grid gap-4 md:grid-cols-[1fr_240px]">
          <div>
            <div className="mb-2 flex flex-wrap gap-2">
              <Button size="sm" variant="outline" onClick={() => setRows([...rows, { mm: '', liters: '' }])}>
                <Plus /> Add row
              </Button>
              <Button size="sm" variant="outline" onClick={() => fileRef.current?.click()}>
                <Upload /> Import CSV / XLSX
              </Button>
              <input ref={fileRef} type="file" accept=".csv,.xlsx,.xls" className="hidden" onChange={(e) => e.target.files?.[0] && importFile(e.target.files[0])} />
              <span className="self-center text-xs text-muted-foreground">File columns: mm, liters</span>
            </div>
            {q.isLoading ? (
              <TableSkeleton rows={5} cols={3} />
            ) : (
              <div className="max-h-[50vh] overflow-auto rounded-md border">
                <table className="w-full text-sm">
                  <thead className="sticky top-0 bg-muted text-xs text-muted-foreground">
                    <tr>
                      <th className="px-2 py-1.5 text-right">mm</th>
                      <th className="px-2 py-1.5 text-right">Liters</th>
                      <th className="w-10" />
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((r, i) => (
                      <tr key={i} className="border-t">
                        <td className="px-2 py-1">
                          <DecimalInput className="h-8" value={r.mm} onChange={(e) => setRows(rows.map((x, j) => (j === i ? { ...x, mm: e.target.value } : x)))} />
                        </td>
                        <td className="px-2 py-1">
                          <DecimalInput className="h-8" value={r.liters} onChange={(e) => setRows(rows.map((x, j) => (j === i ? { ...x, liters: e.target.value } : x)))} />
                        </td>
                        <td>
                          <Button variant="ghost" size="iconSm" onClick={() => setRows(rows.filter((_, j) => j !== i))} aria-label="Remove">
                            <Trash2 className="text-destructive" />
                          </Button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                {rows.length === 0 && <p className="p-4 text-center text-sm text-muted-foreground">No calibration rows. Add rows or import a file.</p>}
              </div>
            )}
          </div>
          <div className="space-y-2 rounded-md border p-3">
            <h4 className="flex items-center gap-2 text-sm font-semibold">
              <Ruler className="size-4" /> mm → liters
            </h4>
            <Field label="Dip (mm)">
              <DecimalInput value={mm} onChange={(e) => setMm(e.target.value)} />
            </Field>
            <div className="text-2xl font-semibold tabular-nums">{conv.data ? `${fmtQty(conv.data.liters)} L` : '—'}</div>
            {conv.isError && <p className="text-xs text-destructive">{(conv.error as any)?.message}</p>}
            <p className="text-xs text-muted-foreground">Uses the saved chart. Save changes first.</p>
            <p className="text-xs text-muted-foreground">Capacity: {fmtQty(tank.capacity, 0)} L</p>
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            Close
          </Button>
          <Button onClick={save} loading={busy}>
            Save chart (Ctrl+S)
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export default function TanksPage() {
  const fuels = useProducts('FUEL');
  const [cal, setCal] = React.useState<Tank | null>(null);
  const opts = (fuels.data ?? []).map((p) => ({ value: p.id, label: p.name }));
  return (
    <>
      <MasterPage<Tank>
        title="Tanks"
        description="Storage tanks, capacity, dead stock and dip calibration."
        entityName="Tank"
        endpoint="/tanks"
        columns={[
          { header: 'Name', accessorKey: 'name', cell: (c) => <span className="font-medium">{c.getValue()}</span> },
          { header: 'Product', id: 'p', accessorFn: (r) => pick(r, 'product.name') ?? fuels.data?.find((p) => p.id === r.productId)?.name ?? '' },
          { header: 'Capacity L', accessorKey: 'capacity', meta: { align: 'right' }, cell: (c) => fmtQty(c.getValue(), 0) },
          { header: 'Dead stock L', accessorKey: 'deadStock', meta: { align: 'right' }, cell: (c) => fmtQty(c.getValue(), 0) },
          { header: 'Book stock L', accessorKey: 'stockQty', meta: { align: 'right' }, cell: (c) => fmtQty(c.getValue()) },
          {
            header: 'Fill',
            id: 'fill',
            meta: { align: 'right' },
            accessorFn: (r) => String(r.pct ?? r.fillPct ?? (D(r.capacity).isZero() ? '0' : D(r.stockQty).div(r.capacity).times(100).toFixed(2))),
            cell: (c) => `${fmtQty(c.getValue(), 1)}%`,
          },
          { header: 'Status', accessorKey: 'active', cell: (c) => (c.getValue() ? <Badge variant="success">Active</Badge> : <Badge variant="secondary">Inactive</Badge>) },
        ]}
        rowActions={(r) => (
          <Button variant="ghost" size="sm" onClick={() => setCal(r)}>
            <Ruler /> Calibration
          </Button>
        )}
        fields={[
          { name: 'name', label: 'Name', required: true },
          { name: 'productId', label: 'Product', type: 'select', options: opts, required: true },
          { name: 'capacity', label: 'Capacity (L)', type: 'decimal', required: true },
          { name: 'deadStock', label: 'Dead stock (L)', type: 'decimal' },
          { name: 'active', label: 'Active', type: 'checkbox' },
        ]}
        toForm={(r) => ({ name: r?.name ?? '', productId: r?.productId ?? '', capacity: r?.capacity ?? '', deadStock: r?.deadStock ?? '0', active: r?.active ?? true })}
        toBody={(v) => dropEmpty(blanksToNull(v), ['deadStock'])}
      />
      {cal && <CalibrationDialog tank={cal} onClose={() => setCal(null)} />}
    </>
  );
}
