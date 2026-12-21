'use client';
import * as React from 'react';
import { useRouter } from 'next/navigation';
import { useQueries, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowRight,
  Building2,
  Check,
  Factory,
  Fuel,
  HardHat,
  LogOut,
  LayoutGrid,
  List,
  Plus,
  Search,
  Store,
  Truck,
  Wrench,
  X,
  BriefcaseBusiness,
  BarChart3,
} from 'lucide-react';
import { api } from '@/lib/api';
import { logout, useMe } from '@/lib/auth';
import { Logo } from '@/components/logo';
import { QuickCalculatorButton } from '@/components/calculator';
import { AssistantWidget } from '@/components/assistant-widget';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Field, Input, Select } from '@/components/ui/input';
import { cn } from '@/lib/utils';
import { useLocalStorage } from '@/lib/hooks';
import type { Me } from '@/lib/types';
import { fmtDate, fmtMoney } from '@/lib/format';

type BusinessType = 'PETROL_PUMP' | 'AUTO_PARTS' | 'CONTRACTOR' | 'ASPHALT_PLANT' | 'RETAIL' | 'WHOLESALE' | 'SERVICES';
type Workspace = { id: string; name: string; ownerId: string };
type HubCompany = {
  id: string;
  name: string;
  businessType: BusinessType;
  workspaceName: string;
  branchCount: number;
  currency: string;
  role: string;
  active: boolean;
};
type BusinessSummary = {
  kpis: { incomeTotal: string; expenseTotal: string; netProfit: string; receivables: string; payables: string; lowStockCount: number };
  recentLedger: { businessDate: string }[];
};

const BUSINESS_META: Record<
  BusinessType,
  { label: string; tag: string; detail: string; icon: React.ComponentType<{ className?: string }> }
> = {
  PETROL_PUMP: {
    label: 'Petrol Pump',
    tag: 'Fuel Station',
    detail: 'Shifts, meter readings, tank dips, fuel rates & accounts',
    icon: Fuel,
  },
  AUTO_PARTS: {
    label: 'Auto Spare Parts Shop',
    tag: 'Spare Parts',
    detail: 'Part numbers, racks, stock in/out, POS billing & accounts',
    icon: Wrench,
  },
  CONTRACTOR: {
    label: 'Contractor',
    tag: 'Projects & Sites',
    detail: 'Sites, client bills, labour, materials, equipment & accounts',
    icon: HardHat,
  },
  ASPHALT_PLANT: {
    label: 'Asphalt Plant',
    tag: 'Production & Mix',
    detail: 'Raw materials, batch mix production, dispatch & accounts',
    icon: Factory,
  },
  RETAIL: {
    label: 'Retail Store',
    tag: 'Retail',
    detail: 'Inventory, point of sale, customers & accounts',
    icon: Store,
  },
  WHOLESALE: {
    label: 'Wholesale',
    tag: 'Distribution',
    detail: 'Bulk purchases, sales, stock & accounts',
    icon: Truck,
  },
  SERVICES: {
    label: 'Services',
    tag: 'Services',
    detail: 'Projects, invoicing, expenses & accounts',
    icon: BriefcaseBusiness,
  },
};

const FEATURED_TYPES: BusinessType[] = ['PETROL_PUMP', 'AUTO_PARTS', 'CONTRACTOR', 'ASPHALT_PLANT'];

