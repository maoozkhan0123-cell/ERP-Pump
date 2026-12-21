'use client';
import * as React from 'react';
import { useQuery } from '@tanstack/react-query';
import { FileChartColumn, FileSpreadsheet, FileText, Play, Printer, Search, Star } from 'lucide-react';
import { api } from '@/lib/api';
import { usePerms } from '@/lib/auth';
import { accountOptions, shiftOptions, useAccounts, useEmployees, useProducts, useShiftsRange, useTanks } from '@/lib/queries';
import { addDays, fmtMoney, fmtQty, isDecimalString, monthStart, todayKhi } from '@/lib/format';
import { asArray, cn } from '@/lib/utils';
import { EmptyState, ErrorState, PageHeader, TableSkeleton } from '@/components/common';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { CheckboxField } from '@/components/ui/checkbox';
import { Combobox } from '@/components/ui/combobox';
import { Field, Input, Select } from '@/components/ui/input';
import { useLocalStorage } from '@/lib/hooks';

type FilterType = 'date' | 'account' | 'customer' | 'supplier' | 'product' | 'tank' | 'shift' | 'employee' | 'text' | 'select';
interface Filter {
  key: string;
  label: string;
  type: FilterType;
  required?: boolean;
  options?: { value: string; label: string }[];
}
interface ReportDef {
  key: string;
  title: string;
  filters: Filter[];
}
interface Column {
  key: string;
  label: string;
  align?: 'left' | 'right' | 'center';
  type?: 'text' | 'money' | 'qty' | 'date';
}
interface Result {
  title: string;
  subtitle?: string;
  columns: Column[];
  rows: Record<string, any>[];
  totals?: Record<string, any>;
}

const D_RANGE: Filter[] = [
  { key: 'from', label: 'From', type: 'date' },
  { key: 'to', label: 'To', type: 'date' },
];
/** Fallback catalogue (keys from API.md) if GET /reports is unavailable. */
const FALLBACK: ReportDef[] = [
  { key: 'general-ledger', title: 'General Ledger', filters: [{ key: 'accountId', label: 'Account', type: 'account', required: true }, ...D_RANGE] },
  { key: 'trial-balance', title: 'Trial Balance', filters: [{ key: 'asOf', label: 'As of', type: 'date' }] },
  { key: 'balance-sheet', title: 'Balance Sheet', filters: [{ key: 'asOf', label: 'As of', type: 'date' }] },
  { key: 'income-statement', title: 'Income Statement', filters: D_RANGE },
  { key: 'stock', title: 'Stock Report', filters: [{ key: 'productId', label: 'Product', type: 'product' }] },
  { key: 'purchases', title: 'Purchase Report', filters: D_RANGE },
  { key: 'sales', title: 'Sales Report', filters: [...D_RANGE, { key: 'groupBy', label: 'Group by', type: 'select', options: ['day', 'product', 'month', 'shift'].map((v) => ({ value: v, label: v })) }] },
  { key: 'credit-sheet', title: 'Credit Sales Sheet', filters: [...D_RANGE, { key: 'customerId', label: 'Customer', type: 'customer' }, { key: 'productId', label: 'Product', type: 'product' }, { key: 'slipBookNo', label: 'Slip book no', type: 'text' }] },
  { key: 'daily-cash', title: 'Daily Cash Report', filters: [{ key: 'date', label: 'Date', type: 'date' }] },
  { key: 'shift', title: 'Shift Report', filters: D_RANGE },
  { key: 'nozzle-man', title: 'Nozzle Man Performance & Shortage', filters: D_RANGE },
  { key: 'delete-history', title: 'Delete History', filters: D_RANGE },
  { key: 'missing-slips', title: 'Missing Slip No', filters: D_RANGE },
  { key: 'supply-in', title: 'Supply In Detail', filters: D_RANGE },
  { key: 'supply-out', title: 'Supply Out', filters: D_RANGE },
  { key: 'supply-profit', title: 'Supply Profit Detail', filters: D_RANGE },
  { key: 'credit-sales-profit', title: 'Credit Sales Profit Detail', filters: D_RANGE },
  { key: 'direct-sales', title: 'Direct Sale Report', filters: D_RANGE },
  { key: 'lube-profit', title: 'Lubricant Profit Detail', filters: D_RANGE },
  { key: 'dip-variance', title: 'Tank Dip vs Book Variance', filters: D_RANGE },
  { key: 'meter-reading', title: 'Meter Reading Report', filters: D_RANGE },
  { key: 'customer-aging', title: 'Customer Aging', filters: [{ key: 'asOf', label: 'As of', type: 'date' }] },
  { key: 'customer-statement', title: 'Customer Statement', filters: [{ key: 'customerId', label: 'Customer', type: 'customer', required: true }, ...D_RANGE] },
  { key: 'rate-history', title: 'Rate History', filters: D_RANGE },
  { key: 'cash-book', title: 'Cash Book', filters: D_RANGE },
];

