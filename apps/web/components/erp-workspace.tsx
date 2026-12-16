'use client';
import {StationWorkspace} from './station-workspace';
import {InventoryWorkspace} from './inventory-workspace';
import {TreasuryWorkspace} from './treasury-workspace';
import { CommercialWorkspace } from './commercial-workspace';
import { DailyRegister } from './daily-register';
import { StockRegister } from './stock-register';

import { useCallback, useEffect, useMemo, useState, type FormEvent, type ReactNode } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { Activity, ArrowDownRight, ArrowRight, BarChart3, Bell, ChevronDown, CircleAlert, ClipboardList, Droplets, Fuel, Gauge, LayoutDashboard, Menu, Plus, RefreshCw, Search, ShieldCheck, Warehouse, X } from 'lucide-react';

type View = 'dashboard' | 'shifts' | 'tanks' | 'reconciliation' | 'reports' | 'commercial' | 'payables' | 'daily' | 'treasury' | 'inventory' | 'station';
type User = { id: string; name: string; role_code: string };
type Branch = { id: string; name: string; code: string; warning_liters: string; warning_percent: string };
type Tank = { id: string; branch_id: string; code: string; product: string; capacity_liters: string };
type Nozzle = { id: string; branch_id: string; tank_id: string; code: string };
type Shift = { id: string; branch_id: string; number: string; status: string; opened_at: string; closed_at: string | null; opening_cash: string };
type Reconciliation = { id: string; shift_id: string; tank_id: string; tank_code: string; product: string; shift_number?: string; status: string; input_json: string; result_json: string; created_at: string };
type Overview = { branch: Branch; tanks: Tank[]; nozzles: Nozzle[]; shifts: Shift[]; recentReconciliations: Reconciliation[] };
type Meter = { nozzle_id: string; nozzle_code: string; tank_code: string; product: string; opening: string; closing: string; tests_returned: string; tests_out: string };
type TankReading = { tank_id: string; tank_code: string; product: string; kind: string; observed_liters: string };
type Receipt = { id: string; tank_code: string; product: string; challan: string; observed_liters: string };
type Detail = { shift: Shift; meters: Meter[]; tanks: TankReading[]; receipts: Receipt[]; cash: { expected: string; counted: string; reason: string | null } | null; reconciliations: Reconciliation[] };
type Result = { bookClosing: string; physicalClosing: string; varianceLiters: string; variancePercent: string | null; throughputLiters: string; needsReview: boolean };

const links: { href: string; label: string; icon: typeof LayoutDashboard; view: View }[] = [
  { href: '/dashboard', label: 'Overview', icon: LayoutDashboard, view: 'dashboard' },
  { href: '/shifts', label: 'Shifts', icon: ClipboardList, view: 'shifts' },
  { href: '/forecourt/daily', label: 'Daily meter & dip sheets', icon: Gauge, view: 'daily' },
  { href: '/forecourt/tanks', label: 'Tanks & nozzles', icon: Fuel, view: 'tanks' },
  { href: '/wet-stock/reconciliation', label: 'Wet-stock control', icon: Droplets, view: 'reconciliation' },
  { href: '/customers', label: 'Credit, bills & statements', icon: ClipboardList, view: 'commercial' },
  { href: '/purchases/bills', label: 'Supplier bills & payments', icon: Warehouse, view: 'payables' },
  { href: '/inventory', label: 'Lubricants & shop stock', icon: Warehouse, view: 'inventory' },
  { href: '/cash-banking', label: 'Cash, banking & expenses', icon: ClipboardList, view: 'treasury' },
  { href: '/station', label: 'Rates, staff & maintenance', icon: ShieldCheck, view: 'station' },
  { href: '/reports/operations', label: 'Operations reports', icon: BarChart3, view: 'reports' }
];

