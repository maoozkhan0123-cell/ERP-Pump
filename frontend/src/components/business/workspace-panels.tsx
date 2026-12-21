'use client';
import * as React from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import {
  ArrowDownToLine,
  ArrowLeft,
  ArrowUpFromLine,
  BookOpen,
  Factory,
  HardHat,
  Package,
  Plus,
  Printer,
  ShoppingCart,
  Trash2,
} from 'lucide-react';
import { api } from '@/lib/api';
import { D, fmtDate, fmtMoney, fmtQty, todayKhi } from '@/lib/format';
import { Button } from '@/components/ui/button';
import { Badge, Card } from '@/components/ui/card';
import { DecimalInput, Field, Input, Select } from '@/components/ui/input';
import { EmptyState } from '@/components/common';
import { cn } from '@/lib/utils';

export type AccountRow = {
  id: string;
  code: string;
  name: string;
  type: string;
  phone?: string | null;
  address?: string | null;
  referenceNo?: string | null;
  isSystem: boolean;
  totalDebit: string;
  totalCredit: string;
  balance: string;
  absBalance: string;
  side: 'DR' | 'CR' | 'NIL';
};

export type ItemRow = {
  id: string;
  sku: string;
  name: string;
  category: string;
  unit: string;
  brand?: string | null;
  partNo?: string | null;
  vehicleModel?: string | null;
  rackLocation?: string | null;
  purchaseRate: string;
  sellingRate: string;
  reorderLevel: string;
  stockQty: string;
  totalIn: string;
  totalOut: string;
  avgRate: string;
  stockValue: string;
  lowStock: boolean;
};

type StockMoveRow = {
  id: string;
  docNo: string;
  kind: string;
  businessDate: string;
  quantity: string;
  rate: string;
  discount: string;
  amount: string;
  paymentMode?: string | null;
  remarks?: string | null;
  item: { id: string; sku: string; name: string; unit: string };
  account?: { id: string; name: string } | null;
};

type JobRow = {
  id: string;
  code: string;
  name: string;
  kind: 'PROJECT' | 'BATCH_MIX';
  location?: string | null;
  mixGrade?: string | null;
  contractValue: string;
  budgetCost: string;
  targetQty: string;
  unitRate: string;
  status: string;
  startDate: string;
  clientAccount?: { id: string; name: string; code: string } | null;
  totals: {
    billed: string;
    received: string;
    due: string;
    cost: string;
    profit: string;
    budgetRemaining: string;
    produced: string;
    dispatched: string;
  };
  entries: {
    id: string;
    docNo: string;
    entryType: string;
    businessDate: string;
    description: string;
    quantity: string;
    unit?: string | null;
    rate: string;
    amount: string;
  }[];
};

function fmtSide(absVal: string, side: string) {
  if (side === 'NIL' || D(absVal).isZero()) return 'Rs 0.00';
  return `Rs ${fmtMoney(absVal)} ${side}`;
}

/* ─────────────────────────── INVENTORY PANEL ─────────────────────────── */

