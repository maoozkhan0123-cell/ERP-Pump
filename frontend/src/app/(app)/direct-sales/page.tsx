'use client';
import { DocPage, saveDoc, type DocFormProps } from '@/components/doc-page';
import { ConfigForm, blanksToNull } from '@/components/config-form';
import { Money } from '@/components/common';
import { useAccountOpts, useDocDefaults, s } from '@/lib/doc-helpers';
import { useCurrentRates, useNameMaps, useTanks } from '@/lib/queries';
import { moneyCol, qtyCol, textCol } from '@/lib/cols';
import { D, fmtMoney, fmtQty } from '@/lib/format';
import { pick } from '@/lib/utils';

const MODES = [
  { value: 'CASH', label: 'Cash' },
  { value: 'CREDIT', label: 'Credit (customer)' },
  { value: 'BANK', label: 'Bank' },
];

function DirectSaleForm({ doc, onDone, onCancel }: DocFormProps) {
  const customers = useAccountOpts('CUSTOMER');
  const banks = useAccountOpts('BANK');
  const tanks = useTanks();
  const rates = useCurrentRates();
  const d = useDocDefaults(doc);
  const rateFor = (tankId: string) => {
    const t = tanks.data?.find((x) => x.id === tankId);
    return rates.data?.find((r) => r.productId === t?.productId)?.sellingRate ?? '';
  };
  return (
    <ConfigForm
      columns={3}
      fields={[
        { name: 'businessDate', label: 'Date', type: 'date', required: true },
        { name: 'shiftId', label: 'Shift', type: 'select', options: d.shiftOpts, placeholder: '— none —' },
        { name: 'paymentMode', label: 'Payment', type: 'select', required: true, options: MODES },
        { name: 'customerId', label: 'Customer', type: 'combobox', options: customers.options, required: true, hidden: (v) => v.paymentMode !== 'CREDIT', span: 2 },
        { name: 'bankAccountId', label: 'Bank account', type: 'combobox', options: banks.options, required: true, hidden: (v) => v.paymentMode !== 'BANK', span: 2 },
        { name: 'partyName', label: 'Party name' },
        { name: 'vehicleNo', label: 'Vehicle no' },
        {
          name: 'tankId',
          label: 'From tank',
          type: 'select',
          required: true,
          options: (tanks.data ?? []).filter((t) => t.active !== false).map((t) => ({ value: t.id, label: `${t.name} — ${pick(t, 'product.name') ?? ''} (${fmtQty(t.stockQty, 0)} L)` })),
          onChangeSet: (tid) => ({ rate: rateFor(tid) }),
        },
        { name: 'liters', label: 'Liters', type: 'decimal', required: true },
        { name: 'rate', label: 'Rate', type: 'decimal', required: true },
        { name: 'remarks', label: 'Remarks', span: 3 },
      ]}
      defaultValues={{
        businessDate: d.date,
        shiftId: d.shiftId,
        paymentMode: s(doc?.paymentMode) || 'CASH',
        customerId: s(doc?.customerId),
        bankAccountId: s(doc?.bankAccountId),
        partyName: s(doc?.partyName),
        vehicleNo: s(doc?.vehicleNo),
        tankId: s(doc?.tankId),
        liters: s(doc?.liters),
        rate: s(doc?.rate),
        remarks: s(doc?.remarks),
      }}
      onCancel={onCancel}
      onSubmit={async (v) => {
        const b: any = blanksToNull(v);
        if (v.paymentMode !== 'CREDIT') b.customerId = null;
        if (v.paymentMode !== 'BANK') delete b.bankAccountId;
        await saveDoc('/direct-sales', doc, b);
        onDone();
      }}
    >
      {(form) => {
        const v = form.watch();
        return (
          <div className="mt-3 flex justify-end gap-4 text-sm">
            <span className="text-muted-foreground">Amount</span>
            <span className="text-lg font-semibold">
              <Money v={D(v.liters || 0).times(D(v.rate || 0)).toDecimalPlaces(2)} />
            </span>
          </div>
        );
      }}
    </ConfigForm>
  );
}

export default function DirectSalesPage() {
  const names = useNameMaps();
  return (
    <DocPage
      title="D Sales (Direct Sale)"
      description="Bulk fuel sold directly from a tank, not through the meters."
      endpoint="/direct-sales"
      module="directSales"
      entityName="Direct sale"
      Form={DirectSaleForm}
      columns={[
        textCol('Mode', 'mode', (r) => r.paymentMode),
        textCol('Party', 'party', (r) => pick(r, 'customer.name') ?? names.account.get(r.customerId) ?? r.partyName),
        textCol('Vehicle', 'veh', (r) => r.vehicleNo),
        textCol('Tank', 'tank', (r) => pick(r, 'tank.name') ?? names.tank.get(r.tankId)),
        qtyCol('Liters', 'liters'),
        { header: 'Rate', accessorKey: 'rate', meta: { align: 'right' }, cell: (c) => fmtMoney(c.getValue()) },
        moneyCol('Amount', 'amount'),
      ]}
    />
  );
}