const REPORT_GROUPS: { label: string; keys: string[] }[] = [
  { label: 'Financial', keys: ['general-ledger', 'trial-balance', 'balance-sheet', 'income-statement', 'customer-aging', 'customer-statement'] },
  { label: 'Sales', keys: ['sales', 'credit-sheet', 'missing-slips', 'credit-sales-profit', 'direct-sales', 'lube-profit'] },
  { label: 'Purchases and supply', keys: ['purchases', 'supply-in', 'supply-out', 'supply-profit'] },
  { label: 'Inventory and operations', keys: ['stock', 'shift', 'meter-reading', 'dip-variance', 'rate-history', 'nozzle-man'] },
  { label: 'Cash and audit', keys: ['daily-cash', 'cash-book', 'delete-history'] },
];

function defaultFor(f: Filter) {
  if (f.type !== 'date') return f.type === 'select' ? (f.options?.[0]?.value ?? '') : '';
  if (f.key === 'from') return monthStart();
  return todayKhi();
}

/** Report values arrive as strings; plain decimals are grouped with thousands separators. */
function cell(v: any, c: Column) {
  if (v === null || v === undefined) return '';
  const s = String(v);
  if ((c.type === 'money' || c.type === 'qty') && isDecimalString(s)) {
    const dp = s.includes('.') ? s.split('.')[1].length : 0;
    return c.type === 'money' ? fmtMoney(s, Math.max(2, dp)) : fmtQty(s, dp);
  }
  return s;
}

