'use client';
import * as React from 'react';
import { DocPage, saveDoc, type DocFormProps } from '@/components/doc-page';
import { AddLineButton, LineFormFooter, RemoveLineButton, invalid, useLines } from '@/components/line-form';
import { Combobox } from '@/components/ui/combobox';
import { DecimalInput, Field, Input, Select } from '@/components/ui/input';
import { useAccountOpts, useDocDefaults, s } from '@/lib/doc-helpers';
import { useNameMaps, useProducts } from '@/lib/queries';
import { moneyCol, textCol } from '@/lib/cols';
import { D, fmtDate, fmtMoney, fmtQty, isDecimalString, sum } from '@/lib/format';
import { navKeyDown } from '@/lib/hooks';
import { asArray, cn, pick } from '@/lib/utils';

interface Line {
  productId: string;
  qty: string;
  rate: string;
}

function LubeForm({ doc, onDone, onCancel }: DocFormProps) {
  const lubes = useProducts('LUBRICANT');
  const customers = useAccountOpts('CUSTOMER');
  const banks = useAccountOpts('BANK');
  const d = useDocDefaults(doc);
  const [h, setH] = React.useState({
    paymentMode: s(doc?.paymentMode) || 'CASH',
    customerId: s(doc?.customerId),
    bankAccountId: s(doc?.bankAccountId),
    businessDate: d.date,
    shiftId: d.shiftId,
    discount: s(doc?.discount) || '0',
    remarks: s(doc?.remarks),
  });
  React.useEffect(() => {
    if (!doc && d.ready) setH((x) => (x.shiftId ? x : { ...x, shiftId: d.shiftId, businessDate: d.date }));
  }, [d.ready, d.shiftId, d.date, doc]);
  const L = useLines<Line>(asArray(doc?.lines).map((l: any) => ({ productId: l.productId, qty: s(l.qty), rate: s(l.rate) })), () => ({ productId: '', qty: '', rate: '' }));
  const prod = (id: string) => lubes.data?.find((p) => p.id === id);
  // stock available = current stock (+ this document's own qty when editing)
  const own = (id: string) => sum(asArray(doc?.lines).filter((l: any) => l.productId === id), (l: any) => l.qty);
  const sub = sum(L.lines, (l) => D(l.qty || 0).times(D(l.rate || 0)).toDecimalPlaces(2));
  const total = sub.minus(D(h.discount || 0));

  const save = async () => {
    const lines = L.lines.filter((l) => l.productId);
    if (!lines.length) invalid('Add at least one item');
    for (const l of lines) {
      if (!isDecimalString(l.qty) || D(l.qty).lte(0)) invalid('Each item needs a quantity');
      if (!isDecimalString(l.rate)) invalid('Each item needs a rate');
      const avail = D(prod(l.productId)?.stockQty).plus(own(l.productId));
      if (D(l.qty).gt(avail)) invalid(`${prod(l.productId)?.name}: only ${fmtQty(avail)} in stock`);
    }
    if (h.paymentMode === 'CREDIT' && !h.customerId) invalid('Select the customer');
    if (h.paymentMode === 'BANK' && !h.bankAccountId) invalid('Select the bank account');
    if (total.isNegative()) invalid('Discount exceeds the total');
    await saveDoc('/lube-sales', doc, {
      paymentMode: h.paymentMode,
      customerId: h.paymentMode === 'CREDIT' ? h.customerId : null,
      bankAccountId: h.paymentMode === 'BANK' ? h.bankAccountId : null,
      businessDate: h.businessDate,
      shiftId: h.shiftId || null,
      discount: h.discount || '0',
      remarks: h.remarks || null,
      lines: lines.map((l) => ({ productId: l.productId, qty: l.qty, rate: l.rate })),
    });
    onDone();
  };

  return (
    <div data-nav-root>
      <div className="grid gap-3 sm:grid-cols-4">
        <Field label="Date" required>
          <Input data-nav onKeyDown={navKeyDown} type="date" value={h.businessDate} onChange={(e) => setH({ ...h, businessDate: e.target.value })} />
        </Field>
        <Field label="Shift">
          <Select data-nav onKeyDown={navKeyDown} value={h.shiftId} onChange={(e) => setH({ ...h, shiftId: e.target.value })}>
            <option value="">— none —</option>
            {d.shiftOpts.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Payment" required>
          <Select data-nav onKeyDown={navKeyDown} value={h.paymentMode} onChange={(e) => setH({ ...h, paymentMode: e.target.value })}>
            <option value="CASH">Cash</option>
            <option value="CREDIT">Credit</option>
            <option value="BANK">Bank</option>
          </Select>
        </Field>
        {h.paymentMode === 'CREDIT' && (
          <Field label="Customer" required>
            <Combobox options={customers.options} value={h.customerId} onChange={(v) => setH({ ...h, customerId: v })} />
          </Field>
        )}
        {h.paymentMode === 'BANK' && (
          <Field label="Bank account" required>
            <Combobox options={banks.options} value={h.bankAccountId} onChange={(v) => setH({ ...h, bankAccountId: v })} />
          </Field>
        )}
      </div>
      <div className="mt-4 overflow-auto rounded-md border">
        <table className="w-full min-w-[640px] text-sm">
          <thead className="bg-muted/60 text-xs text-muted-foreground">
            <tr>
              <th className="px-2 py-1.5 text-left">Item</th>
              <th className="px-2 py-1.5 text-right">In stock</th>
              <th className="w-28 px-2 py-1.5 text-right">Qty</th>
              <th className="w-28 px-2 py-1.5 text-right">Rate</th>
              <th className="px-2 py-1.5 text-right">Amount</th>
              <th className="w-8" />
            </tr>
          </thead>
          <tbody>
            {L.lines.map((l, i) => {
              const p = prod(l.productId);
              const avail = p ? D(p.stockQty).plus(own(l.productId)) : null;
              const over = avail && l.qty && D(l.qty).gt(avail);
              return (
                <tr key={i} className="border-t">
                  <td className="px-2 py-1">
                    <Combobox
                      options={(lubes.data ?? []).filter((x) => x.active !== false).map((x) => ({ value: x.id, label: x.name, sub: [x.brand, x.packSize, x.barcode].filter(Boolean).join(' · '), right: fmtQty(x.stockQty, 0), keywords: x.barcode ?? '' }))}
                      value={l.productId}
                      onChange={(v) => L.update(i, { productId: v, rate: prod(v)?.sellingRate ?? '' })}
                    />
                  </td>
                  <td className={cn('px-2 py-1 text-right tabular-nums', over && 'font-semibold text-destructive')}>{avail ? fmtQty(avail) : ''}</td>
                  <td className="px-2 py-1">
                    <DecimalInput data-nav onKeyDown={navKeyDown} className={cn('h-8', over && 'border-destructive')} value={l.qty} onChange={(e) => L.update(i, { qty: e.target.value })} />
                  </td>
                  <td className="px-2 py-1">
                    <DecimalInput data-nav onKeyDown={navKeyDown} className="h-8" value={l.rate} onChange={(e) => L.update(i, { rate: e.target.value })} />
                  </td>
                  <td className="px-2 py-1 text-right tabular-nums">{fmtMoney(D(l.qty || 0).times(D(l.rate || 0)))}</td>
                  <td>
                    <RemoveLineButton onClick={() => L.remove(i)} />
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <div className="mt-2 flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-end gap-3">
          <AddLineButton onClick={L.add} />
          <Field label="Remarks">
            <Input value={h.remarks} onChange={(e) => setH({ ...h, remarks: e.target.value })} />
          </Field>
        </div>
        <div className="w-64 space-y-1 text-sm">
          <div className="flex justify-between">
            <span className="text-muted-foreground">Sub total</span>
            <span className="tabular-nums">{fmtMoney(sub)}</span>
          </div>
          <div className="flex items-center justify-between gap-2">
            <span className="text-muted-foreground">Discount</span>
            <DecimalInput className="h-8 w-28" value={h.discount} onChange={(e) => setH({ ...h, discount: e.target.value })} />
          </div>
          <div className="flex justify-between text-base font-semibold">
            <span>Total</span>
            <span className="tabular-nums">{fmtMoney(total)}</span>
          </div>
        </div>
      </div>
      <LineFormFooter onCancel={onCancel} onSave={save} />
    </div>
  );
}

function LubeDetail({ doc }: { doc: any }) {
  const names = useNameMaps();
  return (
    <div className="space-y-2 text-sm">
      <div className="flex flex-wrap gap-4">
        <span>{fmtDate(doc.businessDate)}</span>
        <span>Payment: <b>{doc.paymentMode}</b></span>
        {doc.customerId && <span>Customer: <b>{pick(doc, 'customer.name') ?? names.account.get(doc.customerId)}</b></span>}
        {doc.bankAccountId && <span>Bank: <b>{names.account.get(doc.bankAccountId)}</b></span>}
      </div>
      <table className="w-full">
        <thead className="text-xs text-muted-foreground">
          <tr><th className="text-left">Item</th><th className="text-right">Qty</th><th className="text-right">Rate</th><th className="text-right">Amount</th></tr>
        </thead>
        <tbody>
          {asArray(doc.lines).map((l: any) => (
            <tr key={l.id} className="border-t">
              <td>{pick(l, 'product.name') ?? names.product.get(l.productId)}</td>
              <td className="text-right tabular-nums">{fmtQty(l.qty)}</td>
              <td className="text-right tabular-nums">{fmtMoney(l.rate)}</td>
              <td className="text-right tabular-nums">{fmtMoney(l.amount)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <div className="text-right">Sub total {fmtMoney(doc.subTotal)} · Discount {fmtMoney(doc.discount)} · <b>Total {fmtMoney(doc.total)}</b></div>
    </div>
  );
}

export default function LubeSalesPage() {
  const names = useNameMaps();
  return (
    <DocPage
      title="Lubricant Sale"
      description="Item-wise lubricant sales — cash, credit or bank — with stock check and discount."
      endpoint="/lube-sales"
      module="lubeSales"
      entityName="Lubricant sale"
      formSize="lg"
      Form={LubeForm}
      Detail={LubeDetail}
      columns={[
        textCol('Payment', 'pm', (r) => r.paymentMode),
        textCol('Customer', 'c', (r) => pick(r, 'customer.name') ?? names.account.get(r.customerId)),
        moneyCol('Sub total', 'subTotal'),
        moneyCol('Discount', 'discount'),
        moneyCol('Total', 'total'),
      ]}
    />
  );
}
