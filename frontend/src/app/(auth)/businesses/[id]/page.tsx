'use client';
import * as React from 'react';
import { Suspense } from 'react';
import { useParams, useRouter, useSearchParams } from 'next/navigation';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import {
  BookOpen,
  Building2,
  Factory,
  Fuel,
  HardHat,
  LayoutDashboard,
  Package,
  Plus,
  ShieldCheck,
  ShoppingCart,
} from 'lucide-react';
import { api } from '@/lib/api';
import { useMe, useSwitchStation } from '@/lib/auth';
import { AssistantWidget } from '@/components/assistant-widget';
import { AccountsPanel, InventoryPanel, JobsPanel, PosPanel } from '@/components/business/workspace-panels';
import { IndustryOverview } from '@/components/business/industry-overview';
import { AppShell as BusinessAppShell } from '@/components/business/AppShell';
import { AutoPartsDashboard } from '@/components/business/AutoPartsDashboard';
import { AsphaltPlantDashboard } from '@/components/business/AsphaltPlantDashboard';
import { ContractorDashboard } from '@/components/business/ContractorDashboard';
import { Button } from '@/components/ui/button';
import { Badge, Card } from '@/components/ui/card';
import { Field, Input, Select } from '@/components/ui/input';

type BusinessType = 'PETROL_PUMP' | 'AUTO_PARTS' | 'CONTRACTOR' | 'ASPHALT_PLANT' | 'RETAIL' | 'WHOLESALE' | 'SERVICES';
type Company = {
  id: string;
  name: string;
  legalName: string;
  businessType: BusinessType;
  currency: string;
  timezone: string;
  enabledModules: string[];
  role: string;
  workspace: { name: string };
  branches: { id: string; name: string; code: string; address?: string | null; station?: { id: string; code: string; name: string } | null }[];
};
type DashboardData = {
  company: Company;
  activeBranch: { id: string; name: string; code: string };
  branches: { id: string; name: string; code: string }[];
  role: string;
  kpis: {
    cashAndBank: string;
    receivables: string;
    payables: string;
    netPosition: string;
    stockValue: string;
    itemCount: number;
    lowStockCount: number;
    accountCount: number;
    incomeTotal: string;
    expenseTotal: string;
    netProfit: string;
    todaySales: string;
    todayPurchases: string;
    todayExpenses: string;
  };
  jobsSummary: {
    totalCount: number;
    activeCount: number;
    totalContractValue: string;
    totalBilled: string;
    totalReceived: string;
    totalCost: string;
    profit: string;
    todayProductionTons: string;
    todayDispatchedTons: string;
    totalProductionTons: string;
    totalDispatchedTons: string;
  };
  lowStockItems: { id: string; name: string; stockQty: string; reorderLevel: string; unit: string }[];
  trend: { date: string; sales: string; expense: string }[];
  recentLedger: { id: string; docNo: string; businessDate: string; category: string; description: string; debit: string; credit: string; account: { name: string } }[];
};

type TabKey = 'dashboard' | 'inventory' | 'accounts' | 'pos' | 'jobs' | 'access';