export function InventoryPanel({
  companyId,
  branchId,
  businessType,
  canDelete,
}: {
  companyId: string;
  branchId?: string;
  businessType: string;
  canDelete: boolean;
}) {
  const qc = useQueryClient();
  const isParts = businessType === 'AUTO_PARTS';
  const isAsphalt = businessType === 'ASPHALT_PLANT';

  const items = useQuery({
    queryKey: ['biz-items', companyId],
    queryFn: () => api.get<ItemRow[]>(`/organizations/companies/${companyId}/items`, undefined, { noStation: true }),
  });
  const moves = useQuery({
    queryKey: ['biz-moves', companyId],
    queryFn: () => api.get<StockMoveRow[]>(`/organizations/companies/${companyId}/stock-moves`, undefined, { noStation: true }),
  });
  const accounts = useQuery({
    queryKey: ['biz-accounts', companyId],
    queryFn: () => api.get<AccountRow[]>(`/organizations/companies/${companyId}/accounts`, undefined, { noStation: true }),
  });

  const [mode, setMode] = React.useState<'none' | 'item' | 'move'>('none');
  const [search, setSearch] = React.useState('');

  // New Item form
  const [name, setName] = React.useState('');
  const [category, setCategory] = React.useState(isAsphalt ? 'Raw Material' : isParts ? 'Spare Parts' : 'Material');
  const [unit, setUnit] = React.useState(isAsphalt ? 'Ton' : 'Pcs');
  const [brand, setBrand] = React.useState('');
  const [partNo, setPartNo] = React.useState('');
  const [vehicleModel, setVehicleModel] = React.useState('');
  const [rackLocation, setRackLocation] = React.useState('');
  const [purchaseRate, setPurchaseRate] = React.useState('');
  const [sellingRate, setSellingRate] = React.useState('');
  const [reorderLevel, setReorderLevel] = React.useState('5');
  const [openingQty, setOpeningQty] = React.useState('0');
  const [busy, setBusy] = React.useState(false);

  // Stock Move form (with live auto-calculator)
  const [kind, setKind] = React.useState<'IN' | 'OUT' | 'ADJUST_IN' | 'ADJUST_OUT'>('IN');
  const [itemId, setItemId] = React.useState('');
  const [moveDate, setMoveDate] = React.useState(todayKhi());
  const [qty, setQty] = React.useState('');
  const [rate, setRate] = React.useState('');
  const [discount, setDiscount] = React.useState('0');
  const [paymentMode, setPaymentMode] = React.useState<'CASH' | 'CREDIT' | 'BANK'>('CASH');
  const [accountId, setAccountId] = React.useState('');
  const [remarks, setRemarks] = React.useState('');

  const selectedItem = items.data?.find((i) => i.id === itemId);
  React.useEffect(() => {
    if (!selectedItem) return;
    setRate(kind === 'OUT' || kind === 'ADJUST_OUT' ? selectedItem.sellingRate : selectedItem.purchaseRate);
  }, [kind, selectedItem]);

  const gross = D(qty || 0).times(D(rate || 0));
  const net = gross.minus(D(discount || 0));
  const currStock = D(selectedItem?.stockQty || 0);
  const newStock = kind === 'IN' || kind === 'ADJUST_IN' ? currStock.plus(D(qty || 0)) : currStock.minus(D(qty || 0));

  async function refresh() {
    await Promise.all([
      qc.invalidateQueries({ queryKey: ['biz-items', companyId] }),
      qc.invalidateQueries({ queryKey: ['biz-moves', companyId] }),
      qc.invalidateQueries({ queryKey: ['biz-accounts', companyId] }),
      qc.invalidateQueries({ queryKey: ['biz-dashboard', companyId] }),
      qc.invalidateQueries({ queryKey: ['organizations-hub'] }),
    ]);
  }

  async function saveItem(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      await api.post(
        `/organizations/companies/${companyId}/items`,
        {
          name: name.trim(),
          category,
          unit,
          brand: brand.trim() || undefined,
          partNo: partNo.trim() || undefined,
          vehicleModel: vehicleModel.trim() || undefined,
          rackLocation: rackLocation.trim() || undefined,
          purchaseRate: purchaseRate || '0',
          sellingRate: sellingRate || '0',
          reorderLevel: reorderLevel || '0',
          openingQty: openingQty || '0',
        },
        { noStation: true },
      );
      toast.success('Item added to inventory');
      setName(''); setBrand(''); setPartNo(''); setVehicleModel(''); setRackLocation('');
      setPurchaseRate(''); setSellingRate(''); setOpeningQty('0');
      setMode('none');
      await refresh();
    } catch { /* toast shown by api */ } finally { setBusy(false); }
  }

  async function saveMove(e: React.FormEvent) {
    e.preventDefault();
    if (!itemId) return toast.error('Select an item first');
    setBusy(true);
    try {
      const res = await api.post<{ docNo: string; amount: string; newStock: string }>(
        `/organizations/companies/${companyId}/stock-moves`,
        {
          branchId,
          itemId,
          kind,
          businessDate: moveDate,
          quantity: qty,
          rate: rate || '0',
          discount: discount || '0',
          paymentMode,
          accountId: accountId || undefined,
          remarks: remarks.trim() || undefined,
        },
        { noStation: true },
      );
      toast.success(`${res.docNo} saved · Net Rs ${fmtMoney(res.amount)} · New Stock: ${fmtQty(res.newStock)}`);
      setQty(''); setDiscount('0'); setRemarks('');
      setMode('none');
      await refresh();
    } catch { /* api shows error */ } finally { setBusy(false); }
  }

  async function deleteMove(m: StockMoveRow) {
    if (!window.confirm(`Reverse stock entry ${m.docNo}? Linked account entry will also be reversed.`)) return;
    try {
      await api.del(`/organizations/companies/${companyId}/stock-moves/${m.id}`, { noStation: true });
      toast.success(`${m.docNo} reversed`);
      await refresh();
    } catch { /* api shows error */ }
  }

  const filteredItems = (items.data ?? []).filter((i) =>
    `${i.name} ${i.sku} ${i.partNo ?? ''} ${i.brand ?? ''} ${i.category}`.toLowerCase().includes(search.toLowerCase()),
  );
  const totalValue = (items.data ?? []).reduce((a, i) => a.plus(D(i.stockValue)), D(0));
  const lowCount = (items.data ?? []).filter((i) => i.lowStock).length;
  const parties = (accounts.data ?? []).filter((a) => ['CUSTOMER', 'SUPPLIER', 'CLIENT', 'SUBCONTRACTOR'].includes(a.type));

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-bold tracking-tight">Inventory &amp; Stock In / Out</h2>
          <p className="text-xs text-muted-foreground">Auto calculates Qty × Rate, Total, live stock balance &amp; updates Accounts automatically.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button size="sm" onClick={() => { setKind('IN'); setMode('move'); }}>
            <ArrowDownToLine className="size-4" /> Stock IN (Purchase)
          </Button>
          <Button size="sm" variant="outline" onClick={() => { setKind('OUT'); setMode('move'); }}>
            <ArrowUpFromLine className="size-4" /> Stock OUT (Sale)
          </Button>
          <Button size="sm" variant="outline" onClick={() => setMode('item')}>
            <Plus className="size-4" /> New Item
          </Button>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Card className="p-4"><p className="text-xs text-muted-foreground">Total Items</p><p className="mt-1 text-2xl font-bold tabular-nums">{items.data?.length ?? 0}</p></Card>
        <Card className="p-4"><p className="text-xs text-muted-foreground">Total Stock Value</p><p className="mt-1 text-2xl font-bold tabular-nums text-primary">Rs {fmtMoney(totalValue.toFixed(2))}</p></Card>
        <Card className="p-4"><p className="text-xs text-muted-foreground">Low Stock Alerts</p><p className={cn('mt-1 text-2xl font-bold tabular-nums', lowCount > 0 ? 'text-destructive' : 'text-emerald-600')}>{lowCount}</p></Card>
        <Card className="p-4"><p className="text-xs text-muted-foreground">Total Movements</p><p className="mt-1 text-2xl font-bold tabular-nums">{moves.data?.length ?? 0}</p></Card>
      </div>

      {mode === 'item' && (
        <Card className="border-primary/40 p-5 shadow-md">
          <h3 className="mb-3 font-semibold">Register New {isParts ? 'Spare Part' : isAsphalt ? 'Material / Mix Grade' : 'Inventory Item'}</h3>
          <form onSubmit={saveItem} className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <Field label="Item name" required><Input value={name} onChange={(e) => setName(e.target.value)} required autoFocus placeholder={isParts ? 'e.g. Brake Pad Front' : isAsphalt ? 'e.g. Bitumen 60/70' : 'e.g. Cement Bag'} /></Field>
            <Field label="Category"><Input value={category} onChange={(e) => setCategory(e.target.value)} /></Field>
            <Field label="Unit">
              <Select value={unit} onChange={(e) => setUnit(e.target.value)}>
                {['Pcs', 'Set', 'Box', 'Bottle', 'Can', 'Ltr', 'Kg', 'Ton', 'Drum', 'Bag', 'Cft', 'Trip'].map((u) => (
                  <option key={u} value={u}>{u}</option>
                ))}
              </Select>
            </Field>
            {isParts && <Field label="Part No"><Input value={partNo} onChange={(e) => setPartNo(e.target.value)} placeholder="OEM / Part #" /></Field>}
            {isParts && <Field label="Brand"><Input value={brand} onChange={(e) => setBrand(e.target.value)} placeholder="Toyota / Honda / Denso" /></Field>}
            {isParts && <Field label="Vehicle Model"><Input value={vehicleModel} onChange={(e) => setVehicleModel(e.target.value)} placeholder="Corolla / Civic / Mehran" /></Field>}
            {isParts && <Field label="Rack / Shelf"><Input value={rackLocation} onChange={(e) => setRackLocation(e.target.value)} placeholder="A-12" /></Field>}
            <Field label="Purchase Rate (PKR)"><DecimalInput value={purchaseRate} onChange={(e) => setPurchaseRate(e.target.value)} placeholder="0.00" /></Field>
            <Field label="Selling Rate (PKR)"><DecimalInput value={sellingRate} onChange={(e) => setSellingRate(e.target.value)} placeholder="0.00" /></Field>
            <Field label="Opening Stock Qty"><DecimalInput value={openingQty} onChange={(e) => setOpeningQty(e.target.value)} /></Field>
            <Field label="Low-Stock Alert At"><DecimalInput value={reorderLevel} onChange={(e) => setReorderLevel(e.target.value)} /></Field>
            <div className="flex items-end gap-2 sm:col-span-2 lg:col-span-4">
              <Button type="submit" loading={busy}>Save Item</Button>
              <Button type="button" variant="outline" onClick={() => setMode('none')}>Cancel</Button>
            </div>
          </form>
        </Card>
      )}

      {mode === 'move' && (
        <Card className="border-primary/40 p-5 shadow-md">
          <h3 className="mb-3 font-semibold">{kind === 'IN' ? 'Stock IN (Purchase / Receive)' : kind === 'OUT' ? 'Stock OUT (Sale / Issue)' : 'Stock Adjustment'}</h3>
          <form onSubmit={saveMove} className="space-y-4">
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <Field label="Movement Type">
                <Select value={kind} onChange={(e) => setKind(e.target.value as any)}>
                  <option value="IN">Stock IN (Purchase)</option>
                  <option value="OUT">Stock OUT (Sale)</option>
                  <option value="ADJUST_IN">Adjust IN (+)</option>
                  <option value="ADJUST_OUT">Adjust OUT (−)</option>
                </Select>
              </Field>
              <Field label="Item" required>
                <Select value={itemId} onChange={(e) => setItemId(e.target.value)} required>
                  <option value="">Select item…</option>
                  {items.data?.map((i) => (
                    <option key={i.id} value={i.id}>{i.name} ({fmtQty(i.stockQty, 2)} {i.unit})</option>
                  ))}
                </Select>
              </Field>
              <Field label="Date" required><Input type="date" value={moveDate} onChange={(e) => setMoveDate(e.target.value)} required /></Field>
              <Field label={`Quantity (${selectedItem?.unit || 'Qty'})`} required><DecimalInput value={qty} onChange={(e) => setQty(e.target.value)} required placeholder="0" /></Field>
              <Field label="Rate (PKR)"><DecimalInput value={rate} onChange={(e) => setRate(e.target.value)} placeholder="0.00" /></Field>
              <Field label="Discount (PKR)"><DecimalInput value={discount} onChange={(e) => setDiscount(e.target.value)} /></Field>
              <Field label="Payment Mode">
                <Select value={paymentMode} onChange={(e) => setPaymentMode(e.target.value as any)}>
                  <option value="CASH">Cash</option>
                  <option value="CREDIT">Credit (Account Ledger)</option>
                  <option value="BANK">Bank</option>
                </Select>
              </Field>
              <Field label="Customer / Supplier Account">
                <Select value={accountId} onChange={(e) => setAccountId(e.target.value)}>
                  <option value="">{paymentMode === 'CREDIT' ? 'Select party account…' : 'Walk-in / Optional'}</option>
                  {parties.map((a) => (
                    <option key={a.id} value={a.id}>{a.name} ({a.type})</option>
                  ))}
                </Select>
              </Field>
              <Field label="Remarks / Bill #" className="sm:col-span-2 lg:col-span-4">
                <Input value={remarks} onChange={(e) => setRemarks(e.target.value)} placeholder="Optional bill reference or note" />
              </Field>
            </div>

            {/* Live Automatic Calculator Bar */}
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border bg-primary/5 px-4 py-3 text-sm">
              <div className="flex flex-wrap gap-5">
                <div><span className="block text-[10px] uppercase text-muted-foreground">Qty × Rate</span><strong className="tabular-nums">Rs {fmtMoney(gross.toFixed(2))}</strong></div>
                <div><span className="block text-[10px] uppercase text-muted-foreground">Net Total</span><strong className="text-base text-primary tabular-nums">Rs {fmtMoney(net.toFixed(2))}</strong></div>
                {selectedItem && (
                  <div>
                    <span className="block text-[10px] uppercase text-muted-foreground">Live Stock Preview</span>
                    <strong className={cn('tabular-nums', newStock.lt(0) ? 'text-destructive' : 'text-emerald-600')}>
                      {fmtQty(currStock.toFixed(3), 2)} → {fmtQty(newStock.toFixed(3), 2)} {selectedItem.unit}
                    </strong>
                  </div>
                )}
              </div>
              <div className="flex gap-2">
                <Button type="button" variant="outline" onClick={() => setMode('none')}>Cancel</Button>
                <Button type="submit" loading={busy} disabled={newStock.lt(0)}>Save &amp; Post</Button>
              </div>
            </div>
          </form>
        </Card>
      )}

      <Card className="p-3">
        <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder={isParts ? 'Search by item name, SKU, part number, brand or category…' : 'Search by product name, SKU, brand or category…'} className="max-w-md" />
      </Card>

      <Card className="overflow-auto">
        <table className="w-full text-sm">
          <thead className="bg-muted/70 text-xs uppercase text-muted-foreground">
            <tr>
              <th className="px-3 py-2.5 text-left">Item</th>
              <th className="px-3 py-2.5 text-left">{isParts ? 'Part # / Rack' : 'Category'}</th>
              <th className="px-3 py-2.5 text-right">Stock IN</th>
              <th className="px-3 py-2.5 text-right">Stock OUT</th>
              <th className="px-3 py-2.5 text-right">Current Stock</th>
              <th className="px-3 py-2.5 text-right">Sale Rate</th>
              <th className="px-3 py-2.5 text-right">Stock Value</th>
            </tr>
          </thead>
          <tbody>
            {filteredItems.map((i) => (
              <tr key={i.id} className="border-t hover:bg-muted/30">
                <td className="px-3 py-2.5 font-medium">
                  <div>{i.name}</div>
                  <div className="text-[11px] font-normal text-muted-foreground">{i.sku}{i.brand ? ` · ${i.brand}` : ''}{i.vehicleModel ? ` · ${i.vehicleModel}` : ''}</div>
                </td>
                <td className="px-3 py-2.5 text-xs text-muted-foreground">
                  {isParts ? `${i.partNo || '—'}${i.rackLocation ? ` · Rack ${i.rackLocation}` : ''}` : i.category}
                </td>
                <td className="px-3 py-2.5 text-right tabular-nums text-emerald-600">{fmtQty(i.totalIn, 2)}</td>
                <td className="px-3 py-2.5 text-right tabular-nums text-amber-600">{fmtQty(i.totalOut, 2)}</td>
                <td className="px-3 py-2.5 text-right tabular-nums font-bold">
                  {fmtQty(i.stockQty, 2)} <span className="text-xs font-normal text-muted-foreground">{i.unit}</span>
                  {i.lowStock && <Badge variant="destructive" className="ml-1.5 text-[10px]">Low</Badge>}
                </td>
                <td className="px-3 py-2.5 text-right tabular-nums">Rs {fmtMoney(i.sellingRate)}</td>
                <td className="px-3 py-2.5 text-right tabular-nums font-medium">Rs {fmtMoney(i.stockValue)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {!filteredItems.length && <EmptyState icon={Package} title="No inventory items yet" description="Click 'New Item' to add your products or materials." />}
      </Card>

      <Card className="overflow-auto">
        <div className="border-b px-4 py-3 text-sm font-semibold">Recent Stock Movements</div>
        <table className="w-full text-sm">
          <thead className="bg-muted/70 text-xs uppercase text-muted-foreground">
            <tr>
              <th className="px-3 py-2 text-left">Date</th>
              <th className="px-3 py-2 text-left">Doc</th>
              <th className="px-3 py-2 text-left">Type</th>
              <th className="px-3 py-2 text-left">Item</th>
              <th className="px-3 py-2 text-left">Party</th>
              <th className="px-3 py-2 text-right">Qty</th>
              <th className="px-3 py-2 text-right">Rate</th>
              <th className="px-3 py-2 text-right">Total</th>
              <th className="px-3 py-2" />
            </tr>
          </thead>
          <tbody>
            {moves.data?.map((m) => {
              const isIn = ['OPENING', 'IN', 'ADJUST_IN', 'PRODUCE_IN'].includes(m.kind);
              return (
                <tr key={m.id} className="border-t">
                  <td className="px-3 py-2 text-xs">{fmtDate(m.businessDate)}</td>
                  <td className="px-3 py-2 text-xs font-mono">{m.docNo}</td>
                  <td className="px-3 py-2"><Badge variant={isIn ? 'default' : 'secondary'}>{m.kind.replace('_', ' ')}</Badge></td>
                  <td className="px-3 py-2">{m.item.name}</td>
                  <td className="px-3 py-2 text-xs text-muted-foreground">{m.account?.name || m.paymentMode || '—'}</td>
                  <td className="px-3 py-2 text-right tabular-nums">{fmtQty(m.quantity, 2)} {m.item.unit}</td>
                  <td className="px-3 py-2 text-right tabular-nums">{fmtMoney(m.rate)}</td>
                  <td className="px-3 py-2 text-right tabular-nums font-semibold">Rs {fmtMoney(m.amount)}</td>
                  <td className="px-3 py-2 text-right">
                    {canDelete && (
                      <button type="button" onClick={() => deleteMove(m)} className="text-muted-foreground hover:text-destructive" title="Reverse entry">
                        <Trash2 className="size-3.5" />
                      </button>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
        {!moves.data?.length && <EmptyState title="No stock movements recorded yet" />}
      </Card>
    </div>
  );
}

/* ─────────────────────────── ACCOUNTS PANEL ─────────────────────────── */

export function AccountsPanel({
  companyId,
  branchId,
  canDelete,
}: {
  companyId: string;
  branchId?: string;
  canDelete: boolean;
}) {
  const qc = useQueryClient();
  const accounts = useQuery({
    queryKey: ['biz-accounts', companyId],
    queryFn: () => api.get<AccountRow[]>(`/organizations/companies/${companyId}/accounts`, undefined, { noStation: true }),
  });

  const [selectedId, setSelectedId] = React.useState<string | null>(null);
  const [adding, setAdding] = React.useState(false);
  const [search, setSearch] = React.useState('');

  // New Account
  const [accName, setAccName] = React.useState('');
  const [accType, setAccType] = React.useState('CUSTOMER');
  const [phone, setPhone] = React.useState('');
  const [openingDebit, setOpeningDebit] = React.useState('0');
  const [openingCredit, setOpeningCredit] = React.useState('0');
  const [busy, setBusy] = React.useState(false);

  // Quick Entry
  const [entryCat, setEntryCat] = React.useState<'PAYMENT_IN' | 'PAYMENT_OUT' | 'SALE' | 'PURCHASE' | 'EXPENSE' | 'TRANSFER'>('PAYMENT_IN');
  const [entryDate, setEntryDate] = React.useState(todayKhi());
  const [entryAmount, setEntryAmount] = React.useState('');
  const [entryDesc, setEntryDesc] = React.useState('');
  const [counterId, setCounterId] = React.useState('');

  const detail = useQuery({
    queryKey: ['biz-account-detail', companyId, selectedId],
    queryFn: () => api.get<{ account: AccountRow; lines: { id: string; docNo: string; businessDate: string; category: string; description: string; debit: string; credit: string; runningBalance: string; side: string }[] }>(
      `/organizations/companies/${companyId}/accounts/${selectedId}`,
      undefined,
      { noStation: true },
    ),
    enabled: !!selectedId,
  });

  async function refresh() {
    await Promise.all([
      qc.invalidateQueries({ queryKey: ['biz-accounts', companyId] }),
      qc.invalidateQueries({ queryKey: ['biz-account-detail', companyId] }),
      qc.invalidateQueries({ queryKey: ['biz-dashboard', companyId] }),
      qc.invalidateQueries({ queryKey: ['organizations-hub'] }),
    ]);
  }

  async function saveAccount(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      await api.post(
        `/organizations/companies/${companyId}/accounts`,
        { name: accName.trim(), type: accType, phone: phone.trim() || undefined, openingDebit: openingDebit || '0', openingCredit: openingCredit || '0' },
        { noStation: true },
      );
      toast.success('Account created');
      setAccName(''); setPhone(''); setOpeningDebit('0'); setOpeningCredit('0'); setAdding(false);
      await refresh();
    } catch { /* api toast */ } finally { setBusy(false); }
  }

  async function postEntry(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedId) return;
    setBusy(true);
    try {
      await api.post(
        `/organizations/companies/${companyId}/ledger`,
        { branchId, accountId: selectedId, counterAccountId: counterId || undefined, businessDate: entryDate, category: entryCat, amount: entryAmount, description: entryDesc.trim() },
        { noStation: true },
      );
      toast.success('Entry posted & balances updated');
      setEntryAmount(''); setEntryDesc('');
      await refresh();
    } catch { /* api toast */ } finally { setBusy(false); }
  }

  async function deleteDoc(docNo: string) {
    if (!window.confirm(`Reverse voucher ${docNo}?`)) return;
    try {
      await api.del(`/organizations/companies/${companyId}/ledger/${docNo}`, { noStation: true });
      toast.success(`${docNo} reversed`);
      await refresh();
    } catch { /* api toast */ }
  }

  if (selectedId && detail.data) {
    const acc = detail.data.account;
    const isDrEntry = ['SALE', 'PAYMENT_OUT', 'EXPENSE', 'TRANSFER'].includes(entryCat);
    const previewBal = D(acc.balance).plus(isDrEntry ? D(entryAmount || 0) : D(entryAmount || 0).neg());
    return (
      <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-lg font-bold tracking-tight">{acc.name}</h2>
            <p className="text-xs text-muted-foreground">{acc.code} · {acc.type}{acc.phone ? ` · ${acc.phone}` : ''}</p>
          </div>
          <div className="flex gap-2">
            <Button size="sm" variant="outline" onClick={() => setSelectedId(null)}><ArrowLeft className="size-4" /> All Accounts</Button>
            <Button size="sm" variant="outline" onClick={() => window.print()}><Printer className="size-4" /> Print</Button>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <Card className="p-4"><p className="text-xs text-muted-foreground">Total Debits</p><p className="mt-1 text-xl font-bold tabular-nums text-amber-600">Rs {fmtMoney(acc.totalDebit)}</p></Card>
          <Card className="p-4"><p className="text-xs text-muted-foreground">Total Credits</p><p className="mt-1 text-xl font-bold tabular-nums text-emerald-600">Rs {fmtMoney(acc.totalCredit)}</p></Card>
          <Card className="p-4"><p className="text-xs text-muted-foreground">Net Balance</p><p className={cn('mt-1 text-xl font-bold tabular-nums', acc.side === 'DR' ? 'text-destructive' : acc.side === 'CR' ? 'text-emerald-600' : '')}>{fmtSide(acc.absBalance, acc.side)}</p></Card>
          <Card className="p-4"><p className="text-xs text-muted-foreground">Entries</p><p className="mt-1 text-xl font-bold tabular-nums">{detail.data.lines.length}</p></Card>
        </div>

        <Card className="border-primary/30 p-4">
          <h3 className="mb-3 text-sm font-semibold">Quick Entry (Auto Debit / Credit)</h3>
          <form onSubmit={postEntry} className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
            <Field label="Type">
              <Select value={entryCat} onChange={(e) => setEntryCat(e.target.value as any)}>
                <option value="PAYMENT_IN">Receive Payment (Credit)</option>
                <option value="PAYMENT_OUT">Pay Out (Debit)</option>
                <option value="SALE">Add Bill / Charge (Debit)</option>
                <option value="PURCHASE">Supplier Bill (Credit)</option>
                <option value="EXPENSE">Expense (Debit)</option>
                <option value="TRANSFER">Cash ↔ Bank Transfer</option>
              </Select>
            </Field>
            <Field label="Date" required><Input type="date" value={entryDate} onChange={(e) => setEntryDate(e.target.value)} required /></Field>
            <Field label="Amount (PKR)" required><DecimalInput value={entryAmount} onChange={(e) => setEntryAmount(e.target.value)} required placeholder="0.00" /></Field>
            <Field label="Via Account (Optional)">
              <Select value={counterId} onChange={(e) => setCounterId(e.target.value)}>
                <option value="">Auto (Cash / Sales / Purchases)</option>
                {accounts.data?.filter((a) => a.id !== acc.id).map((a) => (
                  <option key={a.id} value={a.id}>{a.name} ({a.type})</option>
                ))}
              </Select>
            </Field>
            <Field label="Description" required><Input value={entryDesc} onChange={(e) => setEntryDesc(e.target.value)} required placeholder="Cash received / Bill #12" /></Field>
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-primary/5 px-3 py-2 text-xs sm:col-span-2 lg:col-span-5">
              <span>Live Balance After Entry: <strong className="tabular-nums text-primary">{fmtSide(previewBal.abs().toFixed(2), previewBal.gt(0) ? 'DR' : previewBal.lt(0) ? 'CR' : 'NIL')}</strong></span>
              <Button type="submit" size="sm" loading={busy}>Post Entry</Button>
            </div>
          </form>
        </Card>

        <Card className="overflow-auto">
          <table className="w-full text-sm">
            <thead className="bg-muted/70 text-xs uppercase text-muted-foreground">
              <tr>
                <th className="px-3 py-2 text-left">Date</th>
                <th className="px-3 py-2 text-left">Doc</th>
                <th className="px-3 py-2 text-left">Type</th>
                <th className="px-3 py-2 text-left">Description</th>
                <th className="px-3 py-2 text-right">Debit</th>
                <th className="px-3 py-2 text-right">Credit</th>
                <th className="px-3 py-2 text-right">Balance</th>
                <th className="px-3 py-2" />
              </tr>
            </thead>
            <tbody>
              {detail.data.lines.map((l) => (
                <tr key={l.id} className="border-t">
                  <td className="px-3 py-2 text-xs">{fmtDate(l.businessDate)}</td>
                  <td className="px-3 py-2 text-xs font-mono">{l.docNo}</td>
                  <td className="px-3 py-2"><Badge variant="outline">{l.category}</Badge></td>
                  <td className="px-3 py-2">{l.description}</td>
                  <td className="px-3 py-2 text-right tabular-nums text-amber-700">{D(l.debit).gt(0) ? fmtMoney(l.debit) : '—'}</td>
                  <td className="px-3 py-2 text-right tabular-nums text-emerald-700">{D(l.credit).gt(0) ? fmtMoney(l.credit) : '—'}</td>
                  <td className="px-3 py-2 text-right tabular-nums font-semibold">{fmtSide(D(l.runningBalance).abs().toFixed(2), l.side)}</td>
                  <td className="px-3 py-2 text-right">
                    {canDelete && (
                      <button type="button" onClick={() => deleteDoc(l.docNo)} className="text-muted-foreground hover:text-destructive" title="Reverse">
                        <Trash2 className="size-3.5" />
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {!detail.data.lines.length && <EmptyState icon={BookOpen} title="No transactions in this account yet" />}
        </Card>
      </div>
    );
  }

  const list = accounts.data ?? [];
  let cashBank = D(0), rec = D(0), pay = D(0);
  for (const a of list) {
    const b = D(a.balance);
    if (a.type === 'CASH' || a.type === 'BANK') cashBank = cashBank.plus(b);
    else if (a.type === 'CUSTOMER' || a.type === 'CLIENT') { if (b.gt(0)) rec = rec.plus(b); else pay = pay.plus(b.abs()); }
    else if (['SUPPLIER', 'SUBCONTRACTOR', 'LABOUR', 'EQUIPMENT'].includes(a.type)) { if (b.lt(0)) pay = pay.plus(b.abs()); else rec = rec.plus(b); }
  }
  const filtered = list.filter((a) => `${a.name} ${a.code} ${a.type} ${a.phone ?? ''}`.toLowerCase().includes(search.toLowerCase()));

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-bold tracking-tight">Accounts &amp; Party Ledgers</h2>
          <p className="text-xs text-muted-foreground">Track each account&apos;s total debits, total credits, and current balance.</p>
        </div>
        <Button size="sm" onClick={() => setAdding(!adding)}><Plus className="size-4" /> New Account</Button>
      </div>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Card className="p-4"><p className="text-xs text-muted-foreground">Cash &amp; Bank</p><p className="mt-1 text-xl font-bold tabular-nums text-primary">Rs {fmtMoney(cashBank.toFixed(2))}</p></Card>
        <Card className="p-4"><p className="text-xs text-muted-foreground">Receivables</p><p className="mt-1 text-xl font-bold tabular-nums text-emerald-600">Rs {fmtMoney(rec.toFixed(2))}</p></Card>
        <Card className="p-4"><p className="text-xs text-muted-foreground">Payables</p><p className="mt-1 text-xl font-bold tabular-nums text-amber-600">Rs {fmtMoney(pay.toFixed(2))}</p></Card>
        <Card className="p-4"><p className="text-xs text-muted-foreground">Net Position</p><p className="mt-1 text-xl font-bold tabular-nums">Rs {fmtMoney(cashBank.plus(rec).minus(pay).toFixed(2))}</p></Card>
      </div>

      {adding && (
        <Card className="border-primary/40 p-5 shadow-md">
          <form onSubmit={saveAccount} className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
            <Field label="Account / Party Name" required><Input value={accName} onChange={(e) => setAccName(e.target.value)} required autoFocus placeholder="e.g. Ali Motors" /></Field>
            <Field label="Account Type">
              <Select value={accType} onChange={(e) => setAccType(e.target.value)}>
                {['CUSTOMER', 'SUPPLIER', 'CLIENT', 'SUBCONTRACTOR', 'LABOUR', 'EQUIPMENT', 'CASH', 'BANK', 'EXPENSE', 'INCOME', 'EQUITY'].map((t) => (
                  <option key={t} value={t}>{t}</option>
                ))}
              </Select>
            </Field>
            <Field label="Phone"><Input value={phone} onChange={(e) => setPhone(e.target.value)} /></Field>
            <Field label="Opening Debit"><DecimalInput value={openingDebit} onChange={(e) => setOpeningDebit(e.target.value)} /></Field>
            <Field label="Opening Credit"><DecimalInput value={openingCredit} onChange={(e) => setOpeningCredit(e.target.value)} /></Field>
            <div className="flex gap-2 sm:col-span-2 lg:col-span-5">
              <Button type="submit" loading={busy}>Create Account</Button>
              <Button type="button" variant="outline" onClick={() => setAdding(false)}>Cancel</Button>
            </div>
          </form>
        </Card>
      )}

      <Card className="p-3"><Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search account name, code, type or phone…" className="max-w-md" /></Card>

      <Card className="overflow-auto">
        <table className="w-full text-sm">
          <thead className="bg-muted/70 text-xs uppercase text-muted-foreground">
            <tr>
              <th className="px-3 py-2.5 text-left">Account</th>
              <th className="px-3 py-2.5 text-left">Type</th>
              <th className="px-3 py-2.5 text-right">Total Debits</th>
              <th className="px-3 py-2.5 text-right">Total Credits</th>
              <th className="px-3 py-2.5 text-right">Net Balance</th>
              <th className="px-3 py-2.5" />
            </tr>
          </thead>
          <tbody>
            {filtered.map((a) => (
              <tr key={a.id} className="border-t hover:bg-muted/30">
                <td className="px-3 py-2.5 font-medium">
                  <button type="button" onClick={() => setSelectedId(a.id)} className="text-left text-primary hover:underline">{a.name}</button>
                  <div className="text-[11px] font-normal text-muted-foreground">{a.code}{a.phone ? ` · ${a.phone}` : ''}</div>
                </td>
                <td className="px-3 py-2.5"><Badge variant={a.isSystem ? 'outline' : 'secondary'}>{a.type}</Badge></td>
                <td className="px-3 py-2.5 text-right tabular-nums text-amber-700">{fmtMoney(a.totalDebit)}</td>
                <td className="px-3 py-2.5 text-right tabular-nums text-emerald-700">{fmtMoney(a.totalCredit)}</td>
                <td className={cn('px-3 py-2.5 text-right tabular-nums font-bold', a.side === 'DR' ? 'text-primary' : a.side === 'CR' ? 'text-emerald-600' : 'text-muted-foreground')}>
                  {fmtSide(a.absBalance, a.side)}
                </td>
                <td className="px-3 py-2.5 text-right">
                  <Button size="sm" variant="ghost" onClick={() => setSelectedId(a.id)}><BookOpen className="size-4" /> Ledger</Button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </Card>
    </div>
  );
}

/* ─────────────────────────── POS / COUNTER SALE PANEL ─────────────────────────── */

export function PosPanel({ companyId, branchId }: { companyId: string; branchId?: string }) {
  const qc = useQueryClient();
  const items = useQuery({
    queryKey: ['biz-items', companyId],
    queryFn: () => api.get<ItemRow[]>(`/organizations/companies/${companyId}/items`, undefined, { noStation: true }),
  });
  const accounts = useQuery({
    queryKey: ['biz-accounts', companyId],
    queryFn: () => api.get<AccountRow[]>(`/organizations/companies/${companyId}/accounts`, undefined, { noStation: true }),
  });

  const [lines, setLines] = React.useState<{ itemId: string; name: string; unit: string; quantity: string; rate: string }[]>([]);
  const [pickId, setPickId] = React.useState('');
  const [pickQty, setPickQty] = React.useState('1');
  const [discount, setDiscount] = React.useState('0');
  const [paid, setPaid] = React.useState('');
  const [paymentMode, setPaymentMode] = React.useState<'CASH' | 'CREDIT' | 'BANK'>('CASH');
  const [customerId, setCustomerId] = React.useState('');
  const [remarks, setRemarks] = React.useState('');
  const [busy, setBusy] = React.useState(false);

  function addLine() {
    const it = items.data?.find((i) => i.id === pickId);
    if (!it) return toast.error('Select a part first');
    setLines((prev) => [...prev, { itemId: it.id, name: it.name, unit: it.unit, quantity: pickQty || '1', rate: it.sellingRate }]);
    setPickId(''); setPickQty('1');
  }

  const subtotal = lines.reduce((acc, l) => acc.plus(D(l.quantity || 0).times(D(l.rate || 0))), D(0));
  const net = subtotal.minus(D(discount || 0));
  const change = D(paid || 0).minus(net);

  async function submitBill() {
    if (!lines.length) return toast.error('Add at least one item to the bill');
    setBusy(true);
    try {
      const res = await api.post<{ docNo: string; total: string }>(
        `/organizations/companies/${companyId}/pos-bill`,
        {
          branchId,
          businessDate: todayKhi(),
          paymentMode,
          customerAccountId: customerId || undefined,
          discount: discount || '0',
          remarks: remarks.trim() || undefined,
          lines: lines.map((l) => ({ itemId: l.itemId, quantity: l.quantity, rate: l.rate })),
        },
        { noStation: true },
      );
      toast.success(`Bill ${res.docNo} posted · Total Rs ${fmtMoney(res.total)}`);
      setLines([]); setDiscount('0'); setPaid(''); setRemarks('');
      await Promise.all([
        qc.invalidateQueries({ queryKey: ['biz-items', companyId] }),
        qc.invalidateQueries({ queryKey: ['biz-moves', companyId] }),
        qc.invalidateQueries({ queryKey: ['biz-accounts', companyId] }),
        qc.invalidateQueries({ queryKey: ['biz-dashboard', companyId] }),
      ]);
    } catch { /* api toast */ } finally { setBusy(false); }
  }

  const customers = (accounts.data ?? []).filter((a) => a.type === 'CUSTOMER');

  return (
    <div className="grid gap-4 lg:grid-cols-3">
      <Card className="space-y-4 p-5 lg:col-span-2">
        <div>
          <h2 className="text-lg font-bold tracking-tight">Counter Sale / POS Bill Calculator</h2>
          <p className="text-xs text-muted-foreground">Auto stock deduct + auto Accounts ledger posting on bill completion.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Select value={pickId} onChange={(e) => setPickId(e.target.value)} className="min-w-52 flex-1">
            <option value="">Choose spare part / item…</option>
            {items.data?.map((i) => (
              <option key={i.id} value={i.id}>{i.name}{i.partNo ? ` (${i.partNo})` : ''} — Stock: {fmtQty(i.stockQty, 2)} · Rs {fmtMoney(i.sellingRate)}</option>
            ))}
          </Select>
          <DecimalInput value={pickQty} onChange={(e) => setPickQty(e.target.value)} className="w-24" placeholder="Qty" />
          <Button type="button" onClick={addLine}><Plus className="size-4" /> Add</Button>
        </div>
        <div className="overflow-auto rounded-lg border">
          <table className="w-full text-sm">
            <thead className="bg-muted/70 text-xs uppercase text-muted-foreground">
              <tr>
                <th className="px-3 py-2 text-left">Item</th>
                <th className="px-3 py-2 text-right">Qty</th>
                <th className="px-3 py-2 text-right">Rate</th>
                <th className="px-3 py-2 text-right">Amount</th>
                <th className="px-3 py-2" />
              </tr>
            </thead>
            <tbody>
              {lines.map((l, idx) => (
                <tr key={idx} className="border-t">
                  <td className="px-3 py-2 font-medium">{l.name}</td>
                  <td className="px-3 py-2 text-right">
                    <Input value={l.quantity} onChange={(e) => setLines((prev) => prev.map((x, i) => i === idx ? { ...x, quantity: e.target.value } : x))} className="ml-auto h-8 w-20 text-right tabular-nums" />
                  </td>
                  <td className="px-3 py-2 text-right">
                    <Input value={l.rate} onChange={(e) => setLines((prev) => prev.map((x, i) => i === idx ? { ...x, rate: e.target.value } : x))} className="ml-auto h-8 w-24 text-right tabular-nums" />
                  </td>
                  <td className="px-3 py-2 text-right font-semibold tabular-nums">Rs {fmtMoney(D(l.quantity || 0).times(D(l.rate || 0)).toFixed(2))}</td>
                  <td className="px-3 py-2 text-right"><button type="button" onClick={() => setLines((prev) => prev.filter((_, i) => i !== idx))} className="text-muted-foreground hover:text-destructive"><Trash2 className="size-4" /></button></td>
                </tr>
              ))}
            </tbody>
          </table>
          {!lines.length && <EmptyState icon={ShoppingCart} title="Bill is empty" description="Pick an item above to start calculating." className="py-8" />}
        </div>
      </Card>

      <Card className="space-y-4 p-5">
        <h3 className="font-semibold">Bill Summary</h3>
        <div className="space-y-2.5">
          <Field label="Payment Mode">
            <Select value={paymentMode} onChange={(e) => setPaymentMode(e.target.value as any)}>
              <option value="CASH">Cash Sale</option>
              <option value="CREDIT">Credit (Customer Account)</option>
              <option value="BANK">Bank / Transfer</option>
            </Select>
          </Field>
          <Field label="Customer Account">
            <Select value={customerId} onChange={(e) => setCustomerId(e.target.value)}>
              <option value="">Walk-in Customer</option>
              {customers.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
            </Select>
          </Field>
          <Field label="Discount (PKR)"><DecimalInput value={discount} onChange={(e) => setDiscount(e.target.value)} /></Field>
          {paymentMode === 'CASH' && <Field label="Cash Received"><DecimalInput value={paid} onChange={(e) => setPaid(e.target.value)} placeholder="0.00" /></Field>}
          <Field label="Note / Vehicle #"><Input value={remarks} onChange={(e) => setRemarks(e.target.value)} placeholder="Optional" /></Field>
        </div>
        <div className="space-y-1.5 rounded-xl bg-muted/60 p-4 text-sm">
          <div className="flex justify-between text-xs text-muted-foreground"><span>Subtotal</span><span className="tabular-nums">Rs {fmtMoney(subtotal.toFixed(2))}</span></div>
          <div className="flex justify-between text-xs text-amber-600"><span>Discount</span><span className="tabular-nums">− Rs {fmtMoney(D(discount || 0).toFixed(2))}</span></div>
          <div className="flex justify-between border-t pt-2 text-lg font-bold"><span>Net Total</span><span className="tabular-nums text-primary">Rs {fmtMoney(net.toFixed(2))}</span></div>
          {D(paid || 0).gt(0) && paymentMode === 'CASH' && (
            <div className={cn('flex justify-between text-xs font-semibold', change.gte(0) ? 'text-emerald-600' : 'text-destructive')}>
              <span>{change.gte(0) ? 'Return Change' : 'Short'}</span>
              <span className="tabular-nums">Rs {fmtMoney(change.abs().toFixed(2))}</span>
            </div>
          )}
        </div>
        <Button className="w-full" size="lg" onClick={submitBill} loading={busy} disabled={!lines.length || net.lte(0)}>
          Complete Bill &amp; Update Stock
        </Button>
      </Card>
    </div>
  );
}

/* ─────────────────────────── JOBS PANEL (CONTRACTOR / ASPHALT) ─────────────────────────── */

export function JobsPanel({
  companyId,
  branchId,
  businessType,
  canDelete,
}: {
  companyId: string;
  branchId?: string;
  businessType: string;
  canDelete: boolean;
}) {
  const qc = useQueryClient();
  const isAsphalt = businessType === 'ASPHALT_PLANT';
  const isContractor = businessType === 'CONTRACTOR';
  const jobs = useQuery({
    queryKey: ['biz-jobs', companyId],
    queryFn: () => api.get<JobRow[]>(`/organizations/companies/${companyId}/jobs`, undefined, { noStation: true }),
  });
  const accounts = useQuery({
    queryKey: ['biz-accounts', companyId],
    queryFn: () => api.get<AccountRow[]>(`/organizations/companies/${companyId}/accounts`, undefined, { noStation: true }),
  });
  const items = useQuery({
    queryKey: ['biz-items', companyId],
    queryFn: () => api.get<ItemRow[]>(`/organizations/companies/${companyId}/items`, undefined, { noStation: true }),
  });

  const [adding, setAdding] = React.useState(false);
  const [selectedId, setSelectedId] = React.useState<string | null>(null);
  const [name, setName] = React.useState('');
  const [location, setLocation] = React.useState('');
  const [mixGrade, setMixGrade] = React.useState('Asphalt Wearing Course');
  const [clientId, setClientId] = React.useState('');
  const [contractValue, setContractValue] = React.useState('');
  const [budgetCost, setBudgetCost] = React.useState('');
  const [targetQty, setTargetQty] = React.useState('');
  const [unitRate, setUnitRate] = React.useState('');
  const [busy, setBusy] = React.useState(false);

  // Entry form
  const [entryType, setEntryType] = React.useState<string>(isAsphalt ? 'PRODUCTION' : 'EXPENSE');
  const [entryDate, setEntryDate] = React.useState(todayKhi());
  const [entryDesc, setEntryDesc] = React.useState('');
  const [entryQty, setEntryQty] = React.useState('1');
  const [entryRate, setEntryRate] = React.useState('');
  const [entryItemId, setEntryItemId] = React.useState('');
  const [entryAccountId, setEntryAccountId] = React.useState('');
  const [entryPayMode, setEntryPayMode] = React.useState<'CASH' | 'CREDIT' | 'BANK'>('CREDIT');

  const liveEntryAmt = D(entryQty || 0).times(D(entryRate || 0));

  async function refresh() {
    await Promise.all([
      qc.invalidateQueries({ queryKey: ['biz-jobs', companyId] }),
      qc.invalidateQueries({ queryKey: ['biz-items', companyId] }),
      qc.invalidateQueries({ queryKey: ['biz-accounts', companyId] }),
      qc.invalidateQueries({ queryKey: ['biz-dashboard', companyId] }),
      qc.invalidateQueries({ queryKey: ['organizations-hub'] }),
    ]);
  }

  async function createJob(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      const row = await api.post<JobRow>(
        `/organizations/companies/${companyId}/jobs`,
        {
          branchId,
          kind: isAsphalt ? 'BATCH_MIX' : 'PROJECT',
          name: name.trim(),
          location: location.trim() || undefined,
          mixGrade: isAsphalt ? mixGrade : undefined,
          clientAccountId: clientId || undefined,
          contractValue: contractValue || '0',
          budgetCost: budgetCost || '0',
          targetQty: targetQty || '0',
          unitRate: unitRate || '0',
          startDate: todayKhi(),
        },
        { noStation: true },
      );
      toast.success(isAsphalt ? 'Batch order created' : isContractor ? 'Site / project created' : 'Project created');
      setName(''); setLocation(''); setContractValue(''); setBudgetCost(''); setTargetQty(''); setUnitRate('');
      setAdding(false);
      setSelectedId(row.id);
      await refresh();
    } catch { /* api toast */ } finally { setBusy(false); }
  }

  async function addEntry(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedId) return;
    setBusy(true);
    try {
      await api.post(
        `/organizations/companies/${companyId}/jobs/${selectedId}/entries`,
        {
          entryType,
          businessDate: entryDate,
          description: entryDesc.trim(),
          quantity: entryQty || '1',
          unit: isAsphalt ? 'Ton' : undefined,
          rate: entryRate || '0',
          itemId: businessType === 'SERVICES' ? undefined : entryItemId || undefined,
          accountId: entryAccountId || undefined,
          paymentMode: entryPayMode,
        },
        { noStation: true },
      );
      toast.success(businessType === 'SERVICES' ? 'Entry recorded and accounts updated' : 'Entry recorded and accounts/stock updated');
      setEntryDesc(''); setEntryQty('1'); setEntryRate(''); setEntryItemId('');
      await refresh();
    } catch { /* api toast */ } finally { setBusy(false); }
  }

  async function deleteEntry(jobId: string, entryId: string) {
    if (!window.confirm('Reverse this entry? Linked stock and ledger entries will also reverse.')) return;
    try {
      await api.del(`/organizations/companies/${companyId}/jobs/${jobId}/entries/${entryId}`, { noStation: true });
      toast.success('Entry reversed');
      await refresh();
    } catch { /* api toast */ }
  }

  const selected = jobs.data?.find((j) => j.id === selectedId) ?? null;
  const clients = (accounts.data ?? []).filter((a) => ['CLIENT', 'CUSTOMER', 'SUBCONTRACTOR', 'LABOUR', 'EQUIPMENT', 'SUPPLIER'].includes(a.type));

  if (selected) {
    return (
      <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-lg font-bold tracking-tight">{selected.name}</h2>
            <p className="text-xs text-muted-foreground">{selected.code}{selected.location ? ` · ${selected.location}` : ''}{selected.mixGrade ? ` · ${selected.mixGrade}` : ''}</p>
          </div>
          <Button size="sm" variant="outline" onClick={() => setSelectedId(null)}><ArrowLeft className="size-4" /> All {isAsphalt ? 'Batches' : isContractor ? 'Sites' : 'Projects'}</Button>
        </div>

        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          {isAsphalt ? (
            <>
              <Card className="p-4"><p className="text-xs text-muted-foreground">Target Tons</p><p className="mt-1 text-xl font-bold tabular-nums">{fmtQty(selected.targetQty, 2)} T</p></Card>
              <Card className="p-4"><p className="text-xs text-muted-foreground">Produced</p><p className="mt-1 text-xl font-bold tabular-nums text-primary">{fmtQty(selected.totals.produced, 2)} T</p></Card>
              <Card className="p-4"><p className="text-xs text-muted-foreground">Dispatched</p><p className="mt-1 text-xl font-bold tabular-nums text-emerald-600">{fmtQty(selected.totals.dispatched, 2)} T</p></Card>
              <Card className="p-4"><p className="text-xs text-muted-foreground">Total Cost</p><p className="mt-1 text-xl font-bold tabular-nums text-amber-600">Rs {fmtMoney(selected.totals.cost)}</p></Card>
            </>
          ) : (
            <>
              <Card className="p-4"><p className="text-xs text-muted-foreground">Contract Value</p><p className="mt-1 text-xl font-bold tabular-nums">Rs {fmtMoney(selected.contractValue)}</p></Card>
              <Card className="p-4"><p className="text-xs text-muted-foreground">Billed / Received</p><p className="mt-1 text-xl font-bold tabular-nums text-primary">Rs {fmtMoney(selected.totals.billed)}</p><p className="text-[11px] text-muted-foreground">Rec: Rs {fmtMoney(selected.totals.received)}</p></Card>
              <Card className="p-4"><p className="text-xs text-muted-foreground">Total {isContractor ? 'Site' : 'Project'} Cost</p><p className="mt-1 text-xl font-bold tabular-nums text-amber-600">Rs {fmtMoney(selected.totals.cost)}</p></Card>
              <Card className="p-4"><p className="text-xs text-muted-foreground">Profit (Billed − Cost)</p><p className={cn('mt-1 text-xl font-bold tabular-nums', D(selected.totals.profit).gte(0) ? 'text-emerald-600' : 'text-destructive')}>Rs {fmtMoney(selected.totals.profit)}</p></Card>
            </>
          )}
        </div>

        <Card className="border-primary/30 p-4">
          <h3 className="mb-3 text-sm font-semibold">Add {isAsphalt ? 'Production / Dispatch / Cost' : isContractor ? 'Site Entry (Bill, Payment, Labour, Material, Expense)' : 'Project Entry (Bill, Payment, Cost)'}</h3>
          <form onSubmit={addEntry} className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <Field label="Entry Type">
              <Select value={entryType} onChange={(e) => setEntryType(e.target.value)}>
                {isAsphalt ? (
                  <>
                    <option value="PRODUCTION">Production Batch (Add Tons)</option>
                    <option value="DISPATCH">Dispatch to Site / Client</option>
                    <option value="PAYMENT">Payment Received</option>
                    <option value="MATERIAL">Raw Material Used</option>
                    <option value="EXPENSE">Plant Expense (Diesel/Gas/Maint)</option>
                  </>
                ) : (
                  <>
                    <option value="EXPENSE">{isContractor ? 'Site' : 'Project'} Expense</option>
                    <option value="LABOUR">Labour / Wages</option>
                    {businessType !== 'SERVICES' && <option value="MATERIAL">Material Cost</option>}
                    {businessType !== 'SERVICES' && <option value="EQUIPMENT">Equipment / Machinery Rent</option>}
                    <option value="BILL">Client Bill (Invoice)</option>
                    <option value="PAYMENT">Client Payment Received</option>
                  </>
                )}
              </Select>
            </Field>
            <Field label="Date" required><Input type="date" value={entryDate} onChange={(e) => setEntryDate(e.target.value)} required /></Field>
            <Field label="Quantity"><DecimalInput value={entryQty} onChange={(e) => setEntryQty(e.target.value)} /></Field>
            <Field label="Rate / Amount (PKR)" required><DecimalInput value={entryRate} onChange={(e) => setEntryRate(e.target.value)} required placeholder="0.00" /></Field>
            {businessType !== 'SERVICES' && <Field label="Link Inventory Item (Optional)">
              <Select value={entryItemId} onChange={(e) => setEntryItemId(e.target.value)}>
                <option value="">None</option>
                {items.data?.map((i) => <option key={i.id} value={i.id}>{i.name} ({fmtQty(i.stockQty, 2)} {i.unit})</option>)}
              </Select>
            </Field>}
            <Field label="Party Account (Optional)">
              <Select value={entryAccountId} onChange={(e) => setEntryAccountId(e.target.value)}>
                <option value="">Default / Client</option>
                {clients.map((a) => <option key={a.id} value={a.id}>{a.name} ({a.type})</option>)}
              </Select>
            </Field>
            <Field label="Payment Mode">
              <Select value={entryPayMode} onChange={(e) => setEntryPayMode(e.target.value as any)}>
                <option value="CREDIT">Credit (Account Ledger)</option>
                <option value="CASH">Cash</option>
                <option value="BANK">Bank</option>
              </Select>
            </Field>
            <Field label="Description" required><Input value={entryDesc} onChange={(e) => setEntryDesc(e.target.value)} required placeholder={isAsphalt ? 'Truck # / Mix details' : 'Work detail / bill ref'} /></Field>
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-primary/5 px-3 py-2 text-xs sm:col-span-2 lg:col-span-4">
              <span>Auto Calculated Amount: <strong className="text-sm text-primary tabular-nums">Rs {fmtMoney(liveEntryAmt.toFixed(2))}</strong></span>
              <Button type="submit" size="sm" loading={busy}>Save Entry</Button>
            </div>
          </form>
        </Card>

        <Card className="overflow-auto">
          <table className="w-full text-sm">
            <thead className="bg-muted/70 text-xs uppercase text-muted-foreground">
              <tr>
                <th className="px-3 py-2 text-left">Date</th>
                <th className="px-3 py-2 text-left">Type</th>
                <th className="px-3 py-2 text-left">Description</th>
                <th className="px-3 py-2 text-right">Qty</th>
                <th className="px-3 py-2 text-right">Rate</th>
                <th className="px-3 py-2 text-right">Amount</th>
                <th className="px-3 py-2" />
              </tr>
            </thead>
            <tbody>
              {selected.entries.map((e) => (
                <tr key={e.id} className="border-t">
                  <td className="px-3 py-2 text-xs">{fmtDate(e.businessDate)}</td>
                  <td className="px-3 py-2"><Badge variant="outline">{e.entryType}</Badge></td>
                  <td className="px-3 py-2">{e.description}</td>
                  <td className="px-3 py-2 text-right tabular-nums">{fmtQty(e.quantity, 2)}</td>
                  <td className="px-3 py-2 text-right tabular-nums">{fmtMoney(e.rate)}</td>
                  <td className="px-3 py-2 text-right tabular-nums font-semibold">Rs {fmtMoney(e.amount)}</td>
                  <td className="px-3 py-2 text-right">
                    {canDelete && <button type="button" onClick={() => deleteEntry(selected.id, e.id)} className="text-muted-foreground hover:text-destructive"><Trash2 className="size-3.5" /></button>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {!selected.entries.length && <EmptyState title="No entries recorded yet" />}
        </Card>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-bold tracking-tight">{isAsphalt ? 'Asphalt Mix Batches & Dispatch' : isContractor ? 'Sites & Projects' : 'Projects'}</h2>
          <p className="text-xs text-muted-foreground">
            {isAsphalt
              ? 'Batch mix production, raw material consumption, tonnage dispatch & customer billing.'
              : isContractor ? 'Track each site’s contract value, bills, labour, materials, equipment costs, and profit.' : 'Track project bills, payments, costs, and profit.'}
          </p>
        </div>
        <Button size="sm" onClick={() => setAdding(!adding)}><Plus className="size-4" /> New {isAsphalt ? 'Batch / Order' : isContractor ? 'Site / Project' : 'Project'}</Button>
      </div>

      {adding && (
        <Card className="border-primary/40 p-5 shadow-md">
          <form onSubmit={createJob} className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            <Field label={isAsphalt ? 'Batch / Order Name' : isContractor ? 'Site / Project Name' : 'Project Name'} required><Input value={name} onChange={(e) => setName(e.target.value)} required autoFocus /></Field>
            <Field label={isAsphalt ? 'Delivery Site / Road' : 'Location'}><Input value={location} onChange={(e) => setLocation(e.target.value)} /></Field>
            <Field label="Client Account">
              <Select value={clientId} onChange={(e) => setClientId(e.target.value)}>
                <option value="">Optional</option>
                {clients.map((a) => <option key={a.id} value={a.id}>{a.name} ({a.type})</option>)}
              </Select>
            </Field>
            {isAsphalt ? (
              <>
                <Field label="Mix Grade"><Input value={mixGrade} onChange={(e) => setMixGrade(e.target.value)} /></Field>
                <Field label="Target Quantity (Tons)"><DecimalInput value={targetQty} onChange={(e) => setTargetQty(e.target.value)} /></Field>
                <Field label="Rate per Ton (PKR)"><DecimalInput value={unitRate} onChange={(e) => setUnitRate(e.target.value)} /></Field>
              </>
            ) : (
              <>
                <Field label="Contract Value (PKR)"><DecimalInput value={contractValue} onChange={(e) => setContractValue(e.target.value)} /></Field>
                <Field label="Budget Cost (PKR)"><DecimalInput value={budgetCost} onChange={(e) => setBudgetCost(e.target.value)} /></Field>
              </>
            )}
            <div className="flex gap-2 sm:col-span-2 lg:col-span-3">
              <Button type="submit" loading={busy}>Create</Button>
              <Button type="button" variant="outline" onClick={() => setAdding(false)}>Cancel</Button>
            </div>
          </form>
        </Card>
      )}

      <div className="grid gap-4 md:grid-cols-2">
        {jobs.data?.map((j) => (
          <Card key={j.id} className="cursor-pointer p-5 transition hover:border-primary hover:shadow-md" onClick={() => setSelectedId(j.id)}>
            <div className="flex items-start justify-between gap-2">
              <div className="flex items-center gap-3">
                <span className="flex size-10 items-center justify-center rounded-xl bg-primary/10 text-primary">
                  {isAsphalt ? <Factory className="size-5" /> : <HardHat className="size-5" />}
                </span>
                <div>
                  <h3 className="font-bold">{j.name}</h3>
                  <p className="text-xs text-muted-foreground">{j.code}{j.clientAccount ? ` · ${j.clientAccount.name}` : ''}{j.location ? ` · ${j.location}` : ''}</p>
                </div>
              </div>
              <Badge variant="outline">{j.status}</Badge>
            </div>
            <div className="mt-4 grid grid-cols-3 gap-2 rounded-lg bg-muted/50 p-3 text-xs">
              {isAsphalt ? (
                <>
                  <div><div className="text-muted-foreground">Target</div><div className="font-bold tabular-nums">{fmtQty(j.targetQty, 1)} T</div></div>
                  <div><div className="text-muted-foreground">Produced</div><div className="font-bold tabular-nums text-primary">{fmtQty(j.totals.produced, 1)} T</div></div>
                  <div><div className="text-muted-foreground">Dispatched</div><div className="font-bold tabular-nums text-emerald-600">{fmtQty(j.totals.dispatched, 1)} T</div></div>
                </>
              ) : (
                <>
                  <div><div className="text-muted-foreground">Contract</div><div className="font-bold tabular-nums">Rs {fmtMoney(j.contractValue)}</div></div>
                  <div><div className="text-muted-foreground">Cost</div><div className="font-bold tabular-nums text-amber-600">Rs {fmtMoney(j.totals.cost)}</div></div>
                  <div><div className="text-muted-foreground">Profit</div><div className={cn('font-bold tabular-nums', D(j.totals.profit).gte(0) ? 'text-emerald-600' : 'text-destructive')}>Rs {fmtMoney(j.totals.profit)}</div></div>
                </>
              )}
            </div>
          </Card>
        ))}
      </div>
      {!jobs.data?.length && !adding && (
        <Card className="p-8">
          <EmptyState icon={isAsphalt ? Factory : HardHat} title={`No ${isAsphalt ? 'batches' : isContractor ? 'sites' : 'projects'} yet`} description={`Create your first ${isAsphalt ? 'asphalt mix batch' : isContractor ? 'project site' : 'project'} to track costs and profit.`} />
        </Card>
      )}
    </div>
  );
}
