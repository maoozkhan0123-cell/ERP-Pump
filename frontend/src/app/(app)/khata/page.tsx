'use client';
import * as React from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import { toast } from 'sonner';
import { BookOpen, Plus, Search } from 'lucide-react';
import { api } from '@/lib/api';
import { usePerms } from '@/lib/auth';
import { useInvalidateAll } from '@/lib/queries';
import { fmtDrCr, fmtMoney } from '@/lib/format';
import { EmptyState, ErrorState, PageHeader, TableSkeleton } from '@/components/common';
import { Button } from '@/components/ui/button';
import { Badge, Card } from '@/components/ui/card';
import { Field, Input } from '@/components/ui/input';

type Person = { id: string; name: string; code: string; type: 'CUSTOMER' | 'EMPLOYEE'; phone?: string | null; active: boolean; balance: string; due: string };

export default function KhataPage() {
  const router = useRouter();
  const invalidate = useInvalidateAll();
  const { canAdd } = usePerms('creditSales');
  const workerPerms = usePerms('masters');
  const people = useQuery({ queryKey: ['khata', 'people'], queryFn: () => api.get<Person[]>('/khata') });
  const [search, setSearch] = React.useState('');
  const [mode, setMode] = React.useState<'customer' | 'worker' | null>(null);
  const [name, setName] = React.useState('');
  const [phone, setPhone] = React.useState('');
  const [vehicleNo, setVehicleNo] = React.useState('');
  const [designation, setDesignation] = React.useState('Nozzle Man');
  const [busy, setBusy] = React.useState(false);
  const rows = (people.data ?? []).filter((p) => `${p.name} ${p.code} ${p.phone ?? ''}`.toLowerCase().includes(search.toLowerCase()));

  const save = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!mode || !name.trim()) return;
    setBusy(true);
    try {
      const accountId = mode === 'worker'
        ? (await api.post<{ accountId: string }>('/employees', { name: name.trim(), phone: phone.trim() || null, designation: designation.trim() || 'Nozzle Man', active: true })).accountId
        : (await api.post<{ id: string }>('/khata/people', { name: name.trim(), phone: phone.trim(), vehicleNo: vehicleNo.trim() })).id;
      await invalidate();
      toast.success(mode === 'worker' ? 'Worker added with a khata' : 'Khata holder added');
      router.push(`/khata/${accountId}`);
    } catch {
      /* API shows the error. */
    } finally { setBusy(false); }
  };

  return (
    <div>
      <PageHeader title="Khata" description="Daily petrol and diesel, payments, due balance and bills under each person's name."
        actions={<>
          {canAdd && <Button size="sm" onClick={() => setMode('customer')}><Plus /> Add khata holder</Button>}
          {workerPerms.canAdd && <Button size="sm" variant="outline" onClick={() => setMode('worker')}><Plus /> Add worker</Button>}
        </>} />
      {mode && <Card className="mb-4 p-4">
        <form onSubmit={save} className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <Field label={mode === 'worker' ? 'Worker name' : 'Person / company name'} required><Input value={name} onChange={(e) => setName(e.target.value)} required autoFocus /></Field>
          <Field label="Phone"><Input value={phone} onChange={(e) => setPhone(e.target.value)} /></Field>
          {mode === 'worker'
            ? <Field label="Designation"><Input value={designation} onChange={(e) => setDesignation(e.target.value)} /></Field>
            : <Field label="Vehicle number"><Input value={vehicleNo} onChange={(e) => setVehicleNo(e.target.value)} /></Field>}
          <div className="flex items-end gap-2"><Button type="submit" loading={busy}>Save</Button><Button variant="outline" onClick={() => setMode(null)}>Cancel</Button></div>
        </form>
      </Card>}
      <Card className="mb-3 p-3"><div className="relative max-w-sm"><Search className="absolute left-2.5 top-2.5 size-4 text-muted-foreground" /><Input className="pl-8" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search name, code or phone" /></div></Card>
      {people.isLoading && <TableSkeleton rows={8} cols={4} />}
      {people.isError && <ErrorState error={people.error} />}
      {people.data && <Card className="overflow-auto">
        <table className="w-full text-sm">
          <thead className="bg-muted/70 text-xs uppercase text-muted-foreground"><tr><th className="px-3 py-2 text-left">Name</th><th className="px-3 py-2 text-left">Type</th><th className="px-3 py-2 text-left">Phone</th><th className="px-3 py-2 text-right">Balance</th><th className="px-3 py-2 text-right">Due</th><th className="px-3 py-2" /></tr></thead>
          <tbody>{rows.map((p) => <tr key={p.id} className="border-t">
            <td className="px-3 py-2 font-medium"><Link href={`/khata/${p.id}`} className="text-primary hover:underline">{p.name}</Link><div className="text-xs font-normal text-muted-foreground">{p.code}</div></td>
            <td className="px-3 py-2"><Badge variant={p.type === 'EMPLOYEE' ? 'secondary' : 'default'}>{p.type === 'EMPLOYEE' ? 'Worker' : 'Customer'}</Badge>{!p.active && <Badge variant="outline" className="ml-1">Inactive</Badge>}</td>
            <td className="px-3 py-2">{p.phone || '—'}</td>
            <td className="px-3 py-2 text-right tabular-nums">{fmtDrCr(p.balance)}</td>
            <td className="px-3 py-2 text-right tabular-nums font-medium">{fmtMoney(p.due)}</td>
            <td className="px-3 py-2 text-right"><Button variant="ghost" size="sm" asChild><Link href={`/khata/${p.id}`}><BookOpen /> Open</Link></Button></td>
          </tr>)}</tbody>
        </table>
        {!rows.length && <EmptyState title="No matching khata holders" />}
      </Card>}
    </div>
  );
}