function WorkspaceInner() {
  const { id } = useParams<{ id: string }>();
  const searchParams = useSearchParams();
  const router = useRouter();
  const qc = useQueryClient();
  const me = useMe();
  const switchStation = useSwitchStation();

  const initialTab = (searchParams.get('tab') as TabKey) || 'dashboard';
  const [tab, setTab] = React.useState<TabKey>(initialTab);
  const [branchId, setBranchId] = React.useState<string>('');

  React.useEffect(() => {
    setTab((searchParams.get('tab') as TabKey) || 'dashboard');
  }, [searchParams]);

  React.useEffect(() => {
    if (me.isError) router.replace(`/login?next=/businesses/${id}`);
  }, [me.isError, router, id]);

  const company = useQuery({
    queryKey: ['organization-company', id],
    queryFn: () => api.get<Company>(`/organizations/companies/${id}`, undefined, { noStation: true }),
    enabled: !!me.data && !!id,
  });

  const dashboard = useQuery({
    queryKey: ['biz-dashboard', id, branchId],
    queryFn: () => api.get<DashboardData>(`/organizations/companies/${id}/dashboard`, branchId ? { branchId } : undefined, { noStation: true }),
    enabled: !!me.data && !!id && !!company.data && company.data.businessType !== 'PETROL_PUMP',
  });

  const staff = useQuery({
    queryKey: ['organization-staff', id],
    queryFn: () =>
      api.get<{ role: string; user: { id: string; username: string; name: string; active: boolean } }[]>(
        `/organizations/companies/${id}/staff`,
        undefined,
        { noStation: true },
      ),
    enabled: !!company.data && ['ADMIN', 'MANAGER'].includes(company.data.role),
  });

  // Add branch / staff states
  const [newBranch, setNewBranch] = React.useState(false);
  const [branchCode, setBranchCode] = React.useState('');
  const [branchName, setBranchName] = React.useState('');
  const [branchBusy, setBranchBusy] = React.useState(false);
  const [newStaff, setNewStaff] = React.useState(false);
  const [staffName, setStaffName] = React.useState('');
  const [username, setUsername] = React.useState('');
  const [password, setPassword] = React.useState('');
  const [role, setRole] = React.useState('OPERATOR');
  const [selectedBranches, setSelectedBranches] = React.useState<string[]>([]);
  const [staffBusy, setStaffBusy] = React.useState(false);

  const c = company.data;
  const d = dashboard.data;
  const activeBranchId = branchId || c?.branches[0]?.id;
  const canDelete = !!c && ['ADMIN', 'MANAGER'].includes(c.role);

  React.useEffect(() => {
    if (!c || c.businessType !== 'PETROL_PUMP' || searchParams.get('tab') === 'access') return;
    if (c.branches.length === 1 && c.branches[0].station) {
      switchStation(c.branches[0].station);
      router.replace('/');
    }
  }, [c, router, searchParams, switchStation]);

  async function addBranch(e: React.FormEvent) {
    e.preventDefault();
    setBranchBusy(true);
    try {
      await api.post(`/organizations/companies/${id}/branches`, { code: branchCode.trim().toUpperCase(), name: branchName.trim() }, { noStation: true });
      toast.success('Branch added');
      setBranchCode(''); setBranchName(''); setNewBranch(false);
      await qc.invalidateQueries({ queryKey: ['organization-company', id] });
      await qc.invalidateQueries({ queryKey: ['organizations-hub'] });
      await qc.invalidateQueries({ queryKey: ['me'] });
      await qc.invalidateQueries({ queryKey: ['stations-mine'] });
    } catch { /* api toast */ } finally { setBranchBusy(false); }
  }

  async function addStaff(e: React.FormEvent) {
    e.preventDefault();
    setStaffBusy(true);
    try {
      await api.post(`/organizations/companies/${id}/staff`, { username: username.trim(), name: staffName.trim(), password, role, branchIds: selectedBranches }, { noStation: true });
      toast.success('Staff member added with separate access');
      setStaffName(''); setUsername(''); setPassword(''); setSelectedBranches([]); setNewStaff(false);
      await qc.invalidateQueries({ queryKey: ['organization-staff', id] });
    } catch { /* api toast */ } finally { setStaffBusy(false); }
  }

  if (company.isLoading || !c) {
    return (
      <div className="flex min-h-screen items-center justify-center p-6">
        <Card className="w-full max-w-md p-6 text-center text-sm text-muted-foreground">
          {company.isError ? 'You do not have access to this business.' : 'Loading business workspace...'}
        </Card>
      </div>
    );
  }

  if (c.businessType === 'PETROL_PUMP' && searchParams.get('tab') !== 'access') {
    const linked = c.branches.filter((branch) => branch.station);
    return (
      <div className="mx-auto flex min-h-screen max-w-2xl flex-col justify-center gap-4 p-6">
        <Card className="space-y-4 p-6">
          <h1 className="text-xl font-semibold">{c.name} fuel operations</h1>
          {c.branches.length === 1 && linked.length === 1 ? (
            <p className="text-sm text-muted-foreground">Opening the linked pump station and its existing records...</p>
          ) : linked.length ? (
            <>
              <p className="text-sm text-muted-foreground">Select the pump branch whose records you want to open.</p>
              <div className="grid gap-2">
                {linked.map((branch) => <Button key={branch.id} variant="outline" onClick={() => { switchStation(branch.station!); router.push('/'); }}>
                  <Fuel className="size-4" /> {branch.name} ({branch.code})
                </Button>)}
              </div>
            </>
          ) : (
            <p className="text-sm text-muted-foreground">No pump station is linked to an authorized branch. Confirm the station ownership mapping before using this business.</p>
          )}
          <div className="flex gap-2">
            <Button variant="outline" onClick={() => router.push(`/businesses/${id}?tab=access`)}>Manage branches and access</Button>
            <Button variant="ghost" onClick={() => router.push('/businesses')}>All businesses</Button>
          </div>
        </Card>
      </div>
    );
  }

  const showPos = c.enabledModules.includes('pos');
  const showJobs = c.enabledModules.includes('projects') || c.enabledModules.includes('production');
  const showInventory = c.enabledModules.includes('inventory');
  const jobsLabel = c.businessType === 'ASPHALT_PLANT' ? 'Batch Mix & Dispatch' : c.businessType === 'CONTRACTOR' ? 'Sites & Projects' : 'Projects';

  const navTabs: { key: TabKey; label: string; icon: React.ComponentType<{ className?: string }> }[] = c.businessType === 'PETROL_PUMP' ? [
    { key: 'access', label: 'Access & Branches', icon: ShieldCheck },
  ] : [
    { key: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
    ...(showPos ? [{ key: 'pos' as TabKey, label: 'Counter Sale / POS', icon: ShoppingCart }] : []),
    ...(showJobs ? [{ key: 'jobs' as TabKey, label: jobsLabel, icon: c.businessType === 'ASPHALT_PLANT' ? Factory : HardHat }] : []),
    ...(showInventory ? [{ key: 'inventory' as TabKey, label: 'Inventory', icon: Package }] : []),
    { key: 'accounts', label: 'Accounts', icon: BookOpen },
    { key: 'access', label: 'Access & Branches', icon: ShieldCheck },
  ];

  return (
    <>
      <BusinessAppShell company={c} activeBranchId={activeBranchId} onBranchChange={setBranchId} navTabs={navTabs} tab={tab} onTabChange={setTab}>
          {tab === 'dashboard' && d && (c.businessType === 'AUTO_PARTS' ? <AutoPartsDashboard companyId={c.id} companyName={c.name} currency={c.currency} branchId={activeBranchId} data={d} onSection={setTab} /> : c.businessType === 'ASPHALT_PLANT' ? <AsphaltPlantDashboard companyId={c.id} companyName={c.name} currency={c.currency} branchId={activeBranchId} data={d} onSection={setTab} /> : c.businessType === 'CONTRACTOR' ? <ContractorDashboard companyId={c.id} companyName={c.name} currency={c.currency} branchId={activeBranchId} data={d} onSection={setTab} /> : <IndustryOverview company={c} data={d} branchName={d.activeBranch?.name ?? c.branches[0]?.name ?? 'Branch'} onSection={setTab} showPos={showPos} showJobs={showJobs} showInventory={showInventory} />)}

          {tab === 'inventory' && showInventory && <InventoryPanel companyId={c.id} branchId={activeBranchId} businessType={c.businessType} canDelete={canDelete} />}
          {tab === 'accounts' && <AccountsPanel companyId={c.id} branchId={activeBranchId} canDelete={canDelete} />}
          {tab === 'pos' && showPos && <PosPanel companyId={c.id} branchId={activeBranchId} />}
          {tab === 'jobs' && showJobs && <JobsPanel companyId={c.id} branchId={activeBranchId} businessType={c.businessType} canDelete={canDelete} />}

          {/* â”€â”€ ACCESS & BRANCHES TAB â”€â”€ */}
          {tab === 'access' && (
            <div className="space-y-6">
              <div>
                <h2 className="text-lg font-bold tracking-tight">Branches &amp; Separate Staff Access</h2>
                <p className="text-xs text-muted-foreground">Staff can access only the businesses and branches assigned to them.</p>
              </div>

              <section className="space-y-3">
                <div className="flex items-center justify-between">
                  <h3 className="font-semibold">Branches</h3>
                  {canDelete && <Button size="sm" variant="outline" onClick={() => setNewBranch(!newBranch)}><Plus className="size-4" /> Add branch</Button>}
                </div>
                {newBranch && (
                  <Card className="p-4">
                    <form onSubmit={addBranch} className="grid gap-3 sm:grid-cols-3">
                      <Field label="Branch name" required><Input value={branchName} onChange={(e) => setBranchName(e.target.value)} required /></Field>
                      <Field label="Code" required><Input value={branchCode} onChange={(e) => setBranchCode(e.target.value)} required /></Field>
                      <div className="flex items-end"><Button type="submit" loading={branchBusy}>Create branch</Button></div>
                    </form>
                  </Card>
                )}
                <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                  {c.branches.map((b) => (
                    <Card key={b.id} className="p-4">
                      <div className="flex items-center gap-3">
                        <Building2 className="size-5 text-primary" />
                        <div>
                          <div className="font-semibold">{b.name}</div>
                          <div className="text-xs text-muted-foreground">{b.code}</div>
                        </div>
                      </div>
                      {b.station && (
                        <Button className="mt-3" size="sm" variant="outline" onClick={() => { switchStation(b.station!); router.push('/'); }}>
                          Open Fuel Operations
                        </Button>
                      )}
                    </Card>
                  ))}
                </div>
              </section>

              {canDelete && (
                <section className="space-y-3">
                  <div className="flex items-center justify-between">
                    <h3 className="font-semibold">Team &amp; Permissions</h3>
                    {c.role === 'ADMIN' && <Button size="sm" variant="outline" onClick={() => setNewStaff(!newStaff)}><Plus className="size-4" /> Add staff</Button>}
                  </div>
                  {newStaff && (
                    <Card className="p-5">
                      <form onSubmit={addStaff} className="grid gap-3 sm:grid-cols-2">
                        <Field label="Full name" required><Input value={staffName} onChange={(e) => setStaffName(e.target.value)} required /></Field>
                        <Field label="Username" required><Input value={username} onChange={(e) => setUsername(e.target.value)} required autoComplete="off" /></Field>
                        <Field label="Password (min 8 chars)" required><Input type="password" minLength={8} value={password} onChange={(e) => setPassword(e.target.value)} required autoComplete="new-password" /></Field>
                        <Field label="Role">
                          <Select value={role} onChange={(e) => setRole(e.target.value)}>
                            <option value="OPERATOR">Operator</option>
                            <option value="ACCOUNTANT">Accountant</option>
                            <option value="MANAGER">Manager</option>
                            <option value="ADMIN">Admin</option>
                          </Select>
                        </Field>
                        <fieldset className="sm:col-span-2">
                          <legend className="mb-1.5 text-xs font-medium text-muted-foreground">Allowed branches (isolated access)</legend>
                          <div className="flex flex-wrap gap-3">
                            {c.branches.map((b) => (
                              <label key={b.id} className="flex items-center gap-2 text-sm">
                                <input
                                  type="checkbox"
                                  checked={selectedBranches.includes(b.id)}
                                  onChange={(e) => setSelectedBranches(e.target.checked ? [...selectedBranches, b.id] : selectedBranches.filter((x) => x !== b.id))}
                                />
                                {b.name}
                              </label>
                            ))}
                          </div>
                        </fieldset>
                        <div className="sm:col-span-2">
                          <Button type="submit" loading={staffBusy} disabled={!selectedBranches.length}>Create Staff Account</Button>
                        </div>
                      </form>
                    </Card>
                  )}
                  <Card className="divide-y">
                    {staff.data?.map((m) => (
                      <div key={m.user.id} className="flex items-center justify-between px-4 py-3 text-sm">
                        <div><span className="font-medium">{m.user.name}</span> <span className="text-muted-foreground">@{m.user.username}</span></div>
                        <Badge variant="outline">{m.role}</Badge>
                      </div>
                    ))}
                  </Card>
                </section>
              )}
            </div>
          )}
      </BusinessAppShell>
      <AssistantWidget key={c.id} scope="company" companyId={c.id} />
    </>
  );
}

export default function BusinessWorkspacePage() {
  return (
    <Suspense>
      <WorkspaceInner />
    </Suspense>
  );
}
