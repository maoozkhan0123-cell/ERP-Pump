'use client';

import * as React from 'react';
import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import { Area, AreaChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { ArrowRight, ArrowUpRight, Banknote, CircleAlert, Clock3, CreditCard, Droplets, Fuel, Package, ShoppingBag, Truck } from 'lucide-react';
import { api } from '@/lib/api';
import { D, fmtDate, fmtMoney, fmtQty } from '@/lib/format';
import { asArray, cn } from '@/lib/utils';
import { EmptyState, ErrorState, Money } from '../common';
import { Badge, Card, CardContent, CardHeader, CardTitle, Skeleton } from '../ui/card';

interface ProductSale { product: string; category: string; quantity: string; liters: string; unit: string; amount: string }
interface Tank { id: string; name: string; product: string; stockQty: string; capacity: string; pct: string }
interface Shift { id: string; name: string; docNo: string; businessDate: string; openedAt: string; status: string }
interface Dashboard {
  date: string;
  today: { salesByProduct: ProductSale[]; totalSales: string };
  shifts: { open: Shift[]; lastClosed: Shift | null };
  cashInHand: string;
  receivables: string;
  payables: string;
  tanks: Tank[];
  lowStock: { id: string; name: string; stockQty: string; reorderLevel: string; unit: string }[];
  salesTrend: { date: string; fuelAmount: string; lubeAmount: string; amount: string; liters: string }[];
}
interface CloseStatus {
  canClose: boolean;
  closed: boolean;
  openShifts: { id: string }[];
  shiftCount: number;
  pumpSalesControl: string;
  cashCount: { total: string } | null;
  cashDifference: string | null;
}

function Metric({ label, value, detail, href, icon: Icon, alert }: { label: string; value: React.ReactNode; detail: string; href: string; icon: React.ElementType; alert?: boolean }) {
  return (
    <Link href={href} className="group flex min-w-0 flex-col rounded-xl border bg-card p-4 shadow-[0_1px_2px_rgba(15,23,42,0.045)] transition-colors hover:border-primary/40 hover:bg-primary-soft/30 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
      <div className="flex items-start justify-between gap-2">
        <span className="text-[13px] font-medium text-muted-foreground">{label}</span>
        <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-primary-soft text-primary"><Icon className="size-4" /></span>
      </div>
      <div className={cn('metric-value mt-2 truncate text-xl font-semibold sm:text-2xl', alert && 'text-destructive')}>{value}</div>
      <div className="mt-1 flex items-center justify-between gap-2 text-xs text-muted-foreground"><span>{detail}</span><ArrowUpRight className="size-3.5 opacity-0 transition-opacity group-hover:opacity-100" /></div>
    </Link>
  );
}

function TankLevel({ tank }: { tank: Tank }) {
  const pct = Math.max(0, Math.min(100, Number(tank.pct) || 0));
  const tone = pct < 15 ? 'bg-destructive' : pct < 30 ? 'bg-warning' : 'bg-primary';
  return (
    <div className="rounded-lg border bg-muted/35 p-3.5">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0"><p className="truncate text-sm font-semibold">{tank.name}</p><p className="truncate text-xs text-muted-foreground">{tank.product}</p></div>
        <Badge variant={pct < 15 ? 'destructive' : pct < 30 ? 'warning' : 'secondary'}>{pct.toFixed(0)}% full</Badge>
      </div>
      <div role="progressbar" aria-label={`${tank.name} book stock fill`} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(pct)} className="mt-3 h-2 overflow-hidden rounded-full bg-border">
        <div className={cn('h-full rounded-full', tone)} style={{ width: `${pct}%` }} />
      </div>
      <div className="mt-2 flex justify-between gap-2 text-xs tabular-nums text-muted-foreground"><span>Book stock {fmtQty(tank.stockQty, 0)} L</span><span>Capacity {fmtQty(tank.capacity, 0)} L</span></div>
    </div>
  );
}

