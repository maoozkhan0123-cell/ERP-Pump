'use client';
import * as React from 'react';
import * as P from '@radix-ui/react-popover';
import { Check, ChevronDown, X } from 'lucide-react';
import { cn } from '@/lib/utils';
import { inputClass } from './input';

export interface ComboOption {
  value: string;
  label: string;
  sub?: string;
  right?: string;
  keywords?: string;
}

/** Searchable select. Arrow keys + Enter to pick, Esc to close. */
export function Combobox({
  options,
  value,
  onChange,
  placeholder = 'Select…',
  disabled,
  clearable,
  className,
  invalid,
  id,
  emptyText = 'No matches',
}: {
  options: ComboOption[];
  value: string | null | undefined;
  onChange: (v: string, opt?: ComboOption) => void;
  placeholder?: string;
  disabled?: boolean;
  clearable?: boolean;
  className?: string;
  invalid?: boolean;
  id?: string;
  emptyText?: string;
}) {
  const [open, setOpen] = React.useState(false);
  const [q, setQ] = React.useState('');
  const [hi, setHi] = React.useState(0);
  const listRef = React.useRef<HTMLDivElement>(null);
  const triggerRef = React.useRef<HTMLButtonElement>(null);
  const selected = options.find((o) => o.value === value);
  const filtered = React.useMemo(() => {
    const s = q.trim().toLowerCase();
    if (!s) return options.slice(0, 300);
    const terms = s.split(/\s+/);
    return options.filter((o) => {
      const hay = `${o.label} ${o.sub ?? ''} ${o.keywords ?? ''}`.toLowerCase();
      return terms.every((t) => hay.includes(t));
    }).slice(0, 300);
  }, [options, q]);

  React.useEffect(() => setHi(0), [q, open]);
  React.useEffect(() => {
    listRef.current?.querySelector(`[data-idx="${hi}"]`)?.scrollIntoView({ block: 'nearest' });
  }, [hi]);

  const pick = (o: ComboOption) => {
    onChange(o.value, o);
    setOpen(false);
    setQ('');
    // move focus to the next field after picking (keyboard-first)
    setTimeout(() => triggerRef.current?.focus(), 0);
  };

  return (
    <P.Root open={open} onOpenChange={setOpen}>
      <P.Trigger asChild disabled={disabled}>
        <button
          ref={triggerRef}
          id={id}
          type="button"
          data-invalid={invalid || undefined}
          className={cn(inputClass, 'items-center justify-between gap-2 text-left', !selected && 'text-muted-foreground', invalid && 'border-destructive', className)}
          onKeyDown={(e) => {
            if (e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) {
              setQ(e.key);
              setOpen(true);
              e.preventDefault();
            } else if (e.key === 'ArrowDown') {
              setOpen(true);
              e.preventDefault();
            }
          }}
        >
          <span className="truncate">{selected ? selected.label : placeholder}</span>
          <span className="flex items-center gap-1">
            {clearable && selected && !disabled && (
              <X
                className="size-3.5 opacity-60 hover:opacity-100"
                onPointerDown={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  onChange('');
                }}
              />
            )}
            <ChevronDown className="size-4 opacity-60" />
          </span>
        </button>
      </P.Trigger>
      <P.Portal>
        <P.Content
          align="start"
          sideOffset={4}
          className="z-[60] w-[var(--radix-popover-trigger-width)] min-w-64 rounded-md border bg-popover p-1 shadow-lg"
          onOpenAutoFocus={(e) => {
            e.preventDefault();
            (e.currentTarget as HTMLElement).querySelector('input')?.focus();
          }}
        >
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Search…"
            className="mb-1 h-8 w-full rounded-sm border border-input bg-card px-2 text-sm outline-none focus:ring-1 focus:ring-ring"
            onKeyDown={(e) => {
              if (e.key === 'ArrowDown') {
                setHi((h) => Math.min(h + 1, filtered.length - 1));
                e.preventDefault();
              } else if (e.key === 'ArrowUp') {
                setHi((h) => Math.max(h - 1, 0));
                e.preventDefault();
              } else if (e.key === 'Enter') {
                e.preventDefault();
                e.stopPropagation();
                if (filtered[hi]) pick(filtered[hi]);
              }
            }}
          />
          <div ref={listRef} className="max-h-64 overflow-auto">
            {filtered.length === 0 && <div className="px-2 py-3 text-center text-xs text-muted-foreground">{emptyText}</div>}
            {filtered.map((o, i) => (
              <div
                key={o.value}
                data-idx={i}
                onMouseEnter={() => setHi(i)}
                onMouseDown={(e) => {
                  e.preventDefault();
                  pick(o);
                }}
                className={cn('flex cursor-pointer items-center gap-2 rounded-sm px-2 py-1.5 text-sm', i === hi && 'bg-accent text-accent-foreground')}
              >
                <Check className={cn('size-3.5 shrink-0', o.value === value ? 'opacity-100' : 'opacity-0')} />
                <div className="min-w-0 flex-1">
                  <div className="truncate">{o.label}</div>
                  {o.sub && <div className="truncate text-xs text-muted-foreground">{o.sub}</div>}
                </div>
                {o.right && <span className="text-xs tabular-nums text-muted-foreground">{o.right}</span>}
              </div>
            ))}
          </div>
        </P.Content>
      </P.Portal>
    </P.Root>
  );
}
