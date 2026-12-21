'use client';

import * as React from 'react';
import { Area, AreaChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { ArrowRight, BookOpen, Factory, HardHat, Package, ShoppingCart, TrendingUp, Wrench } from 'lucide-react';
import { D, fmtDate, fmtMoney, fmtQty } from '@/lib/format';
import { cn } from '@/lib/utils';
import { EmptyState } from '@/components/common';
import { Badge, Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';

type BusinessType = 'AUTO_PARTS' | 'CONTRACTOR' | 'ASPHALT_PLANT' | 'RETAIL' | 'WHOLESALE' | 'SERVICES' | 'PETROL_PUMP';
type Section = 'pos' | 'jobs' | 'inventory' | 'accounts';
type Dashboard = {
  kpis: { cashAndBank: string; receivables: string; payables: string; stockValue: string; itemCount: number; lowStockCount: number; incomeTotal: string; expenseTotal: string; netProfit: string; todaySales: string };
  jobsSummary: { activeCount: number; totalContractValue: string; totalBilled: string; totalCost: string; todayProductionTons: string; todayDispatchedTons: string };
  lowStockItems: { id: string; name: string; stockQty: string; reorderLevel: string; unit: string }[];
  trend: { date: string; sales: string; expense: string }[];
  recentLedger: { id: string; docNo: string; businessDate: string; description: string; debit: string; credit: string; account: { name: string } }[];
};

function Kpi({ label, value, detail, icon: Icon, negative }: { label: string; value: string; detail: string; icon: React.ElementType; negative?: boolean }) {
  return <Card className="p-4"><div className="flex items-start justify-between gap-2"><span className="text-xs font-medium text-muted-foreground">{label}</span><span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-primary-soft text-primary"><Icon className="size-4" /></span></div><p className={cn('metric-value mt-2 truncate text-xl font-semibold sm:text-2xl', negative && 'text-destructive')}>{value}</p><p className="mt-1 text-[11px] text-muted-foreground">{detail}</p></Card>;
}

export function IndustryOverview({ company, data, branchName, onSection, showPos, showJobs, showInventory }: {
  company: { name: string; businessType: BusinessType; currency: string };
  data: Dashboard;
  branchName: string;
  onSection: (section: Section) => void;
  showPos: boolean;
  showJobs: boolean;
  showInventory: boolean;
}) {
  const type = company.businessType;
  const currency = company.currency;
  const money = (value: string) => `${currency} ${fmtMoney(value)}`;
  const showStockPanel = showInventory && type !== 'CONTRACTOR';
  const headings: Record<BusinessType, { eyebrow: string; title: string; description: string }> = {
    PETROL_PUMP: { eyebrow: 'Fuel station', title: 'Pump overview', description: 'Fuel operations and finance' },
    AUTO_PARTS: { eyebrow: 'Auto parts · Wholesale', title: 'Distribution overview', description: 'Sales, stock and customer accounts' },
    ASPHALT_PLANT: { eyebrow: 'Asphalt manufacturing', title: 'Plant overview', description: 'Production, dispatch and material position' },
    CONTRACTOR: { eyebrow: 'Construction · Contracting', title: 'Project overview', description: 'Site costs, billing and project position' },
    RETAIL: { eyebrow: 'Retail', title: 'Store overview', description: 'Sales, stock and cash position' },
    WHOLESALE: { eyebrow: 'Wholesale', title: 'Distribution overview', description: 'Sales, inventory and customer balances' },
    SERVICES: { eyebrow: 'Services', title: 'Service overview', description: 'Project activity and finances' },
  };
  const info = headings[type];
  const metrics = type === 'CONTRACTOR' ? [
    { label: 'Active sites', value: String(data.jobsSummary.activeCount), detail: 'Recorded projects', icon: HardHat },
    { label: 'Contract value', value: money(data.jobsSummary.totalContractValue), detail: 'All recorded projects', icon: BookOpen },
    { label: 'Client billing', value: money(data.jobsSummary.totalBilled), detail: 'Total billed', icon: TrendingUp },
    { label: 'Site cost', value: money(data.jobsSummary.totalCost), detail: 'Total recorded costs', icon: Package },
  ] : type === 'ASPHALT_PLANT' ? [
    { label: 'Production today', value: `${fmtQty(data.jobsSummary.todayProductionTons, 2)} T`, detail: 'Recorded tonnage', icon: Factory },
    { label: 'Dispatched today', value: `${fmtQty(data.jobsSummary.todayDispatchedTons, 2)} T`, detail: 'Recorded tonnage', icon: TrendingUp },
    { label: 'Inventory value', value: money(data.kpis.stockValue), detail: `${data.kpis.itemCount} catalog items`, icon: Package },
    { label: 'Active batches', value: String(data.jobsSummary.activeCount), detail: 'Production records', icon: Factory },
  ] : type === 'SERVICES' ? [
    { label: 'Active projects', value: String(data.jobsSummary.activeCount), detail: 'Recorded jobs', icon: BookOpen },
    { label: 'Income', value: money(data.kpis.incomeTotal), detail: 'Recorded company income', icon: TrendingUp },
    { label: 'Receivables', value: money(data.kpis.receivables), detail: 'Outstanding balances', icon: BookOpen },
    { label: 'Cash & bank', value: money(data.kpis.cashAndBank), detail: 'Book balance', icon: Package, negative: D(data.kpis.cashAndBank).isNegative() },
  ] : [
    { label: 'Sales today', value: money(data.kpis.todaySales), detail: 'Posted sales', icon: ShoppingCart },
    { label: 'Inventory value', value: money(data.kpis.stockValue), detail: `${data.kpis.itemCount} catalog items`, icon: Package },
    { label: 'Receivables', value: money(data.kpis.receivables), detail: 'Customer balances', icon: BookOpen },
    { label: 'Payables', value: money(data.kpis.payables), detail: 'Supplier balances', icon: Wrench },
  ];
  const chart = data.trend.map((row) => ({ date: fmtDate(row.date).slice(0, 5), sales: Number(row.sales), expense: Number(row.expense) }));
  const hasTrend = chart.some((row) => row.sales || row.expense);
  return <div className="space-y-4">
    <div className="flex flex-wrap items-end justify-between gap-3 border-b pb-5">
      <div><p className="section-eyebrow">{info.eyebrow} · {branchName}</p><h1 className="mt-1 text-[26px] font-semibold tracking-tight">{company.name}</h1><p className="mt-1 text-sm text-muted-foreground">{info.title} — {info.description}</p></div>
      <div className="flex flex-wrap gap-2">
        {showPos && <Button size="sm" onClick={() => onSection('pos')}><ShoppingCart /> New sale</Button>}
        {showJobs && <Button size="sm" onClick={() => onSection('jobs')}><HardHat /> {type === 'ASPHALT_PLANT' ? 'Production & dispatch' : 'Projects & sites'}</Button>}
        {showInventory && <Button size="sm" variant="outline" onClick={() => onSection('inventory')}><Package /> Inventory</Button>}
        <Button size="sm" variant="outline" onClick={() => onSection('accounts')}><BookOpen /> Accounts</Button>
      </div>
    </div>
    <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">{metrics.map((metric) => <Kpi key={metric.label} {...metric} />)}</div>
    <div className="grid gap-3 rounded-xl border bg-card p-4 text-xs sm:grid-cols-3">
      <div><span className="text-muted-foreground">Cash & bank</span><p className={cn('metric-value mt-1 text-base font-semibold', D(data.kpis.cashAndBank).isNegative() && 'text-destructive')}>{money(data.kpis.cashAndBank)}</p></div>
      <div><span className="text-muted-foreground">Receivables</span><p className="metric-value mt-1 text-base font-semibold">{money(data.kpis.receivables)}</p></div>
      <div><span className="text-muted-foreground">Payables</span><p className="metric-value mt-1 text-base font-semibold">{money(data.kpis.payables)}</p></div>
    </div>
    <div className="grid gap-4 xl:grid-cols-12">
      <Card className="xl:col-span-8"><CardHeader className="border-b pb-3"><CardTitle>Sales and expenses</CardTitle><p className="text-xs text-muted-foreground">Actual recorded amounts · last 14 days</p></CardHeader><CardContent className="h-60 pt-4">{hasTrend ? <ResponsiveContainer width="100%" height="100%"><AreaChart data={chart}><CartesianGrid strokeDasharray="3 3" stroke="var(--color-border)" vertical={false} /><XAxis dataKey="date" tick={{ fontSize: 11 }} tickLine={false} axisLine={false} /><YAxis tick={{ fontSize: 11 }} tickLine={false} axisLine={false} width={50} /><Tooltip contentStyle={{ borderRadius: 10, border: '1px solid var(--color-border)', background: 'var(--color-popover)' }} formatter={(value) => money(String(value))} /><Area type="monotone" dataKey="sales" stroke="var(--color-chart-1)" fill="var(--color-primary-soft)" strokeWidth={2} name="Sales" /><Area type="monotone" dataKey="expense" stroke="var(--color-chart-3)" fillOpacity={0} strokeWidth={2} name="Expenses" /></AreaChart></ResponsiveContainer> : <EmptyState icon={TrendingUp} title="No sales or expenses in this period" description="The chart updates when transactions are recorded." className="h-full" />}</CardContent></Card>
      <Card className="xl:col-span-4"><CardHeader className="flex-row items-center justify-between gap-2 border-b pb-3"><div><CardTitle>{showStockPanel ? 'Stock attention' : showJobs ? 'Project activity' : 'Financial position'}</CardTitle><p className="text-xs text-muted-foreground">Based on existing records</p></div>{showStockPanel && data.lowStockItems.length > 0 && <Badge variant="warning">{data.lowStockItems.length}</Badge>}</CardHeader><CardContent className="pt-2">{showStockPanel ? data.lowStockItems.length ? <div className="divide-y">{data.lowStockItems.slice(0, 6).map((item) => <div key={item.id} className="flex justify-between gap-2 py-2.5 text-sm"><span className="min-w-0 truncate">{item.name}</span><span className="shrink-0 tabular-nums text-destructive">{fmtQty(item.stockQty, 2)} {item.unit}</span></div>)}</div> : data.kpis.itemCount === 0 ? <EmptyState icon={Package} title="No inventory items recorded" action={<button type="button" onClick={() => onSection('inventory')} className="text-xs text-primary hover:underline">Open inventory</button>} className="py-8" /> : <EmptyState icon={Package} title="No items at reorder level" className="py-8" /> : showJobs ? <div className="space-y-3 pt-3 text-sm"><div className="flex justify-between"><span className="text-muted-foreground">Active projects</span><strong>{data.jobsSummary.activeCount}</strong></div><div className="flex justify-between"><span className="text-muted-foreground">Total billed</span><strong className="tabular-nums">{money(data.jobsSummary.totalBilled)}</strong></div><button type="button" onClick={() => onSection('jobs')} className="flex items-center gap-1 text-xs font-medium text-primary hover:underline">Open projects <ArrowRight className="size-3.5" /></button></div> : <div className="space-y-3 pt-3 text-sm"><div className="flex justify-between"><span className="text-muted-foreground">Income</span><strong className="tabular-nums">{money(data.kpis.incomeTotal)}</strong></div><div className="flex justify-between"><span className="text-muted-foreground">Expenses</span><strong className="tabular-nums">{money(data.kpis.expenseTotal)}</strong></div><button type="button" onClick={() => onSection('accounts')} className="flex items-center gap-1 text-xs font-medium text-primary hover:underline">Open accounts <ArrowRight className="size-3.5" /></button></div>}</CardContent></Card>
    </div>
    <Card className="overflow-hidden"><CardHeader className="flex-row items-center justify-between gap-2 border-b pb-3"><div><CardTitle>Recent account activity</CardTitle><p className="text-xs text-muted-foreground">Posted company ledger entries</p></div><button type="button" onClick={() => onSection('accounts')} className="text-xs font-medium text-primary hover:underline">Open accounts</button></CardHeader><CardContent className="overflow-x-auto p-0">{data.recentLedger.length ? <table className="min-w-full text-[13px]"><thead className="bg-muted text-[11px] uppercase tracking-wide text-muted-foreground"><tr><th className="px-4 py-2.5 text-left">Date</th><th className="px-4 py-2.5 text-left">Reference</th><th className="px-4 py-2.5 text-left">Account</th><th className="px-4 py-2.5 text-left">Description</th><th className="px-4 py-2.5 text-right">Debit</th><th className="px-4 py-2.5 text-right">Credit</th></tr></thead><tbody>{data.recentLedger.slice(0, 6).map((entry) => <tr key={entry.id} className="border-t"><td className="whitespace-nowrap px-4 py-3">{fmtDate(entry.businessDate)}</td><td className="whitespace-nowrap px-4 py-3 text-primary">{entry.docNo}</td><td className="px-4 py-3 font-medium">{entry.account.name}</td><td className="px-4 py-3 text-muted-foreground">{entry.description}</td><td className="px-4 py-3 text-right tabular-nums">{D(entry.debit).gt(0) ? fmtMoney(entry.debit) : '—'}</td><td className="px-4 py-3 text-right tabular-nums">{D(entry.credit).gt(0) ? fmtMoney(entry.credit) : '—'}</td></tr>)}</tbody></table> : <EmptyState title="No ledger activity yet" description="Entries appear here after posting transactions." className="py-8" />}</CardContent></Card>
  </div>;
}
