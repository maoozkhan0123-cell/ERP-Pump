'use client';
import * as React from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useTheme } from 'next-themes';
import { Building2, CalendarDays, Check, ChevronDown, LayoutGrid, LogOut, Menu, Moon, PanelLeftClose, PanelLeftOpen, Plus, Search, Sun, UserRound, X } from 'lucide-react';
import { QuickCalculatorButton } from './calculator';
import { AssistantWidget } from './assistant-widget';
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
import { CommandPalette } from './command-palette';
import { BusinessSwitcher } from './business/BusinessSwitcher';

function isActive(path: string, href: string) {
  if (href === '/') return path === '/';
  if (href === '/bank') return path === '/bank';
  return path === href || path.startsWith(href + '/');
}

function Sidebar({ collapsed, onNavigate }: { collapsed: boolean; onNavigate?: () => void }) {
  const path = usePathname();
  const { data: me } = useMe();
  const st = useStationRef();
  const [openGroups, setOpenGroups] = useLocalStorage<string[]>('pumperp.sidebar.groups', ['Shift Operations']);
  const [closedForCurrentPage, setClosedForCurrentPage] = React.useState<string[]>([]);
  React.useEffect(() => setClosedForCurrentPage([]), [path]);
  return (
    <nav aria-label="Main navigation" className="flex-1 overflow-y-auto px-2 py-3">
      {NAV.map((g) => {
        const items = g.items.filter((i) => canSee(me, st?.id, i));
        if (!items.length) return null;
        const activeGroup = items.some((i) => isActive(path, i.href));
        const expanded = (activeGroup || openGroups.includes(g.label)) && !closedForCurrentPage.includes(g.label);
        const GroupIcon = items[0].icon;
        if (g.label === 'Home') {
          const i = items[0];
          return (
            <Tooltip.Root key={g.label}>
              <Tooltip.Trigger asChild>
                <Link href={i.href} onClick={onNavigate} aria-current={isActive(path, i.href) ? 'page' : undefined} className={cn(
                  'mb-2 flex h-10 items-center gap-3 rounded-lg px-3 text-sm font-medium text-sidebar-foreground/75 transition-colors hover:bg-sidebar-accent hover:text-white',
                  isActive(path, i.href) && 'bg-white/12 text-white ring-1 ring-white/10', collapsed && 'justify-center px-0',
                )}>
                  <i.icon className="size-4.5 shrink-0" />
                  {!collapsed && <span>Overview</span>}
                </Link>
              </Tooltip.Trigger>
              {collapsed && <Tooltip.Portal><Tooltip.Content side="right" sideOffset={8} className="z-50 rounded-lg bg-foreground px-2.5 py-1.5 text-xs text-background shadow">Overview</Tooltip.Content></Tooltip.Portal>}
            </Tooltip.Root>
          );
        }
        if (collapsed) return (
          <Tooltip.Root key={g.label}>
            <Tooltip.Trigger asChild>
              <Link href={items[0].href} onClick={onNavigate} aria-label={g.label} className={cn('mb-1 flex h-10 items-center justify-center rounded-lg text-sidebar-foreground/70 hover:bg-sidebar-accent hover:text-white', activeGroup && 'bg-white/12 text-white ring-1 ring-white/10')}>
                <GroupIcon className="size-4.5" />
              </Link>
            </Tooltip.Trigger>
            <Tooltip.Portal><Tooltip.Content side="right" sideOffset={8} className="z-50 rounded-lg bg-foreground px-2.5 py-1.5 text-xs text-background shadow">{g.label}</Tooltip.Content></Tooltip.Portal>
          </Tooltip.Root>
        );
        return (
          <div key={g.label} className="mb-1">
            <button type="button" aria-expanded={expanded} onClick={() => {
              setOpenGroups(expanded ? openGroups.filter((name) => name !== g.label) : [...openGroups, g.label]);
              setClosedForCurrentPage(expanded ? [...closedForCurrentPage, g.label] : closedForCurrentPage.filter((name) => name !== g.label));
            }} className={cn('flex h-10 w-full items-center gap-3 rounded-lg px-3 text-left text-sm font-medium text-sidebar-foreground/70 transition-colors hover:bg-sidebar-accent hover:text-white', activeGroup && 'text-white')}>
              <GroupIcon className="size-4.5 shrink-0" />
              <span className="min-w-0 flex-1 truncate">{g.label}</span>
              <ChevronDown className={cn('size-3.5 transition-transform', expanded && 'rotate-180')} />
            </button>
            {expanded && <div className="mb-2 ml-5 border-l border-white/10 pl-2">
            {items.map((i) => {
              const active = isActive(path, i.href);
              return (
                <Link
                  key={i.href}
                  href={i.href}
                  onClick={onNavigate}
                  aria-current={active ? 'page' : undefined}
                  className={cn(
                    'my-0.5 flex min-h-9 items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-[13px] text-sidebar-foreground/70 transition-colors hover:bg-sidebar-accent hover:text-white',
                    active && 'bg-white/12 font-semibold text-white ring-1 ring-white/10',
                  )}
                >
                  <i.icon className="size-4 shrink-0" />
                  <span className="truncate">{i.label}</span>
                </Link>
              );
            })}
            </div>}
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
  const [search, setSearch] = React.useState('');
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
        <Button variant="ghost" className="h-9 min-w-0 max-w-[16rem] gap-2 px-2">
          <Building2 className="text-primary" />
          <span className="truncate font-semibold">{st?.name ?? 'Select station'}</span>
          {st?.code && <span className="hidden text-xs text-muted-foreground lg:inline">{st.code}</span>}
          <ChevronDown className="opacity-60" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-72">
        <DropdownMenuLabel>Current fuel station</DropdownMenuLabel>
        {(stations.data?.length ?? 0) > 4 && <div className="px-1 pb-1"><input value={search} onChange={(event) => setSearch(event.target.value)} onKeyDown={(event) => event.stopPropagation()} placeholder="Find a station" aria-label="Find a station" className="h-9 w-full rounded-lg border bg-card px-2.5 text-sm outline-none focus:border-primary" /></div>}
        {stations.data?.filter((s) => `${s.name} ${s.code}`.toLowerCase().includes(search.toLowerCase())).map((s) => (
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
        {stations.data && stations.data.filter((s) => `${s.name} ${s.code}`.toLowerCase().includes(search.toLowerCase())).length === 0 && <p className="px-2 py-3 text-xs text-muted-foreground">No matching station</p>}
        <DropdownMenuSeparator />
        <DropdownMenuItem onSelect={() => router.push('/stations')}>All stations…</DropdownMenuItem>
        <DropdownMenuItem onSelect={() => router.push('/businesses')}>Businesses &amp; add business</DropdownMenuItem>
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
    <div className="hidden items-center gap-1.5 rounded-md border px-2 py-1 text-xs 2xl:flex" title="Current business date">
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
    <Button variant="ghost" size="icon" className="hidden sm:inline-flex" aria-label="Toggle theme" onClick={() => setTheme(resolvedTheme === 'dark' ? 'light' : 'dark')}>
      {mounted && resolvedTheme === 'dark' ? <Sun /> : <Moon />}
    </Button>
  );
}

function ThemeMenuItem() {
  const { resolvedTheme, setTheme } = useTheme();
  return <DropdownMenuItem className="sm:hidden" onSelect={() => setTheme(resolvedTheme === 'dark' ? 'light' : 'dark')}>
    {resolvedTheme === 'dark' ? <Sun /> : <Moon />} {resolvedTheme === 'dark' ? 'Light appearance' : 'Dark appearance'}
  </DropdownMenuItem>;
}

function MobileQuickNav() {
  const path = usePathname();
  const { data: me } = useMe();
  const st = useStationRef();
  const quick = [
    { href: '/', label: 'Home' },
    { href: '/shifts', label: 'Shifts' },
    { href: '/meter-reading', label: 'Meters' },
    { href: '/tank-dips', label: 'Tanks' },
    { href: '/denomination', label: 'Cash' },
  ];
  const items = quick.map((entry) => ({ ...entry, nav: NAV.flatMap((group) => group.items).find((item) => item.href === entry.href) }))
    .filter((entry) => entry.nav && canSee(me, st?.id, entry.nav));
  return <nav aria-label="Mobile quick navigation" className="no-print fixed inset-x-0 bottom-0 z-30 flex items-stretch justify-around border-t bg-card/95 pl-2 pr-[84px] pt-1 shadow-[0_-4px_18px_rgba(15,23,42,0.07)] backdrop-blur sm:hidden" style={{ paddingBottom: 'max(0.35rem, env(safe-area-inset-bottom))' }}>
    {items.map((entry) => {
      const Icon = entry.nav!.icon;
      const active = isActive(path, entry.href);
      return <Link key={entry.href} href={entry.href} aria-current={active ? 'page' : undefined} className={cn('flex min-h-12 flex-1 flex-col items-center justify-center gap-0.5 rounded-lg px-1 text-[11px] font-medium text-muted-foreground', active ? 'bg-primary-soft text-primary' : 'hover:text-foreground')}>
        <Icon className="size-5" /><span>{entry.label}</span>
      </Link>;
    })}
  </nav>;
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
  const [commandOpen, setCommandOpen] = React.useState(false);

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
  React.useEffect(() => {
    const onCommand = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        setCommandOpen((value) => !value);
      }
    };
    window.addEventListener('keydown', onCommand);
    return () => window.removeEventListener('keydown', onCommand);
  }, []);
  React.useEffect(() => {
    if (!mobileOpen) return;
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setMobileOpen(false);
    };
    window.addEventListener('keydown', closeOnEscape);
    return () => window.removeEventListener('keydown', closeOnEscape);
  }, [mobileOpen]);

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
        <div className={cn('flex h-16 items-center border-b border-white/10 px-3', collapsed ? 'justify-center' : 'justify-between')}>
          <Link href="/" className="text-white">
            <Logo compact={collapsed} />
          </Link>
        </div>
        <Sidebar collapsed={collapsed} />
        <button
          onClick={() => setCollapsed(!collapsed)}
          aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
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
            <div className="flex h-14 items-center justify-between border-b border-white/10 px-3 text-white">
              <Logo />
              <button type="button" onClick={() => setMobileOpen(false)} aria-label="Close menu" className="rounded-md p-2 text-sidebar-foreground hover:bg-sidebar-accent hover:text-white">
                <X className="size-5" />
              </button>
            </div>
            <Sidebar collapsed={false} onNavigate={() => setMobileOpen(false)} />
          </aside>
        </div>
      )}

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="no-print flex h-16 shrink-0 items-center gap-2 border-b bg-card px-2 sm:px-5">
          <Button variant="ghost" size="icon" className="lg:hidden" onClick={() => setMobileOpen(true)} aria-label="Open menu" aria-expanded={mobileOpen}>
            <Menu />
          </Button>
          <Link href="/" className="hidden sm:block lg:hidden">
            <Logo compact />
          </Link>
          <StationSwitcher />
          <div className="hidden border-l pl-1 sm:block"><BusinessSwitcher compact /></div>
          <BusinessDate />
          <button type="button" onClick={() => setCommandOpen(true)} aria-label="Find a page, Ctrl+K" className="ml-auto hidden h-9 min-w-32 max-w-72 flex-1 items-center gap-2 rounded-lg border bg-muted/60 px-3 text-left text-xs text-muted-foreground transition-colors hover:border-primary/40 hover:bg-card md:flex xl:ml-6">
            <Search className="size-4" />
            <span className="flex-1">Find a page</span>
            <kbd className="rounded border bg-card px-1.5 py-0.5 text-[10px]">Ctrl K</kbd>
          </button>
          <div className="ml-auto flex items-center gap-1.5">
            <Button variant="ghost" size="icon" onClick={() => setCommandOpen(true)} aria-label="Find a page" className="md:hidden"><Search /></Button>
            <DropdownMenu>
              <DropdownMenuTrigger asChild><Button variant="outline" size="sm" className="hidden gap-1.5 xl:inline-flex"><Plus /> New</Button></DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-52">
                <DropdownMenuLabel>Quick actions</DropdownMenuLabel>
                {[
                  { href: '/shifts', label: 'Open shift' },
                  { href: '/meter-reading', label: 'Meter reading' },
                  { href: '/credit-sales', label: 'Credit sale' },
                  { href: '/purchases', label: 'Fuel purchase' },
                  { href: '/denomination', label: 'Cash count' },
                ].filter((action) => NAV.some((group) => group.items.some((item) => item.href === action.href && canSee(me.data, st.id, item)))).map((action) => (
                  <DropdownMenuItem key={action.href} onSelect={() => router.push(action.href)}>{action.label}</DropdownMenuItem>
                ))}
              </DropdownMenuContent>
            </DropdownMenu>
            <Button variant="ghost" size="sm" asChild className="hidden gap-1.5 lg:inline-flex">
              <Link href="/businesses" title="All Businesses Hub">
                <LayoutGrid className="size-4 text-primary" />
                <span>Hub</span>
              </Link>
            </Button>
            <QuickCalculatorButton />
            <ThemeToggle />
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="ghost" className="gap-2 px-2">
                  <span className="flex size-7 items-center justify-center rounded-full bg-primary/15 text-primary">
                    <UserRound className="size-4" />
                  </span>
                  <span className="hidden text-left leading-tight lg:block">
                    <span className="block text-sm font-medium">{me.data.name}</span>
                    <span className="block text-[10px] uppercase tracking-wide text-muted-foreground">{me.data.stations.find((entry) => entry.station.id === st.id)?.role ?? me.data.role}</span>
                  </span>
                  <ChevronDown className="opacity-60" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent>
                <DropdownMenuLabel>
                  {me.data.name} <span className="font-normal">(@{me.data.username})</span>
                </DropdownMenuLabel>
                <DropdownMenuSeparator />
                <ThemeMenuItem />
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
        <main className="flex-1 overflow-y-auto p-4 pb-24 sm:p-5 xl:p-7">{children}</main>
      </div>
      <MobileQuickNav />
      <AssistantWidget key={st.id} scope="station" hidden={mobileOpen} />
      <CommandPalette open={commandOpen} onOpenChange={setCommandOpen} />
    </div>
  );
}
