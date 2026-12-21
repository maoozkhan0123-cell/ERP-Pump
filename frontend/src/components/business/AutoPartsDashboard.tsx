'use client';

import * as React from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { PackagePlus, Plus } from 'lucide-react';
import { api } from '@/lib/api';
import { D, fmtDate, todayKhi } from '@/lib/format';
import { Button } from '@/components/ui/button';
import { Input, Select } from '@/components/ui/input';
import type { DashboardProps, Order } from './dashboard-data';
import { useBusinessAccounts, useBusinessItems, useBusinessOrders, useBusinessStockMoves } from './dashboard-data';
import { Bar, DashboardHeading, DashboardLink, Empty, Metric, Panel, money, qty } from './dashboard-ui';

export function AutoPartsDashboard({ companyId, companyName, currency, branchId, data, onSection }: DashboardProps) {
  const qc = useQueryClient();
  const items = useBusinessItems(companyId);
  const accounts = useBusinessAccounts(companyId);
  const orders = useBusinessOrders(companyId, branchId);
  const moves = useBusinessStockMoves(companyId);
  const [kind, setKind] = React.useState<'SALE' | 'PURCHASE' | null>(null);
  const [accountId, setAccountId] = React.useState('');
  const [itemId, setItemId] = React.useState('');
  const [quantity, setQuantity] = React.useState('1');
  const [rate, setRate] = React.useState('0');
  const [expectedDate, setExpectedDate] = React.useState('');
  const [saving, setSaving] = React.useState(false);
  const activeOrders = (orders.data ?? []).filter((order) => order.status === 'OPEN');
  const salesOrders = activeOrders.filter((order) => order.kind === 'SALE');
  const purchaseOrders = activeOrders.filter((order) => order.kind === 'PURCHASE');
  const customers = (accounts.data ?? []).filter((account) => account.type === 'CUSTOMER' && D(account.balance).gt(0)).sort((a, b) => D(b.balance).minus(a.balance).toNumber());
  const lowItems = (items.data ?? []).filter((item) => item.lowStock);
  const topProducts = (items.data ?? []).map((item) => {
    const sales = (moves.data ?? []).filter((move) => move.item.id === item.id && move.kind === 'OUT' && move.paymentMode !== 'INTERNAL');
    return { ...item, sold: sales.reduce((sum, move) => sum.plus(D(move.quantity)), D(0)), revenue: sales.reduce((sum, move) => sum.plus(D(move.amount)), D(0)) };
  }).sort((a, b) => b.sold.minus(a.sold).toNumber()).slice(0, 5);
  const maxSold = topProducts.reduce((max, item) => Math.max(max, item.sold.toNumber()), 0);
  const selectedItem = items.data?.find((item) => item.id === itemId);
  const availableAccounts = (accounts.data ?? []).filter((account) => kind === 'PURCHASE' ? account.type === 'SUPPLIER' : account.type === 'CUSTOMER');

  async function createOrder(event: React.FormEvent) {
    event.preventDefault();
    if (!kind || !accountId || !selectedItem) return;
    setSaving(true);
    try {
      await api.post(`/organizations/companies/${companyId}/orders`, { branchId, kind, accountId, businessDate: todayKhi(), expectedDate: expectedDate || null, lines: [{ itemId, quantity, unitRate: rate }] }, { noStation: true });
      await qc.invalidateQueries({ queryKey: ['biz-orders', companyId] });
      toast.success(`${kind === 'SALE' ? 'Wholesale' : 'Purchase'} order saved`);
      setKind(null); setAccountId(''); setItemId(''); setQuantity('1'); setRate('0'); setExpectedDate('');
    } catch { /* API reports the error */ } finally { setSaving(false); }
  }

  async function changeStatus(order: Order, status: 'COMPLETED' | 'CANCELLED') {
    try {
      await api.post(`/organizations/companies/${companyId}/orders/${order.id}/status`, { status }, { noStation: true });
      await qc.invalidateQueries({ queryKey: ['biz-orders', companyId] });
      toast.success(`Order ${status.toLowerCase()}. Post sales or stock separately.`);
    } catch { /* API reports the error */ }
  }

  return <div className="space-y-5">
    <DashboardHeading eyebrow="Auto parts · Distribution" title={`${companyName} wholesale desk`} description="Orders, inventory and customer balances from this business's records" action={<div className="flex gap-2"><Button size="sm" onClick={() => setKind('SALE')}><Plus /> Wholesale order</Button><Button size="sm" variant="outline" onClick={() => setKind('PURCHASE')}><PackagePlus /> Purchase order</Button></div>} />
    <div className="grid gap-4 lg:grid-cols-[1.3fr_1fr]">
      <div className="rounded-2xl bg-slate-950 p-6 text-white"><p className="text-xs font-semibold uppercase tracking-[.16em] text-cyan-300">Sales command</p><p className="mt-4 text-3xl font-semibold tracking-tight">{money(currency, data.kpis.todaySales)}</p><p className="mt-1 text-sm text-slate-300">Posted sales today</p><div className="mt-6 grid grid-cols-2 gap-3 border-t border-white/15 pt-4"><div><p className="text-2xl font-semibold">{salesOrders.length}</p><p className="text-xs text-slate-300">Open wholesale orders</p></div><div><p className="text-2xl font-semibold">{purchaseOrders.length}</p><p className="text-xs text-slate-300">Open purchase orders</p></div></div></div>
      <div className="grid grid-cols-2 gap-3"><Metric label="Stock value" value={money(currency, data.kpis.stockValue)} caption="Book valuation" /><Metric label="Customer balances" value={money(currency, data.kpis.receivables)} caption="Receivable" /><Metric label="Low stock" value={lowItems.length} caption="At reorder level" tone={lowItems.length ? 'warning' : 'default'} /><Metric label="Supplier balances" value={money(currency, data.kpis.payables)} caption="Payable" /></div>
    </div>
    {kind && <Panel title={kind === 'SALE' ? 'New wholesale order' : 'New purchase order'} subtitle="An order tracks a commitment. Post the sale or stock receipt separately."><form onSubmit={createOrder} className="grid gap-3 sm:grid-cols-2 lg:grid-cols-6"><Select required value={accountId} onChange={(event) => setAccountId(event.target.value)} aria-label="Account"><option value="">Select {kind === 'SALE' ? 'customer' : 'supplier'}</option>{availableAccounts.map((account) => <option key={account.id} value={account.id}>{account.name}</option>)}</Select><Select required value={itemId} onChange={(event) => { const next = items.data?.find((item) => item.id === event.target.value); setItemId(event.target.value); setRate(next ? (kind === 'SALE' ? next.sellingRate : next.purchaseRate) : '0'); }} aria-label="Item"><option value="">Select item</option>{items.data?.map((item) => <option key={item.id} value={item.id}>{item.name} · {item.sku}</option>)}</Select><Input required type="number" min="0.001" step="0.001" value={quantity} onChange={(event) => setQuantity(event.target.value)} aria-label="Quantity" /><Input required type="number" min="0" step="0.01" value={rate} onChange={(event) => setRate(event.target.value)} aria-label="Unit rate" /><Input type="date" value={expectedDate} onChange={(event) => setExpectedDate(event.target.value)} aria-label="Expected date" /><div className="flex gap-2"><Button type="submit" size="sm" loading={saving}>Save order</Button><Button type="button" size="sm" variant="ghost" onClick={() => setKind(null)}>Cancel</Button></div></form></Panel>}
    <div className="grid gap-4 xl:grid-cols-[1.6fr_1fr]">
      <Panel title="Wholesale orders" subtitle="Open customer commitments" action={<DashboardLink label="Open POS" section="pos" onSection={onSection} />}>
        {orders.isError ? <Empty title="Orders unavailable" detail="Try refreshing this business dashboard." /> : salesOrders.length ? <div className="divide-y">{salesOrders.slice(0, 6).map((order) => <div key={order.id} className="flex flex-wrap items-center justify-between gap-3 py-3 text-sm"><div><p className="font-semibold">{order.code} · {order.account.name}</p><p className="text-xs text-muted-foreground">{order.lines.length} item(s) · {fmtDate(order.businessDate)}{order.expectedDate ? ` · Due ${fmtDate(order.expectedDate)}` : ''}</p></div><div className="flex items-center gap-2"><strong className="tabular-nums">{money(currency, order.total)}</strong><button className="text-xs text-primary hover:underline" onClick={() => changeStatus(order, 'COMPLETED')}>Complete</button></div></div>)}</div> : <Empty title="No open wholesale orders" detail="Create an order to plan fulfilment. Sales are posted in POS." />}
      </Panel>
      <Panel title="Stock intelligence" subtitle="Physical stock position from posted movements" action={<DashboardLink label="Inventory" section="inventory" onSection={onSection} />}>
        {lowItems.length ? <div className="space-y-3">{lowItems.slice(0, 5).map((item) => <div key={item.id} className="rounded-xl bg-amber-50 p-3 text-sm dark:bg-amber-950/20"><div className="flex justify-between gap-2"><strong className="truncate">{item.name}</strong><span className="text-warning">Reorder</span></div><p className="mt-1 text-xs text-muted-foreground">{qty(item.stockQty)} {item.unit} on hand · threshold {qty(item.reorderLevel)}</p></div>)}</div> : <Empty title="No reorder alerts" detail="Items at or below their reorder threshold appear here." />}
      </Panel>
    </div>
    <div className="grid gap-4 xl:grid-cols-3">
      <Panel title="Customer balances" subtitle="Outstanding account balances"><div className="space-y-3">{customers.length ? customers.slice(0, 5).map((account) => <div key={account.id} className="flex justify-between gap-2 border-b pb-3 text-sm last:border-0 last:pb-0"><span className="truncate">{account.name}</span><strong className="tabular-nums">{money(currency, account.balance)}</strong></div>) : <Empty title="No customer balances" detail="Credit sales and receipts populate this list." />}</div></Panel>
      <Panel title="Product performance" subtitle="Posted sale quantities by item">{maxSold > 0 ? <div className="space-y-4">{topProducts.filter((item) => item.sold.gt(0)).map((item) => <div key={item.id}><div className="mb-1 flex justify-between gap-2 text-xs"><span className="truncate font-medium">{item.name}</span><span className="tabular-nums">{qty(item.sold)} {item.unit}</span></div><Bar value={item.sold.div(maxSold).times(100).toNumber()} /></div>)}</div> : <Empty title="No posted product sales" detail="Performance appears after sales are posted." />}</Panel>
      <Panel title="Purchase pipeline" subtitle="Open supplier commitments">{purchaseOrders.length ? <div className="space-y-3">{purchaseOrders.slice(0, 5).map((order) => <div key={order.id} className="flex justify-between gap-2 border-b pb-3 text-sm last:border-0"><div><strong>{order.code}</strong><p className="text-xs text-muted-foreground">{order.account.name}</p></div><span className="tabular-nums">{money(currency, order.total)}</span></div>)}</div> : <Empty title="No open purchase orders" detail="Add a purchase order to track incoming stock." />}</Panel>
    </div>
  </div>;
}
