'use client';
import * as React from 'react';
import { useQuery } from '@tanstack/react-query';
import { TriangleAlert } from 'lucide-react';
import { DocPage, saveDoc, type DocFormProps } from '@/components/doc-page';
import { ConfigForm, blanksToNull } from '@/components/config-form';
import { Money } from '@/components/common';
import { api } from '@/lib/api';
import { useAccountOpts, useDocDefaults, s } from '@/lib/doc-helpers';
import { useCurrentRates, useEmployees, useNameMaps, useProducts } from '@/lib/queries';
import { useCurrentStation } from '@/lib/auth';
import { D, fmtMoney, fmtQty } from '@/lib/format';
import { useDebounced } from '@/lib/hooks';
import { pick } from '@/lib/utils';

function LimitCheck({ customerId, amount }: { customerId: string; amount: string }) {
  const amt = useDebounced(amount, 400);
  const station = useCurrentStation();
  const q = useQuery({
    queryKey: ['credit-limit', customerId, amt],
    queryFn: () => api.get<any>('/credit-sales/check-limit', { customerId, amount: amt }, { silent: true }),
    enabled: !!customerId && D(amt).gt(0),
  });
  const r = q.data;
  if (!r) return null;
  const exceeded = r.exceeded ?? r.exceeds ?? (r.allowed === false || r.ok === false || r.withinLimit === false);
  return (
    <div className={`mt-3 flex items-start gap-2 rounded-md px-3 py-2 text-sm ${exceeded ? 'bg-destructive/10 text-destructive' : 'bg-muted text-muted-foreground'}`}>
      {exceeded && <TriangleAlert className="mt-0.5 size-4 shrink-0" />}
      <div>
        {r.message && <div className="font-medium">{r.message}</div>}
        <div>
          Balance {fmtMoney(pick(r, 'balance', 'currentBalance') ?? 0)}
          {pick(r, 'creditLimit', 'limit') != null && <> · Limit {fmtMoney(pick(r, 'creditLimit', 'limit'))}</>}
          {pick(r, 'available') != null && <> · Available {fmtMoney(pick(r, 'available'))}</>}
        </div>
        {exceeded && <div className="text-xs">{(r.mode ?? station.data?.creditLimitMode) === 'BLOCK' ? 'The station blocks sales over the credit limit.' : 'Warning only — the sale can still be saved.'}</div>}
      </div>
    </div>
  );
}

function CreditSaleForm({ doc, onDone, onCancel }: DocFormProps) {
  const customers = useAccountOpts(['CUSTOMER', 'EMPLOYEE']);
  const fuels = useProducts('FUEL');
  const rates = useCurrentRates();
  const employees = useEmployees();
  const d = useDocDefaults(doc);
  const rateOf = (pid: string) => rates.data?.find((r) => r.productId === pid)?.sellingRate ?? fuels.data?.find((p) => p.id === pid)?.sellingRate ?? '';
  return (
    <ConfigForm
      columns={3}
      fields={[
        { name: 'businessDate', label: 'Date', type: 'date', required: true },
        { name: 'shiftId', label: 'Shift', type: 'select', options: d.shiftOpts, placeholder: '— none —' },
        { name: 'employeeId', label: 'Nozzle man', type: 'select', options: (employees.data ?? []).map((e) => ({ value: e.id, label: e.name })), placeholder: '— none —' },
        { name: 'customerId', label: 'Customer account', type: 'combobox', required: true, options: customers.options, span: 2 },
        {
          name: 'vehicleNo',
          label: 'Vehicle no',
          options: (v) => (customers.accounts.find((a) => a.id === v.customerId)?.vehicleNumbers ?? []).map((x) => ({ value: x, label: x })),
        },
        { name: 'slipBookNo', label: 'Slip book no', required: true },
        { name: 'slipNo', label: 'Slip no', type: 'int', required: true },
        {
          name: 'productId',
          label: 'Product',
          type: 'select',
          required: true,
          options: (fuels.data ?? []).filter((p) => p.active !== false).map((p) => ({ value: p.id, label: p.name })),
          onChangeSet: (pid) => ({ rate: rateOf(pid) }),
        },
        { name: 'liters', label: 'Liters', type: 'decimal', required: true },
        { name: 'rate', label: 'Rate', type: 'decimal', hint: 'Auto from current rate' },
        { name: 'remarks', label: 'Remarks', span: 3 },
      ]}
      defaultValues={{
        businessDate: d.date,
        shiftId: d.shiftId,
        employeeId: s(doc?.employeeId),
        customerId: s(doc?.customerId),
        vehicleNo: s(doc?.vehicleNo),
        slipBookNo: s(doc?.slipBookNo),
        slipNo: s(doc?.slipNo),
        productId: s(doc?.productId),
        liters: s(doc?.liters),
        rate: s(doc?.rate),
        remarks: s(doc?.remarks),
      }}
      onCancel={onCancel}
      onSubmit={async (v) => {
        const body: any = blanksToNull({ ...v, slipNo: Number(v.slipNo), vehicleNo: v.vehicleNo ? String(v.vehicleNo).toUpperCase() : '' });
        if (!body.rate) delete body.rate;
        await saveDoc('/credit-sales', doc, body);
        onDone();
      }}
    >
      {(form) => {
        const v = form.watch();
        const amount = D(v.liters || 0).times(D(v.rate || rateOf(v.productId) || 0)).toDecimalPlaces(2);
        return (
          <>
            <div className="mt-3 flex justify-end gap-4 text-sm">
              <span className="text-muted-foreground">Amount</span>
              <span className="text-lg font-semibold">
                <Money v={amount} />
              </span>
            </div>
            <LimitCheck customerId={v.customerId} amount={amount.toFixed(2)} />
          </>
        );
      }}
    </ConfigForm>
  );
}

export default function CreditSalesPage() {
  const names = useNameMaps();
  return (
    <DocPage
      title="Credit Sales"
      description="Slip-based fuel sales to credit customers (Dr Customer / Cr Pump Sales Control)."
      endpoint="/credit-sales"
      module="creditSales"
      entityName="Credit sale"
      Form={CreditSaleForm}
      columns={[
        { header: 'Customer', id: 'c', accessorFn: (r) => pick(r, 'customer.name', 'customerName') ?? names.account.get(r.customerId) ?? '' },
        { header: 'Vehicle', accessorKey: 'vehicleNo' },
        { header: 'Slip', id: 'slip', accessorFn: (r) => `${r.slipBookNo ?? ''}/${r.slipNo ?? ''}` },
        { header: 'Product', id: 'p', accessorFn: (r) => pick(r, 'product.name', 'productName') ?? names.product.get(r.productId) ?? '' },
        { header: 'Liters', accessorKey: 'liters', meta: { align: 'right', footer: (rows) => fmtQty(rows.reduce((a, r) => a.plus(D(r.liters)), D(0))) }, cell: (c) => fmtQty(c.getValue()) },
        { header: 'Rate', accessorKey: 'rate', meta: { align: 'right' }, cell: (c) => fmtMoney(c.getValue()) },
        { header: 'Amount', accessorKey: 'amount', meta: { align: 'right', footer: (rows) => fmtMoney(rows.reduce((a, r) => a.plus(D(r.amount)), D(0))) }, cell: (c) => fmtMoney(c.getValue()) },
      ]}
    />
  );
}
