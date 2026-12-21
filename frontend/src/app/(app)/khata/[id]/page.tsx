'use client';
import * as React from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import { toast } from 'sonner';
import { ArrowLeft, FileImage, Printer, Trash2, Upload } from 'lucide-react';
import { api } from '@/lib/api';
import { usePerms, useStationRef } from '@/lib/auth';
import { useCurrentRates, useEmployees, useInvalidateAll, useProducts, useShiftsRange } from '@/lib/queries';
import { D, fmtDate, fmtDrCr, fmtMoney, fmtQty, monthStart, todayKhi } from '@/lib/format';
import { DateRange, EmptyState, ErrorState, PageHeader, Stat, TableSkeleton } from '@/components/common';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { DecimalInput, Field, Input, Select } from '@/components/ui/input';

type FuelRow = { id: string; date: string; kind: string; ref: string; product: string; vehicleNo: string; liters: string; amount: string };
type Payment = { id: string; date: string; docNo: string; amount: string; narration: string };
type Attachment = { id: string; originalName: string; businessDate: string; note?: string | null; size: number; mimeType: string };
type Khata = {
  account: { id: string; name: string; code: string; type: string; phone?: string | null; vehicleNumbers: string[] };
  from: string; to: string; opening: string; closing: string; due: string; advance: string;
  fuelLiters: string; fuelAmount: string; received: string;
  fuel: FuelRow[]; daily: { date: string; product: string; liters: string; amount: string }[];
  payments: Payment[]; attachments: Attachment[];
  ledger: { id: string; date: string; voucher: string; narration: string; debit: string; credit: string; balance: string }[];
};

