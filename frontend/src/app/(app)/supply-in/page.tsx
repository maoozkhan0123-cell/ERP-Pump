'use client';
import { DocPage, saveDoc, type DocFormProps } from '@/components/doc-page';
import { ConfigForm, blanksToNull } from '@/components/config-form';
import { LotProfit } from '@/components/lot-profit';
import { useAccountOpts, useDocDefaults, s } from '@/lib/doc-helpers';
import { useNameMaps, useProducts } from '@/lib/queries';
import { moneyCol, qtyCol, textCol } from '@/lib/cols';
import { D, fmtDate, fmtMoney, fmtQty } from '@/lib/format';
import { asArray, pick } from '@/lib/utils';
import { Badge } from '@/components/ui/card';

function LotDetail({ doc }: { doc: any }) {
  const names = useNameMaps();
  const dels = asArray(doc.deliveries);
  return (
    <div className="space-y-3 text-sm">
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        <div><span className="text-muted-foreground">Lot</span> <b>{doc.lotNo}</b></div>
        <div><span className="text-muted-foreground">Supplier</span> {pick(doc, 'supplier.name') ?? names.account.get(doc.supplierId)}</div>
        <div><span className="text-muted-foreground">Product</span> {pick(doc, 'product.name') ?? names.product.get(doc.productId)}</div>
        <div><span className="text-muted-foreground">Vehicle</span> {doc.vehicleNo}</div>
        <div><span className="text-muted-foreground">Qty</span> {fmtQty(doc.qty)} @ {fmtMoney(doc.rate)}</div>
        <div><span className="text-muted-foreground">Amount</span> {fmtMoney(doc.amount)}</div>
        <div>{doc.closed ? <Badge variant="secondary">Closed</Badge> : <Badge variant="success">Open</Badge>}</div>
      </div>
      <LotProfit lotId={doc.id} />
      {dels.length > 0 && (
        <table className="w-full text-sm">
          <thead className="text-xs text-muted-foreground">
            <tr><th className="text-left">Date</th><th className="text-left">Customer</th><th className="text-right">Qty</th><th className="text-right">Amount</th></tr>
          </thead>
          <tbody>
            {dels.map((x: any) => (
              <tr key={x.id} className="border-t">
                <td>{fmtDate(x.businessDate)}</td>
                <td>{pick(x, 'customer.name') ?? names.account.get(x.customerId)}</td>
                <td className="text-right tabular-nums">{fmtQty(x.qty)}</td>
                <td className="text-right tabular-nums">{fmtMoney(x.amount)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}

function LotForm({ doc, onDone, onCancel }: DocFormProps) {
  const suppliers = useAccountOpts('SUPPLIER');
  const products = useProducts();
  const d = useDocDefaults(doc);
  return (
    <ConfigForm
      columns={3}
      fields={[
        { name: 'lotNo', label: 'Lot / trip no', required: true },
        { name: 'businessDate', label: 'Date', type: 'date', required: true },
        { name: 'vehicleNo', label: 'Vehicle no' },
        { name: 'supplierId', label: 'Supplier', type: 'combobox', required: true, options: suppliers.options, span: 2 },
        { name: 'productId', label: 'Product', type: 'select', required: true, options: (products.data ?? []).map((p) => ({ value: p.id, label: p.name })) },
        { name: 'qty', label: 'Quantity', type: 'decimal', required: true },
        { name: 'rate', label: 'Rate', type: 'decimal', required: true },
        { name: 'freight', label: 'Freight', type: 'decimal' },
        { name: 'otherExpense', label: 'Other expense', type: 'decimal' },
        { name: 'remarks', label: 'Remarks', span: 2 },
      ]}
      defaultValues={{
        lotNo: s(doc?.lotNo),
        businessDate: d.date,
        vehicleNo: s(doc?.vehicleNo),
        supplierId: s(doc?.supplierId),
        productId: s(doc?.productId),
        qty: s(doc?.qty),
        rate: s(doc?.rate),
        freight: s(doc?.freight) || '0',
        otherExpense: s(doc?.otherExpense) || '0',
        remarks: s(doc?.remarks),
      }}
      onCancel={onCancel}
      onSubmit={async (v) => {
        await saveDoc('/supply/lots', doc, blanksToNull({ ...v, freight: v.freight || '0', otherExpense: v.otherExpense || '0' }));
        onDone();
      }}
    >
      {(form) => {
        const v = form.watch();
        return (
          <div className="mt-3 flex justify-end gap-4 text-sm">
            <span className="text-muted-foreground">Lot cost (incl. freight & expenses)</span>
            <b className="tabular-nums">{fmtMoney(D(v.qty || 0).times(D(v.rate || 0)).plus(D(v.freight || 0)).plus(D(v.otherExpense || 0)))}</b>
          </div>
        );
      }}
    </ConfigForm>
  );
}

export default function SupplyInPage() {
  const names = useNameMaps();
  return (
    <DocPage
      title="Supply In (lots)"
      description="Separate supply trading per lot / trip — not part of tank stock."
      endpoint="/supply/lots"
      module="supply"
      entityName="Supply lot"
      Form={LotForm}
      Detail={LotDetail}
      columns={[
        textCol('Lot', 'lot', (r) => r.lotNo),
        textCol('Supplier', 'sup', (r) => pick(r, 'supplier.name') ?? names.account.get(r.supplierId)),
        textCol('Product', 'prod', (r) => pick(r, 'product.name') ?? names.product.get(r.productId)),
        textCol('Vehicle', 'veh', (r) => r.vehicleNo),
        qtyCol('Qty', 'qty'),
        moneyCol('Amount', 'amount'),
        moneyCol('Freight', 'freight'),
        { header: 'State', accessorKey: 'closed', cell: (c) => (c.getValue() ? <Badge variant="secondary">Closed</Badge> : <Badge variant="success">Open</Badge>) },
      ]}
    />
  );
}
