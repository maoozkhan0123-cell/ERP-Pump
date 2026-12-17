'use client';
import * as React from 'react';
import { DocPage, saveDoc, type DocFormProps } from '@/components/doc-page';
import { AddLineButton, LineFormFooter, RemoveLineButton, invalid, useLines } from '@/components/line-form';
import { useMmToLiters } from '@/components/mm-converter';
import { Combobox } from '@/components/ui/combobox';
import { DecimalInput, Field, Input, Select } from '@/components/ui/input';
import { useAccountOpts, s } from '@/lib/doc-helpers';
import { useNameMaps, useProducts, useTanks } from '@/lib/queries';
import { moneyCol, textCol } from '@/lib/cols';
import { D, fmtDate, fmtMoney, fmtQty, isDecimalString, sum, todayKhi, ymd } from '@/lib/format';
import { navKeyDown } from '@/lib/hooks';
import { asArray, pick } from '@/lib/utils';

interface Line {
  productId: string;
  tankId: string;
  qty: string;
  rate: string;
  dipBeforeMm: string;
  dipAfterMm: string;
}
const blank = (): Line => ({ productId: '', tankId: '', qty: '', rate: '', dipBeforeMm: '', dipAfterMm: '' });

function Decant({ line }: { line: Line }) {
  const b = useMmToLiters(line.tankId, line.dipBeforeMm);
  const a = useMmToLiters(line.tankId, line.dipAfterMm);
  if (!line.tankId || !b.data || !a.data) return null;
  const received = D(a.data.liters).minus(D(b.data.liters));
  const diff = received.minus(D(line.qty || 0));
  return (
    <div className="text-xs text-muted-foreground">
      {fmtQty(b.data.liters)} → {fmtQty(a.data.liters)} L · received {fmtQty(received)} L ·{' '}
      <span className={diff.isNegative() ? 'text-destructive' : 'text-success'}>
        {diff.isNegative() ? 'short' : 'excess'} {fmtQty(diff.abs())} L
      </span>
    </div>
  );
}

