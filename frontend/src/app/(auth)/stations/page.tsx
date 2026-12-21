'use client';
import * as React from 'react';
import { Suspense } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Building2, LogOut, MapPin } from 'lucide-react';
import { api } from '@/lib/api';
import { logout, useMe, useSwitchStation } from '@/lib/auth';
import { Logo } from '@/components/logo';
import { Card, Skeleton } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { EmptyState, ErrorState } from '@/components/common';
import { asArray } from '@/lib/utils';
import type { StationRef } from '@/lib/session';

function StationsInner() {
  const router = useRouter();
  const params = useSearchParams();
  const qc = useQueryClient();
  const me = useMe();
  const switchStation = useSwitchStation();
  const stations = useQuery({
    queryKey: ['stations-mine'],
    queryFn: () => api.get<StationRef[]>('/stations', undefined, { noStation: true }),
    enabled: !!me.data,
    select: (r) => asArray<StationRef & { phone?: string }>(r),
  });

  React.useEffect(() => {
    if (me.isError) router.replace('/login');
  }, [me.isError, router]);

  const choose = React.useCallback(
    (s: StationRef) => {
      switchStation(s);
      const next = params.get('next');
      router.replace(next && next.startsWith('/') && !next.startsWith('//') ? next : '/');
    },
    [switchStation, params, router],
  );

  React.useEffect(() => {
    if (stations.data?.length === 1) choose(stations.data[0]);
  }, [stations.data, choose]);

  return (
    <div className="min-h-screen bg-gradient-to-br from-primary/10 via-background to-background p-4 sm:p-8">
      <div className="mx-auto max-w-5xl">
        <div className="mb-6 flex items-center justify-between">
          <Logo />
          <div className="flex items-center gap-3 text-sm">
            {me.data && (
              <span className="text-muted-foreground">
                {me.data.name}
              </span>
            )}
            <Button variant="outline" size="sm" onClick={() => logout(() => qc.clear())}>
              <LogOut /> Logout
            </Button>
          </div>
        </div>
        <h1 className="mb-1 text-xl font-semibold">Select a station</h1>
        <p className="mb-5 text-sm text-muted-foreground">You can switch stations at any time from the top bar.</p>
        {stations.isError && <ErrorState error={stations.error} />}
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {(me.isLoading || stations.isLoading) && Array.from({ length: 3 }).map((_, i) => <Skeleton key={i} className="h-32" />)}
          {stations.data?.map((s) => (
            <button key={s.id} onClick={() => choose(s)} className="text-left focus:outline-none">
              <Card className="h-full p-5 transition hover:border-primary hover:shadow-md focus-within:ring-2">
                <div className="flex items-start gap-3">
                  <span className="flex size-10 items-center justify-center rounded-md bg-primary/10 text-primary">
                    <Building2 className="size-5" />
                  </span>
                  <div className="min-w-0">
                    <div className="font-semibold">{s.name}</div>
                    <div className="text-xs font-medium text-primary">{s.code}</div>
                    <div className="text-xs text-muted-foreground">{me.data?.stations.find((entry) => entry.station.id === s.id)?.role ?? me.data?.role}</div>
                    {s.address && (
                      <div className="mt-2 flex items-start gap-1 text-xs text-muted-foreground">
                        <MapPin className="mt-0.5 size-3 shrink-0" /> {s.address}
                      </div>
                    )}
                  </div>
                </div>
              </Card>
            </button>
          ))}
        </div>
        {stations.data && stations.data.length === 0 && (
          <Card>
            <EmptyState icon={Building2} title="No stations assigned" description="Ask an administrator to give you access to a station." />
          </Card>
        )}
      </div>
    </div>
  );
}

export default function StationsPage() {
  return (
    <Suspense>
      <StationsInner />
    </Suspense>
  );
}
