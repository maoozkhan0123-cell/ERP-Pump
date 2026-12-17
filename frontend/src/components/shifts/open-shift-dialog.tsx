'use client';
import * as React from 'react';
import { useQuery } from '@tanstack/react-query';
import { toast } from 'sonner';
import { api } from '@/lib/api';
import { useEmployees, useInvalidateAll, useShiftTemplates } from '@/lib/queries';
import { fmtQty, todayKhi } from '@/lib/format';
import { asArray, pick } from '@/lib/utils';
import { useSaveShortcut } from '@/lib/hooks';
import { Dialog, DialogContent, DialogFooter } from '../ui/dialog';
import { Button } from '../ui/button';
import { Field, Input, Select } from '../ui/input';
import { EmptyState, TableSkeleton } from '../common';

interface NextShift {
  templateId: string;
  businessDate: string;
  nozzles: { nozzleId: string; unitNo: number; product: any; tank: any; openingMeter: string; lastEmployeeId?: string | null }[];
}

export function OpenShiftDialog({ open, onOpenChange, onOpened }: { open: boolean; onOpenChange: (o: boolean) => void; onOpened?: (id: string) => void }) {
  const next = useQuery({ queryKey: ['shifts', 'next'], queryFn: () => api.get<NextShift>('/shifts/next'), enabled: open });
  const templates = useShiftTemplates();
  const employees = useEmployees();
  const invalidate = useInvalidateAll();
  const [templateId, setTemplateId] = React.useState('');
  const [date, setDate] = React.useState(todayKhi());
  const [assign, setAssign] = React.useState<Record<string, string>>({});
  const [busy, setBusy] = React.useState(false);

  React.useEffect(() => {
    if (!next.data) return;
    setTemplateId(next.data.templateId ?? '');
    setDate(String(next.data.businessDate ?? todayKhi()).slice(0, 10));
    const a: Record<string, string> = {};
    for (const n of asArray(next.data.nozzles)) a[n.nozzleId] = n.lastEmployeeId ?? '';
    setAssign(a);
  }, [next.data]);

  const nozzles = asArray<NextShift['nozzles'][number]>(next.data?.nozzles);
  const activeEmployees = (employees.data ?? []).filter((e) => e.active !== false);

  const submit = async () => {
    if (!templateId) return toast.error('Select a shift');
    setBusy(true);
    try {
      const res = await api.post<any>('/shifts/open', {
        templateId,
        businessDate: date,
        assignments: nozzles.map((n) => ({ nozzleId: n.nozzleId, employeeId: assign[n.nozzleId] || null })).filter((a) => a.employeeId),
      });
      toast.success(`Shift opened${res?.docNo ? ` · ${res.docNo}` : ''}`);
      invalidate();
      onOpenChange(false);
      if (res?.id) onOpened?.(res.id);
    } catch {
      /* toasted */
    } finally {
      setBusy(false);
    }
  };
  useSaveShortcut(submit, open);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent title="Open shift" description="Opening meters fill automatically from the last closing meter." size="lg">
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Shift" required>
            <Select value={templateId} onChange={(e) => setTemplateId(e.target.value)}>
              <option value="">Select…</option>
              {templates.data?.filter((t) => t.active !== false).map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name} ({t.startTime}–{t.endTime})
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Business date" required hint="A night shift belongs to the date it started on.">
            <Input type="date" value={date} onChange={(e) => setDate(e.target.value)} />
          </Field>
        </div>
        <h4 className="mb-2 mt-4 text-sm font-semibold">Assign nozzle men</h4>
        {next.isLoading ? (
          <TableSkeleton rows={4} cols={5} />
        ) : nozzles.length === 0 ? (
          <EmptyState title="No active nozzles" description="Add nozzles under Masters → Nozzles / Units first." />
        ) : (
          <div className="overflow-auto rounded-md border">
            <table className="w-full text-sm">
              <thead className="bg-muted/60 text-xs text-muted-foreground">
                <tr>
                  <th className="px-2 py-1.5 text-left">Unit</th>
                  <th className="px-2 py-1.5 text-left">Product</th>
                  <th className="px-2 py-1.5 text-left">Tank</th>
                  <th className="px-2 py-1.5 text-right">Opening meter</th>
                  <th className="px-2 py-1.5 text-left">Nozzle man</th>
                </tr>
              </thead>
              <tbody>
                {nozzles.map((n) => (
                  <tr key={n.nozzleId} className="border-t">
                    <td className="px-2 py-1 font-medium">{n.unitNo}</td>
                    <td className="px-2 py-1">{typeof n.product === 'string' ? n.product : pick(n, 'product.name')}</td>
                    <td className="px-2 py-1">{typeof n.tank === 'string' ? n.tank : pick(n, 'tank.name')}</td>
                    <td className="px-2 py-1 text-right tabular-nums">{fmtQty(n.openingMeter, 3)}</td>
                    <td className="px-2 py-1">
                      <Select className="h-8" value={assign[n.nozzleId] ?? ''} onChange={(e) => setAssign({ ...assign, [n.nozzleId]: e.target.value })}>
                        <option value="">— none —</option>
                        {activeEmployees.map((e) => (
                          <option key={e.id} value={e.id}>
                            {e.name}
                          </option>
                        ))}
                      </Select>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button onClick={submit} loading={busy} disabled={!templateId}>
            Open shift (Ctrl+S)
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
