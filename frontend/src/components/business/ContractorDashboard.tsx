'use client';

import * as React from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { HardHat, Pencil, ReceiptText } from 'lucide-react';
import { api } from '@/lib/api';
import { D } from '@/lib/format';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import type { DashboardProps, Job } from './dashboard-data';
import { useBusinessJobs } from './dashboard-data';
import { Bar, DashboardHeading, DashboardLink, Empty, Metric, Panel, money, pct } from './dashboard-ui';

export function ContractorDashboard({ companyId, companyName, currency, data, onSection }: DashboardProps) {
  const qc = useQueryClient();
  const jobs = useBusinessJobs(companyId);
  const projects = (jobs.data ?? []).filter((job) => job.kind === 'PROJECT');
  const active = projects.filter((job) => job.status === 'ACTIVE');
  const [editing, setEditing] = React.useState<Job | null>(null);
  const [progress, setProgress] = React.useState('0');
  const [saving, setSaving] = React.useState(false);
  const totalBudget = projects.reduce((sum, job) => sum.plus(D(job.budgetCost)), D(0));
  const totalCost = projects.reduce((sum, job) => sum.plus(D(job.totals.cost)), D(0));
  const totalBilled = projects.reduce((sum, job) => sum.plus(D(job.totals.billed)), D(0));
  const totalReceived = projects.reduce((sum, job) => sum.plus(D(job.totals.received)), D(0));
  const profit = totalBilled.minus(totalCost);
  const billedPct = pct(totalBilled.toString(), data.jobsSummary.totalContractValue);

  async function saveProgress(event: React.FormEvent) {
    event.preventDefault();
    if (!editing) return;
    setSaving(true);
    try {
      await api.post(`/organizations/companies/${companyId}/jobs/${editing.id}/progress`, { progressPct: progress }, { noStation: true });
      await qc.invalidateQueries({ queryKey: ['biz-jobs', companyId] });
      setEditing(null);
      toast.success('Project progress updated');
    } catch { /* API reports the error */ } finally { setSaving(false); }
  }

  return <div className="space-y-5">
    <DashboardHeading eyebrow="Construction · Project control" title={`${companyName} project portfolio`} description="Progress, costs, billing and margin from this business's project books" action={<Button size="sm" onClick={() => onSection('jobs')}><HardHat /> Open project workbench</Button>} />
    <div className="grid gap-4 xl:grid-cols-[1.1fr_2fr]">
      <div className="rounded-2xl bg-indigo-950 p-6 text-white"><p className="text-xs font-bold uppercase tracking-[.18em] text-indigo-200">Portfolio position</p><p className="mt-5 text-4xl font-semibold">{active.length}<span className="ml-2 text-base font-normal text-indigo-200">active projects</span></p><div className="mt-7 border-t border-white/20 pt-4"><p className="text-xs text-indigo-200">Contract value</p><p className="mt-1 text-2xl font-semibold tabular-nums">{money(currency, data.jobsSummary.totalContractValue)}</p></div></div>
      <div className="grid grid-cols-2 gap-3"><Metric label="Approved budgets" value={money(currency, totalBudget.toFixed(2))} caption="Recorded budgets" /><Metric label="Actual cost" value={money(currency, totalCost.toFixed(2))} caption="Posted site costs" tone={totalCost.gt(totalBudget) && totalBudget.gt(0) ? 'danger' : 'default'} /><Metric label="Client billing" value={money(currency, totalBilled.toFixed(2))} caption="Posted invoices" /><Metric label="Billed margin" value={money(currency, profit.toFixed(2))} caption="Billing minus posted cost" tone={profit.lt(0) ? 'danger' : 'success'} /></div>
    </div>
    <div className="grid gap-4 xl:grid-cols-[1.7fr_1fr]">
      <Panel title="Project portfolio" subtitle="Progress is entered by staff; financial amounts come from posted entries" action={<DashboardLink label="Manage projects" section="jobs" onSection={onSection} />}>
        {jobs.isError ? <Empty title="Projects unavailable" detail="Try refreshing the dashboard." /> : projects.length ? <div className="space-y-3">{projects.slice(0, 8).map((job) => <div key={job.id} className="rounded-xl border bg-muted/20 p-3.5"><div className="flex flex-wrap items-start justify-between gap-3"><div className="min-w-0"><p className="truncate text-sm font-semibold">{job.code} · {job.name}</p><p className="mt-0.5 text-xs text-muted-foreground">{job.clientAccount?.name || 'No client assigned'} · {job.status.toLowerCase()}</p></div><button type="button" className="inline-flex items-center gap-1 text-xs font-semibold text-primary hover:underline" onClick={() => { setEditing(job); setProgress(job.progressPct ?? '0'); }}><Pencil className="size-3" /> Update progress</button></div><div className="mt-3 flex items-center gap-3"><div className="min-w-0 flex-1"><Bar value={Number(job.progressPct ?? 0)} tone="bg-indigo-500" /></div><span className="w-14 text-right text-xs font-semibold tabular-nums">{job.progressPct == null ? 'Unset' : `${Number(job.progressPct).toFixed(0)}%`}</span></div><div className="mt-3 flex justify-between gap-3 text-xs text-muted-foreground"><span>Budget {money(currency, job.budgetCost)}</span><span>Actual {money(currency, job.totals.cost)}</span></div></div>)}</div> : <Empty title="No project records" detail="Create a project in the workbench to build the portfolio." />}
      </Panel>
      <Panel title="Budget versus actual" subtitle="Cost consumed against each recorded budget">{projects.length ? <div className="space-y-5">{projects.slice(0, 6).map((job) => { const use = pct(job.totals.cost, job.budgetCost); const over = D(job.budgetCost).gt(0) && D(job.totals.cost).gt(D(job.budgetCost)); return <div key={job.id}><div className="mb-1 flex justify-between gap-2 text-xs"><span className="truncate font-medium">{job.name}</span><span className={over ? 'font-semibold text-destructive' : 'text-muted-foreground'}>{D(job.budgetCost).gt(0) ? `${use.toFixed(0)}%` : 'No budget'}</span></div><Bar value={use} tone={over ? 'bg-destructive' : 'bg-indigo-500'} /><div className="mt-1 flex justify-between text-[11px] text-muted-foreground"><span>{money(currency, job.totals.cost)} spent</span><span>{money(currency, job.budgetCost)} budget</span></div></div>; })}</div> : <Empty title="No budgets to compare" detail="Set project budgets and post costs to see variance." />}</Panel>
    </div>
    {editing && <Panel title={`Update progress · ${editing.code}`} subtitle="Enter the verified physical completion percentage. This does not change billing or cost."><form onSubmit={saveProgress} className="flex flex-wrap items-end gap-3"><label className="text-xs font-medium">Completion %<Input type="number" min="0" max="100" step="0.01" required value={progress} onChange={(event) => setProgress(event.target.value)} className="mt-1 w-32" /></label><Button type="submit" size="sm" loading={saving}>Save progress</Button><Button type="button" size="sm" variant="ghost" onClick={() => setEditing(null)}>Cancel</Button></form></Panel>}
    <div className="grid gap-4 lg:grid-cols-[1fr_1fr]">
      <Panel title="Billing and collections" subtitle="Posted client bills and receipts" action={<DashboardLink label="Accounts" section="accounts" onSection={onSection} />}><div className="grid grid-cols-2 gap-4"><div><p className="text-xs text-muted-foreground">Billed</p><p className="mt-1 text-xl font-semibold tabular-nums">{money(currency, totalBilled.toFixed(2))}</p></div><div><p className="text-xs text-muted-foreground">Received</p><p className="mt-1 text-xl font-semibold tabular-nums">{money(currency, totalReceived.toFixed(2))}</p></div></div><div className="mt-5"><div className="mb-1 flex justify-between text-xs"><span>Contract value billed</span><strong>{billedPct.toFixed(0)}%</strong></div><Bar value={billedPct} tone="bg-indigo-500" /></div><p className="mt-4 text-xs text-muted-foreground">Outstanding billed amount: {money(currency, totalBilled.minus(totalReceived).toFixed(2))}</p></Panel>
      <Panel title="Project profitability" subtitle="Billed value less posted project costs"><div className="flex items-start gap-4"><ReceiptText className="size-8 text-primary" /><div><p className={`text-3xl font-semibold tabular-nums ${profit.lt(0) ? 'text-destructive' : ''}`}>{money(currency, profit.toFixed(2))}</p><p className="mt-1 text-xs text-muted-foreground">Recognized from entered project bills and costs</p></div></div><div className="mt-5 grid grid-cols-2 gap-3 border-t pt-4 text-xs"><div><span className="text-muted-foreground">Total billed</span><p className="mt-1 font-semibold">{money(currency, totalBilled.toFixed(2))}</p></div><div><span className="text-muted-foreground">Total cost</span><p className="mt-1 font-semibold">{money(currency, totalCost.toFixed(2))}</p></div></div></Panel>
    </div>
  </div>;
}
