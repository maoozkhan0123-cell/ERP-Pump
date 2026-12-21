'use client';

import { Factory, Truck, Gauge } from 'lucide-react';
import { D, fmtDate } from '@/lib/format';
import type { DashboardProps } from './dashboard-data';
import { useBusinessJobs, useBusinessStockMoves } from './dashboard-data';
import { Bar, DashboardHeading, DashboardLink, Empty, Metric, Panel, money, pct, qty } from './dashboard-ui';

export function AsphaltPlantDashboard({ companyId, companyName, currency, data, onSection }: DashboardProps) {
  const jobs = useBusinessJobs(companyId);
  const moves = useBusinessStockMoves(companyId);
  const batches = (jobs.data ?? []).filter((job) => job.kind === 'BATCH_MIX');
  const production = batches.reduce((sum, job) => sum.plus(D(job.totals.produced)), D(0));
  const dispatched = batches.reduce((sum, job) => sum.plus(D(job.totals.dispatched)), D(0));
  const cost = batches.reduce((sum, job) => sum.plus(D(job.totals.cost)), D(0));
  const costPerTon = production.gt(0) ? cost.div(production) : D(0);
  const queue = batches.filter((job) => D(job.totals.produced).gt(D(job.totals.dispatched)) && job.status !== 'CANCELLED');
  const materialMap = new Map<string, { name: string; unit: string; quantity: ReturnType<typeof D>; amount: ReturnType<typeof D> }>();
  for (const move of moves.data ?? []) {
    if (move.kind !== 'PRODUCE_OUT' || move.status !== 'POSTED') continue;
    const entry = materialMap.get(move.item.id) ?? { name: move.item.name, unit: move.item.unit, quantity: D(0), amount: D(0) };
    entry.quantity = entry.quantity.plus(D(move.quantity)); entry.amount = entry.amount.plus(D(move.amount)); materialMap.set(move.item.id, entry);
  }
  const materials = [...materialMap.values()].sort((a, b) => b.amount.minus(a.amount).toNumber()).slice(0, 6);
  const maxMaterial = materials.reduce((max, item) => Math.max(max, item.amount.toNumber()), 0);
  const dayMap = new Map<string, { produced: ReturnType<typeof D>; dispatched: ReturnType<typeof D> }>();
  for (const batch of batches) for (const entry of batch.entries) {
    if (entry.entryType !== 'PRODUCTION' && entry.entryType !== 'DISPATCH') continue;
    const bucket = dayMap.get(entry.businessDate) ?? { produced: D(0), dispatched: D(0) };
    if (entry.entryType === 'PRODUCTION') bucket.produced = bucket.produced.plus(D(entry.quantity)); else bucket.dispatched = bucket.dispatched.plus(D(entry.quantity));
    dayMap.set(entry.businessDate, bucket);
  }
  const days = [...dayMap.entries()].sort(([a], [b]) => a.localeCompare(b)).slice(-7);
  const maxDay = days.reduce((max, [, row]) => Math.max(max, row.produced.toNumber(), row.dispatched.toNumber()), 0);
  return <div className="space-y-5">
    <DashboardHeading eyebrow="Asphalt · Production control" title={`${companyName} overview`} description="Batch output, raw materials, dispatch and cost from posted production records" action={<button className="inline-flex items-center gap-2 rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground" onClick={() => onSection('jobs')}><Factory className="size-4" /> Batch workbench</button>} />
    <div className="grid gap-4 lg:grid-cols-[1.7fr_1fr]">
      <div className="relative overflow-hidden rounded-2xl bg-teal-950 p-6 text-white"><div className="relative z-10"><p className="text-xs font-bold uppercase tracking-[.18em] text-teal-200">Production today</p><p className="mt-5 text-4xl font-semibold tracking-tight">{qty(data.jobsSummary.todayProductionTons, 2)} <span className="text-lg font-normal text-teal-200">tons</span></p><div className="mt-6 grid grid-cols-3 gap-3 border-t border-white/20 pt-4"><div><p className="text-xl font-semibold">{qty(data.jobsSummary.todayDispatchedTons, 2)}</p><p className="text-xs text-teal-200">Dispatched today</p></div><div><p className="text-xl font-semibold">{batches.filter((job) => job.status === 'ACTIVE').length}</p><p className="text-xs text-teal-200">Active batches</p></div><div><p className="text-xl font-semibold">{queue.length}</p><p className="text-xs text-teal-200">Ready for dispatch</p></div></div></div><Factory className="absolute -right-6 -top-10 size-48 text-white/5" /></div>
      <div className="grid grid-cols-2 gap-3"><Metric label="Cost per ton" value={production.gt(0) ? money(currency, costPerTon.toFixed(2)) : '—'} caption="Recorded batch costs ÷ tons produced" /><Metric label="Material stock" value={money(currency, data.kpis.stockValue)} caption="Book inventory value" /><Metric label="All production" value={`${qty(production, 2)} T`} caption="Posted batch tonnage" /><Metric label="All dispatch" value={`${qty(dispatched, 2)} T`} caption="Posted dispatch tonnage" /></div>
    </div>
    <div className="grid gap-4 xl:grid-cols-[1.4fr_1fr]">
      <Panel title="Production analytics" subtitle="Recorded output and dispatch by business date" action={<span className="text-xs text-muted-foreground">Last 7 recorded dates</span>}>
        {days.length ? <div className="space-y-4">{days.map(([date, row]) => <div key={date} className="grid grid-cols-[4.5rem_1fr_5rem] items-center gap-3 text-xs"><span className="text-muted-foreground">{fmtDate(date).slice(0, 6)}</span><div className="space-y-1"><Bar value={maxDay ? row.produced.div(maxDay).times(100).toNumber() : 0} tone="bg-teal-500" /><Bar value={maxDay ? row.dispatched.div(maxDay).times(100).toNumber() : 0} tone="bg-orange-400" /></div><span className="text-right tabular-nums">{qty(row.produced)} T</span></div>)}<div className="flex gap-4 pt-1 text-xs text-muted-foreground"><span><i className="mr-1 inline-block size-2 rounded-full bg-teal-500" />Produced</span><span><i className="mr-1 inline-block size-2 rounded-full bg-orange-400" />Dispatched</span></div></div> : <Empty title="No production entries" detail="Post batch production to see daily throughput." />}
      </Panel>
      <Panel title="Material consumption" subtitle="Raw materials issued to production" action={<DashboardLink label="Inventory" section="inventory" onSection={onSection} />}>
        {materials.length ? <div className="space-y-4">{materials.map((item) => <div key={item.name}><div className="mb-1 flex justify-between gap-3 text-xs"><span className="truncate font-medium">{item.name}</span><span className="tabular-nums">{qty(item.quantity)} {item.unit}</span></div><Bar value={maxMaterial ? item.amount.div(maxMaterial).times(100).toNumber() : 0} tone="bg-teal-500" /><p className="mt-1 text-right text-[11px] text-muted-foreground">{money(currency, item.amount.toFixed(2))}</p></div>)}</div> : <Empty title="No raw material issues" detail="Material usage appears when a batch consumes inventory." />}
      </Panel>
    </div>
    <Panel title="Batch monitoring" subtitle="Target, recorded output and dispatch by batch" action={<DashboardLink label="All batches" section="jobs" onSection={onSection} />}>
      {batches.length ? <div className="overflow-x-auto"><table className="w-full min-w-[650px] text-left text-sm"><thead className="text-xs text-muted-foreground"><tr><th className="pb-3 font-medium">Batch</th><th className="pb-3 font-medium">Grade</th><th className="pb-3 font-medium">Output vs target</th><th className="pb-3 text-right font-medium">Cost / ton</th><th className="pb-3 text-right font-medium">Status</th></tr></thead><tbody className="divide-y">{batches.slice(0, 8).map((job) => <tr key={job.id}><td className="py-3"><strong>{job.code}</strong><p className="max-w-44 truncate text-xs text-muted-foreground">{job.name}</p></td><td className="py-3">{job.mixGrade || '—'}</td><td className="w-52 py-3 pr-4"><div className="mb-1 flex justify-between text-xs"><span>{qty(job.totals.produced)} T</span><span className="text-muted-foreground">{qty(job.targetQty)} T</span></div><Bar value={pct(job.totals.produced, job.targetQty)} tone="bg-teal-500" /></td><td className="py-3 text-right tabular-nums">{D(job.totals.produced).gt(0) ? money(currency, D(job.totals.cost).div(job.totals.produced).toFixed(2)) : '—'}</td><td className="py-3 text-right">{job.status}</td></tr>)}</tbody></table></div> : <Empty title="No batches recorded" detail="Create a batch in the production workbench." />}
    </Panel>
    <div className="grid gap-4 lg:grid-cols-[1.5fr_1fr]">
      <Panel title="Dispatch queue" subtitle="Produced quantity awaiting a recorded dispatch" action={<DashboardLink label="Record dispatch" section="jobs" onSection={onSection} />}>{queue.length ? <div className="grid gap-3 sm:grid-cols-2">{queue.slice(0, 6).map((job) => <div key={job.id} className="flex items-start gap-3 rounded-xl border bg-muted/25 p-3"><Truck className="mt-0.5 size-4 text-primary" /><div><strong className="text-sm">{job.code} · {job.name}</strong><p className="mt-1 text-xs text-muted-foreground">{qty(D(job.totals.produced).minus(job.totals.dispatched).toFixed(3))} T awaiting dispatch</p></div></div>)}</div> : <Empty title="Dispatch queue clear" detail="No produced batch quantity is awaiting dispatch." />}</Panel>
      <Panel title="Cost control" subtitle="Recorded batch expense against output"><div className="flex items-start gap-4"><Gauge className="size-8 text-primary" /><div><p className="text-2xl font-semibold tabular-nums">{money(currency, cost.toFixed(2))}</p><p className="mt-1 text-xs text-muted-foreground">Total posted batch costs across {batches.length} batches</p></div></div><div className="mt-5 border-t pt-4 text-sm"><div className="flex justify-between"><span className="text-muted-foreground">Average cost / ton</span><strong>{production.gt(0) ? money(currency, costPerTon.toFixed(2)) : '—'}</strong></div></div></Panel>
    </div>
  </div>;
}
