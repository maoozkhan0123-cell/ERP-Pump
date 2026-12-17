/** Selected station (persisted in localStorage) — sent as X-Station-Id on every request. */
export interface StationRef {
  id: string;
  code: string;
  name: string;
  address?: string | null;
}

const KEY = 'pumperp.station';
type Listener = (s: StationRef | null) => void;
const listeners = new Set<Listener>();

export function getStation(): StationRef | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(KEY);
    return raw ? (JSON.parse(raw) as StationRef) : null;
  } catch {
    return null;
  }
}

export function setStation(s: StationRef | null) {
  if (typeof window === 'undefined') return;
  if (s) window.localStorage.setItem(KEY, JSON.stringify({ id: s.id, code: s.code, name: s.name, address: s.address ?? null }));
  else window.localStorage.removeItem(KEY);
  listeners.forEach((l) => l(s));
}

export function onStationChange(l: Listener) {
  listeners.add(l);
  return () => {
    listeners.delete(l);
  };
}
