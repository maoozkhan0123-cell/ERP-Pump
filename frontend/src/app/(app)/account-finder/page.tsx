'use client';
import * as React from 'react';
import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import { BookOpen, Phone, Search } from 'lucide-react';
import { api } from '@/lib/api';
import { useDebounced } from '@/lib/hooks';
import { fmtDate, fmtDrCr, fmtMoney } from '@/lib/format';
import { asArray, pick } from '@/lib/utils';
import { EmptyState, PageHeader, TableSkeleton } from '@/components/common';
import { Button } from '@/components/ui/button';
import { Badge, Card } from '@/components/ui/card';
import { Input } from '@/components/ui/input';

export default function AccountFinderPage() {
  const [q, setQ] = React.useState('');
  const dq = useDebounced(q.trim(), 350);
  const res = useQuery({ queryKey: ['accounts', 'finder', dq], queryFn: () => api.get<any[]>('/accounts/finder', { q: dq }), enabled: dq.length >= 2, select: (r) => asArray(r) });
  return (
    <div>
      <PageHeader title="Account Finder" description="Search by name, phone, CNIC or vehicle number." />
      <div className="relative mb-4 max-w-xl">
        <Search className="absolute left-3 top-3 size-4 text-muted-foreground" />
        <Input autoFocus className="h-10 pl-9 text-base" placeholder="e.g. LES-1234, 0300…, 35202…, customer name" value={q} onChange={(e) => setQ(e.target.value)} />
      </div>
      {dq.length < 2 && <EmptyState icon={Search} title="Type at least 2 characters to search" />}
      {res.isLoading && dq.length >= 2 && <TableSkeleton rows={3} cols={4} />}
      {res.data && res.data.length === 0 && <EmptyState title="No matching accounts" />}
      <div className="space-y-3">
        {res.data?.map((r: any) => {
          const a = r.account ?? r;
          const tx = asArray(r.lastTransactions);
          return (
            <Card key={a.id} className="p-4">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <div className="flex items-center gap-2 text-base font-semibold">
                    {a.name} <Badge variant="outline">{a.type}</Badge>
                  </div>
                  <div className="mt-1 flex flex-wrap gap-3 text-xs text-muted-foreground">
                    <span>{a.code}</span>
                    {a.phone && (
                      <span className="flex items-center gap-1">
                        <Phone className="size-3" /> {a.phone}
                      </span>
                    )}
                    {a.cnic && <span>CNIC {a.cnic}</span>}
                    {asArray(a.vehicleNumbers).map((v: string) => (
                      <Badge key={v} variant="secondary">
                        {v}
                      </Badge>
                    ))}
                  </div>
                </div>
                <div className="text-right">
                  <div className="text-xs text-muted-foreground">Balance</div>
                  <div className="text-xl font-semibold tabular-nums">{fmtDrCr(r.balance ?? a.balance)}</div>
                  {a.creditLimit && <div className="text-xs text-muted-foreground">Limit {fmtMoney(a.creditLimit)}</div>}
                  <Button size="sm" variant="outline" className="mt-2" asChild>
                    <Link href={`/accounts/${a.id}/ledger`}>
                      <BookOpen /> Ledger
                    </Link>
                  </Button>
                </div>
              </div>
              {tx.length > 0 && (
                <table className="mt-3 w-full text-sm">
                  <thead className="text-xs text-muted-foreground">
                    <tr>
                      <th className="text-left font-medium">Date</th>
                      <th className="text-left font-medium">Voucher</th>
                      <th className="text-left font-medium">Narration</th>
                      <th className="text-right font-medium">Debit</th>
                      <th className="text-right font-medium">Credit</th>
                    </tr>
                  </thead>
                  <tbody>
                    {tx.map((t: any, i: number) => (
                      <tr key={t.id ?? i} className="border-t">
                        <td className="py-1">{fmtDate(t.date ?? t.businessDate)}</td>
                        <td>{t.voucherRef ?? pick(t, 'journal.voucherRef')}</td>
                        <td className="text-muted-foreground">{t.narration ?? pick(t, 'journal.narration')}</td>
                        <td className="text-right tabular-nums">{t.debit && t.debit !== '0.00' && t.debit !== '0' ? fmtMoney(t.debit) : ''}</td>
                        <td className="text-right tabular-nums">{t.credit && t.credit !== '0.00' && t.credit !== '0' ? fmtMoney(t.credit) : ''}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </Card>
          );
        })}
      </div>
    </div>
  );
}
