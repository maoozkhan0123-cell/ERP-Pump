'use client';
import Link from 'next/link';
import { HOME_TILES, canSee } from '@/lib/nav';
import { useMe, usePerms, useStationRef } from '@/lib/auth';
import { DashboardSummary } from '@/components/dashboard/dashboard';

export default function HomePage() {
  const { data: me } = useMe();
  const st = useStationRef();
  const { role } = usePerms();
  const tiles = HOME_TILES.filter((t) => canSee(me, st?.id, t));
  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-xl font-semibold tracking-tight">{st?.name}</h1>
        <p className="text-sm text-muted-foreground">Welcome, {me?.name}</p>
      </div>
      {role !== 'OPERATOR' && <DashboardSummary />}
      <div className="grid grid-cols-3 gap-3 sm:grid-cols-4 md:grid-cols-6 xl:grid-cols-8">
        {tiles.map((t) => (
          <Link
            key={t.href + t.label}
            href={t.href}
            className="group flex flex-col items-center justify-center gap-2 rounded-lg border bg-card p-3 text-center shadow-sm transition hover:-translate-y-0.5 hover:border-primary hover:shadow-md focus:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <span className="flex size-11 items-center justify-center rounded-lg bg-primary/10 text-primary transition group-hover:bg-primary group-hover:text-primary-foreground">
              <t.icon className="size-5.5" />
            </span>
            <span className="text-xs font-medium leading-tight sm:text-sm">{t.label}</span>
          </Link>
        ))}
      </div>
    </div>
  );
}
