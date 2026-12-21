'use client';

import * as React from 'react';
import Link from 'next/link';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { ArrowRight, Download, FileUp, RefreshCw } from 'lucide-react';
import { api } from '@/lib/api';
import { usePerms, useStationRef } from '@/lib/auth';
import { PageHeader, TableSkeleton } from '@/components/common';
import { Badge, Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Field, Select } from '@/components/ui/input';

type SetupStatus = {
  station: { name: string; code: string; address: string | null; phone: string | null };
  products: number;
  fuelProducts: number;
  unratedFuelProducts: number;
  tanks: number;
  tanksWithoutCalibration: number;
  nozzles: number;
  employees: number;
  customers: number;
  suppliers: number;
  users: number;
  openings: number;
};
type ImportResult = { preview: boolean; counts: Record<string, number>; errors: string[] };
type Step = { label: string; detail: string; href: string; count: string; done: boolean; optional?: boolean; adminOnly?: boolean };

export default function SetupPage() {
  const { role } = usePerms();
  const station = useStationRef();
  const qc = useQueryClient();
  const status = useQuery({
    queryKey: ['setup-status', station?.id],
    queryFn: () => api.get<SetupStatus>('/setup/status'),
    enabled: !!station,
  });
  const [file, setFile] = React.useState<File | null>(null);
  const [kind, setKind] = React.useState('Products');
  const [preview, setPreview] = React.useState<ImportResult | null>(null);
  const [busy, setBusy] = React.useState(false);
  const [downloading, setDownloading] = React.useState(false);

  const runImport = async (commit: boolean) => {
    if (!file) return;
    setBusy(true);
    try {
      const form = new FormData();
      form.append('file', file);
      const result = await api.upload<ImportResult>(`/setup/import?kind=${encodeURIComponent(kind)}&commit=${commit}`, form);
      setPreview(result);
      if (commit) {
        toast.success('Setup data imported');
        setFile(null);
        await qc.invalidateQueries();
      }
    } catch {
      setPreview(null);
    } finally {
      setBusy(false);
    }
  };

  const steps: Step[] = status.data ? [
    { label: 'Pump details', detail: 'Name, address, phone and operating rules', href: '/settings', count: status.data.station.code, done: !!status.data.station.name && !!status.data.station.address && !!status.data.station.phone },
    { label: 'Products and rates', detail: 'Petrol, diesel, lubricant products and sale prices', href: '/masters/products', count: `${status.data.products} products`, done: status.data.fuelProducts > 0 && status.data.unratedFuelProducts === 0 },
    { label: 'Tanks and calibration', detail: 'Connect each fuel tank and upload its dip chart', href: '/masters/tanks', count: `${status.data.tanks} tanks`, done: status.data.tanks > 0 && status.data.tanksWithoutCalibration === 0 },
    { label: 'Nozzles and meters', detail: 'Assign tank and product to every nozzle', href: '/masters/nozzles', count: `${status.data.nozzles} nozzles`, done: status.data.nozzles > 0 },
    { label: 'Workers', detail: 'Add pump workers and their employee ledgers', href: '/masters/employees', count: `${status.data.employees} workers`, done: status.data.employees > 0 },
    { label: 'Customer ledgers', detail: 'Add credit customers, vehicles and bill pictures', href: '/khata', count: `${status.data.customers} customers`, done: status.data.customers > 0, optional: true },
    { label: 'Supplier accounts', detail: 'Add suppliers and their payable accounts', href: '/accounts', count: `${status.data.suppliers} suppliers`, done: status.data.suppliers > 0, optional: true },
    { label: 'Staff login IDs', detail: 'Create user IDs, passwords, roles and station access', href: '/admin/users', count: `${status.data.users} IDs`, done: status.data.users > 1, adminOnly: true },
    { label: 'Opening balances', detail: 'Post old dues, tank/lube stock and initial meter readings', href: '/opening-balances', count: `${status.data.openings} entries`, done: status.data.openings > 0, optional: true },
  ].filter((s) => !s.adminOnly || role === 'ADMIN') : [];
  const requiredSteps = steps.filter((s) => !s.optional);
  const completed = requiredSteps.filter((s) => s.done).length;

  if (role && role !== 'ADMIN' && role !== 'MANAGER') return <div className="p-6">Only an admin or manager can set up this pump.</div>;

  return (
    <div className="space-y-5">
      <PageHeader
        title="New Pump Setup"
        description="Add your own pump data in order. You can enter records one by one or import an Excel/CSV file."
        actions={<Button variant="outline" onClick={() => status.refetch()} disabled={status.isFetching}><RefreshCw /> Refresh status</Button>}
      />
      {status.isLoading ? <TableSkeleton /> : status.data ? (
        <>
          <Card>
            <CardHeader><CardTitle>{status.data.station.name} · {completed} of {requiredSteps.length} required steps complete</CardTitle></CardHeader>
            <CardContent>
              <div className="h-2 rounded-full bg-muted overflow-hidden"><div className="h-full bg-primary" style={{ width: `${requiredSteps.length ? completed / requiredSteps.length * 100 : 0}%` }} /></div>
              <p className="mt-2 text-xs text-muted-foreground">Customers, suppliers and opening balances are optional if your pump does not use them. Check rates, stock and meter values before the first live shift.</p>
            </CardContent>
          </Card>
          <div className="grid gap-3 md:grid-cols-2">
            {steps.map((step, i) => (
              <Card key={step.label}>
                <CardContent className="flex items-start gap-3 pt-4">
                  <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-muted text-sm font-semibold">{i + 1}</span>
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2"><strong className="text-sm">{step.label}</strong><Badge variant={step.done ? 'success' : 'secondary'}>{step.done ? 'Added' : step.optional ? 'Optional' : 'To do'}</Badge></div>
                    <p className="mt-1 text-xs text-muted-foreground">{step.detail}</p>
                    <p className="mt-2 text-xs">{step.count}</p>
                  </div>
                  <Button variant="outline" size="sm" asChild><Link href={step.href}>Open <ArrowRight /></Link></Button>
                </CardContent>
              </Card>
            ))}
          </div>
        </>
      ) : <p className="text-sm text-destructive">Could not load setup status. Check the API connection.</p>}
      <Card>
        <CardHeader><CardTitle>Bulk import</CardTitle></CardHeader>
        <CardContent className="space-y-4">
          <p className="text-sm text-muted-foreground">Download the workbook, fill the sheets you need, then preview and import. For CSV, select the matching data type. Existing records are protected from duplicate names and nozzle numbers.</p>
          <Button variant="outline" disabled={downloading} onClick={async () => { setDownloading(true); try { await api.download('/setup/template', undefined, 'pump-setup-template.xlsx'); } finally { setDownloading(false); } }}><Download /> Download Excel template</Button>
          <div className="grid gap-3 sm:grid-cols-[1fr_220px_auto] sm:items-end">
            <Field label="Excel or CSV file">
              <input className="w-full rounded-md border p-2 text-sm" type="file" accept=".xlsx,.csv" onChange={(e) => { setFile(e.target.files?.[0] ?? null); setPreview(null); }} />
            </Field>
            <Field label="CSV data type">
              <Select value={kind} onChange={(e) => { setKind(e.target.value); setPreview(null); }}>
                {['Products', 'Tanks', 'Nozzles', 'Employees', 'Customers', 'Suppliers'].map((x) => <option key={x}>{x}</option>)}
              </Select>
            </Field>
            <Button disabled={!file || busy} onClick={() => runImport(false)}><FileUp /> Preview</Button>
          </div>
          {preview && <div className="rounded-md border p-3 space-y-2 text-sm">
            <div className="flex flex-wrap gap-2">{Object.entries(preview.counts).filter(([, count]) => count > 0).map(([name, count]) => <Badge key={name} variant="outline">{name}: {count}</Badge>)}</div>
            {preview.errors.length ? <ul className="list-disc pl-5 text-destructive">{preview.errors.map((e, i) => <li key={i}>{e}</li>)}</ul> : <p>Preview is valid. Import will add these records to this station.</p>}
            {preview.preview && preview.errors.length === 0 && <Button disabled={busy} onClick={() => runImport(true)}>Import data</Button>}
          </div>}
          <p className="text-xs text-muted-foreground">After import, enter opening stock and old customer dues in Opening Balances. Tank dip charts are uploaded from the Tanks page. Staff login IDs are created in Users & Permissions.</p>
        </CardContent>
      </Card>
    </div>
  );
}