export default function PersonKhataPage() {
  const { id } = useParams<{ id: string }>();
  const invalidate = useInvalidateAll();
  const { canAdd, canDelete } = usePerms('creditSales');
  const accountPerms = usePerms('accounts');
  const station = useStationRef();
  const [from, setFrom] = React.useState(monthStart());
  const [to, setTo] = React.useState(todayKhi());
  const detail = useQuery({ queryKey: ['khata', id, from, to], queryFn: () => api.get<Khata>(`/khata/${id}`, { from, to }), enabled: !!id });
  const products = useProducts('FUEL');
  const rates = useCurrentRates();
  const employees = useEmployees();
  const [saleDate, setSaleDate] = React.useState(todayKhi());
  const shifts = useShiftsRange(saleDate, saleDate);
  const [productId, setProductId] = React.useState('');
  const [liters, setLiters] = React.useState('');
  const [rate, setRate] = React.useState('');
  const [slipBookNo, setSlipBookNo] = React.useState('');
  const [slipNo, setSlipNo] = React.useState('');
  const [vehicleNo, setVehicleNo] = React.useState('');
  const [shiftId, setShiftId] = React.useState('');
  const [employeeId, setEmployeeId] = React.useState('');
  const [paidDate, setPaidDate] = React.useState(todayKhi());
  const [paidAmount, setPaidAmount] = React.useState('');
  const [paidNote, setPaidNote] = React.useState('');
  const [billDate, setBillDate] = React.useState(todayKhi());
  const [billNote, setBillNote] = React.useState('');
  const [billFile, setBillFile] = React.useState<File | null>(null);
  const [busy, setBusy] = React.useState<'sale' | 'payment' | 'bill' | ''>('');
  const estimatedRate = rate || rates.data?.find((r) => r.productId === productId)?.sellingRate || products.data?.find((p) => p.id === productId)?.sellingRate || '0';
  const estimatedAmount = D(liters || 0).times(D(estimatedRate || 0)).toDecimalPlaces(2).toFixed(2);
  const afterSaleBal = detail.data ? D(detail.data.closing).plus(D(estimatedAmount)).toFixed(2) : '0.00';
  const afterPayBal = detail.data ? D(detail.data.closing).minus(D(paidAmount || 0)).toFixed(2) : '0.00';

  const addSale = async (event: React.FormEvent) => {
    event.preventDefault();
    setBusy('sale');
    try {
      await api.post('/credit-sales', { customerId: id, businessDate: saleDate, productId, liters,
        slipBookNo: slipBookNo.trim(), slipNo: Number(slipNo), vehicleNo: vehicleNo.trim() || null,
        rate: rate || undefined, shiftId: shiftId || undefined, employeeId: employeeId || undefined });
      setLiters(''); setSlipNo('');
      await invalidate();
      toast.success('Fuel added to customer ledger');
    } catch { /* API shows the error. */ } finally { setBusy(''); }
  };

  const addPayment = async (event: React.FormEvent) => {
    event.preventDefault();
    setBusy('payment');
    try {
      await api.post(`/khata/${id}/payments`, { amount: paidAmount, businessDate: paidDate, note: paidNote.trim() });
      setPaidAmount(''); setPaidNote('');
      await invalidate();
      toast.success('Payment recorded');
    } catch { /* API shows the error. */ } finally { setBusy(''); }
  };

  const addBill = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!billFile) return toast.error('Choose a bill image or PDF');
    setBusy('bill');
    try {
      const form = new FormData();
      form.append('businessDate', billDate);
      form.append('note', billNote.trim());
      form.append('file', billFile);
      await api.upload(`/khata/${id}/attachments`, form);
      setBillFile(null); setBillNote('');
      const input = document.getElementById('khata-bill-file') as HTMLInputElement | null;
      if (input) input.value = '';
      await invalidate();
      toast.success('Bill saved to customer ledger');
    } catch { /* API shows the error. */ } finally { setBusy(''); }
  };

  const deleteBill = async (attachment: Attachment) => {
    if (!window.confirm(`Delete ${attachment.originalName} from this customer ledger?`)) return;
    try { await api.del(`/khata/${id}/attachments/${attachment.id}`); await invalidate(); toast.success('Bill deleted'); } catch { /* API shows the error. */ }
  };
  const data = detail.data;
  return <div>
    <PageHeader title={data ? `${data.account.name} — Account` : 'Account Statement'}
      description={data ? `${data.account.code} · ${data.account.type === 'EMPLOYEE' ? 'Worker' : 'Customer'}${data.account.phone ? ` · ${data.account.phone}` : ''}` : undefined}
      actions={<><Button variant="outline" size="sm" asChild><Link href="/khata"><ArrowLeft /> All accounts</Link></Button><Button variant="outline" size="sm" onClick={() => window.print()}><Printer /> Print</Button></>} />
    <div className="no-print mb-4"><DateRange from={from} to={to} onChange={(f, t) => { setFrom(f); setTo(t); }} /></div>
    {detail.isLoading && <TableSkeleton rows={7} cols={5} />}
    {detail.isError && <ErrorState error={detail.error} />}
    {data && <div className="space-y-5">
      <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-5">
        <Stat label="Total due" value={fmtMoney(data.due)} tone={D(data.due).gt(0) ? 'destructive' : 'default'} />
        <Stat label="Advance" value={fmtMoney(data.advance)} />
        <Stat label="Fuel taken in period" value={`${fmtQty(data.fuelLiters)} L`} sub={fmtMoney(data.fuelAmount)} />
        <Stat label="Cash received in period" value={fmtMoney(data.received)} />
        <Stat label="Closing balance" value={fmtDrCr(data.closing)} sub={`Opening ${fmtDrCr(data.opening)}`} />
      </div>

      {canAdd && <div className="grid gap-4 xl:grid-cols-2">
        <Card className="p-4"><h2 className="mb-1 font-semibold">Add daily petrol / diesel</h2>
          <p className="mb-3 text-xs text-muted-foreground">The slip records this person&apos;s fuel. Tank stock updates from the shift meter reading.</p>
          <form onSubmit={addSale} className="grid gap-3 sm:grid-cols-2">
            <Field label="Date" required><Input type="date" value={saleDate} onChange={(e) => { setSaleDate(e.target.value); setShiftId(''); }} required /></Field>
            <Field label="Product" required><Select value={productId} onChange={(e) => setProductId(e.target.value)} required><option value="">Select fuel</option>{products.data?.filter((p) => p.active !== false).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</Select></Field>
            <Field label="Liters" required><DecimalInput value={liters} onChange={(e) => setLiters(e.target.value)} required /></Field>
            <Field label="Rate (optional)"><DecimalInput value={rate} onChange={(e) => setRate(e.target.value)} placeholder={estimatedRate} /></Field>
            <Field label="Slip book" required><Input value={slipBookNo} onChange={(e) => setSlipBookNo(e.target.value)} required /></Field>
            <Field label="Slip number" required><Input type="number" min="1" step="1" value={slipNo} onChange={(e) => setSlipNo(e.target.value)} required /></Field>
            <Field label="Vehicle number"><Input value={vehicleNo} onChange={(e) => setVehicleNo(e.target.value)} placeholder={data.account.vehicleNumbers?.[0] ?? ''} /></Field>
            <Field label="Shift"><Select value={shiftId} onChange={(e) => setShiftId(e.target.value)}><option value="">No shift</option>{shifts.data?.map((s) => <option key={s.id} value={s.id}>{s.template?.name ?? s.docNo} ({s.docNo})</option>)}</Select></Field>
            <Field label="Nozzle man / worker"><Select value={employeeId} onChange={(e) => setEmployeeId(e.target.value)}><option value="">None</option>{employees.data?.filter((e) => e.active !== false).map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}</Select></Field>
            <div className="flex flex-wrap items-center justify-between gap-2 sm:col-span-2 rounded-lg bg-muted/60 px-3 py-2 text-xs">
              <span>Auto Total: <strong className="text-sm text-primary tabular-nums">Rs {fmtMoney(estimatedAmount)}</strong> · New Balance: <strong className="tabular-nums">{fmtDrCr(afterSaleBal)}</strong></span>
              <Button type="submit" size="sm" loading={busy === 'sale'}>Add fuel entry</Button>
            </div>
          </form>
        </Card>
        <div className="space-y-4">
          <Card className="p-4"><h2 className="mb-3 font-semibold">Record cash received</h2>
            <form onSubmit={addPayment} className="grid gap-3 sm:grid-cols-2">
              <Field label="Date" required><Input type="date" value={paidDate} onChange={(e) => setPaidDate(e.target.value)} required /></Field>
              <Field label="Amount" required><DecimalInput value={paidAmount} onChange={(e) => setPaidAmount(e.target.value)} required /></Field>
              <Field label="Note"><Input value={paidNote} onChange={(e) => setPaidNote(e.target.value)} /></Field>
              <div className="flex flex-wrap items-center justify-between gap-2 sm:col-span-2 rounded-lg bg-muted/60 px-3 py-2 text-xs">
                <span>New Balance: <strong className="tabular-nums text-emerald-600">{fmtDrCr(afterPayBal)}</strong></span>
                <Button type="submit" size="sm" loading={busy === 'payment'}>Record payment</Button>
              </div>
            </form>
          </Card>
          <Card className="p-4"><h2 className="mb-3 font-semibold">Upload bill image</h2>
            <form onSubmit={addBill} className="grid gap-3 sm:grid-cols-2">
              <Field label="Bill date" required><Input type="date" value={billDate} onChange={(e) => setBillDate(e.target.value)} required /></Field>
              <Field label="Bill photo or PDF" required><Input id="khata-bill-file" type="file" accept="image/jpeg,image/png,image/webp,application/pdf" onChange={(e) => setBillFile(e.target.files?.[0] ?? null)} required /></Field>
              <Field label="Bill note"><Input value={billNote} onChange={(e) => setBillNote(e.target.value)} /></Field>
              <div className="flex items-end"><Button type="submit" loading={busy === 'bill'}><Upload /> Upload</Button></div>
            </form><p className="mt-2 text-xs text-muted-foreground">JPG, PNG, WebP or PDF · max 4 MB</p>
          </Card>
        </div>
      </div>}

      <Card className="overflow-auto"><h2 className="px-4 pt-4 font-semibold">Daily fuel ledger</h2><table className="w-full text-sm"><thead className="bg-muted/70 text-xs uppercase text-muted-foreground"><tr><th className="px-3 py-2 text-left">Date</th><th className="px-3 py-2 text-left">Product</th><th className="px-3 py-2 text-right">Liters</th><th className="px-3 py-2 text-right">Amount</th></tr></thead><tbody>{data.daily.map((r) => <tr key={`${r.date}-${r.product}`} className="border-t"><td className="px-3 py-2">{fmtDate(r.date)}</td><td className="px-3 py-2">{r.product}</td><td className="px-3 py-2 text-right tabular-nums">{fmtQty(r.liters)}</td><td className="px-3 py-2 text-right tabular-nums">{fmtMoney(r.amount)}</td></tr>)}</tbody></table>{!data.daily.length && <EmptyState title="No fuel taken in this period" />}</Card>

      <Card className="overflow-auto"><h2 className="px-4 pt-4 font-semibold">Fuel slips and direct sales</h2><table className="w-full text-sm"><thead className="bg-muted/70 text-xs uppercase text-muted-foreground"><tr><th className="px-3 py-2 text-left">Date</th><th className="px-3 py-2 text-left">Slip / document</th><th className="px-3 py-2 text-left">Product</th><th className="px-3 py-2 text-left">Vehicle</th><th className="px-3 py-2 text-right">Liters</th><th className="px-3 py-2 text-right">Amount</th></tr></thead><tbody>{data.fuel.map((r) => <tr key={`${r.kind}-${r.id}`} className="border-t"><td className="px-3 py-2">{fmtDate(r.date)}</td><td className="px-3 py-2">{r.ref}<div className="text-xs text-muted-foreground">{r.kind}</div></td><td className="px-3 py-2">{r.product}</td><td className="px-3 py-2">{r.vehicleNo || '—'}</td><td className="px-3 py-2 text-right tabular-nums">{fmtQty(r.liters)}</td><td className="px-3 py-2 text-right tabular-nums">{fmtMoney(r.amount)}</td></tr>)}</tbody></table>{!data.fuel.length && <EmptyState title="No fuel slips in this period" />}</Card>

      <div className="grid gap-4 xl:grid-cols-2">
        <Card className="overflow-auto"><h2 className="px-4 pt-4 font-semibold">Payments received</h2><table className="w-full text-sm"><thead className="bg-muted/70 text-xs uppercase text-muted-foreground"><tr><th className="px-3 py-2 text-left">Date</th><th className="px-3 py-2 text-left">Voucher</th><th className="px-3 py-2 text-left">Note</th><th className="px-3 py-2 text-right">Amount</th></tr></thead><tbody>{data.payments.map((p) => <tr key={p.id} className="border-t"><td className="px-3 py-2">{fmtDate(p.date)}</td><td className="px-3 py-2">{p.docNo}</td><td className="px-3 py-2">{p.narration}</td><td className="px-3 py-2 text-right tabular-nums">{fmtMoney(p.amount)}</td></tr>)}</tbody></table>{!data.payments.length && <EmptyState title="No cash receipts in this period" />}</Card>
        <Card className="overflow-auto"><h2 className="px-4 pt-4 font-semibold">Bills and images</h2><table className="w-full text-sm"><thead className="bg-muted/70 text-xs uppercase text-muted-foreground"><tr><th className="px-3 py-2 text-left">Date</th><th className="px-3 py-2 text-left">File</th><th className="px-3 py-2 text-left">Note</th><th className="px-3 py-2" /></tr></thead><tbody>{data.attachments.map((a) => <tr key={a.id} className="border-t"><td className="px-3 py-2">{fmtDate(a.businessDate)}</td><td className="px-3 py-2"><a href={`/api/khata/${id}/attachments/${a.id}/file?stationId=${station?.id ?? ''}`} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-primary hover:underline"><FileImage className="size-4" />{a.originalName}</a></td><td className="px-3 py-2">{a.note || '—'}</td><td className="px-3 py-2 text-right">{canDelete && <Button variant="ghost" size="iconSm" aria-label={`Delete ${a.originalName}`} onClick={() => deleteBill(a)}><Trash2 /></Button>}</td></tr>)}</tbody></table>{!data.attachments.length && <EmptyState title="No bills uploaded yet" />}</Card>
      </div>
      <Card className="overflow-auto"><h2 className="px-4 pt-4 font-semibold">Running ledger balance</h2><table className="w-full text-sm"><thead className="bg-muted/70 text-xs uppercase text-muted-foreground"><tr><th className="px-3 py-2 text-left">Date</th><th className="px-3 py-2 text-left">Voucher</th><th className="px-3 py-2 text-left">Details</th><th className="px-3 py-2 text-right">Taken / debit</th><th className="px-3 py-2 text-right">Paid / credit</th><th className="px-3 py-2 text-right">Balance</th></tr></thead><tbody><tr className="border-t bg-muted/30"><td className="px-3 py-2" colSpan={5}>Opening balance</td><td className="px-3 py-2 text-right tabular-nums">{fmtDrCr(data.opening)}</td></tr>{data.ledger.map((row) => <tr key={row.id} className="border-t"><td className="px-3 py-2">{fmtDate(row.date)}</td><td className="px-3 py-2">{row.voucher}</td><td className="px-3 py-2">{row.narration}</td><td className="px-3 py-2 text-right tabular-nums">{D(row.debit).isZero() ? '' : fmtMoney(row.debit)}</td><td className="px-3 py-2 text-right tabular-nums">{D(row.credit).isZero() ? '' : fmtMoney(row.credit)}</td><td className="px-3 py-2 text-right tabular-nums">{fmtDrCr(row.balance)}</td></tr>)}</tbody></table></Card>
      {accountPerms.canView && <Button variant="outline" asChild><Link href={`/accounts/${id}/ledger`}><ArrowLeft /> Full account ledger</Link></Button>}
    </div>}
  </div>;
}
