'use client';
import * as React from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useTheme } from 'next-themes';
import { Building2, CalendarDays, Check, ChevronDown, LogOut, Menu, Moon, PanelLeftClose, PanelLeftOpen, Sun, UserRound } from 'lucide-react';
import { api } from '@/lib/api';
import { logout, useMe, useStationRef, useSwitchStation } from '@/lib/auth';
import { canSee, NAV } from '@/lib/nav';
import { useOpenShifts } from '@/lib/queries';
import { fmtDate, todayKhi } from '@/lib/format';
import { asArray, cn } from '@/lib/utils';
import { useLocalStorage } from '@/lib/hooks';
import { Logo } from './logo';
import { Button } from './ui/button';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from './ui/dropdown';
import { Skeleton } from './ui/card';
import * as Tooltip from '@radix-ui/react-tooltip';
import { setStation, type StationRef } from '@/lib/session';

function isActive(path: string, href: string) {
  if (href === '/') return path === '/';
  if (href === '/bank') return path === '/bank';
  return path === href || path.startsWith(href + '/');
}

function Sidebar({ collapsed, onNavigate }: { collapsed: boolean; onNavigate?: () => void }) {
  const path = usePathname();
  const { data: me } = useMe();
  const st = useStationRef();
  return (
    <nav className="flex-1 overflow-y-auto py-2">
      {NAV.map((g) => {
        const items = g.items.filter((i) => canSee(me, st?.id, i));
        if (!items.length) return null;
        return (
          <div key={g.label} className="mb-2">
            {!collapsed && <div className="px-4 pb-1 pt-2 text-[10px] font-semibold uppercase tracking-wider text-sidebar-foreground/50">{g.label}</div>}
            {collapsed && <div className="mx-3 my-1 h-px bg-sidebar-foreground/10" />}
            {items.map((i) => {
              const active = isActive(path, i.href);
              const link = (
                <Link
                  key={i.href}
                  href={i.href}
                  onClick={onNavigate}
                  className={cn(
                    'mx-2 flex items-center gap-3 rounded-md px-2.5 py-2 text-sm text-sidebar-foreground/80 transition-colors hover:bg-sidebar-accent hover:text-sidebar-foreground',
                    active && 'bg-primary text-white hover:bg-primary',
                    collapsed && 'justify-center px-0',
                  )}
                >
                  <i.icon className="size-4.5 shrink-0" />
                  {!collapsed && <span className="truncate">{i.label}</span>}
                </Link>
              );
              return collapsed ? (
                <Tooltip.Root key={i.href}>
                  <Tooltip.Trigger asChild>{link}</Tooltip.Trigger>
                  <Tooltip.Portal>
                    <Tooltip.Content side="right" sideOffset={8} className="z-50 rounded-md bg-foreground px-2 py-1 text-xs text-background shadow">
                      {i.label}
                    </Tooltip.Content>
                  </Tooltip.Portal>
                </Tooltip.Root>
              ) : (
                link
              );
            })}
          </div>
        );
      })}
    </nav>
  );
}