function AddBusinessPanel({ workspaces, onClose, onCreated }: { workspaces: Workspace[]; onClose: () => void; onCreated: (companyId: string) => Promise<void> }) {
  const me = useMe();
  const mine = workspaces.filter((w) => w.ownerId === me.data?.id);
  const [step, setStep] = React.useState(0);
  const [businessType, setBusinessType] = React.useState<BusinessType>('PETROL_PUMP');
  const [workspaceId, setWorkspaceId] = React.useState(mine[0]?.id ?? '');
  const [workspaceName, setWorkspaceName] = React.useState('');
  const [name, setName] = React.useState('');
  const [legalName, setLegalName] = React.useState('');
  const [branchName, setBranchName] = React.useState('Main Branch');
  const [branchCode, setBranchCode] = React.useState('MAIN');
  const [phone, setPhone] = React.useState('');
  const [address, setAddress] = React.useState('');
  const [currency, setCurrency] = React.useState('PKR');
  const [error, setError] = React.useState('');
  const [busy, setBusy] = React.useState(false);
  const headingRef = React.useRef<HTMLDivElement>(null);
  const firstRender = React.useRef(true);
  React.useEffect(() => {
    if (firstRender.current) { firstRender.current = false; return; }
    headingRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }, [step]);

  function validateDetails() {
    if (name.trim().length < 2) return 'Enter a business name with at least two characters.';
    if (!workspaceId && workspaceName.trim().length < 2) return 'Enter a workspace name with at least two characters.';
    if (legalName.trim() && legalName.trim().length < 2) return 'Enter a valid legal company name.';
    if (branchName.trim().length < 2) return 'Enter a branch or site name.';
    if (!/^[A-Za-z0-9_-]{2,20}$/.test(branchCode.trim())) return 'Branch code must be 2–20 letters, numbers, hyphens or underscores.';
    if (!/^[A-Z]{3}$/.test(currency.trim().toUpperCase())) return 'Currency must be a three-letter code, such as PKR.';
    return '';
  }

  function continueSetup() {
    if (step === 1) {
      const validationError = validateDetails();
      if (validationError) return setError(validationError);
    }
    setError('');
    setStep((current) => Math.min(2, current + 1));
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (step < 2) return continueSetup();
    const validationError = validateDetails();
    if (validationError) { setStep(1); return setError(validationError); }
    setError('');
    setBusy(true);
    try {
      let targetWs = workspaceId;
      if (!targetWs) {
        const ws = await api.post<Workspace>('/organizations/workspaces', { name: workspaceName.trim() }, { noStation: true, silent: true });
        targetWs = ws.id;
      }
      const created = await api.post<{ id: string }>(
        '/organizations/companies',
        {
          workspaceId: targetWs,
          businessType,
          name: name.trim(),
          legalName: (legalName.trim() || name.trim()),
          phone: phone.trim() || undefined,
          address: address.trim() || undefined,
          currency: currency.trim().toUpperCase() || 'PKR',
          timezone: 'Asia/Karachi',
          fiscalStartMonth: 7,
          branch: { code: branchCode.trim().toUpperCase(), name: branchName.trim() || 'Main Branch', address: address.trim() || undefined, phone: phone.trim() || undefined },
        },
        { noStation: true, silent: true },
      );
      await onCreated(created.id);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Could not create business');
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card className="overflow-hidden border-primary/25 shadow-md">
      <div ref={headingRef} className="flex scroll-mt-20 items-center justify-between border-b bg-primary-soft/60 px-6 py-4">
        <div>
          <h2 className="text-lg font-bold tracking-tight">Add New Business</h2>
          <p className="text-[13px] text-muted-foreground">Set up a separate business, first branch and accounting books.</p>
        </div>
        <button type="button" onClick={onClose} className="rounded-lg p-1.5 text-muted-foreground hover:bg-muted hover:text-foreground" aria-label="Close">
          <X className="size-5" />
        </button>
      </div>

      <form onSubmit={submit} noValidate className="space-y-5 p-6">
        <div aria-label="Business setup progress" className="grid grid-cols-3 gap-2 border-b pb-5">
          {['Business type', 'Company & branch', 'Review'].map((label, index) => <div key={label} aria-current={step === index ? 'step' : undefined} className="min-w-0"><div className={cn('h-1.5 rounded-full', index <= step ? 'bg-primary' : 'bg-border')} /><p className={cn('mt-2 truncate text-xs font-medium', index === step ? 'text-primary' : 'text-muted-foreground')}>{index + 1}. {label}</p></div>)}
        </div>
        {step === 0 && <div>
          <div className="mb-2.5 text-xs font-semibold uppercase tracking-wider text-muted-foreground">1. Select Business Type</div>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {FEATURED_TYPES.map((type) => {
              const meta = BUSINESS_META[type];
              const Icon = meta.icon;
              const active = businessType === type;
              return (
                <button
                  key={type}
                  type="button"
                  onClick={() => setBusinessType(type)}
                  aria-pressed={active}
                  className={cn(
                    'group relative rounded-xl border p-4 text-left transition',
                    active ? 'border-primary bg-primary/5 ring-2 ring-primary/20' : 'hover:border-primary/50 hover:bg-muted/30',
                  )}
                >
                  <div className="mb-3 flex size-10 items-center justify-center rounded-lg bg-primary/10 text-primary">
                    <Icon className="size-5" />
                  </div>
                  <div className="flex items-center justify-between gap-2 text-sm font-semibold">
                    <span>{meta.label}</span>
                    {active && <Check className="size-4 shrink-0 text-primary" />}
                  </div>
                  <p className="mt-1 text-xs leading-relaxed text-muted-foreground">{meta.detail}</p>
                </button>
              );
            })}
          </div>
          <div className="mt-2.5 flex flex-wrap gap-2">
            {(['RETAIL', 'WHOLESALE', 'SERVICES'] as BusinessType[]).map((type) => (
              <button
                key={type}
                type="button"
                onClick={() => setBusinessType(type)}
                aria-pressed={businessType === type}
                className={cn(
                  'rounded-full border px-3 py-1 text-xs font-medium transition',
                  businessType === type ? 'border-primary bg-primary text-primary-foreground' : 'text-muted-foreground hover:border-primary/50',
                )}
              >
                + {BUSINESS_META[type].label}
              </button>
            ))}
          </div>
        </div>}

        {step === 1 && <div>
          <div className="mb-2.5 text-xs font-semibold uppercase tracking-wider text-muted-foreground">2. Business &amp; First Branch Details</div>
          <div className="grid gap-3.5 sm:grid-cols-2 lg:grid-cols-3">
            {mine.length > 0 ? (
              <Field label="Workspace">
                <Select value={workspaceId} onChange={(e) => setWorkspaceId(e.target.value)}>
                  {mine.map((w) => (
                    <option key={w.id} value={w.id}>{w.name}</option>
                  ))}
                  <option value="">+ Create new workspace</option>
                </Select>
              </Field>
            ) : null}
            {!workspaceId && (
              <Field label="Workspace name" required>
                <Input value={workspaceName} onChange={(e) => setWorkspaceName(e.target.value)} placeholder="e.g. My Business Group" />
              </Field>
            )}
            <Field label="Business name" required>
              <Input value={name} onChange={(e) => setName(e.target.value)} placeholder={`e.g. Al-Madina ${BUSINESS_META[businessType].tag}`} required autoFocus />
            </Field>
            <Field label="Legal company name">
              <Input value={legalName} onChange={(e) => setLegalName(e.target.value)} placeholder="Optional — defaults to business name" />
            </Field>
            <Field label="First branch / site name" required>
              <Input value={branchName} onChange={(e) => setBranchName(e.target.value)} required />
            </Field>
            <Field label="Branch code" required>
              <Input value={branchCode} onChange={(e) => setBranchCode(e.target.value.toUpperCase())} maxLength={20} required />
            </Field>
            <Field label="Phone">
              <Input value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="0300-0000000" />
            </Field>
            <Field label="Currency">
              <Input value={currency} onChange={(e) => setCurrency(e.target.value.toUpperCase())} maxLength={3} />
            </Field>
            <Field label="Address" className="sm:col-span-2">
              <Input value={address} onChange={(e) => setAddress(e.target.value)} placeholder="City / road / site location" />
            </Field>
          </div>
        </div>}

        {step === 2 && <div className="space-y-4">
          <div><h3 className="text-base font-semibold">Review your business</h3><p className="mt-1 text-sm text-muted-foreground">Check the first branch and financial settings before creating the company.</p></div>
          <dl className="grid gap-3 rounded-xl border bg-muted/35 p-4 text-sm sm:grid-cols-2 lg:grid-cols-3">
            <div><dt className="text-xs text-muted-foreground">Business</dt><dd className="mt-1 font-semibold">{name.trim()}</dd></div>
            <div><dt className="text-xs text-muted-foreground">Type</dt><dd className="mt-1 font-semibold">{BUSINESS_META[businessType].label}</dd></div>
            <div><dt className="text-xs text-muted-foreground">Workspace</dt><dd className="mt-1 font-semibold">{mine.find((workspace) => workspace.id === workspaceId)?.name ?? workspaceName.trim()}</dd></div>
            <div><dt className="text-xs text-muted-foreground">First branch</dt><dd className="mt-1 font-semibold">{branchName.trim()} · {branchCode.trim().toUpperCase()}</dd></div>
            <div><dt className="text-xs text-muted-foreground">Currency</dt><dd className="mt-1 font-semibold">{currency.trim().toUpperCase()}</dd></div>
            <div><dt className="text-xs text-muted-foreground">Legal name</dt><dd className="mt-1 font-semibold">{legalName.trim() || name.trim()}</dd></div>
          </dl>
          <div className="rounded-xl border border-primary/20 bg-primary-soft/40 p-4 text-sm"><p className="font-semibold">Included in this workspace</p><p className="mt-1 text-muted-foreground">Dashboard, accounts and ledger, staff access{businessType !== 'SERVICES' ? ', inventory' : ''}{businessType === 'PETROL_PUMP' ? ', shifts, meter readings and tank dips' : ''}{businessType === 'AUTO_PARTS' ? ', part catalog and counter sales' : ''}{businessType === 'CONTRACTOR' ? ', projects and site costs' : ''}{businessType === 'ASPHALT_PLANT' ? ', production and dispatch' : ''}.</p></div>
          <p className="text-[13px] text-muted-foreground">After creation, add your team, check branch access and enter verified opening balances before live posting.</p>
        </div>}

        {error && <p role="alert" className="rounded-lg bg-destructive/10 px-4 py-2.5 text-sm text-destructive">{error}</p>}

        <div className="flex justify-end gap-2 border-t pt-4">
          <Button type="button" variant="outline" onClick={onClose}>Cancel</Button>
          {step > 0 && <Button type="button" variant="outline" onClick={() => { setError(''); setStep((current) => current - 1); }}>Back</Button>}
          <Button type="submit" loading={busy}>
            {step === 2 ? <Plus className="size-4" /> : <ArrowRight className="size-4" />} {step === 2 ? 'Create & Open Business' : 'Continue'}
          </Button>
        </div>
      </form>
    </Card>
  );
}

export default function BusinessesHubPage() {
  const router = useRouter();
  const qc = useQueryClient();
  const me = useMe();
  const [adding, setAdding] = React.useState(false);
  const [search, setSearch] = React.useState('');
  const [compareOpen, setCompareOpen] = React.useState(false);
  const [view, setView] = useLocalStorage<'grid' | 'list'>('northstar.businesses.view', 'grid');

  const workspaces = useQuery({
    queryKey: ['organizations-workspaces'],
    queryFn: () => api.get<Workspace[]>('/organizations/workspaces', undefined, { noStation: true }),
    enabled: !!me.data,
  });
  const companies = useQuery({
    queryKey: ['organizations-hub'],
    queryFn: () => api.get<HubCompany[]>('/organizations/hub', undefined, { noStation: true }),
    enabled: !!me.data,
  });
  const summaries = useQueries({
    queries: (companies.data ?? []).map((company) => ({
      queryKey: ['company-dashboard', company.id],
      queryFn: () => api.get<BusinessSummary>(`/organizations/companies/${company.id}/dashboard`, undefined, { noStation: true }),
      enabled: compareOpen && !!me.data,
      staleTime: 60_000,
    })),
  });

  React.useEffect(() => {
    if (me.isError) router.replace('/login?next=/businesses');
  }, [me.isError, router]);

  const orderedCompanies = React.useMemo(
    () => [...(companies.data ?? [])].filter((company) => `${company.name} ${BUSINESS_META[company.businessType]?.label ?? ''} ${company.workspaceName ?? ''}`.toLowerCase().includes(search.trim().toLowerCase())).sort((a, b) =>
      Number(b.businessType === 'PETROL_PUMP') - Number(a.businessType === 'PETROL_PUMP') || a.name.localeCompare(b.name)),
    [companies.data, search],
  );

  function openBusiness(c: HubCompany) {
    router.push(`/businesses/${c.id}`);
  }

  return (
    <div className="min-h-screen bg-background">
      <header className="sticky top-0 z-30 border-b bg-card/95 backdrop-blur">
        <div className="mx-auto flex h-16 max-w-[1480px] items-center justify-between gap-3 px-4 sm:px-8">
          <div className="flex items-center gap-3">
            <Logo />
            <span className="hidden border-l pl-3 text-xs font-medium text-muted-foreground sm:inline">Business workspace</span>
          </div>
          <div className="flex items-center gap-2">
            <QuickCalculatorButton />
            {me.data && (
              <span className="hidden rounded-lg border px-2.5 py-1 text-xs font-medium text-muted-foreground md:inline">
                {me.data.name}
              </span>
            )}
            <Button variant="ghost" size="sm" onClick={() => logout(() => qc.clear())} className="text-destructive hover:text-destructive">
              <LogOut className="size-4" />
              <span className="hidden sm:inline">Logout</span>
            </Button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-[1480px] space-y-6 px-4 py-7 sm:px-8 sm:py-9">
        <div className="flex flex-wrap items-end justify-between gap-4 border-b pb-6">
          <div>
            <p className="section-eyebrow">{workspaces.data?.find((workspace) => workspace.ownerId === me.data?.id)?.name ?? 'Northstar workspace'}</p>
            <h1 className="mt-1 text-[28px] font-semibold tracking-tight">Your businesses</h1>
            <p className="mt-1 text-sm text-muted-foreground">{companies.data?.length ?? 0} authorized businesses. Each keeps its own records and access.</p>
          </div>
          {!adding && (
            <Button onClick={() => { setCompareOpen(false); setAdding(true); }}>
              <Plus className="size-4" /> Add business
            </Button>
          )}
        </div>

        {!adding && <div className="flex flex-wrap items-center justify-between gap-3">
          <label className="relative w-full max-w-sm">
            <Search className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search businesses or industries" aria-label="Search businesses" className="pl-9" />
          </label>
          <div className="flex items-center gap-1 rounded-lg border bg-card p-1" role="group" aria-label="Business view">
            <button type="button" aria-label="Grid view" aria-pressed={view === 'grid'} onClick={() => setView('grid')} className={cn('rounded-md p-1.5 text-muted-foreground hover:text-foreground', view === 'grid' && 'bg-primary-soft text-primary')}><LayoutGrid className="size-4" /></button>
            <button type="button" aria-label="List view" aria-pressed={view === 'list'} onClick={() => setView('list')} className={cn('rounded-md p-1.5 text-muted-foreground hover:text-foreground', view === 'list' && 'bg-primary-soft text-primary')}><List className="size-4" /></button>
          </div>
          <Button type="button" size="sm" variant={compareOpen ? 'default' : 'outline'} onClick={() => setCompareOpen((value) => !value)} aria-pressed={compareOpen}>
            <BarChart3 className="size-4" /> Compare books
          </Button>
        </div>}

        {!adding && compareOpen && companies.data && <Card className="overflow-hidden">
          <div className="border-b px-5 py-4"><h2 className="text-base font-semibold">Business comparison</h2><p className="mt-1 text-xs text-muted-foreground">Current recorded company books, shown separately by currency. Pump station operations remain in its station dashboard.</p></div>
          <div className="overflow-x-auto"><table className="min-w-[950px] w-full text-sm"><thead className="bg-muted text-[11px] uppercase tracking-wide text-muted-foreground"><tr><th className="px-4 py-3 text-left">Business</th><th className="px-4 py-3 text-right">Income</th><th className="px-4 py-3 text-right">Expenses</th><th className="px-4 py-3 text-right">Book result</th><th className="px-4 py-3 text-right">Receivables</th><th className="px-4 py-3 text-right">Payables</th><th className="px-4 py-3 text-left">Last entry</th></tr></thead><tbody>{companies.data.map((company, index) => {
            const result = summaries[index];
            const summary = result?.data;
            const amount = (value: string) => `${company.currency} ${fmtMoney(value)}`;
            return <tr key={company.id} className="border-t"><td className="px-4 py-3 font-medium">{company.name}<span className="block text-xs font-normal text-muted-foreground">{BUSINESS_META[company.businessType]?.label}</span></td><td className="px-4 py-3 text-right tabular-nums">{summary ? amount(summary.kpis.incomeTotal) : result?.isError ? 'Unavailable' : 'Loading...'}</td><td className="px-4 py-3 text-right tabular-nums">{summary ? amount(summary.kpis.expenseTotal) : '—'}</td><td className={cn('px-4 py-3 text-right tabular-nums', summary && Number(summary.kpis.netProfit) < 0 && 'text-destructive')}>{summary ? amount(summary.kpis.netProfit) : '—'}</td><td className="px-4 py-3 text-right tabular-nums">{summary ? amount(summary.kpis.receivables) : '—'}</td><td className="px-4 py-3 text-right tabular-nums">{summary ? amount(summary.kpis.payables) : '—'}</td><td className="px-4 py-3 text-muted-foreground">{summary?.recentLedger[0] ? fmtDate(summary.recentLedger[0].businessDate) : summary ? 'No entries' : '—'}</td></tr>;
          })}</tbody></table></div>
        </Card>}

        {/* Inline Add Business Panel */}
        {adding && workspaces.data && (
          <AddBusinessPanel
            workspaces={workspaces.data}
            onClose={() => setAdding(false)}
            onCreated={async (companyId) => {
              try {
                const [freshCompanies, freshMe] = await Promise.all([
                  api.get<HubCompany[]>('/organizations/hub', undefined, { noStation: true }),
                  api.get<Me>('/auth/me', undefined, { noStation: true }),
                ]);
                qc.setQueryData(['organizations-hub'], freshCompanies);
                qc.setQueryData(['me'], freshMe);
                await qc.invalidateQueries({ queryKey: ['organizations-companies'] });
                setAdding(false);
                const company = freshCompanies.find((entry) => entry.id === companyId);
                if (company) openBusiness(company);
                else router.push(`/businesses/${companyId}`);
              } catch {
                setAdding(false);
                router.push(`/businesses/${companyId}`);
              }
            }}
          />
        )}

        {!adding && <div className={cn('grid gap-4', view === 'grid' ? 'md:grid-cols-2 xl:grid-cols-3' : 'grid-cols-1')}>
          {companies.isLoading && Array.from({ length: 4 }).map((_, i) => (
            <Card key={i} className="h-48 animate-pulse bg-muted/40 p-6" />
          ))}

          {orderedCompanies.map((c) => {
            const meta = BUSINESS_META[c.businessType] ?? BUSINESS_META.RETAIL;
            const Icon = meta.icon;
            return (
              <Card
                key={c.id}
                className="group flex min-w-0 flex-col border transition-colors hover:border-primary/40 hover:shadow-md"
              >
                <div className="flex flex-1 flex-col p-5">
                  <div className="flex items-start gap-3.5">
                      <div className="flex size-11 shrink-0 items-center justify-center rounded-xl bg-primary-soft text-primary">
                        <Icon className="size-5" />
                      </div>
                      <div className="min-w-0 flex-1">
                        <p className="text-xs font-medium text-muted-foreground">{meta.label}</p>
                        <h2 className="truncate text-base font-semibold tracking-tight" title={c.name}>{c.name}</h2>
                      </div>
                      <span className={cn('rounded-full px-2 py-0.5 text-[11px] font-medium', c.active !== false ? 'bg-success/10 text-success' : 'bg-muted text-muted-foreground')}>{c.active !== false ? 'Active' : 'Inactive'}</span>
                  </div>
                  <p className="mt-3 line-clamp-2 text-xs leading-relaxed text-muted-foreground">{meta.detail}</p>
                  <div className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-1 border-t pt-3 text-xs text-muted-foreground">
                    <span>{c.branchCount ?? '—'} {c.branchCount === 1 ? 'branch' : 'branches'}</span><span>{c.currency ?? 'Currency unavailable'}</span><span>{(c.role ?? 'member').toLowerCase()} access</span>
                  </div>
                  <div className="mt-4 flex justify-end gap-2">
                    {['OWNER', 'ADMIN'].includes(c.role.toUpperCase()) && (
                      <Button size="sm" variant="outline" onClick={() => router.push(`/businesses/${c.id}?tab=access`)}>
                        Manage
                      </Button>
                    )}
                    <Button size="sm" onClick={() => openBusiness(c)} className="shrink-0">
                      Open workspace <ArrowRight className="size-4" />
                    </Button>
                  </div>
                </div>
              </Card>
            );
          })}

          {!adding && companies.data && (
            <button
              type="button"
              onClick={() => { setCompareOpen(false); setAdding(true); }}
              className="flex min-h-48 flex-col items-center justify-center gap-2.5 rounded-xl border-2 border-dashed border-border bg-card/40 p-5 text-center transition hover:border-primary hover:bg-primary/5"
            >
              <span className="flex size-10 items-center justify-center rounded-xl bg-primary/10 text-primary">
                <Plus className="size-5" />
              </span>
              <div>
                <div className="font-semibold">Add another business</div>
                <p className="mt-1 text-xs text-muted-foreground">Pump, Auto Parts, Contractor, Asphalt Plant, Retail or Services</p>
              </div>
            </button>
          )}
        </div>}

        {!adding && companies.data && orderedCompanies.length === 0 && search && <Card className="p-8 text-center text-sm text-muted-foreground">No authorized business matches “{search}”.</Card>}

        {companies.isError && (
          <Card className="p-6 text-sm text-destructive">Could not load businesses. Please make sure the backend API is running on port 4000.</Card>
        )}
        {companies.data && companies.data.length === 0 && !adding && (
          <Card className="flex flex-col items-center justify-center gap-3 p-10 text-center">
            <Building2 className="size-10 text-muted-foreground/50" />
            <h3 className="font-semibold">No businesses set up yet</h3>
            <Button onClick={() => setAdding(true)}><Plus /> Setup your first business</Button>
          </Card>
        )}
      </main>
      {me.data && <AssistantWidget scope="help" />}
    </div>
  );
}
