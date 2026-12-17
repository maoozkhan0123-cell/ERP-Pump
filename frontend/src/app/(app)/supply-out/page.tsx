'use client';
import { useQuery } from '@tanstack/react-query';
import { DocPage, saveDoc, type DocFormProps } from '@/components/doc-page';
import { ConfigForm, blanksToNull } from '@/components/config-form';
import { api } from '@/lib/api';
import { useAccountOpts, useDocDefaults, s } from '@/lib/doc-helpers';
import { useNameMaps } from '@/lib/queries';
import { moneyCol, qtyCol, textCol } from '@/lib/cols';
import { D, addDays, fmtMoney, todayKhi } from '@/lib/format';
import { asArray, pick } from '@/lib/utils';
import { LotProfit } from '@/components/lot-profit';

function useLots() {
  return useQuery({ queryKey: ['supply/lots', 'all-open'], queryFn: () => api.get<any[]>('/supply/lots', { from: addDays(todayKhi(), -365), to: todayKhi() }), select: (r) => asArray(r) });
}

function DeliveryForm({ doc, onDone, onCancel }: DocFormProps) {
  const customers = useAccountOpts('CUSTOMER');
  const lots = useLots();
  const d = useDocDefaults(doc);
  return (
    <ConfigForm
      columns={3}
      fields={[
        { name: 'lotId', label: 'Lot', type: 'combobox', required: true, span: 2, options: (lots.data ?? []).filter((l: any) => !l.closed || l.id === doc?.lotId).map((l: any) => ({ value: l.id, label: `${l.lotNo} · ${pick(l, 'product.name') ?? ''}`, sub: l.vehicleNo ?? '' })) },
        { name: 'businessDate', label: 'Date', type: 'date', required: true },
        { name: 'customerId', label: 'Customer', type: 'combobox', required: true, options: customers.options, span: 2 },
        { name: 'vehicleNo', label: 'Vehicle no' },
        { name: 'qty', label: 'Quantity', type: 'decimal', required: true },
        { name: 'rate', label: 'Rate', type: 'decimal', required: true },
        { name: 'freight', label: 'Freight', type: 'decimal' },
        { name: 'remarks', label: 'Remarks', span: 3 },
      ]}
      defaultValues={{ lotId: s(doc?.lotId), businessDate: d.date, customerId: s(doc?.customerId), vehicleNo: s(doc?.vehicleNo), qty: s(doc?.qty), rate: s(doc?.rate), freight: s(doc?.freight) || '0', remarks: s(doc?.remarks) }}
      onCancel={onCancel}
      onSubmit={async (v) => {
        await saveDoc('/supply/deliveries', doc, blanksToNull({ ...v, freight: v.freight || '0' }));
        onDone();
      }}
    >
      {(form) => {
        const v = form.watch();
        return (
          <div className="mt-3 space-y-3">
            <div className="flex justify-end gap-4 text-sm">
              <span className="text-muted-foreground">Sale value</span>
              <b className="tabular-nums">{fmtMoney(D(v.qty || 0).times(D(v.rate || 0)))}</b>
            </div>
            {v.lotId && (
              <div>
                <h4 className="mb-1 text-xs font-semibold uppercase text-muted-foreground">Lot profit so far</h4>
                <LotProfit lotId={v.lotId} />
              </div>
            )}
          </div>
        );
      }}
    </ConfigForm>
  );
}

export default function SupplyOutPage() {
  const names = useNameMaps();
  const lots = useLots();
  const lotNo = (id: string) => lots.data?.find((l: any) => l.id === id)?.lotNo;
  return (
    <DocPage
      title="Supply Out (deliveries)"
      description="Deliveries from supply lots to customers, with lot profit."
      endpoint="/supply/deliveries"
      module="supply"
      entityName="Delivery"
      Form={DeliveryForm}
      columns={[
        textCol('Lot', 'lot', (r) => pick(r, 'lot.lotNo') ?? lotNo(r.lotId)),
        textCol('Customer', 'cus', (r) => pick(r, 'customer.name') ?? names.account.get(r.customerId)),
        textCol('Vehicle', 'veh', (r) => r.vehicleNo),
        qtyCol('Qty', 'qty'),
        { header: 'Rate', accessorKey: 'rate', meta: { align: 'right' }, cell: (c) => fmtMoney(c.getValue()) },
        moneyCol('Amount', 'amount'),
        moneyCol('Freight', 'freight'),
      ]}
    />
  );
}
