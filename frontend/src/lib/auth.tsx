'use client';
import * as React from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from './api';
import { getStation, onStationChange, setStation, type StationRef } from './session';
import type { Me, Station } from './types';
import { allowedActions } from './nav';

export function useMe() {
  return useQuery({
    queryKey: ['me'],
    queryFn: () => api.get<Me>('/auth/me', undefined, { noStation: true, silent: true }),
    staleTime: 5 * 60_000,
    retry: false,
  });
}

export function useStationRef(): StationRef | null {
  return React.useSyncExternalStore(
    (cb) => onStationChange(() => cb()),
    () => {
      const s = getStation();
      return s ? (cachedRef(s) as StationRef) : null;
    },
    () => null,
  );
}

let lastRef: StationRef | null = null;
function cachedRef(s: StationRef) {
  if (lastRef && lastRef.id === s.id && lastRef.name === s.name) return lastRef;
  lastRef = s;
  return s;
}

export function useSwitchStation() {
  const qc = useQueryClient();
  return React.useCallback(
    (s: StationRef) => {
      setStation(s);
      const me = qc.getQueryData<Me>(['me']);
      qc.clear();
      if (me?.stations.some((entry) => entry.station.id === s.id)) qc.setQueryData(['me'], me);
    },
    [qc],
  );
}

/** Current station with settings (GET /stations/current). */
export function useCurrentStation() {
  const st = useStationRef();
  return useQuery({
    queryKey: ['station-current', st?.id],
    queryFn: () => api.get<Station>('/stations/current'),
    enabled: !!st,
    staleTime: 60_000,
  });
}

export function usePerms(module?: string) {
  const { data: me } = useMe();
  const st = useStationRef();
  const role = me?.stations.find((entry) => entry.station.id === st?.id)?.role ?? me?.role;
  const acts = allowedActions(me, st?.id, module);
  return {
    me,
    role,
    isAdmin: role === 'ADMIN',
    canView: acts.includes('view'),
    canAdd: acts.includes('add'),
    canEdit: acts.includes('edit'),
    canDelete: acts.includes('delete'),
    canPrint: acts.includes('print'),
  };
}

export async function logout(qcClear: () => void) {
  try {
    await api.post('/auth/logout', undefined, { noStation: true, silent: true });
  } catch {
    /* ignore */
  }
  setStation(null);
  qcClear();
  window.location.href = '/login';
}
