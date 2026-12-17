'use client';
import * as React from 'react';
import * as A from '@radix-ui/react-alert-dialog';
import { Button } from './button';
import { Field, Textarea } from './input';

/**
 * Confirmation dialog for destructive actions. When `requireReason` is set the
 * user must type a reason, which is passed to onConfirm.
 */
export function ConfirmDialog({
  open,
  onOpenChange,
  title,
  description,
  confirmLabel = 'Confirm',
  destructive = true,
  requireReason,
  reasonLabel = 'Reason',
  onConfirm,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  title: string;
  description?: React.ReactNode;
  confirmLabel?: string;
  destructive?: boolean;
  requireReason?: boolean;
  reasonLabel?: string;
  onConfirm: (reason: string) => Promise<unknown> | void;
}) {
  const [reason, setReason] = React.useState('');
  const [busy, setBusy] = React.useState(false);
  React.useEffect(() => {
    if (open) setReason('');
  }, [open]);
  const disabled = requireReason && reason.trim().length < 3;
  const go = async () => {
    if (disabled) return;
    setBusy(true);
    try {
      await onConfirm(reason.trim());
      onOpenChange(false);
    } catch {
      /* error already toasted */
    } finally {
      setBusy(false);
    }
  };
  return (
    <A.Root open={open} onOpenChange={onOpenChange}>
      <A.Portal>
        <A.Overlay className="fixed inset-0 z-50 bg-black/50" />
        <A.Content className="fixed left-1/2 top-1/2 z-50 w-[calc(100vw-2rem)] max-w-md -translate-x-1/2 -translate-y-1/2 rounded-lg border bg-card p-5 shadow-xl">
          <A.Title className="text-base font-semibold">{title}</A.Title>
          <A.Description asChild>
            <div className="mt-1 text-sm text-muted-foreground">{description ?? 'This action cannot be undone.'}</div>
          </A.Description>
          {requireReason && (
            <Field label={reasonLabel} required className="mt-3" hint="At least 3 characters; recorded in the audit log.">
              <Textarea autoFocus value={reason} onChange={(e) => setReason(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && (e.ctrlKey || e.metaKey) && go()} />
            </Field>
          )}
          <div className="mt-4 flex justify-end gap-2">
            <A.Cancel asChild>
              <Button variant="outline">Cancel</Button>
            </A.Cancel>
            <Button variant={destructive ? 'destructive' : 'default'} disabled={disabled} loading={busy} onClick={go}>
              {confirmLabel}
            </Button>
          </div>
        </A.Content>
      </A.Portal>
    </A.Root>
  );
}
