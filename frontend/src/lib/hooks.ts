'use client';
import * as React from 'react';

/**
 * Ctrl+S handler stack: only the most recently mounted (top-most) handler runs,
 * so a dialog's save wins over the page behind it.
 */
const saveStack: { id: number; fn: () => void }[] = [];
let nextId = 1;
let installed = false;

function install() {
  if (installed || typeof window === 'undefined') return;
  installed = true;
  window.addEventListener(
    'keydown',
    (e) => {
      if ((e.ctrlKey || e.metaKey) && (e.key === 's' || e.key === 'S')) {
        e.preventDefault();
        const top = saveStack[saveStack.length - 1];
        if (top) {
          (document.activeElement as HTMLElement | null)?.blur?.();
          // let blur/change handlers flush before saving
          setTimeout(top.fn, 0);
        }
      }
    },
    { capture: true },
  );
}

export function useSaveShortcut(fn: () => void, enabled = true) {
  const ref = React.useRef(fn);
  React.useEffect(() => {
    ref.current = fn;
  });
  React.useEffect(() => {
    if (!enabled) return;
    install();
    const id = nextId++;
    saveStack.push({ id, fn: () => ref.current() });
    return () => {
      const i = saveStack.findIndex((h) => h.id === id);
      if (i >= 0) saveStack.splice(i, 1);
    };
  }, [enabled]);
}

export function useDebounced<T>(value: T, ms = 300): T {
  const [v, setV] = React.useState(value);
  React.useEffect(() => {
    const t = setTimeout(() => setV(value), ms);
    return () => clearTimeout(t);
  }, [value, ms]);
  return v;
}

export function useLocalStorage<T>(key: string, initial: T): [T, (v: T) => void] {
  const [v, setV] = React.useState<T>(initial);
  React.useEffect(() => {
    try {
      const raw = window.localStorage.getItem(key);
      if (raw !== null) setV(JSON.parse(raw));
    } catch {
      /* ignore */
    }
  }, [key]);
  const set = React.useCallback(
    (nv: T) => {
      setV(nv);
      try {
        window.localStorage.setItem(key, JSON.stringify(nv));
      } catch {
        /* ignore */
      }
    },
    [key],
  );
  return [v, set];
}

/**
 * Enter-to-next-field navigation inside a container: Enter on an input/select
 * moves focus to the next focusable element marked with data-nav.
 */
export function focusNext(from: HTMLElement, root?: HTMLElement | null) {
  const scope = root ?? from.closest('[data-nav-root]') ?? document.body;
  const els = Array.from(scope.querySelectorAll<HTMLElement>('[data-nav]:not([disabled])')).filter((el) => el.offsetParent !== null);
  const i = els.indexOf(from);
  const next = els[i + 1];
  if (next) {
    next.focus();
    if (next instanceof HTMLInputElement) next.select();
    return true;
  }
  return false;
}

export function navKeyDown(e: React.KeyboardEvent<HTMLElement>) {
  if (e.key === 'Enter' && !e.shiftKey && !e.ctrlKey && !e.metaKey) {
    if (focusNext(e.currentTarget)) e.preventDefault();
  }
}
