'use client';
import * as React from 'react';
import { Plus, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { useSaveShortcut } from '@/lib/hooks';
import { Button } from './ui/button';
import { DialogFooter } from './ui/dialog';

/** Shared state + chrome for documents with line grids (purchase, lube sale, JV). */
export function useLines<T>(initial: T[], blank: () => T) {
  const [lines, setLines] = React.useState<T[]>(initial.length ? initial : [blank()]);
  const update = (i: number, patch: Partial<T>) => setLines((ls) => ls.map((l, j) => (j === i ? { ...l, ...patch } : l)));
  const add = () => setLines((ls) => [...ls, blank()]);
  const remove = (i: number) => setLines((ls) => (ls.length > 1 ? ls.filter((_, j) => j !== i) : ls));
  return { lines, setLines, update, add, remove };
}

export function AddLineButton({ onClick }: { onClick: () => void }) {
  return (
    <Button size="sm" variant="outline" onClick={onClick}>
      <Plus /> Add line
    </Button>
  );
}

export function RemoveLineButton({ onClick }: { onClick: () => void }) {
  return (
    <Button variant="ghost" size="iconSm" onClick={onClick} aria-label="Remove line" tabIndex={-1}>
      <Trash2 className="text-destructive" />
    </Button>
  );
}

export function LineFormFooter({ onCancel, onSave, disabled, label = 'Save', extra }: { onCancel: () => void; onSave: () => Promise<void>; disabled?: boolean; label?: string; extra?: React.ReactNode }) {
  const [busy, setBusy] = React.useState(false);
  const run = async () => {
    if (disabled || busy) return;
    setBusy(true);
    try {
      await onSave();
    } catch (e: any) {
      if (e?.validation) toast.error(e.message);
    } finally {
      setBusy(false);
    }
  };
  useSaveShortcut(run, true);
  return (
    <DialogFooter>
      {extra}
      <Button variant="outline" onClick={onCancel}>
        Cancel
      </Button>
      <Button onClick={run} loading={busy} disabled={disabled}>
        {label} <span className="text-xs opacity-70">(Ctrl+S)</span>
      </Button>
    </DialogFooter>
  );
}

export function invalid(message: string): never {
  throw Object.assign(new Error(message), { validation: true });
}