export function PetrolPumpDashboard() {
  const summary = useQuery({ queryKey: ['dashboard'], queryFn: () => api.get<Dashboard>('/dashboard'), refetchInterval: 60_000 });
  const close = useQuery({
    queryKey: ['dashboard', 'day-close', summary.data?.date],
    queryFn: () => api.get<CloseStatus>('/day-close/status', { date: summary.data!.date }),
    enabled: !!summary.data?.date,
    refetchInterval: 60_000,
  });
  if (summary.isLoading) return <div className="space-y-4"><div className="grid grid-cols-2 gap-3 lg:grid-cols-3 2xl:grid-cols-6">{Array.from({ length: 6 }, (_, i) => <Skeleton key={i} className="h-32" />)}</div><Skeleton className="h-64" /></div>;
  if (summary.isError) return <ErrorState error={summary.error} />;
  const d = summary.data!;
  const sales = asArray(d.today?.salesByProduct).filter((item) => !D(item.amount).isZero() || !D(item.quantity ?? item.liters).isZero());
  const fuel = sales.filter((item) => item.category === 'FUEL');
  const lube = sales.filter((item) => item.category === 'LUBRICANT');
  const fuelAmount = fuel.reduce((sum, item) => sum.plus(D(item.amount)), D(0));
  const lubeAmount = lube.reduce((sum, item) => sum.plus(D(item.amount)), D(0));
  const fuelLiters = fuel.reduce((sum, item) => sum.plus(D(item.quantity ?? item.liters)), D(0));
  const tanks = asArray(d.tanks);
  const low = asArray(d.lowStock);
  const open = asArray(d.shifts?.open);
  const trend = asArray(d.salesTrend).map((item) => ({ ...item, label: fmtDate(item.date).slice(0, 5), fuel: Number(item.fuelAmount), lubricant: Number(item.lubeAmount) }));
  const hasTrend = trend.some((item) => item.fuel || item.lubricant);
  const needsSetup = tanks.length === 0 && !hasTrend && sales.length === 0;
  const tasks: { label: string; detail: string; href: string }[] = [];
  if (open.length) tasks.push({ label: `${open.length} shift${open.length === 1 ? '' : 's'} still open`, detail: 'Review readings and handover', href: '/shifts' });
  if (close.data && !D(close.data.pumpSalesControl).isZero()) tasks.push({ label: 'Pump Sales Control is unreconciled', detail: `Difference ${fmtMoney(close.data.pumpSalesControl)} PKR`, href: '/day-close' });
  if (close.data && !close.data.cashCount) tasks.push({ label: 'Physical cash count is missing', detail: 'Count cash before Day Close', href: '/denomination' });
  if (close.data?.cashDifference && !D(close.data.cashDifference).isZero()) tasks.push({ label: 'Cash count differs from cash book', detail: `${fmtMoney(close.data.cashDifference)} PKR difference`, href: '/denomination' });
  for (const tank of tanks.filter((item) => Number(item.pct) < 20).slice(0, 2)) tasks.push({ label: `${tank.name} needs stock review`, detail: `${Number(tank.pct).toFixed(0)}% book fill`, href: '/masters/tanks' });
  if (low.length) tasks.push({ label: `${low.length} lubricant item${low.length === 1 ? '' : 's'} at reorder level`, detail: 'Review inventory', href: '/masters/products' });
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-3 2xl:grid-cols-6">
        <Metric label="Fuel sales" value={<Money v={fuelAmount} />} detail={`${fmtDate(d.date)} · PKR`} href="/meter-reading" icon={Fuel} />
        <Metric label="Lubricant sales" value={<Money v={lubeAmount} />} detail={`${fmtDate(d.date)} · PKR`} href="/lube-sales" icon={ShoppingBag} />
        <Metric label="Fuel volume" value={fmtQty(fuelLiters, 2)} detail={`${fmtDate(d.date)} · liters`} href="/meter-reading" icon={Droplets} />
        <Metric label="Cash in hand" value={<Money v={d.cashInHand} />} detail="Current book balance · PKR" href="/cash-book" icon={Banknote} alert={D(d.cashInHand).isNegative()} />
        <Metric label="Receivables" value={<Money v={d.receivables} />} detail="Customer balances · PKR" href="/khata" icon={CreditCard} />
        <Metric label="Payables" value={<Money v={d.payables} />} detail="Supplier balances · PKR" href="/accounts" icon={Truck} />
      </div>

      {D(d.cashInHand).isNegative() && <div role="alert" className="flex items-start gap-3 rounded-xl border border-destructive/35 bg-destructive/5 px-4 py-3 text-sm"><CircleAlert className="mt-0.5 size-4 shrink-0 text-destructive" /><div><strong className="text-destructive">Cash book balance is negative.</strong> Reconcile opening cash, receipts, payments and bank deposits against the physical count. <Link href="/cash-book" className="font-medium text-primary underline">Open Cash Book</Link></div></div>}

      <div className="grid gap-4 lg:grid-cols-[1.5fr_1fr]">
        <Card><CardHeader className="border-b pb-3"><CardTitle>Cash reconciliation</CardTitle><p className="text-xs text-muted-foreground">Physical count and pump sales control from the current day-close status</p></CardHeader><CardContent className="grid gap-4 pt-4 sm:grid-cols-3"><div><p className="text-xs text-muted-foreground">Cash count</p><p className="mt-1 text-lg font-semibold tabular-nums">{close.data?.cashCount ? <Money v={close.data.cashCount.total} /> : 'Pending'}</p></div><div><p className="text-xs text-muted-foreground">Count difference</p><p className={cn('mt-1 text-lg font-semibold tabular-nums', close.data?.cashDifference && !D(close.data.cashDifference).isZero() && 'text-destructive')}>{close.data?.cashDifference == null ? '—' : <Money v={close.data.cashDifference} />}</p></div><div><p className="text-xs text-muted-foreground">Pump sales control</p><p className={cn('mt-1 text-lg font-semibold tabular-nums', close.data && !D(close.data.pumpSalesControl).isZero() && 'text-destructive')}>{close.data ? <Money v={close.data.pumpSalesControl} /> : '—'}</p></div></CardContent></Card>
        <Card><CardHeader className="border-b pb-3"><CardTitle>Financial overview</CardTitle><p className="text-xs text-muted-foreground">Current station book balances</p></CardHeader><CardContent className="space-y-3 pt-4 text-sm"><div className="flex justify-between gap-3"><span>Cash in hand</span><strong><Money v={d.cashInHand} /></strong></div><div className="flex justify-between gap-3"><span>Customer receivables</span><strong><Money v={d.receivables} /></strong></div><div className="flex justify-between gap-3"><span>Supplier payables</span><strong><Money v={d.payables} /></strong></div><Link href="/accounts" className="inline-flex items-center gap-1 text-xs font-semibold text-primary hover:underline">Open accounts <ArrowRight className="size-3.5" /></Link></CardContent></Card>
      </div>

      {needsSetup && <Card className="border-primary/25 bg-primary-soft/35"><CardContent className="flex flex-wrap items-center justify-between gap-3 py-4"><div><p className="font-semibold">Complete station setup</p><p className="text-sm text-muted-foreground">Products, tanks and nozzles are needed before fuel operations.</p></div><Link href="/setup" className="inline-flex items-center gap-1 text-sm font-medium text-primary hover:underline">Open setup <ArrowRight className="size-4" /></Link></CardContent></Card>}

      <Card className="overflow-hidden">
        <CardHeader className="flex-row items-center justify-between gap-3 border-b pb-3">
          <div><CardTitle>Today&apos;s priority work</CardTitle><p className="mt-0.5 text-[13px] text-muted-foreground">Recorded checks for the current business date</p></div>
          {tasks.length > 0 && <Badge variant="warning">{tasks.length} to review</Badge>}
        </CardHeader>
        <CardContent className="pt-4">
          {tasks.length ? <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-4">{tasks.slice(0, 4).map((task, index) => <Link key={`${task.href}-${index}`} href={task.href} className="group flex min-h-20 items-start gap-2.5 rounded-lg border bg-muted/35 p-3 text-sm transition-colors hover:border-primary/40 hover:bg-primary-soft/40"><CircleAlert className="mt-0.5 size-4 shrink-0 text-warning" /><span className="min-w-0 flex-1"><span className="block font-semibold leading-snug group-hover:text-primary">{task.label}</span><span className="mt-1 block text-xs text-muted-foreground">{task.detail}</span></span><ArrowRight className="mt-0.5 size-3.5 shrink-0 text-muted-foreground" /></Link>)}</div> : <div className="flex flex-wrap items-center justify-between gap-2 text-sm"><span>No issues found in the available checks. Review the full close checklist before closing.</span><Link href="/day-close" className="font-medium text-primary hover:underline">Open Day Close</Link></div>}
          {tasks.length > 4 && <Link href="/day-close" className="mt-3 inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline">Review all checks <ArrowRight className="size-3.5" /></Link>}
        </CardContent>
      </Card>

      <div className="grid gap-4 xl:grid-cols-12">
        <Card className="xl:col-span-8">
          <CardHeader className="flex-row items-center justify-between gap-3 border-b pb-3"><div><CardTitle>Sales performance</CardTitle><p className="mt-0.5 text-xs text-muted-foreground">Posted fuel and lubricant sales · last 30 business dates</p></div><span className="hidden text-xs text-muted-foreground sm:block">PKR</span></CardHeader>
          <CardContent className="h-64 pt-4">
            {hasTrend ? <ResponsiveContainer width="100%" height="100%"><AreaChart data={trend} margin={{ left: 0, right: 8, top: 5, bottom: 0 }}>
              <defs><linearGradient id="pumpFuelArea" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor="var(--color-chart-1)" stopOpacity={0.22} /><stop offset="100%" stopColor="var(--color-chart-1)" stopOpacity={0} /></linearGradient></defs>
              <CartesianGrid strokeDasharray="3 3" stroke="var(--color-border)" vertical={false} />
              <XAxis dataKey="label" tick={{ fontSize: 11, fill: 'var(--color-muted-foreground)' }} tickLine={false} axisLine={false} interval="preserveStartEnd" />
              <YAxis width={52} tick={{ fontSize: 11, fill: 'var(--color-muted-foreground)' }} tickLine={false} axisLine={false} tickFormatter={(value) => Math.abs(value) >= 1e6 ? `${(value / 1e6).toFixed(1)}m` : Math.abs(value) >= 1e3 ? `${(value / 1e3).toFixed(0)}k` : String(value)} />
              <Tooltip contentStyle={{ background: 'var(--color-popover)', border: '1px solid var(--color-border)', borderRadius: 10, fontSize: 12 }} formatter={(value, name) => [`PKR ${fmtMoney(value as number)}`, name === 'fuel' ? 'Fuel' : 'Lubricants']} />
              <Area type="monotone" dataKey="fuel" stroke="var(--color-chart-1)" strokeWidth={2.5} fill="url(#pumpFuelArea)" />
              <Area type="monotone" dataKey="lubricant" stroke="var(--color-chart-2)" strokeWidth={2} fillOpacity={0} />
            </AreaChart></ResponsiveContainer> : <EmptyState icon={Fuel} title="No posted sales in this period" description="Sales will appear after meter readings or lubricant sales are posted." />}
          </CardContent>
          {hasTrend && <div className="flex gap-4 border-t px-4 py-2 text-xs text-muted-foreground"><span><i className="mr-1.5 inline-block size-2 rounded-full bg-chart-1" />Fuel</span><span><i className="mr-1.5 inline-block size-2 rounded-full bg-chart-2" />Lubricants</span></div>}
        </Card>
        <Card className="xl:col-span-4"><CardHeader className="border-b pb-3"><CardTitle>Today by product</CardTitle><p className="text-xs text-muted-foreground">Quantity and revenue by item</p></CardHeader><CardContent className="pt-3">
          {sales.length ? <div className="divide-y">{sales.map((item, index) => <div key={`${item.product}-${index}`} className="flex items-center justify-between gap-3 py-2.5 text-sm"><div className="min-w-0"><p className="truncate font-medium">{item.product}</p><p className="text-xs tabular-nums text-muted-foreground">{fmtQty(item.quantity ?? item.liters)} {item.unit ?? (item.category === 'FUEL' ? 'L' : 'units')}</p></div><span className="shrink-0 font-medium tabular-nums">{fmtMoney(item.amount)}</span></div>)}</div> : <EmptyState icon={Clock3} title="No sales posted today" className="py-8" />}
        </CardContent></Card>
      </div>

      <Card><CardHeader className="flex-row items-center justify-between gap-2 border-b pb-3"><div><CardTitle>Fuel tank monitoring</CardTitle><p className="text-[13px] text-muted-foreground">Calculated book stock · physical dips remain separate</p></div><Link href="/tank-dips" className="text-xs font-medium text-primary hover:underline">View dips</Link></CardHeader><CardContent className="grid gap-3 pt-4 sm:grid-cols-2 xl:grid-cols-3">{tanks.length ? tanks.map((tank) => <TankLevel key={tank.id} tank={tank} />) : <EmptyState icon={Droplets} title="No tanks configured" action={<Link href="/masters/tanks" className="text-xs text-primary hover:underline">Add tanks</Link>} />}</CardContent></Card>

      <div className="grid gap-4 xl:grid-cols-12">
        <Card className="xl:col-span-8"><CardHeader className="flex-row items-center justify-between gap-2 border-b pb-3"><div><CardTitle>Shift workbench</CardTitle><p className="text-xs text-muted-foreground">Current operational handover</p></div><Link href="/shifts" className="text-xs font-medium text-primary hover:underline">All shifts</Link></CardHeader><CardContent className="pt-3">{open.length ? open.map((shift) => <Link key={shift.id} href={`/shifts/${shift.id}`} className="flex flex-wrap items-center justify-between gap-3 rounded-lg border bg-muted/35 px-4 py-3 text-sm hover:border-primary/40"><div><p className="font-semibold">{shift.name} · {shift.docNo}</p><p className="text-xs text-muted-foreground">Business date {fmtDate(shift.businessDate)}</p></div><Badge variant="success">Open</Badge></Link>) : d.shifts?.lastClosed ? <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border px-4 py-3 text-sm"><div><p className="font-medium">No active shift</p><p className="text-xs text-muted-foreground">Last closed: {d.shifts.lastClosed.name} · {d.shifts.lastClosed.docNo}</p></div><Link href="/shifts" className="font-medium text-primary hover:underline">Open shift</Link></div> : <EmptyState icon={Clock3} title="No shifts recorded" action={<Link href="/shifts" className="text-xs text-primary hover:underline">Open a shift</Link>} className="py-5" />}</CardContent></Card>
        <Card className="xl:col-span-4"><CardHeader className="border-b pb-3"><CardTitle>Low-stock lubricants</CardTitle><p className="text-xs text-muted-foreground">At or below reorder level</p></CardHeader><CardContent className="pt-3">{low.length ? <div className="divide-y">{low.slice(0, 6).map((item) => <div key={item.id} className="flex justify-between gap-3 py-2 text-sm"><span className="min-w-0 truncate">{item.name}</span><span className="shrink-0 tabular-nums text-destructive">{fmtQty(item.stockQty, 0)} / {fmtQty(item.reorderLevel, 0)}</span></div>)}</div> : <EmptyState icon={Package} title="No lubricant reorder alerts" className="py-6" />}</CardContent></Card>
      </div>
    </div>
  );
}
