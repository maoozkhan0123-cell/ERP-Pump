'use client';
import * as React from 'react';
import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import { Area, AreaChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { Clock, Droplets, PackageX, TrendingUp } from 'lucide-react';
import { api } from '@/lib/api';
import { D, fmtDate, fmtMoney, fmtQty } from '@/lib/format';
import { asArray, cn, pick } from '@/lib/utils';
import { Card, CardContent, CardHeader, CardTitle, Skeleton } from '../ui/card';
import { EmptyState, ErrorState, Money, Stat } from '../common';
import { shiftLabel } from '@/lib/queries';

interface Dashboard {
  today: { salesByProduct: { product: any; liters: string; amount: string }[]; totalSales: string };
  shifts: { open: any[]; lastClosed: any };
  cashInHand: string;
  receivables: string;
  payables?: string;
  tanks: { id: string; name: string; product: any; stockQty: string; capacity: string; pct: string | number }[];
  lowStock: any[];
  salesTrend: { date: string; amount: string; liters: string }[];
}

function TankGauge({ t }: { t: Dashboard['tanks'][number] }) {
  const pctRaw = t.pct ?? (D(t.capacity).isZero() ? 0 : D(t.stockQty).div(t.capacity).times(100));
  const pct = Math.max(0, Math.min(100, D(pctRaw as any).toDecimalPlaces(1).toNumber()));
  const color = pct < 15 ? 'bg-destructive' : pct < 30 ? 'bg-warning' : 'bg-primary';
  return (
    <div className="flex items-center gap-3">
      <div className="relative h-16 w-9 shrink-0 overflow-hidden rounded-md border-2 border-border bg-muted">
        <div className={cn('absolute inset-x-0 bottom-0 transition-all', color)} style={{ height: `${pct}%` }} />
      </div>
      <div className="min-w-0 text-sm">
        <div className="truncate font-medium">{t.name}</div>
        <div className="text-xs text-muted-foreground">{typeof t.product === 'string' ? t.product : pick(t, 'product.name')}</div>
        <div className="tabular-nums">
          <span className="font-semibold">{pct.toFixed(1)}%</span>{' '}
          <span className="text-xs text-muted-foreground">
            {fmtQty(t.stockQty, 0)} / {fmtQty(t.capacity, 0)} L
          </span>
        </div>
      </div>
    </div>
  );
}

export function DashboardSummary() {
  const q = useQuery({ queryKey: ['dashboard'], queryFn: () => api.get<Dashboard>('/dashboard'), refetchInterval: 60_000 });
  if (q.isLoading)
    return (
      <div className="grid gap-3 md:grid-cols-4">
        {Array.from({ length: 4 }).map((_, i) => (
          <Skeleton key={i} className="h-20" />
        ))}
        <Skeleton className="h-56 md:col-span-4" />
      </div>
    );
  if (q.isError) return <ErrorState error={q.error} />;
  const d = q.data!;
  const sales = asArray(d.today?.salesByProduct);
  const open = asArray(d.shifts?.open);
  const tanks = asArray<Dashboard['tanks'][number]>(d.tanks);
  const low = asArray(d.lowStock);
  const trend = asArray<Dashboard['salesTrend'][number]>(d.salesTrend).map((r) => ({
    date: fmtDate(r.date).slice(0, 5),
    amount: D(r.amount).toNumber(), // chart rendering only
    liters: D(r.liters).toNumber(),
    raw: r,
  }));
  const hasTrend = trend.some((t) => t.amount !== 0);

  return (
    <div className="space-y-3">
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label="Today's sales" value={<Money v={d.today?.totalSales} />} sub="PKR" />
        <Stat label="Cash in hand" value={<Money v={d.cashInHand} />} sub="PKR" />
        <Stat label="Receivables" value={<Money v={d.receivables} />} sub="Customers" />
        <Stat
          label="Shift status"
          value={open.length ? `${open.length} open` : 'No open shift'}
          tone={open.length ? 'success' : 'warning'}
          sub={open.length ? open.map((s) => shiftLabel(s)).join(', ') : d.shifts?.lastClosed ? `Last closed: ${shiftLabel(d.shifts.lastClosed)}` : undefined}
        />
      </div>
      <div className="grid gap-3 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader className="flex-row items-center justify-between">
            <CardTitle className="flex items-center gap-2">
              <TrendingUp className="size-4 text-primary" /> Sales — last 30 days
            </CardTitle>
          </CardHeader>
          <CardContent className="h-56">
            {hasTrend ? (
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={trend} margin={{ left: 0, right: 8, top: 4, bottom: 0 }}>
                  <defs>
                    <linearGradient id="g1" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0%" stopColor="var(--color-chart-1)" stopOpacity={0.35} />
                      <stop offset="100%" stopColor="var(--color-chart-1)" stopOpacity={0} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid strokeDasharray="3 3" stroke="var(--color-border)" vertical={false} />
                  <XAxis dataKey="date" tick={{ fontSize: 11, fill: 'var(--color-muted-foreground)' }} tickLine={false} axisLine={false} interval="preserveStartEnd" />
                  <YAxis
                    tick={{ fontSize: 11, fill: 'var(--color-muted-foreground)' }}
                    tickLine={false}
                    axisLine={false}
                    width={56}
                    tickFormatter={(v) => (Math.abs(v) >= 1e6 ? `${(v / 1e6).toFixed(1)}M` : Math.abs(v) >= 1e3 ? `${(v / 1e3).toFixed(0)}k` : String(v))}
                  />
                  <Tooltip
                    contentStyle={{ background: 'var(--color-popover)', border: '1px solid var(--color-border)', borderRadius: 6, fontSize: 12 }}
                    formatter={(_v, _n, item: any) => [`Rs ${fmtMoney(item.payload.raw.amount)} · ${fmtQty(item.payload.raw.liters)} L`, 'Sales']}
                  />
                  <Area type="monotone" dataKey="amount" stroke="var(--color-chart-1)" strokeWidth={2} fill="url(#g1)" />
                </AreaChart>
              </ResponsiveContainer>
            ) : (
              <EmptyState icon={TrendingUp} title="No sales in the last 30 days" description="Sales appear here once meter readings and sales are posted." />
            )}
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>Today by product</CardTitle>
          </CardHeader>
          <CardContent>
            {sales.length ? (
              <table className="w-full text-sm">
                <thead>
                  <tr className="text-xs text-muted-foreground">
                    <th className="py-1 text-left font-medium">Product</th>
                    <th className="py-1 text-right font-medium">Liters</th>
                    <th className="py-1 text-right font-medium">Amount</th>
                  </tr>
                </thead>
                <tbody>
                  {sales.map((s: any, i) => (
                    <tr key={i} className="border-t">
                      <td className="py-1">{typeof s.product === 'string' ? s.product : pick(s, 'product.name', 'name')}</td>
                      <td className="py-1 text-right tabular-nums">{fmtQty(s.liters)}</td>
                      <td className="py-1 text-right tabular-nums">{fmtMoney(s.amount)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : (
              <EmptyState icon={Clock} title="No sales posted today" className="py-6" />
            )}
          </CardContent>
        </Card>
      </div>
      <div className="grid gap-3 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Droplets className="size-4 text-primary" /> Tank levels
            </CardTitle>
          </CardHeader>
          <CardContent>
            {tanks.length ? (
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
                {tanks.map((t) => (
                  <TankGauge key={t.id} t={t} />
                ))}
              </div>
            ) : (
              <EmptyState icon={Droplets} title="No tanks configured" action={<Link className="text-sm text-primary hover:underline" href="/masters/tanks">Add tanks</Link>} className="py-6" />
            )}
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <PackageX className="size-4 text-destructive" /> Low-stock lubricants
            </CardTitle>
          </CardHeader>
          <CardContent>
            {low.length ? (
              <ul className="space-y-1 text-sm">
                {low.map((p: any, i) => (
                  <li key={p.id ?? i} className="flex justify-between gap-2 border-b py-1 last:border-0">
                    <span className="truncate">{p.name ?? pick(p, 'product.name')}</span>
                    <span className="tabular-nums text-destructive">
                      {fmtQty(p.stockQty, 0)}
                      {p.reorderLevel !== undefined && <span className="text-xs text-muted-foreground"> / {fmtQty(p.reorderLevel, 0)}</span>}
                    </span>
                  </li>
                ))}
              </ul>
            ) : (
              <EmptyState icon={PackageX} title="All lubricants above reorder level" className="py-6" />
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
