'use client';
import * as React from 'react';
import { Inbox, TriangleAlert } from 'lucide-react';
import { cn } from '@/lib/utils';
import { Badge, Skeleton } from './ui/card';
import { Input, Label } from './ui/input';
import { fmtMoney, fmtQty, type DecLike } from '@/lib/format';

export function PageHeader({ title, description, actions, className }: { title: React.ReactNode; description?: React.ReactNode; actions?: React.ReactNode; className?: string }) {
  return (
    <div className={cn('mb-5 flex flex-wrap items-end justify-between gap-3 border-b pb-4', className)}>
      <div>
        <h1 className="text-[26px] font-semibold leading-tight tracking-tight">{title}</h1>
        {description && <p className="mt-1 text-sm text-muted-foreground">{description}</p>}
      </div>
      {actions && <div className="no-print flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}

export function EmptyState({ title = 'Nothing here yet', description, icon: Icon = Inbox, action, className }: { title?: string; description?: React.ReactNode; icon?: React.ElementType; action?: React.ReactNode; className?: string }) {
  return (
    <div className={cn('flex flex-col items-center justify-center gap-2 px-4 py-9 text-center', className)}>
      <span className="flex size-11 items-center justify-center rounded-xl bg-primary-soft text-primary"><Icon className="size-5" /></span>
      <p className="text-sm font-medium">{title}</p>
      {description && <p className="max-w-sm text-[13px] text-muted-foreground">{description}</p>}
      {action}
    </div>
  );
}

export function ErrorState({ error, className }: { error: unknown; className?: string }) {
  const msg = (error as any)?.message ?? 'Failed to load';
  return (
    <div className={cn('flex items-center gap-2 rounded-md border border-destructive/30 bg-destructive/5 px-3 py-2 text-sm text-destructive', className)}>
      <TriangleAlert className="size-4" /> {msg}
    </div>
  );
}

export function TableSkeleton({ rows = 6, cols = 6 }: { rows?: number; cols?: number }) {
  return (
    <div className="space-y-2 p-3">
      {Array.from({ length: rows }).map((_, i) => (
        <div key={i} className="flex gap-3">
          {Array.from({ length: cols }).map((__, j) => (
            <Skeleton key={j} className="h-6 flex-1" />
          ))}
        </div>
      ))}
    </div>
  );
}

export function Money({ v, className, dp = 2, signed }: { v: DecLike; className?: string; dp?: number; signed?: boolean }) {
  const s = fmtMoney(v, dp);
  const neg = s.startsWith('-');
  return <span className={cn('tabular-nums', signed && neg && 'text-destructive', signed && !neg && s !== fmtMoney(0, dp) && 'text-success', className)}>{s}</span>;
}

export function Qty({ v, className, dp = 2 }: { v: DecLike; className?: string; dp?: number }) {
  return <span className={cn('tabular-nums', className)}>{fmtQty(v, dp)}</span>;
}

export function StatusBadge({ status }: { status?: string | null }) {
  if (!status) return null;
  const map: Record<string, 'success' | 'secondary' | 'destructive' | 'warning' | 'default'> = {
    OPEN: 'success',
    CLOSED: 'secondary',
    POSTED: 'default',
    DELETED: 'destructive',
  };
  return <Badge variant={map[status] ?? 'outline'}>{status}</Badge>;
}

export function DateRange({ from, to, onChange, className }: { from: string; to: string; onChange: (from: string, to: string) => void; className?: string }) {
  return (
    <div className={cn('flex items-end gap-2', className)}>
      <div className="flex flex-col gap-1">
        <Label>From</Label>
        <Input type="date" value={from} max={to || undefined} onChange={(e) => onChange(e.target.value, to)} className="w-38" />
      </div>
      <div className="flex flex-col gap-1">
        <Label>To</Label>
        <Input type="date" value={to} min={from || undefined} onChange={(e) => onChange(from, e.target.value)} className="w-38" />
      </div>
    </div>
  );
}

export function Stat({ label, value, sub, className, tone }: { label: string; value: React.ReactNode; sub?: React.ReactNode; className?: string; tone?: 'default' | 'success' | 'destructive' | 'warning' }) {
  const t = { default: '', success: 'text-success', destructive: 'text-destructive', warning: 'text-amber-600 dark:text-warning' }[tone ?? 'default'];
  return (
    <div className={cn('rounded-xl border bg-card px-4 py-3', className)}>
      <div className="text-xs text-muted-foreground">{label}</div>
      <div className={cn('metric-value mt-1 text-xl font-semibold', t)}>{value}</div>
      {sub && <div className="text-xs text-muted-foreground">{sub}</div>}
    </div>
  );
}
