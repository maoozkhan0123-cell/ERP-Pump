'use client';
import Link from 'next/link';
import { ArrowRight, Fuel } from 'lucide-react';
import { NAV, canSee } from '@/lib/nav';
import { useMe, usePerms, useStationRef } from '@/lib/auth';
import { PetrolPumpDashboard } from '@/components/business/PetrolPumpDashboard';
import { fmtDate, todayKhi } from '@/lib/format';

export default function HomePage() {
  const { data: me } = useMe();
  const st = useStationRef();
  const { role } = usePerms();
  const actions = [
    { href: '/shifts', label: 'Manage shifts' },
    { href: '/meter-reading', label: 'Enter readings' },
    { href: '/credit-sales', label: 'Credit sale' },
    { href: '/purchases', label: 'Fuel purchase' },
    { href: '/denomination', label: 'Count cash' },
    { href: '/day-close', label: 'Close day' },
  ].filter((action) => NAV.some((group) => group.items.some((item) => item.href === action.href && canSee(me, st?.id, item))));
  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-4 border-b pb-5">
        <div className="flex min-w-0 items-center gap-3">
          <div className="flex size-11 shrink-0 items-center justify-center rounded-xl bg-primary-soft text-primary"><Fuel className="size-5" /></div>
          <div className="min-w-0">
            <p className="section-eyebrow">Fuel station · Overview</p>
            <h1 className="truncate text-[26px] font-semibold tracking-tight">{st?.name || 'Petrol Pump'}</h1>
            <p className="text-sm text-muted-foreground">Operational and financial position for {fmtDate(todayKhi())}</p>
          </div>
        </div>
        {actions.some((action) => action.href === '/day-close') && <Link href="/day-close" className="hidden items-center gap-1 text-sm font-medium text-primary hover:underline lg:inline-flex">Day Close workbench <ArrowRight className="size-4" /></Link>}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <span className="mr-1 text-xs font-semibold uppercase tracking-wide text-muted-foreground">Quick actions</span>
        {actions.map((action) => (
          <Link key={action.href} href={action.href} className="inline-flex h-9 items-center gap-1.5 rounded-lg border bg-card px-3 text-xs font-medium shadow-[0_1px_2px_rgba(15,23,42,0.04)] transition-colors hover:border-primary/40 hover:bg-primary-soft/40 hover:text-primary">
            {action.label}<ArrowRight className="size-3.5 text-muted-foreground" />
          </Link>
        ))}
      </div>
      {role !== 'OPERATOR' ? <PetrolPumpDashboard /> : <div className="rounded-xl border bg-card p-5 text-sm text-muted-foreground">Use the quick actions above for your assigned station work. Your manager controls financial dashboard access.</div>}
    </div>
  );
}
