'use client';

import * as React from 'react';
import { ArrowRight } from 'lucide-react';
import { D, fmtMoney, fmtQty } from '@/lib/format';
import { cn } from '@/lib/utils';
import type { Section } from './dashboard-data';

export function money(currency: string, value: string | number) { return `${currency} ${fmtMoney(value)}`; }
export function qty(value: string | number | { toString(): string }, digits = 1) { return fmtQty(String(value), digits); }
export function pct(part: string | number, total: string | number) { return D(total).gt(0) ? Math.max(0, Math.min(100, D(part).div(D(total)).times(100).toNumber())) : 0; }
export function DashboardHeading({ eyebrow, title, description, action, className }: { eyebrow: string; title: string; description: string; action?: React.ReactNode; className?: string }) {
  return <div className={cn('flex flex-wrap items-end justify-between gap-4', className)}><div><p className="text-[11px] font-bold uppercase tracking-[0.18em] text-primary">{eyebrow}</p><h1 className="mt-2 text-2xl font-semibold tracking-tight text-foreground sm:text-[30px]">{title}</h1><p className="mt-1 text-sm text-muted-foreground">{description}</p></div>{action}</div>;
}
export function Metric({ label, value, caption, tone = 'default', className }: { label: string; value: React.ReactNode; caption: string; tone?: 'default' | 'success' | 'warning' | 'danger'; className?: string }) {
  return <div className={cn('rounded-2xl border bg-card p-4 shadow-[0_1px_3px_rgba(15,23,42,.04)]', className)}><p className="text-xs font-medium text-muted-foreground">{label}</p><p className={cn('metric-value mt-3 text-xl font-semibold tracking-tight sm:text-2xl', tone === 'success' && 'text-success', tone === 'warning' && 'text-warning', tone === 'danger' && 'text-destructive')}>{value}</p><p className="mt-1 text-xs text-muted-foreground">{caption}</p></div>;
}
export function Panel({ title, subtitle, action, children, className }: { title: string; subtitle?: string; action?: React.ReactNode; children: React.ReactNode; className?: string }) {
  return <section className={cn('min-w-0 overflow-hidden rounded-2xl border bg-card shadow-[0_1px_3px_rgba(15,23,42,.04)]', className)}><div className="flex flex-wrap items-start justify-between gap-3 border-b px-5 py-4"><div><h2 className="text-sm font-semibold sm:text-base">{title}</h2>{subtitle && <p className="mt-0.5 text-xs text-muted-foreground">{subtitle}</p>}</div>{action}</div><div className="p-5">{children}</div></section>;
}
export function DashboardLink({ label, section, onSection }: { label: string; section: Section; onSection: (section: Section) => void }) {
  return <button type="button" onClick={() => onSection(section)} className="inline-flex items-center gap-1 text-xs font-semibold text-primary hover:underline">{label}<ArrowRight className="size-3.5" /></button>;
}
export function Empty({ title, detail }: { title: string; detail: string }) { return <div className="rounded-xl border border-dashed bg-muted/25 px-4 py-8 text-center"><p className="text-sm font-medium">{title}</p><p className="mt-1 text-xs text-muted-foreground">{detail}</p></div>; }
export function Bar({ value, tone = 'bg-primary' }: { value: number; tone?: string }) { return <div className="h-2 overflow-hidden rounded-full bg-muted"><div className={cn('h-full rounded-full', tone)} style={{ width: `${Math.max(0, Math.min(100, value))}%` }} /></div>; }