function formatQuantity(value?: string | null, decimals = 3) {
  if (value === undefined || value === null) return '—';
  const raw = String(value);
  const negative = raw.startsWith('-');
  const [integer, fraction = ''] = (negative ? raw.slice(1) : raw).split('.');
  return `${negative ? '−' : ''}${integer.replace(/\B(?=(\d{3})+(?!\d))/g, ',')}.${fraction.padEnd(decimals, '0').slice(0, decimals)}`;
}
function parseResult(item: Reconciliation): Result { return JSON.parse(item.result_json) as Result; }
function parseInput(item: Reconciliation) { return JSON.parse(item.input_json) as Record<string, string>; }
function dateLabel(value: string) { return new Date(value).toLocaleString('en-PK', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Karachi' }); }
function displayStatus(value: string) { return value.replaceAll('_', ' ').toLowerCase().replace(/^./, (letter) => letter.toUpperCase()); }
function statusClass(value: string) { return ['NEEDS_REVIEW', 'OPEN'].includes(value) ? 'warning' : ['APPROVED', 'CLOSED'].includes(value) ? 'success' : 'neutral'; }

async function request<T>(path: string, user: string, method = 'GET', body?: object): Promise<T> {
  const response = await fetch(`/local-api${path}`, {
    method,
    headers: { 'x-demo-user': user, ...(body ? { 'content-type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined,
    cache: 'no-store'
  });
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || `Request failed (${response.status})`);
  return data as T;
}

function Panel({ title, subtitle, action, children, className = '' }: { title: string; subtitle?: string; action?: ReactNode; children: ReactNode; className?: string }) {
  return <section className={`panel ${className}`}><div className="panel-heading"><div><h2>{title}</h2>{subtitle && <p>{subtitle}</p>}</div>{action}</div>{children}</section>;
}

function Badge({ value }: { value: string }) { return <span className={`badge ${statusClass(value)}`}><span className="badge-dot" />{displayStatus(value)}</span>; }
function Empty({ text }: { text: string }) { return <div className="empty"><Warehouse size={24} strokeWidth={1.5} /><p>{text}</p></div>; }

export function ErpWorkspace({ view }: { view: View }) {
  const pathname = usePathname();
  const router = useRouter();
  const [user, setUser] = useState('supervisor');
  const [branchId, setBranchId] = useState('central');
  const [users, setUsers] = useState<User[]>([]);
  const [branches, setBranches] = useState<Branch[]>([]);
  const [overview, setOverview] = useState<Overview | null>(null);
  const [detail, setDetail] = useState<Detail | null>(null);
  const [refreshId,setRefreshId]=useState(0);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ text: string; error: boolean } | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const [investigateId, setInvestigateId] = useState<string | null>(null);
  const [search, setSearch] = useState('');

  const load = useCallback(async (who: string, where: string, selectedId?: string) => {
    const bootstrap = await request<{ users: User[]; branches: Branch[] }>('/api/bootstrap', who);
    setUsers(bootstrap.users);
    setBranches(bootstrap.branches);
    const usable = bootstrap.branches.some((branch) => branch.id === where) ? where : bootstrap.branches[0]?.id;
    if (!usable) { setOverview(null); setDetail(null); return; }
    if (usable !== where) setBranchId(usable);
    const data = await request<Overview>(`/api/branches/${usable}/overview`, who);
    setOverview(data);
    if (selectedId && data.shifts.some((shift) => shift.id === selectedId)) setDetail(await request<Detail>(`/api/shifts/${selectedId}`, who));
    else setDetail(null);
  }, []);

  useEffect(() => {
    const savedUser = localStorage.getItem('petrol-user') || 'supervisor';
    const savedBranch = localStorage.getItem('petrol-branch') || 'central';
    setUser(savedUser); setBranchId(savedBranch);
    load(savedUser, savedBranch).catch((error) => setMessage({ text: error.message, error: true }));
  }, [load]);

  useEffect(() => {
    if (view !== 'shifts' || !overview) return;
    const selectedId = sessionStorage.getItem('petrol-selected-shift');
    if (selectedId) {
      sessionStorage.removeItem('petrol-selected-shift');
      selectShift(selectedId);
    }
  }, [view, overview]);

  async function refresh(selectedId = detail?.shift.id) {
    try { await load(user, branchId, selectedId); setRefreshId(n=>n+1); }
    catch (error) { setMessage({ text: (error as Error).message, error: true }); }
  }
  async function mutation(path: string, body: object = {}, selectedId = detail?.shift.id) {
    setBusy(true); setMessage(null);
    try {
      const result = await request<Detail>(path, user, 'POST', body);
      await load(user, branchId, path === '/api/shifts' ? result.shift.id : selectedId || result.shift?.id);
      setMessage({ text: 'Saved. The source records and report have been updated.', error: false });
      return result;
    } catch (error) {
      setMessage({ text: (error as Error).message, error: true });
      return null;
    } finally { setBusy(false); }
  }
  function submit(path: string, selectedId?: string) {
    return async (event: FormEvent<HTMLFormElement>) => {
      event.preventDefault();
      const form = event.currentTarget;
      const body = Object.fromEntries(new FormData(form).entries());
      if (path === '/api/shifts') body.branchId = branchId;
      const result = await mutation(path, body, selectedId);
      if (result && path !== `/api/shifts/${detail?.shift.id}/cash`) form.reset();
    };
  }
  async function selectShift(id: string) {
    try { setDetail(await request<Detail>(`/api/shifts/${id}`, user)); setMessage(null); }
    catch (error) { setMessage({ text: (error as Error).message, error: true }); }
  }
  function changeUser(value: string) { setUser(value); localStorage.setItem('petrol-user', value); setDetail(null); load(value, branchId).catch((error) => setMessage({ text: error.message, error: true })); }
  function changeBranch(value: string) { setBranchId(value); localStorage.setItem('petrol-branch', value); setDetail(null); load(user, value).catch((error) => setMessage({ text: error.message, error: true })); }
  function exportCsv() {
    if (!overview) return;
    const header = ['Shift', 'Tank', 'Product', 'Opening L', 'Receipts L', 'Meter sales L', 'Book closing L', 'Physical closing L', 'Variance L', 'Status'];
    const lines = overview.recentReconciliations.map((item) => {
      const input = parseInput(item); const result = parseResult(item);
      return [item.shift_number || '', item.tank_code, item.product, input.opening, input.verifiedReceipts, input.netDispenserSales, result.bookClosing, result.physicalClosing, result.varianceLiters, item.status];
    });
    const csv = [header, ...lines].map((line) => line.map((cell) => `"${String(cell).replaceAll('"', '""')}"`).join(',')).join('\r\n');
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
    const anchor = document.createElement('a'); anchor.href = url; anchor.download = `stock-report-${branchId}.csv`; anchor.click(); URL.revokeObjectURL(url);
  }

  const selectedBranch = overview?.branch ?? branches.find((item) => item.id === branchId);
  const activeShifts = overview?.shifts.filter((shift) => shift.status === 'OPEN') ?? [];
  const reviewItems = overview?.recentReconciliations.filter((item) => item.status === 'NEEDS_REVIEW') ?? [];
  const latestRec = overview?.recentReconciliations[0];
  const title = { dashboard: 'Operations overview', shifts: 'Shift management', tanks: 'Tanks & nozzles', reconciliation: 'Wet-stock control', reports: 'Operations reports', commercial: 'Customer accounts & billing', payables: 'Supplier bills & payments', daily: 'Daily meter & dip sheets', treasury: 'Cash, banking & expenses', inventory: 'Lubricants & shop inventory', station: 'Station controls' }[view];
  const filteredShifts = useMemo(() => overview?.shifts.filter((shift) => shift.number.toLowerCase().includes(search.toLowerCase())) ?? [], [overview, search]);

  return <div className="app-shell">
    <aside className={`sidebar ${menuOpen ? 'open' : ''}`}>
      <div className="logo"><span className="logo-symbol"><Fuel size={21} /></span><div><strong>Petroleum ERP</strong><small>FORECOURT & FINANCE</small></div><button className="mobile-close" aria-label="Close menu" onClick={() => setMenuOpen(false)}><X size={20}/></button></div>
      <div className="sidebar-label">WORKSPACE</div>
      <nav aria-label="Main navigation">{links.map((item) => { const Icon = item.icon; return <Link key={item.href} href={item.href} className={`nav-link ${pathname === item.href ? 'active' : ''}`} onClick={() => setMenuOpen(false)}><Icon size={18} strokeWidth={1.8}/><span>{item.label}</span>{pathname === item.href && <span className="active-indicator"/>}</Link>; })}</nav>
      <div className="sidebar-bottom"><div className="sidebar-help"><ShieldCheck size={19}/><div><strong>Operational controls</strong><p>Manual entry, audit history and independent variance review.</p></div></div><span className="version">LOCAL DEVELOPMENT · PHASE 1</span></div>
    </aside>
    <div className="main-wrap">
      <header className="topbar"><div className="top-left"><button className="menu-button" aria-label="Open menu" onClick={() => setMenuOpen(true)}><Menu size={21}/></button><span className="breadcrumb">Operations <span>/</span> {title}</span></div><div className="top-actions"><span className="top-date">{new Intl.DateTimeFormat('en-PK', { dateStyle: 'medium', timeZone: 'Asia/Karachi' }).format(new Date())}</span><button className="icon-button" aria-label="Refresh data" onClick={() => refresh()}><RefreshCw size={17}/></button><span className="top-divider"/><div className="avatar">{users.find((item) => item.id === user)?.name.slice(0, 1) || 'U'}</div></div></header>
      <main className="content">
        <div className="page-head"><div><p className="eyebrow">{selectedBranch?.name?.toUpperCase() || 'PETROLEUM OPERATIONS'}</p><h1>{title}</h1><p className="page-subtitle">{view === 'dashboard' ? 'Live position from saved shift, stock and reconciliation records.' : view === 'shifts' ? 'Capture daily forecourt movement from opening to supervisor review.' : view === 'tanks' ? 'Tank capacity, nozzle mapping and manual stock evidence.' : view === 'reconciliation' ? 'Investigate losses and approve stock variances with a separate reviewer.' : view === 'treasury' ? 'Cashbook, bank transfers, expenses and shift cash counting.' : view === 'inventory' ? 'Track non-fuel stock with linked purchase bills, cash sales and customer credit.' : view === 'station' ? 'Fuel rates, staff attendance and scheduled station checks.' : view === 'commercial' ? 'Customer credit, recoveries, bill images and monthly statements.' : view === 'payables' ? 'Supplier invoices, payments and attached bill evidence.' : 'Trace stock figures back to the shift and physical source records.'}</p></div><div className="head-buttons"><button className="outline-button" onClick={() => refresh()}><RefreshCw size={16}/> Refresh</button>{view === 'dashboard' && <Link href="/shifts" className="primary-button"><Plus size={17}/> Manage shifts</Link>}{view === 'reports' && <button className="primary-button" onClick={exportCsv}><ArrowRight size={16}/> Export CSV</button>}</div></div>
        <div className="context-bar"><div className="context-field"><span>BRANCH</span><select aria-label="Branch" value={branchId} onChange={(event) => changeBranch(event.target.value)}>{branches.map((branch) => <option key={branch.id} value={branch.id}>{branch.name}</option>)}</select><ChevronDown size={15}/></div><span className="context-separator"/><div className="context-field"><span>DEMO ROLE</span><select aria-label="Demo user" value={user} onChange={(event) => changeUser(event.target.value)}>{users.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select><ChevronDown size={15}/></div><div className="context-note"><CircleAlert size={15}/> Local demo access · no passwords</div></div>
        {message && <div role="status" className={`alert ${message.error ? 'alert-error' : 'alert-success'}`}><CircleAlert size={17}/>{message.text}<button onClick={() => setMessage(null)} aria-label="Dismiss message"><X size={16}/></button></div>}
        {!overview ? <div className="loading-state">Loading branch records…</div> : <>
          {view === 'station' && <StationWorkspace key={user+branchId+refreshId} user={user} branchId={branchId} branchName={overview.branch.name}/>}
          {view === 'inventory' && <InventoryWorkspace key={user+branchId+refreshId} user={user} branchId={branchId} branchName={overview.branch.name}/>}
          {view === 'treasury' && <TreasuryWorkspace key={user+branchId+refreshId} user={user} branchId={branchId} branchName={overview.branch.name} shifts={overview.shifts}/>}
          {view === 'commercial' && <CommercialWorkspace key={user+branchId+view+refreshId} user={user} branchId={branchId} branchName={overview.branch.name}/>}
          {view === 'daily' && <DailyRegister key={user+branchId+refreshId} user={user} shifts={overview.shifts} branchName={overview.branch.name}/>}
          {view === 'payables' && <CommercialWorkspace key={user+branchId+view+refreshId} user={user} branchId={branchId} branchName={overview.branch.name} supplierMode/>}
          {view === 'dashboard' && <>
            <div className="kpi-grid">
              <Metric icon={<Activity size={20}/>} label="Open shifts" value={String(activeShifts.length)} detail={activeShifts.length ? `${activeShifts[0].number} is in progress` : 'No active shift'} tone="blue"/>
              <Metric icon={<Fuel size={20}/>} label="Active tanks" value={String(overview.tanks.length)} detail={`${overview.nozzles.length} mapped nozzles`} tone="green"/>
              <Metric icon={<Droplets size={20}/>} label="Latest variance" value={latestRec ? `${formatQuantity(parseResult(latestRec).varianceLiters)} L` : '—'} detail={latestRec ? `${latestRec.tank_code} · ${latestRec.product}` : 'Awaiting first reconciliation'} tone={latestRec?.status === 'NEEDS_REVIEW' ? 'amber' : 'blue'}/>
              <Metric icon={<CircleAlert size={20}/>} label="Needs review" value={String(reviewItems.length)} detail={reviewItems.length ? 'Investigation required' : 'No open variance review'} tone="amber"/>
            </div>
            <div className="office-shortcuts">{[['/forecourt/daily','Daily sheets','Meter readings, dip & tests'],['/customers','Customer billing','Udhaar, receipts & bill photos'],['/purchases/bills','Supplier billing','Purchase bills & payments'],['/cash-banking','Cash & banking','Expenses, deposits & note counts'],['/inventory','Lubricants & shop','Stock, purchase & sale'],['/station','Station controls','Rates, attendance & maintenance']].map(([href,label,description])=><Link key={href} href={href}><strong>{label}<ArrowRight size={16}/></strong><span>{description}</span></Link>)}</div>
            <div className="dashboard-grid"><Panel title="Recent shifts" subtitle="Branch activity and close status" action={<Link className="text-link" href="/shifts">View all <ArrowRight size={15}/></Link>}><ShiftTable shifts={overview.shifts.slice(0, 5)} onSelect={(id) => { sessionStorage.setItem('petrol-selected-shift', id); router.push('/shifts'); }}/></Panel><Panel title="Attention required" subtitle="Current operational exceptions" action={<CircleAlert size={18} className="muted-icon"/>}>{reviewItems.length ? <div className="attention-list">{reviewItems.slice(0, 5).map((item) => <div className="attention-item" key={item.id}><span className="attention-icon"><ArrowDownRight size={18}/></span><div><strong>{item.tank_code} · {item.product}</strong><small>{item.shift_number} · variance {formatQuantity(parseResult(item).varianceLiters)} L</small></div><Badge value={item.status}/></div>)}</div> : <Empty text="No variance investigations are waiting."/>}</Panel></div>
            <Panel title="Wet-stock movement" subtitle="Latest calculated tank balances; observed liters"><StockTable rows={overview.recentReconciliations.slice(0, 6)}/></Panel>
          </>}
          {view === 'shifts' && <>
            <div className="shift-layout"><Panel title="Branch shifts" subtitle="Open one shift at a time per branch" className="shift-list"><form className="open-shift-form" onSubmit={submit('/api/shifts')}><label>Shift number<input name="number" placeholder="e.g. DAY-001" required/></label><label>Opening cash · PKR<input name="openingCash" inputMode="decimal" defaultValue="0" required/></label><button className="primary-button" disabled={busy}><Plus size={16}/> Open shift</button></form><div className="search-box"><Search size={16}/><input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search shift number" aria-label="Search shifts"/></div><div className="shift-items">{filteredShifts.map((shift) => <button key={shift.id} className={`shift-item ${detail?.shift.id === shift.id ? 'selected' : ''}`} onClick={() => selectShift(shift.id)}><span className="shift-icon"><ClipboardList size={19}/></span><span className="shift-copy"><strong>{shift.number}</strong><small>{dateLabel(shift.opened_at)}</small></span><Badge value={shift.status}/></button>)}{filteredShifts.length === 0 && <Empty text="No shifts found. Open the first one above."/>}</div></Panel>
            <div className="shift-workspace">{detail ? <ShiftWorkspace detail={detail} overview={overview} busy={busy} submit={submit} mutate={mutation}/> : <div className="select-shift"><ClipboardList size={34}/><h2>Select a shift</h2><p>Choose an existing shift to inspect its readings or open a new shift to start the day.</p></div>}</div></div>
          </>}
          {view === 'tanks' && <><div className="tank-grid">{overview.tanks.map((tank) => { const nozzleCount = overview.nozzles.filter((nozzle) => nozzle.tank_id === tank.id).length; const latest = overview.recentReconciliations.find((item) => item.tank_id === tank.id); return <div className="tank-card" key={tank.id}><div className="tank-card-top"><span className="tank-icon"><Fuel size={23}/></span><Badge value={latest?.status || 'NO_READING'}/></div><p className="tank-code">{tank.code}</p><h2>{tank.product}</h2><div className="tank-capacity"><span>CAPACITY</span><strong>{formatQuantity(tank.capacity_liters)} L</strong></div><div className="tank-meta"><span>{nozzleCount} mapped nozzle{nozzleCount === 1 ? '' : 's'}</span><span>{latest ? `Last physical ${formatQuantity(parseResult(latest).physicalClosing)} L` : 'No verified close yet'}</span></div></div>; })}</div><Panel title="Nozzle-to-tank assignment" subtitle="Current branch mapping used for meter sales"><div className="table-wrap"><table><thead><tr><th>Nozzle</th><th>Tank</th><th>Product</th><th>Branch</th></tr></thead><tbody>{overview.nozzles.map((nozzle) => { const tank = overview.tanks.find((item) => item.id === nozzle.tank_id); return <tr key={nozzle.id}><td><strong>{nozzle.code}</strong></td><td>{tank?.code}</td><td>{tank?.product}</td><td>{overview.branch.name}</td></tr>; })}</tbody></table></div></Panel></>}
          {view === 'reconciliation' && <><div className="kpi-grid compact"><Metric icon={<Droplets size={20}/>} label="Calculated tanks" value={String(overview.recentReconciliations.length)} detail="Recent results" tone="blue"/><Metric icon={<CircleAlert size={20}/>} label="Needs review" value={String(reviewItems.length)} detail="Independent approval required" tone="amber"/><Metric icon={<ShieldCheck size={20}/>} label="Approved" value={String(overview.recentReconciliations.filter((item) => item.status === 'APPROVED').length)} detail="Signed off results" tone="green"/></div><Panel title="Variance register" subtitle="Book stock vs verified physical closing, by tank"><div className="table-wrap"><table><thead><tr><th>Shift / tank</th><th>Book closing</th><th>Physical closing</th><th>Variance</th><th>Throughput</th><th>Status</th><th>Review</th></tr></thead><tbody>{overview.recentReconciliations.map((item) => { const result = parseResult(item); return <tr key={item.id}><td><strong>{item.shift_number}</strong><small>{item.tank_code} · {item.product}</small></td><td>{formatQuantity(result.bookClosing)} L</td><td>{formatQuantity(result.physicalClosing)} L</td><td className={result.varianceLiters.startsWith('-') ? 'negative' : ''}>{formatQuantity(result.varianceLiters)} L <small>{result.variancePercent ?? '—'}%</small></td><td>{formatQuantity(result.throughputLiters)} L</td><td><Badge value={item.status}/></td><td><div className="table-actions">{item.status === 'NEEDS_REVIEW' && <button onClick={() => setInvestigateId(item.id)}>Investigate</button>}{['NEEDS_REVIEW', 'CALCULATED'].includes(item.status) && <button onClick={() => mutation(`/api/reconciliations/${item.id}/approve`, {}, item.shift_id)}>Approve</button>}</div></td></tr>; })}</tbody></table>{overview.recentReconciliations.length === 0 && <Empty text="Close a shift and calculate wet stock to see results."/>}</div></Panel><div className="rule-note"><Gauge size={18}/><p><strong>Calculation rule.</strong> Opening + posted receipts − net nozzle sales − approved tests removed = book closing. Variance is physical minus book stock. All values use observed liters.</p></div></>}
          {view === 'reports' && <><div className="report-banner"><div><span className="report-kicker">OPERATIONAL REPORT</span><h2>Date-wise stock report</h2><p>All figures come from saved reconciliation inputs and can be checked against source shifts.</p></div><BarChart3 size={46} strokeWidth={1.25}/></div><Panel title="Stock register" subtitle="Recent branch shifts · observed liters" action={<button className="small-outline" onClick={exportCsv}>Export CSV <ArrowRight size={15}/></button>}><StockTable rows={overview.recentReconciliations} detailed/></Panel><div className="report-footnote"><ShieldCheck size={17}/> Export includes the same values shown here. Financial valuation and tax reporting are scheduled for the finance phase.</div></>}
        </>}
      </main>
    </div>
    {investigateId && <div className="modal-backdrop"><form className="modal" onSubmit={async (event) => { event.preventDefault(); const fields = Object.fromEntries(new FormData(event.currentTarget).entries()); const item = overview?.recentReconciliations.find((record) => record.id === investigateId); if (item) { const result = await mutation(`/api/reconciliations/${investigateId}/investigate`, fields, item.shift_id); if (result) setInvestigateId(null); } }}><div className="modal-heading"><div><p className="eyebrow">VARIANCE CONTROL</p><h2>Record investigation</h2></div><button type="button" aria-label="Close" onClick={() => setInvestigateId(null)}><X size={18}/></button></div><p>Capture a suspected cause and corrective action before manager approval.</p><label>Suspected cause<textarea name="cause" rows={3} minLength={5} required placeholder="What may have caused the difference?"/></label><label>Corrective action<textarea name="action" rows={3} minLength={5} required placeholder="What will be checked or corrected?"/></label><div className="modal-actions"><button type="button" className="outline-button" onClick={() => setInvestigateId(null)}>Cancel</button><button className="primary-button" disabled={busy}>Save investigation</button></div></form></div>}
  </div>;
}

function Metric({ icon, label, value, detail, tone }: { icon: ReactNode; label: string; value: string; detail: string; tone: string }) { return <div className="metric"><div className={`metric-icon ${tone}`}>{icon}</div><span>{label}</span><strong>{value}</strong><small>{detail}</small></div>; }
function ShiftTable({ shifts, onSelect }: { shifts: Shift[]; onSelect: (id: string) => void }) { return shifts.length ? <div className="table-wrap"><table><thead><tr><th>Shift</th><th>Opened</th><th>Status</th><th></th></tr></thead><tbody>{shifts.map((shift) => <tr key={shift.id}><td><strong>{shift.number}</strong></td><td>{dateLabel(shift.opened_at)}</td><td><Badge value={shift.status}/></td><td><button className="row-link" onClick={() => onSelect(shift.id)}>View <ArrowRight size={14}/></button></td></tr>)}</tbody></table></div> : <Empty text="No shifts have been opened for this branch."/>; }
function StockTable({rows,detailed=false}:{rows:Reconciliation[];detailed?:boolean}) {return <StockRegister rows={rows} detailed={detailed}/>;}

function ShiftWorkspace({ detail, overview, busy, submit, mutate }: { detail: Detail; overview: Overview; busy: boolean; submit: (path: string, selectedId?: string) => (event: FormEvent<HTMLFormElement>) => void; mutate: (path: string, body?: object, selectedId?: string) => Promise<Detail | null> }) {
  const shift = detail.shift;
  const open = shift.status === 'OPEN';
  const path = `/api/shifts/${shift.id}`;
  return <div className="workspace-stack"><Panel title={shift.number} subtitle={`Opened ${dateLabel(shift.opened_at)} · opening cash PKR ${formatQuantity(shift.opening_cash, 2)}`} action={<Badge value={shift.status}/>}><div className="progress-steps"><span className="done">1 · Open</span><span className={detail.meters.length ? 'done' : ''}>2 · Readings</span><span className={shift.status !== 'OPEN' ? 'done' : ''}>3 · Close</span><span className={detail.reconciliations.length ? 'done' : ''}>4 · Review</span></div><div className="shift-summary"><span><strong>{detail.meters.length}/{overview.nozzles.length}</strong> nozzle readings</span><span><strong>{detail.tanks.length}/{overview.tanks.length * 2}</strong> tank readings</span><span><strong>{detail.receipts.length}</strong> receipts</span><span><strong>{detail.cash ? 'Done' : 'Missing'}</strong> cash count</span></div>{open && <button className="primary-button" disabled={busy} onClick={() => mutate(`${path}/close`)}>Close shift <ArrowRight size={16}/></button>}{shift.status === 'CLOSED' && <button className="primary-button" disabled={busy} onClick={() => mutate(`${path}/reconcile`)}>Calculate wet stock <ArrowRight size={16}/></button>}</Panel>
    {open && <div className="entry-pair"><Panel title="Nozzle totalizer" subtitle="Enter opening, closing and approved test liters"><form className="data-form" onSubmit={submit(`${path}/meters`)}><label>Nozzle<select name="nozzleId" required>{overview.nozzles.map((nozzle) => <option key={nozzle.id} value={nozzle.id}>{nozzle.code} · {overview.tanks.find((tank) => tank.id === nozzle.tank_id)?.product}</option>)}</select></label><div className="form-row"><label>Opening · L<input name="opening" inputMode="decimal" placeholder="0.000" required/></label><label>Closing · L<input name="closing" inputMode="decimal" placeholder="0.000" required/></label></div><div className="form-row"><label>Tests returned · L<input name="testsReturned" inputMode="decimal" defaultValue="0"/></label><label>Tests removed · L<input name="testsOut" inputMode="decimal" defaultValue="0"/></label></div><button className="primary-button" disabled={busy}>Save meter reading</button></form></Panel><Panel title="Physical tank reading" subtitle="Observed liters at opening or close"><form className="data-form" onSubmit={submit(`${path}/tanks`)}><label>Tank<select name="tankId" required>{overview.tanks.map((tank) => <option key={tank.id} value={tank.id}>{tank.code} · {tank.product}</option>)}</select></label><div className="form-row"><label>Reading point<select name="kind"><option value="OPENING">Opening</option><option value="CLOSING">Closing</option></select></label><label>Observed liters<input name="observedLiters" inputMode="decimal" placeholder="0.000" required/></label></div><button className="primary-button" disabled={busy}>Save tank reading</button></form></Panel><Panel title="Fuel delivery" subtitle="Post a verified receipt to a tank"><form className="data-form" onSubmit={submit(`${path}/receipts`)}><label>Destination tank<select name="tankId" required>{overview.tanks.map((tank) => <option key={tank.id} value={tank.id}>{tank.code} · {tank.product}</option>)}</select></label><div className="form-row"><label>Challan reference<input name="challan" placeholder="OMC-12345" required/></label><label>Observed liters<input name="observedLiters" inputMode="decimal" placeholder="0.000" required/></label></div><button className="primary-button" disabled={busy}>Post receipt</button></form></Panel><Panel title="Cash count" subtitle="Required before shift close"><form className="data-form" onSubmit={submit(`${path}/cash`)}><div className="form-row"><label>Expected cash · PKR<input name="expected" inputMode="decimal" defaultValue={detail.cash?.expected || ''} required/></label><label>Counted cash · PKR<input name="counted" inputMode="decimal" defaultValue={detail.cash?.counted || ''} required/></label></div><label>Variance reason<input name="reason" defaultValue={detail.cash?.reason || ''} placeholder="Required when counted differs"/></label><button className="primary-button" disabled={busy}>Save cash count</button></form></Panel></div>}
    <Panel title="Source records" subtitle="Saved readings and deliveries linked to this shift"><div className="source-grid"><div><h3>Meter readings</h3>{detail.meters.length ? detail.meters.map((meter) => <div className="source-row" key={meter.nozzle_id}><span>{meter.nozzle_code} · {meter.product}</span><strong>{formatQuantity(meter.opening)} → {formatQuantity(meter.closing)} L</strong></div>) : <p className="small-empty">No meter readings yet.</p>}</div><div><h3>Tank and delivery records</h3>{detail.tanks.map((reading) => <div className="source-row" key={`${reading.tank_id}-${reading.kind}`}><span>{reading.tank_code} · {displayStatus(reading.kind)}</span><strong>{formatQuantity(reading.observed_liters)} L</strong></div>)}{detail.receipts.map((receipt) => <div className="source-row" key={receipt.id}><span>{receipt.tank_code} · receipt {receipt.challan}</span><strong>+{formatQuantity(receipt.observed_liters)} L</strong></div>)}{detail.tanks.length === 0 && detail.receipts.length === 0 && <p className="small-empty">No stock records yet.</p>}</div></div></Panel>
    {detail.reconciliations.length > 0 && <Panel title="Calculated stock" subtitle="Versioned result from saved readings"><StockTable rows={detail.reconciliations.map((item) => ({ ...item, shift_number: shift.number }))} detailed/></Panel>}
  </div>;
}
