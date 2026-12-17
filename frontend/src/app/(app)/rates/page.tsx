'use client';
import * as React from 'react';
import { useQuery } from '@tanstack/react-query';
import type { ColumnDef } from '@tanstack/react-table';
import { toast } from 'sonner';
import { Tag } from 'lucide-react';
import { api } from '@/lib/api';
import { usePerms } from '@/lib/auth';
import { useCurrentRates, useInvalidateAll, useNozzles, useOpenShifts, useProducts, type CurrentRate } from '@/lib/queries';
import { fmtDateTime, fmtMoney, fmtQty, localInputToIso, nowLocalInput } from '@/lib/format';
import { asArray, pick } from '@/lib/utils';
import { PageHeader } from '@/components/common';
import { DataTable } from '@/components/data-table';
import { ConfigForm } from '@/components/config-form';
import { Button } from '@/components/ui/button';
import { Card, CardHeader, CardTitle } from '@/components/ui/card';
import { Dialog, DialogContent } from '@/components/ui/dialog';
import { DecimalInput, Select } from '@/components/ui/input';
import { Badge } from '@/components/ui/card';

function RateDialog({ productId, onClose }: { productId: string; onClose: () => void }) {
  const products = useProducts();
  const rates = useCurrentRates();
  const open = useOpenShifts();
  const nozzles = useNozzles();
  const invalidate = useInvalidateAll();
  const [pid, setPid] = React.useState(productId);
  const [snap, setSnap] = React.useState<Record<string, string>>({});
  const cur = rates.data?.find((r) => r.productId === pid);
  const product = products.data?.find((p) => p.id === pid);
  const needSnap = (open.data?.length ?? 0) > 0 && product?.category === 'FUEL';
  const affected = needSnap ? (nozzles.data ?? []).filter((n) => n.productId === pid && n.active !== false) : [];

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent title="Rate update" description="Sets the selling and purchase rate from the effective date-time." size="md">
        <ConfigForm
          key={pid}
          fields={[
            {
              name: 'productId',
              label: 'Product',
              type: 'select',
              required: true,
              options: (products.data ?? []).map((p) => ({ value: p.id, label: `${p.name} (${p.category === 'FUEL' ? 'Fuel' : 'Lube'})` })),
              onChangeSet: (v) => setPid(v),
            },
            { name: 'effectiveAt', label: 'Effective at', type: 'datetime', required: true },
            { name: 'sellingRate', label: 'Selling rate', type: 'decimal', required: true, hint: cur ? `Current ${fmtMoney(cur.sellingRate)}` : undefined },
            { name: 'purchaseRate', label: 'Purchase rate', type: 'decimal', required: true, hint: cur ? `Current ${fmtMoney(cur.purchaseRate)}` : undefined },
            { name: 'remarks', label: 'Remarks', type: 'textarea', span: 2 },
          ]}
          defaultValues={{ productId: pid, effectiveAt: nowLocalInput(), sellingRate: cur?.sellingRate ?? '', purchaseRate: cur?.purchaseRate ?? '', remarks: '' }}
          onCancel={onClose}
          submitLabel="Update rate"
          onSubmit={async (v) => {
            const missing = affected.filter((n) => !snap[n.id]);
            if (missing.length) {
              toast.error(`Enter the meter snapshot for unit ${missing.map((n) => n.unitNo).join(', ')}`);
              throw new Error('snapshots');
            }
            await api.post('/rates', {
              productId: v.productId,
              sellingRate: v.sellingRate,
              purchaseRate: v.purchaseRate,
              effectiveAt: localInputToIso(v.effectiveAt),
              remarks: v.remarks || undefined,
              snapshots: affected.length ? affected.map((n) => ({ nozzleId: n.id, meter: snap[n.id] })) : undefined,
            });
            toast.success('Rate updated');
            invalidate();
            onClose();
          }}
        >
          {() =>
            affected.length > 0 && (
              <div className="mt-4 rounded-md border border-amber-300 bg-amber-50/60 p-3 dark:border-amber-700 dark:bg-amber-950/30">
                <p className="mb-2 text-sm font-medium">A shift is open — enter the meter reading of each {product?.name} nozzle at the rate change.</p>
                <table className="w-full text-sm">
                  <thead className="text-xs text-muted-foreground">
                    <tr>
                      <th className="text-left">Unit</th>
                      <th className="text-left">Tank</th>
                      <th className="text-right">Last meter</th>
                      <th className="w-40 text-right">Meter now</th>
                    </tr>
                  </thead>
                  <tbody>
                    {affected.map((n) => (
                      <tr key={n.id} className="border-t">
                        <td className="py-1 font-semibold">{n.unitNo}</td>
                        <td>{pick(n, 'tank.name')}</td>
                        <td className="text-right tabular-nums">{fmtQty(n.currentMeter, 3)}</td>
                        <td className="py-1 pl-2">
                          <DecimalInput data-nav className="h-8" value={snap[n.id] ?? ''} onChange={(e) => setSnap({ ...snap, [n.id]: e.target.value })} />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )
          }
        </ConfigForm>
      </DialogContent>
    </Dialog>
  );
}

export default function RatesPage() {
  const { canAdd } = usePerms('masters');
  const current = useCurrentRates();
  const products = useProducts();
  const [pid, setPid] = React.useState('');
  const [dlg, setDlg] = React.useState<string | null>(null);
  const history = useQuery({ queryKey: ['rates', 'history', pid], queryFn: () => api.get<any[]>('/rates', { productId: pid || undefined }), select: (r) => asArray(r) });

  const curCols: ColumnDef<CurrentRate, any>[] = [
    { header: 'Product', accessorKey: 'name', cell: (c) => <span className="font-medium">{c.getValue()}</span> },
    { header: 'Category', accessorKey: 'category', cell: (c) => <Badge variant={c.getValue() === 'FUEL' ? 'default' : 'secondary'}>{c.getValue()}</Badge> },
    { header: 'Selling rate', accessorKey: 'sellingRate', meta: { align: 'right' }, cell: (c) => fmtMoney(c.getValue()) },
    { header: 'Purchase rate', accessorKey: 'purchaseRate', meta: { align: 'right' }, cell: (c) => fmtMoney(c.getValue()) },
    { header: 'Effective', accessorKey: 'effectiveAt', cell: (c) => fmtDateTime(c.getValue()) },
    {
      id: 'a',
      header: '',
      cell: (c) =>
        canAdd && (
          <Button size="sm" variant="outline" onClick={() => setDlg(c.row.original.productId)}>
            <Tag /> Update
          </Button>
        ),
    },
  ];
  const histCols: ColumnDef<any, any>[] = [
    { header: 'Effective', accessorKey: 'effectiveAt', cell: (c) => fmtDateTime(c.getValue()) },
    { header: 'Product', id: 'p', accessorFn: (r) => pick(r, 'product.name') ?? products.data?.find((p) => p.id === r.productId)?.name ?? '' },
    { header: 'Selling rate', accessorKey: 'sellingRate', meta: { align: 'right' }, cell: (c) => fmtMoney(c.getValue()) },
    { header: 'Purchase rate', accessorKey: 'purchaseRate', meta: { align: 'right' }, cell: (c) => fmtMoney(c.getValue()) },
    { header: 'Remarks', accessorKey: 'remarks' },
    { header: 'Entered', accessorKey: 'createdAt', cell: (c) => fmtDateTime(c.getValue()) },
  ];

  return (
    <div className="space-y-4">
      <PageHeader
        title="Rate Update"
        description="Current selling and purchase rates with full history."
        actions={
          canAdd && (
            <Button onClick={() => setDlg(current.data?.[0]?.productId ?? products.data?.[0]?.id ?? '')}>
              <Tag /> New rate
            </Button>
          )
        }
      />
      <Card>
        <CardHeader>
          <CardTitle>Current rates</CardTitle>
        </CardHeader>
        <DataTable columns={curCols} data={current.data} loading={current.isLoading} emptyTitle="No products / rates yet" />
      </Card>
      <Card>
        <div className="flex items-center justify-between gap-2 border-b p-3">
          <h3 className="text-sm font-semibold">Rate history</h3>
          <Select className="w-56" value={pid} onChange={(e) => setPid(e.target.value)}>
            <option value="">All products</option>
            {products.data?.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </Select>
        </div>
        <DataTable columns={histCols} data={history.data} loading={history.isLoading} emptyTitle="No rate changes" />
      </Card>
      {dlg !== null && <RateDialog productId={dlg} onClose={() => setDlg(null)} />}
    </div>
  );
}
