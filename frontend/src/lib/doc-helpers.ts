'use client';
import * as React from 'react';
import { accountOptions, shiftOptions, useAccounts, useOpenShifts, useShiftsRange } from './queries';
import { addDays, todayKhi, ymd } from './format';
import type { AccountType } from './types';

/** Default business date / shift for new documents: the open shift if any, else today. */
export function useDocDefaults(doc?: any) {
  const open = useOpenShifts();
  const recent = useShiftsRange(addDays(todayKhi(), -7), todayKhi());
  const first = open.data?.[0];
  const date = doc?.businessDate ? ymd(doc.businessDate) : first ? ymd(first.businessDate) : todayKhi();
  const shiftId = doc ? (doc.shiftId ?? '') : (first?.id ?? '');
  const opts = React.useMemo(() => {
    const m = new Map<string, any>();
    for (const s of [...(open.data ?? []), ...(recent.data ?? [])]) m.set(s.id, s);
    if (doc?.shift?.id) m.set(doc.shift.id, doc.shift);
    return shiftOptions(Array.from(m.values()));
  }, [open.data, recent.data, doc]);
  return { date, shiftId, shiftOpts: opts, ready: !open.isLoading };
}

export function useAccountOpts(type?: AccountType | AccountType[]) {
  const q = useAccounts({ type, leafOnly: true });
  return { options: React.useMemo(() => accountOptions(q.data), [q.data]), accounts: q.data ?? [], loading: q.isLoading };
}

/** '1234.500' → '1234.5' style passthrough of decimals from the API into form strings. */
export function s(v: any) {
  return v === null || v === undefined ? '' : String(v);
}
