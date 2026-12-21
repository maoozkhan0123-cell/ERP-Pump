'use client';

import * as React from 'react';
import { useRouter } from 'next/navigation';
import { ArrowRight, Search } from 'lucide-react';
import { useMe, useStationRef } from '@/lib/auth';
import { canSee, NAV } from '@/lib/nav';
import { Dialog, DialogContent } from './ui/dialog';
import { cn } from '@/lib/utils';

/** Station-scoped page search. Records stay behind their existing permission-checked pages. */
export function CommandPalette({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  const router = useRouter();
  const { data: me } = useMe();
  const station = useStationRef();
  const [query, setQuery] = React.useState('');
  const [selected, setSelected] = React.useState(0);
  React.useEffect(() => { if (!open) { setQuery(''); setSelected(0); } }, [open]);
  const pages = React.useMemo(() => NAV.flatMap((group) => group.items
    .filter((item) => canSee(me, station?.id, item))
    .map((item) => ({ ...item, group: group.label }))), [me, station?.id]);
  const results = React.useMemo(() => {
    const term = query.trim().toLowerCase();
    return (term ? pages.filter((page) => `${page.label} ${page.group}`.toLowerCase().includes(term)) : pages.slice(0, 9)).slice(0, 14);
  }, [pages, query]);
  const go = (href: string) => { onOpenChange(false); router.push(href); };
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent title="Find a page" description="Search pages available at this station" size="sm" className="top-[28%] p-0">
        <div className="flex items-center gap-3 border-b px-4 py-2">
          <Search className="size-4 text-muted-foreground" />
          <input
            value={query}
            onChange={(event) => { setQuery(event.target.value); setSelected(0); }}
            onKeyDown={(event) => {
              if (event.key === 'ArrowDown') { event.preventDefault(); setSelected((value) => Math.min(results.length - 1, value + 1)); }
              if (event.key === 'ArrowUp') { event.preventDefault(); setSelected((value) => Math.max(0, value - 1)); }
              if (event.key === 'Enter' && results[selected]) { event.preventDefault(); go(results[selected].href); }
            }}
            placeholder="Search operations, reports, accounts..."
            aria-label="Search available pages"
            className="h-10 w-full bg-transparent text-sm outline-none placeholder:text-muted-foreground"
          />
          <kbd className="rounded border px-1.5 py-0.5 text-[10px] text-muted-foreground">ESC</kbd>
        </div>
        <div className="max-h-72 overflow-y-auto p-2">
          {results.length ? results.map((page, index) => (
            <button key={page.href} type="button" onMouseEnter={() => setSelected(index)} onClick={() => go(page.href)} className={cn('flex w-full items-center gap-3 rounded-lg px-3 py-2 text-left text-sm outline-none', selected === index ? 'bg-accent text-accent-foreground' : 'hover:bg-muted')}>
              <page.icon className="size-4 shrink-0 text-primary" />
              <span className="min-w-0 flex-1 truncate">{page.label}</span>
              <span className="text-[11px] text-muted-foreground">{page.group}</span>
              <ArrowRight className="size-3.5 text-muted-foreground" />
            </button>
          )) : <p className="px-3 py-7 text-center text-sm text-muted-foreground">No available page matches this search.</p>}
        </div>
        <div className="border-t px-4 py-2 text-[11px] text-muted-foreground">Use arrow keys and Enter to open a page. Record search remains inside its authorized module.</div>
      </DialogContent>
    </Dialog>
  );
}
