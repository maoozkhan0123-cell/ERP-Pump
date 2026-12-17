import { clsx, type ClassValue } from 'clsx';
import { twMerge } from 'tailwind-merge';

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

/** Read the first defined value from a list of candidate paths (tolerant of API shape variations). */
export function pick<T = any>(obj: any, ...paths: string[]): T | undefined {
  for (const p of paths) {
    let cur = obj;
    for (const k of p.split('.')) {
      if (cur == null) break;
      cur = cur[k];
    }
    if (cur !== undefined && cur !== null) return cur as T;
  }
  return undefined;
}

export function asArray<T = any>(v: any, ...keys: string[]): T[] {
  if (Array.isArray(v)) return v;
  if (v && typeof v === 'object') {
    for (const k of [...keys, 'items', 'rows', 'data']) if (Array.isArray(v[k])) return v[k];
  }
  return [];
}
