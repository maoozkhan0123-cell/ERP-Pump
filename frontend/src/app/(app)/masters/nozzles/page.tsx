'use client';
import * as React from 'react';
import { toast } from 'sonner';
import { Wrench } from 'lucide-react';
import { MasterPage } from '@/components/master-page';
import { blanksToNull, ConfigForm, dropEmpty } from '@/components/config-form';
import { Badge } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent } from '@/components/ui/dialog';
import { api } from '@/lib/api';
import { usePerms } from '@/lib/auth';
import { useInvalidateAll, useProducts, useTanks } from '@/lib/queries';
import { fmtQty } from '@/lib/format';
import { pick } from '@/lib/utils';
import type { Nozzle } from '@/lib/types';

export default function NozzlesPage() {
  const fuels = useProducts('FUEL');
  const tanks = useTanks();
  const invalidate = useInvalidateAll();
  const { canEdit } = usePerms('masters');
  const [mu, setMu] = React.useState<Nozzle | null>(null);
  const productOpts = (fuels.data ?? []).map((p) => ({ value: p.id, label: p.name }));
  const tankOpts = (v: Record<string, any>) => (tanks.data ?? []).filter((t) => !v.productId || t.productId === v.productId).map((t) => ({ value: t.id, label: t.name }));

  return (
    <>
      <MasterPage<Nozzle>
        title="Nozzles / Units"
        description="Each unit is one nozzle linked to a product and the tank it draws from."
        entityName="Nozzle"
        endpoint="/nozzles"
        columns={[
          { header: 'Unit', accessorKey: 'unitNo', cell: (c) => <span className="font-semibold">{c.getValue()}</span> },
          { header: 'Name', accessorKey: 'name' },
          { header: 'Product', id: 'p', accessorFn: (r) => pick(r, 'product.name') ?? '' },
          { header: 'Tank', id: 't', accessorFn: (r) => pick(r, 'tank.name') ?? '' },
          { header: 'Current meter', accessorKey: 'currentMeter', meta: { align: 'right' }, cell: (c) => fmtQty(c.getValue(), 3) },
          { header: 'Status', accessorKey: 'active', cell: (c) => (c.getValue() ? <Badge variant="success">Active</Badge> : <Badge variant="secondary">Inactive</Badge>) },
        ]}
        rowActions={(r) =>
          canEdit ? (
            <Button variant="ghost" size="sm" onClick={() => setMu(r)}>
              <Wrench /> Meter update
            </Button>
          ) : null
        }
        fields={(row) => [
          { name: 'unitNo', label: 'Unit no', type: 'int', required: true },
          { name: 'name', label: 'Name / label' },
          { name: 'productId', label: 'Product', type: 'select', options: productOpts, required: true, onChangeSet: () => ({ tankId: '' }) },
          { name: 'tankId', label: 'Tank', type: 'select', options: tankOpts, required: true },
          ...(row ? [] : [{ name: 'currentMeter', label: 'Current meter', type: 'decimal' as const, hint: 'Starting meter reading.' }]),
          { name: 'active', label: 'Active', type: 'checkbox' },
        ]}
        toForm={(r) => ({ unitNo: r ? String(r.unitNo) : '', name: r?.name ?? '', productId: r?.productId ?? '', tankId: r?.tankId ?? '', currentMeter: '0', active: r?.active ?? true })}
        toBody={(v, r) => {
          const b: any = dropEmpty(blanksToNull({ ...v, unitNo: Number(v.unitNo) }), ['currentMeter']);
          if (r) delete b.currentMeter;
          return b;
        }}
      />
      <Dialog open={!!mu} onOpenChange={(o) => !o && setMu(null)}>
        {mu && (
          <DialogContent title={`Meter update · Unit ${mu.unitNo}`} description={`Current meter ${fmtQty(mu.currentMeter, 3)}. For reset, rollover or repair. Audited.`} size="sm">
            <ConfigForm
              columns={1}
              fields={[
                { name: 'newMeter', label: 'New meter', type: 'decimal', required: true },
                { name: 'reason', label: 'Reason', type: 'textarea', required: true },
              ]}
              defaultValues={{ newMeter: '', reason: '' }}
              onCancel={() => setMu(null)}
              submitLabel="Update meter"
              onSubmit={async (v) => {
                if (String(v.reason).trim().length < 3) {
                  toast.error('Reason is required');
                  throw new Error('reason');
                }
                await api.post(`/nozzles/${mu.id}/meter-update`, { newMeter: v.newMeter, reason: v.reason.trim() });
                toast.success('Meter updated');
                invalidate();
                setMu(null);
              }}
            />
          </DialogContent>
        )}
      </Dialog>
    </>
  );
}