function FilterControl({ f, value, onChange }: { f: Filter; value: string; onChange: (v: string) => void }) {
  const accType = f.type === 'customer' ? 'CUSTOMER' : f.type === 'supplier' ? 'SUPPLIER' : undefined;
  const accounts = useAccounts({ type: accType, leafOnly: true });
  const products = useProducts();
  const tanks = useTanks();
  const employees = useEmployees();
  const shifts = useShiftsRange(addDays(todayKhi(), -62), todayKhi());
  const opt = { value: '', label: f.required ? 'Select…' : 'All' };
  switch (f.type) {
    case 'date':
      return <Input type="date" value={value} onChange={(e) => onChange(e.target.value)} />;
    case 'account':
    case 'customer':
    case 'supplier':
      return <Combobox options={accountOptions(accounts.data)} value={value} onChange={onChange} clearable={!f.required} placeholder={opt.label} />;
    case 'shift':
      return <Combobox options={shiftOptions(shifts.data)} value={value} onChange={onChange} clearable placeholder="All" />;
    case 'select':
    case 'product':
    case 'tank':
    case 'employee': {
      const opts =
        f.type === 'select'
          ? (f.options ?? [])
          : f.type === 'product'
            ? (products.data ?? []).map((p) => ({ value: p.id, label: p.name }))
            : f.type === 'tank'
              ? (tanks.data ?? []).map((t) => ({ value: t.id, label: t.name }))
              : (employees.data ?? []).map((e) => ({ value: e.id, label: e.name }));
      return (
        <Select value={value} onChange={(e) => onChange(e.target.value)}>
          {f.type !== 'select' && <option value="">{opt.label}</option>}
          {opts.map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </Select>
      );
    }
    default:
      return <Input value={value} onChange={(e) => onChange(e.target.value)} />;
  }
}

export default function ReportsPage() {
  const { isAdmin, canPrint } = usePerms('reports');
  const cat = useQuery({ queryKey: ['reports', 'catalogue'], queryFn: () => api.get<ReportDef[]>('/reports', undefined, { silent: true }), staleTime: 10 * 60_000 });
  const defs = React.useMemo(() => (cat.data && asArray(cat.data).length ? asArray<ReportDef>(cat.data) : cat.isError ? FALLBACK : []), [cat.data, cat.isError]);
  const [key, setKey] = React.useState('');
  const def = defs.find((d) => d.key === key);
  const [values, setValues] = React.useState<Record<string, string>>({});
  const [consolidated, setConsolidated] = React.useState(false);
  const [run, setRun] = React.useState<{ key: string; params: Record<string, string> } | null>(null);
  const [busy, setBusy] = React.useState<'' | 'pdf' | 'xlsx'>('');
  const [search, setSearch] = React.useState('');
  const [favorites, setFavorites] = useLocalStorage<string[]>('northstar.reports.favorites', []);
  const [recent, setRecent] = useLocalStorage<string[]>('northstar.reports.recent', []);
  const filteredDefs = defs.filter((item) => item.title.toLowerCase().includes(search.trim().toLowerCase()));
  const groupedDefs = REPORT_GROUPS.map((group) => ({ ...group, items: filteredDefs.filter((item) => group.keys.includes(item.key)) })).filter((group) => group.items.length);
  const otherDefs = filteredDefs.filter((item) => !REPORT_GROUPS.some((group) => group.keys.includes(item.key)));
  const selectReport = (reportKey: string) => { setKey(reportKey); setRecent([reportKey, ...recent.filter((item) => item !== reportKey)].slice(0, 6)); };
  const toggleFavorite = (reportKey: string) => setFavorites(favorites.includes(reportKey) ? favorites.filter((item) => item !== reportKey) : [...favorites, reportKey]);

  React.useEffect(() => {
    if (!key && defs[0]) setKey(defs[0].key);
  }, [defs, key]);
  React.useEffect(() => {
    if (!def) return;
    setValues((old) => {
      const v: Record<string, string> = {};
      for (const f of asArray<Filter>(def.filters)) v[f.key] = old[f.key] ?? defaultFor(f);
      return v;
    });
    setRun(null);
  }, [def]);

  const params = () => {
    const p: Record<string, string> = {};
    for (const [k, v] of Object.entries(values)) if (v) p[k] = v;
    if (consolidated) p.consolidated = 'true';
    return p;
  };
  const missing = asArray<Filter>(def?.filters).filter((f) => f.required && !values[f.key]);

  const result = useQuery({
    queryKey: ['report', run?.key, run?.params],
    queryFn: () => api.get<Result>(`/reports/${run!.key}`, { ...run!.params, format: 'json' }),
    enabled: !!run,
  });
  const download = async (format: 'pdf' | 'xlsx') => {
    if (!def || missing.length) return;
    setBusy(format);
    try {
      await api.download(`/reports/${def.key}`, { ...params(), format }, `${def.key}.${format}`);
    } catch {
      /* toasted */
    } finally {
      setBusy('');
    }
  };
  const r = result.data;
  const cols = asArray<Column>(r?.columns);
  const rows = asArray<Record<string, any>>(r?.rows);
  const align = (c: Column) => (c.align === 'right' || c.type === 'money' || c.type === 'qty' ? 'text-right tabular-nums' : c.align === 'center' ? 'text-center' : 'text-left');

  return (
    <div>
      <PageHeader title="Reports" description="Choose a report, set its period and filters, then review or export the result." />
      <div className="grid gap-4 lg:grid-cols-[260px_minmax(0,1fr)]">
        <Card className="no-print max-h-[calc(100vh-8rem)] overflow-auto p-2 lg:sticky lg:top-0">
          <div className="relative mb-2"><Search className="absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" /><Input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Find a report" aria-label="Find a report" className="pl-8" /></div>
          {cat.isLoading && <TableSkeleton rows={10} cols={1} />}
          {!search && recent.some((item) => defs.some((def) => def.key === item)) && <div className="mb-2"><p className="section-eyebrow px-2 py-1">Recently viewed</p>{recent.map((reportKey) => defs.find((item) => item.key === reportKey)).filter((item): item is ReportDef => !!item).slice(0, 3).map((item) => <button key={`recent-${item.key}`} type="button" onClick={() => selectReport(item.key)} className="w-full truncate rounded-lg px-2.5 py-1.5 text-left text-xs text-muted-foreground hover:bg-muted hover:text-foreground">{item.title}</button>)}</div>}
          {groupedDefs.map((group) => <div key={group.label} className="mb-2"><p className="section-eyebrow px-2 py-1.5">{group.label}</p>{group.items.map((item) => <div key={item.key} className={cn('flex items-center rounded-lg hover:bg-muted', item.key === key && 'bg-primary-soft text-primary')}><button type="button" onClick={() => selectReport(item.key)} className="flex min-w-0 flex-1 items-center gap-2 px-2.5 py-2 text-left text-[13px] font-medium"><FileChartColumn className="size-4 shrink-0 opacity-70" /><span className="truncate">{item.title}</span></button><button type="button" onClick={() => toggleFavorite(item.key)} aria-label={favorites.includes(item.key) ? `Remove ${item.title} from favorites` : `Favorite ${item.title}`} aria-pressed={favorites.includes(item.key)} className="p-2 text-muted-foreground hover:text-primary"><Star className={cn('size-3.5', favorites.includes(item.key) && 'fill-primary text-primary')} /></button></div>)}</div>)}
          {otherDefs.length > 0 && <div><p className="section-eyebrow px-2 py-1.5">Other</p>{otherDefs.map((item) => <button key={item.key} type="button" onClick={() => selectReport(item.key)} className={cn('w-full truncate rounded-lg px-2.5 py-2 text-left text-[13px] hover:bg-muted', item.key === key && 'bg-primary-soft font-medium text-primary')}>{item.title}</button>)}</div>}
          {filteredDefs.length === 0 && !cat.isLoading && <p className="px-2 py-5 text-center text-xs text-muted-foreground">No report matches this search.</p>}
        </Card>
        <div className="min-w-0 space-y-3">
          {def && (
            <Card className="no-print p-3">
              <form
                className="flex flex-wrap items-end gap-3"
                onSubmit={(e) => {
                  e.preventDefault();
                  if (!missing.length) setRun({ key: def.key, params: params() });
                }}
              >
                {asArray<Filter>(def.filters).map((f) => (
                  <Field key={f.key} label={f.label} required={f.required} className={f.type === 'date' ? 'w-40' : 'w-56'}>
                    <FilterControl f={f} value={values[f.key] ?? ''} onChange={(v) => setValues({ ...values, [f.key]: v })} />
                  </Field>
                ))}
                {isAdmin && (
                  <div className="pb-2">
                    <CheckboxField label="Consolidated (authorized branches of this company)" checked={consolidated} onChange={setConsolidated} />
                  </div>
                )}
                <div className="ml-auto flex flex-wrap gap-2">
                  <Button type="submit" disabled={!!missing.length}>
                    <Play /> View
                  </Button>
                  {canPrint && (
                    <>
                      <Button variant="outline" onClick={() => window.print()} disabled={!r}>
                        <Printer /> Print
                      </Button>
                      <Button variant="outline" onClick={() => download('pdf')} loading={busy === 'pdf'} disabled={!!missing.length}>
                        <FileText /> PDF
                      </Button>
                      <Button variant="outline" onClick={() => download('xlsx')} loading={busy === 'xlsx'} disabled={!!missing.length}>
                        <FileSpreadsheet /> Excel
                      </Button>
                    </>
                  )}
                </div>
              </form>
            </Card>
          )}
          <Card className="print-area min-h-60 overflow-hidden">
            {!run && <EmptyState icon={FileChartColumn} title="Set the filters and press View" />}
            {result.isLoading && <TableSkeleton />}
            {result.isError && <ErrorState error={result.error} className="m-3" />}
            {r && (
              <div>
                <div className="border-b px-4 py-3 text-center">
                  <div className="text-base font-semibold">{r.title}</div>
                  {r.subtitle && <div className="text-xs text-muted-foreground">{r.subtitle}</div>}
                </div>
                <div className="overflow-auto">
                  <table className="w-full text-sm">
                    <thead className="bg-muted/70">
                      <tr>
                        {cols.map((c) => (
                          <th key={c.key} className={cn('whitespace-nowrap px-2.5 py-2 text-xs font-semibold uppercase text-muted-foreground', align(c))}>
                            {c.label}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {rows.map((row, i) => (
                        <tr key={i} className={cn('border-b', row._bold && 'bg-muted/40 font-semibold')}>
                          {cols.map((c) => (
                            <td key={c.key} className={cn('px-2.5 py-1', align(c))}>
                              {cell(row[c.key], c)}
                            </td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                    {r.totals && rows.length > 0 && (
                      <tfoot className="border-t-2 bg-muted/60 font-bold">
                        <tr>
                          {cols.map((c, i) => (
                            <td key={c.key} className={cn('px-2.5 py-2', align(c))}>
                              {r.totals![c.key] !== undefined ? cell(r.totals![c.key], c) : i === 0 ? 'Total' : ''}
                            </td>
                          ))}
                        </tr>
                      </tfoot>
                    )}
                  </table>
                  {rows.length === 0 && <EmptyState title="No data for these filters" />}
                </div>
                {r.totals &&
                  Object.entries(r.totals)
                    .filter(([k]) => !cols.some((c) => c.key === k))
                    .map(([k, v]) => (
                      <div key={k} className="px-4 py-1 text-right text-sm">
                        <span className="capitalize text-muted-foreground">{k.replace(/([A-Z])/g, ' $1')}:</span> <b>{isDecimalString(String(v)) ? fmtMoney(String(v)) : String(v)}</b>
                      </div>
                    ))}
              </div>
            )}
          </Card>
        </div>
      </div>
    </div>
  );
}