function PurchaseForm({ doc, onDone, onCancel }: DocFormProps) {
  const suppliers = useAccountOpts('SUPPLIER');
  const products = useProducts();
  const tanks = useTanks();
  const [h, setH] = React.useState({
    supplierId: s(doc?.supplierId),
    invoiceNo: s(doc?.invoiceNo),
    businessDate: doc ? ymd(doc.businessDate) : todayKhi(),
    tankerNo: s(doc?.tankerNo),
    freight: s(doc?.freight) || '0',
    tax: s(doc?.tax) || '0',
    remarks: s(doc?.remarks),
  });
  const L = useLines<Line>(
    asArray(doc?.lines).map((l: any) => ({ productId: l.productId, tankId: s(l.tankId), qty: s(l.qty), rate: s(l.rate), dipBeforeMm: s(l.dipBeforeMm), dipAfterMm: s(l.dipAfterMm) })),
    blank,
  );
  const prod = (id: string) => products.data?.find((p) => p.id === id);
  const sub = sum(L.lines, (l) => D(l.qty || 0).times(D(l.rate || 0)).toDecimalPlaces(2));
  const total = sub.plus(D(h.freight || 0)).plus(D(h.tax || 0));

  const save = async () => {
    if (!h.supplierId) invalid('Select a supplier');
    const lines = L.lines.filter((l) => l.productId);
    if (!lines.length) invalid('Add at least one line');
    for (const l of lines) {
      if (!isDecimalString(l.qty) || D(l.qty).lte(0)) invalid('Each line needs a quantity');
      if (!isDecimalString(l.rate)) invalid('Each line needs a rate');
      if (prod(l.productId)?.category === 'FUEL' && !l.tankId) invalid(`Select the receiving tank for ${prod(l.productId)?.name}`);
    }
    await saveDoc('/purchases', doc, {
      ...h,
      invoiceNo: h.invoiceNo || null,
      tankerNo: h.tankerNo || null,
      remarks: h.remarks || null,
      freight: h.freight || '0',
      tax: h.tax || '0',
      lines: lines.map((l) => ({
        productId: l.productId,
        tankId: l.tankId || undefined,
        qty: l.qty,
        rate: l.rate,
        dipBeforeMm: l.dipBeforeMm || undefined,
        dipAfterMm: l.dipAfterMm || undefined,
      })),
    });
    onDone();
  };

  return (
    <div data-nav-root>
      <div className="grid gap-3 sm:grid-cols-4">
        <Field label="Supplier / OMC" required className="sm:col-span-2">
          <Combobox options={suppliers.options} value={h.supplierId} onChange={(v) => setH({ ...h, supplierId: v })} />
        </Field>
        <Field label="Invoice no">
          <Input data-nav onKeyDown={navKeyDown} value={h.invoiceNo} onChange={(e) => setH({ ...h, invoiceNo: e.target.value })} />
        </Field>
        <Field label="Date" required>
          <Input data-nav onKeyDown={navKeyDown} type="date" value={h.businessDate} onChange={(e) => setH({ ...h, businessDate: e.target.value })} />
        </Field>
        <Field label="Tanker no">
          <Input data-nav onKeyDown={navKeyDown} value={h.tankerNo} onChange={(e) => setH({ ...h, tankerNo: e.target.value.toUpperCase() })} />
        </Field>
        <Field label="Freight" hint="Capitalised into inventory cost">
          <DecimalInput data-nav onKeyDown={navKeyDown} value={h.freight} onChange={(e) => setH({ ...h, freight: e.target.value })} />
        </Field>
        <Field label="Tax">
          <DecimalInput data-nav onKeyDown={navKeyDown} value={h.tax} onChange={(e) => setH({ ...h, tax: e.target.value })} />
        </Field>
        <Field label="Remarks">
          <Input data-nav onKeyDown={navKeyDown} value={h.remarks} onChange={(e) => setH({ ...h, remarks: e.target.value })} />
        </Field>
      </div>
      <div className="mt-4 overflow-auto rounded-md border">
        <table className="w-full min-w-[900px] text-sm">
          <thead className="bg-muted/60 text-xs text-muted-foreground">
            <tr>
              <th className="px-2 py-1.5 text-left">Product</th>
              <th className="px-2 py-1.5 text-left">Tank</th>
              <th className="w-28 px-2 py-1.5 text-right">Qty</th>
              <th className="w-28 px-2 py-1.5 text-right">Rate</th>
              <th className="w-24 px-2 py-1.5 text-right">Dip before mm</th>
              <th className="w-24 px-2 py-1.5 text-right">Dip after mm</th>
              <th className="px-2 py-1.5 text-right">Amount</th>
              <th className="w-8" />
            </tr>
          </thead>
          <tbody>
            {L.lines.map((l, i) => {
              const p = prod(l.productId);
              const fuel = p?.category === 'FUEL';
              return (
                <tr key={i} className="border-t align-top">
                  <td className="px-2 py-1">
                    <Select data-nav onKeyDown={navKeyDown} className="h-8" value={l.productId} onChange={(e) => L.update(i, { productId: e.target.value, tankId: '', rate: l.rate || (prod(e.target.value)?.purchaseRate ?? '') })}>
                      <option value="">Select…</option>
                      {products.data?.filter((x) => x.active !== false).map((x) => (
                        <option key={x.id} value={x.id}>
                          {x.name}
                        </option>
                      ))}
                    </Select>
                  </td>
                  <td className="px-2 py-1">
                    {fuel ? (
                      <>
                        <Select data-nav onKeyDown={navKeyDown} className="h-8" value={l.tankId} onChange={(e) => L.update(i, { tankId: e.target.value })}>
                          <option value="">Select…</option>
                          {tanks.data?.filter((t) => t.productId === l.productId).map((t) => (
                            <option key={t.id} value={t.id}>
                              {t.name}
                            </option>
                          ))}
                        </Select>
                        <Decant line={l} />
                      </>
                    ) : (
                      <span className="text-xs text-muted-foreground">—</span>
                    )}
                  </td>
                  <td className="px-2 py-1">
                    <DecimalInput data-nav onKeyDown={navKeyDown} className="h-8" value={l.qty} onChange={(e) => L.update(i, { qty: e.target.value })} />
                  </td>
                  <td className="px-2 py-1">
                    <DecimalInput data-nav onKeyDown={navKeyDown} className="h-8" value={l.rate} onChange={(e) => L.update(i, { rate: e.target.value })} />
                  </td>
                  <td className="px-2 py-1">{fuel && <DecimalInput data-nav onKeyDown={navKeyDown} className="h-8" value={l.dipBeforeMm} onChange={(e) => L.update(i, { dipBeforeMm: e.target.value })} />}</td>
                  <td className="px-2 py-1">{fuel && <DecimalInput data-nav onKeyDown={navKeyDown} className="h-8" value={l.dipAfterMm} onChange={(e) => L.update(i, { dipAfterMm: e.target.value })} />}</td>
                  <td className="px-2 py-1 text-right tabular-nums">{fmtMoney(D(l.qty || 0).times(D(l.rate || 0)))}</td>
                  <td className="py-1">
                    <RemoveLineButton onClick={() => L.remove(i)} />
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <div className="mt-2 flex flex-wrap items-start justify-between gap-3">
        <AddLineButton onClick={L.add} />
        <table className="text-sm">
          <tbody>
            <tr>
              <td className="pr-4 text-muted-foreground">Items</td>
              <td className="text-right tabular-nums">{fmtMoney(sub)}</td>
            </tr>
            <tr>
              <td className="pr-4 text-muted-foreground">Freight + tax</td>
              <td className="text-right tabular-nums">{fmtMoney(D(h.freight || 0).plus(D(h.tax || 0)))}</td>
            </tr>
            <tr className="font-semibold">
              <td className="pr-4">Total</td>
              <td className="text-right text-base tabular-nums">{fmtMoney(total)}</td>
            </tr>
          </tbody>
        </table>
      </div>
      <LineFormFooter onCancel={onCancel} onSave={save} />
    </div>
  );
}

function PurchaseDetail({ doc }: { doc: any }) {
  const names = useNameMaps();
  return (
    <div className="space-y-3 text-sm">
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        <div><span className="text-muted-foreground">Supplier</span> <b>{pick(doc, 'supplier.name') ?? names.account.get(doc.supplierId)}</b></div>
        <div><span className="text-muted-foreground">Invoice</span> {doc.invoiceNo}</div>
        <div><span className="text-muted-foreground">Date</span> {fmtDate(doc.businessDate)}</div>
        <div><span className="text-muted-foreground">Tanker</span> {doc.tankerNo}</div>
      </div>
      <table className="w-full">
        <thead className="text-xs text-muted-foreground">
          <tr>
            <th className="text-left">Product</th><th className="text-left">Tank</th><th className="text-right">Qty</th><th className="text-right">Rate</th><th className="text-right">Dip L before/after</th><th className="text-right">Decant ±L</th><th className="text-right">Amount</th>
          </tr>
        </thead>
        <tbody>
          {asArray(doc.lines).map((l: any) => (
            <tr key={l.id} className="border-t">
              <td>{pick(l, 'product.name') ?? names.product.get(l.productId)}</td>
              <td>{pick(l, 'tank.name') ?? names.tank.get(l.tankId)}</td>
              <td className="text-right tabular-nums">{fmtQty(l.qty)}</td>
              <td className="text-right tabular-nums">{fmtMoney(l.rate, 4)}</td>
              <td className="text-right tabular-nums">{l.dipBeforeL != null ? `${fmtQty(l.dipBeforeL)} / ${fmtQty(l.dipAfterL)}` : ''}</td>
              <td className="text-right tabular-nums">{l.decantShortL != null ? fmtQty(l.decantShortL) : ''}</td>
              <td className="text-right tabular-nums">{fmtMoney(l.amount)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <div className="text-right">
        Freight {fmtMoney(doc.freight)} · Tax {fmtMoney(doc.tax)} · <b>Total {fmtMoney(doc.total)}</b>
      </div>
    </div>
  );
}

export default function PurchasesPage() {
  const names = useNameMaps();
  return (
    <DocPage
      title="Purchase Invoice"
      description="Fuel and lubricant purchases (Dr Inventory / Cr Supplier) with weighted-average cost."
      endpoint="/purchases"
      module="purchases"
      entityName="Purchase"
      formSize="xl"
      Form={PurchaseForm}
      Detail={PurchaseDetail}
      columns={[
        textCol('Supplier', 'sup', (r) => pick(r, 'supplier.name') ?? names.account.get(r.supplierId)),
        textCol('Invoice', 'inv', (r) => r.invoiceNo),
        textCol('Tanker', 'tk', (r) => r.tankerNo),
        moneyCol('Freight', 'freight'),
        moneyCol('Total', 'total'),
      ]}
    />
  );
}
