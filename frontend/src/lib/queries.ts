'use client';
import * as React from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from './api';
import { asArray, pick } from './utils';
import { fmtMoney } from './format';
import type { Account, AccountType, Employee, Nozzle, Product, Shift, ShiftTemplate, Tank } from './types';
import type { ComboOption } from '@/components/ui/combobox';

const LOOKUP_STALE = 60_000;

export function useAccounts(params: { type?: AccountType | AccountType[]; leafOnly?: boolean } = { leafOnly: true }) {
  const types = Array.isArray(params.type) ? params.type : params.type ? [params.type] : [];
  const leafOnly = params.leafOnly ?? true;
  return useQuery({
    queryKey: ['accounts', { leafOnly }],
    queryFn: () => api.get<Account[]>('/accounts', { leafOnly: leafOnly ? 'true' : undefined }),
    staleTime: LOOKUP_STALE,
    select: (rows) => {
      const list = asArray<Account>(rows);
      return types.length ? list.filter((a) => types.includes(a.type)) : list;
    },
  });
}

export function accountOptions(accounts: Account[] | undefined, showBalance = true): ComboOption[] {
  return (accounts ?? [])
    .filter((a) => a.active !== false)
    .map((a) => ({
      value: a.id,
      label: a.name,
      sub: [a.code, a.type, a.phone, a.vehicleNumbers?.join(' ')].filter(Boolean).join(' · '),
      right: showBalance && a.balance !== undefined ? fmtMoney(a.balance) : undefined,
      keywords: `${a.code} ${a.phone ?? ''} ${a.cnic ?? ''} ${(a.vehicleNumbers ?? []).join(' ')}`,
    }));
}

export function useProducts(category?: 'FUEL' | 'LUBRICANT') {
  return useQuery({
    queryKey: ['products', category ?? 'ALL'],
    queryFn: () => api.get<Product[]>('/products', { category }),
    staleTime: LOOKUP_STALE,
    select: (r) => asArray<Product>(r),
  });
}

export function useTanks() {
  return useQuery({ queryKey: ['tanks'], queryFn: () => api.get<Tank[]>('/tanks'), staleTime: LOOKUP_STALE, select: (r) => asArray<Tank>(r) });
}

export function useNozzles() {
  return useQuery({ queryKey: ['nozzles'], queryFn: () => api.get<Nozzle[]>('/nozzles'), staleTime: LOOKUP_STALE, select: (r) => asArray<Nozzle>(r) });
}

export function useEmployees() {
  return useQuery({ queryKey: ['employees'], queryFn: () => api.get<Employee[]>('/employees'), staleTime: LOOKUP_STALE, select: (r) => asArray<Employee>(r) });
}

export function useShiftTemplates() {
  return useQuery({
    queryKey: ['shift-templates'],
    queryFn: () => api.get<ShiftTemplate[]>('/shift-templates'),
    staleTime: LOOKUP_STALE,
    select: (r) => asArray<ShiftTemplate>(r).slice().sort((a, b) => (a.sequence ?? 0) - (b.sequence ?? 0)),
  });
}

export function useOpenShifts() {
  return useQuery({ queryKey: ['shifts', 'open'], queryFn: () => api.get<Shift[]>('/shifts/open'), staleTime: 15_000, select: (r) => asArray<Shift>(r) });
}

export function useShiftsRange(from: string, to: string, status?: string) {
  return useQuery({
    queryKey: ['shifts', 'list', from, to, status ?? ''],
    queryFn: () => api.get<Shift[]>('/shifts', { from, to, status }),
    select: (r) => asArray<Shift>(r),
  });
}

export interface CurrentRate {
  productId: string;
  name: string;
  category: 'FUEL' | 'LUBRICANT';
  sellingRate: string;
  purchaseRate: string;
  effectiveAt: string;
}

export function useCurrentRates() {
  return useQuery({ queryKey: ['rates', 'current'], queryFn: () => api.get<CurrentRate[]>('/rates/current'), staleTime: 30_000, select: (r) => asArray<CurrentRate>(r) });
}

export function shiftLabel(s: Shift | undefined | null) {
  if (!s) return '';
  const name = pick<string>(s, 'template.name', 'templateName', 'name') ?? 'Shift';
  const d = String(s.businessDate ?? '').slice(0, 10);
  const [y, m, dd] = d.split('-');
  const date = y && m && dd ? `${dd}-${m}-${y}` : '';
  return `${[name, date, s.docNo].filter(Boolean).join(' · ')}${s.status === 'CLOSED' ? ' (closed)' : ''}`;
}

export function shiftOptions(shifts: Shift[] | undefined): ComboOption[] {
  return (shifts ?? []).map((s) => ({ value: s.id, label: shiftLabel(s) }));
}

/** id → name maps for resolving names in document lists. */
export function useNameMaps() {
  const accounts = useAccounts({ leafOnly: false });
  const products = useProducts();
  const tanks = useTanks();
  const employees = useEmployees();
  return React.useMemo(() => {
    const m = <T extends { id: string }>(rows: T[] | undefined, f: (r: T) => string) => new Map((rows ?? []).map((r) => [r.id, f(r)]));
    return {
      account: m(accounts.data, (a) => a.name),
      product: m(products.data, (p) => p.name),
      tank: m(tanks.data, (t) => t.name),
      employee: m(employees.data, (e) => e.name),
    };
  }, [accounts.data, products.data, tanks.data, employees.data]);
}

/** Invalidate everything after a posting — balances, stock and dashboards all move together. */
export function useInvalidateAll() {
  const qc = useQueryClient();
  return React.useCallback(() => qc.invalidateQueries({ predicate: (q) => q.queryKey[0] !== 'me' }), [qc]);
}