function StationSwitcher() {
  const st = useStationRef();
  const switchStation = useSwitchStation();
  const router = useRouter();
  const stations = useQuery({
    queryKey: ['stations-mine'],
    queryFn: () => api.get<StationRef[]>('/stations', undefined, { noStation: true }),
    select: (r) => asArray<StationRef>(r),
    staleTime: 5 * 60_000,
  });
  React.useEffect(() => {
    const current = stations.data?.find((s) => s.id === st?.id);
    if (current && (current.name !== st?.name || current.code !== st?.code)) setStation(current);
  }, [stations.data, st?.id, st?.name, st?.code]);
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" className="h-9 max-w-[16rem] gap-2 px-2">
          <Building2 className="text-primary" />
          <span className="truncate font-semibold">{st?.name ?? 'Select station'}</span>
          {st?.code && <span className="hidden text-xs text-muted-foreground sm:inline">{st.code}</span>}
          <ChevronDown className="opacity-60" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-64">
        <DropdownMenuLabel>Switch station</DropdownMenuLabel>
        {stations.data?.map((s) => (
          <DropdownMenuItem
            key={s.id}
            onSelect={() => {
              if (s.id === st?.id) return;
              switchStation(s);
              router.push('/');
            }}
          >
            <Check className={cn(s.id === st?.id ? 'opacity-100' : 'opacity-0')} />
            <div className="min-w-0">
              <div className="truncate">{s.name}</div>
              <div className="text-xs text-muted-foreground">{s.code}</div>
            </div>
          </DropdownMenuItem>
        ))}
        <DropdownMenuSeparator />
        <DropdownMenuItem onSelect={() => router.push('/stations')}>All stations…</DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function BusinessDate() {
  const open = useOpenShifts();
  const date = React.useMemo(() => {
    const dates = (open.data ?? []).map((s) => String(s.businessDate).slice(0, 10)).sort();
    return dates[0] ?? todayKhi();
  }, [open.data]);
  return (
    <div className="hidden items-center gap-1.5 rounded-md border px-2 py-1 text-xs md:flex" title="Current business date">
      <CalendarDays className="size-3.5 text-primary" />
      <span className="font-medium tabular-nums">{fmtDate(date)}</span>
      {open.data && open.data.length > 0 && <span className="rounded bg-success/15 px-1 text-success">shift open</span>}
    </div>
  );
}

function ThemeToggle() {
  const { resolvedTheme, setTheme } = useTheme();
  const [mounted, setMounted] = React.useState(false);
  React.useEffect(() => setMounted(true), []);
  return (
    <Button variant="ghost" size="icon" aria-label="Toggle theme" onClick={() => setTheme(resolvedTheme === 'dark' ? 'light' : 'dark')}>
      {mounted && resolvedTheme === 'dark' ? <Sun /> : <Moon />}
    </Button>
  );
}

export function AppShell({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const path = usePathname();
  const qc = useQueryClient();
  const me = useMe();
  const st = useStationRef();
  const [ready, setReady] = React.useState(false);
  const [collapsed, setCollapsed] = useLocalStorage('pumperp.sidebar.collapsed', false);
  const [mobileOpen, setMobileOpen] = React.useState(false);

  React.useEffect(() => {
    setReady(true);
  }, []);
  React.useEffect(() => {
    if (!ready) return;
    if (me.isError) router.replace(`/login?next=${encodeURIComponent(path)}`);
    else if (me.data && !st) router.replace(`/stations?next=${encodeURIComponent(path)}`);
    else if (me.data && st && !me.data.stations.some((s) => s.station.id === st.id)) router.replace('/stations');
  }, [ready, me.isError, me.data, st, router, path]);

  React.useEffect(() => setMobileOpen(false), [path]);

  if (!ready || me.isLoading || !me.data || !st || !me.data.stations.some((s) => s.station.id === st.id)) {
    return (
      <div className="flex min-h-screen items-center justify-center">
        <div className="w-64 space-y-3">
          <Skeleton className="h-8" />
          <Skeleton className="h-4" />
          <Skeleton className="h-4 w-2/3" />
        </div>
      </div>
    );
  }

  return (
    <div className="flex h-screen overflow-hidden">
      {/* desktop sidebar */}
      <aside className={cn('no-print hidden flex-col bg-sidebar text-sidebar-foreground transition-[width] duration-200 lg:flex', collapsed ? 'w-16' : 'w-60')}>
        <div className={cn('flex h-14 items-center border-b border-white/10 px-3', collapsed ? 'justify-center' : 'justify-between')}>
          <Link href="/" className="text-white">
            <Logo compact={collapsed} />
          </Link>
        </div>
        <Sidebar collapsed={collapsed} />
        <button
          onClick={() => setCollapsed(!collapsed)}
          className="flex h-10 items-center justify-center gap-2 border-t border-white/10 text-xs text-sidebar-foreground/70 hover:text-white"
        >
          {collapsed ? <PanelLeftOpen className="size-4" /> : <><PanelLeftClose className="size-4" /> Collapse</>}
        </button>
      </aside>

      {/* tablet/mobile drawer */}
      {mobileOpen && (
        <div className="no-print fixed inset-0 z-40 lg:hidden">
          <div className="absolute inset-0 bg-black/50" onClick={() => setMobileOpen(false)} />
          <aside className="absolute inset-y-0 left-0 flex w-64 flex-col bg-sidebar text-sidebar-foreground shadow-xl">
            <div className="flex h-14 items-center border-b border-white/10 px-3 text-white">
              <Logo />
            </div>
            <Sidebar collapsed={false} onNavigate={() => setMobileOpen(false)} />
          </aside>
        </div>
      )}

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="no-print flex h-14 shrink-0 items-center gap-2 border-b bg-card px-2 sm:px-4">
          <Button variant="ghost" size="icon" className="lg:hidden" onClick={() => setMobileOpen(true)} aria-label="Menu">
            <Menu />
          </Button>
          <Link href="/" className="lg:hidden">
            <Logo compact />
          </Link>
          <StationSwitcher />
          <BusinessDate />
          <div className="ml-auto flex items-center gap-1">
            <ThemeToggle />
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="ghost" className="gap-2 px-2">
                  <span className="flex size-7 items-center justify-center rounded-full bg-primary/15 text-primary">
                    <UserRound className="size-4" />
                  </span>
                  <span className="hidden text-left leading-tight sm:block">
                    <span className="block text-sm font-medium">{me.data.name}</span>
                    <span className="block text-[10px] uppercase tracking-wide text-muted-foreground">{me.data.role}</span>
                  </span>
                  <ChevronDown className="opacity-60" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent>
                <DropdownMenuLabel>
                  {me.data.name} <span className="font-normal">(@{me.data.username})</span>
                </DropdownMenuLabel>
                <DropdownMenuSeparator />
                <DropdownMenuItem onSelect={() => logout(() => qc.clear())} className="text-destructive">
                  <LogOut /> Logout
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        </header>
        <div className="print-only mb-2 border-b pb-2 text-center">
          <div className="text-lg font-bold">{st.name}</div>
          {st.address && <div className="text-xs">{st.address}</div>}
        </div>
        <main className="flex-1 overflow-y-auto p-3 sm:p-5">{children}</main>
      </div>
    </div>
  );
}
