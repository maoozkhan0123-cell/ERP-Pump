'use client';
import * as React from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { ColumnDef } from '@tanstack/react-table';
import { toast } from 'sonner';
import { Building2, Lock } from 'lucide-react';
import { api } from '@/lib/api';
import { useCurrentStation, usePerms } from '@/lib/auth';
import { useInvalidateAll } from '@/lib/queries';
import { fmtDate, fmtDateTime } from '@/lib/format';
import { asArray } from '@/lib/utils';
import { ConfigForm, blanksToNull } from '@/components/config-form';
import { DataTable } from '@/components/data-table';
import { PageHeader, TableSkeleton } from '@/components/common';
import { Button } from '@/components/ui/button';
import { Badge, Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Dialog, DialogContent } from '@/components/ui/dialog';
import { ConfirmDialog } from '@/components/ui/confirm';

export default function SettingsPage() {
  const { isAdmin } = usePerms();
  const qc = useQueryClient();
  const invalidate = useInvalidateAll();
  const st = useCurrentStation();
  const fy = useQuery({ queryKey: ['financial-years'], queryFn: () => api.get<any[]>('/financial-years'), select: (r) => asArray(r) });
  const [closeFy, setCloseFy] = React.useState<any>(null);
  const [newSt, setNewSt] = React.useState(false);

  const fyCols: ColumnDef<any, any>[] = [
    { header: 'Year', accessorKey: 'name', cell: (c) => <span className="font-medium">{c.getValue()}</span> },
    { header: 'Start', accessorKey: 'startDate', cell: (c) => fmtDate(c.getValue()) },
    { header: 'End', accessorKey: 'endDate', cell: (c) => fmtDate(c.getValue()) },
    { header: 'Status', accessorKey: 'closed', cell: (c) => (c.getValue() ? <Badge variant="secondary">Closed {fmtDateTime(c.row.original.closedAt)}</Badge> : <Badge variant="success">Open</Badge>) },
    {
      id: 'a',
      header: '',
      meta: { align: 'right' },
      cell: ({ row }) =>
        isAdmin && !row.original.closed ? (
          <Button size="sm" variant="outline" onClick={() => setCloseFy(row.original)}>
            <Lock /> Close year
          </Button>
        ) : null,
    },
  ];

  return (
    <div className="space-y-4">
      <PageHeader
        title="Station Settings"
        description="Station details and operating rules."
        actions={
          isAdmin && (
            <Button variant="outline" onClick={() => setNewSt(true)}>
              <Building2 /> New station
            </Button>
          )
        }
      />
      <Card>
        <CardHeader>
          <CardTitle>{st.data?.name ?? 'Station'}</CardTitle>
        </CardHeader>
        <CardContent>
          {st.isLoading || !st.data ? (
            <TableSkeleton rows={4} cols={2} />
          ) : (
            <ConfigForm
              key={st.data.id}
              columns={3}
              fields={[
                { name: 'name', label: 'Station name', required: true },
                { name: 'phone', label: 'Phone' },
                { name: 'ntn', label: 'NTN' },
                { name: 'address', label: 'Address', span: 3 },
                {
                  name: 'shortExcessMode',
                  label: 'Shift short / excess',
                  type: 'select',
                  required: true,
                  options: [
                    { value: 'SHORT_EXCESS_ACCOUNT', label: 'Post to Cash Short/Excess account' },
                    { value: 'NOZZLE_MAN_ACCOUNT', label: "Charge to nozzle man's account" },
                  ],
                },
                {
                  name: 'creditLimitMode',
                  label: 'Credit limit',
                  type: 'select',
                  required: true,
                  options: [
                    { value: 'WARN', label: 'Warn only' },
                    { value: 'BLOCK', label: 'Block the sale' },
                  ],
                },
                {
                  name: 'dipFrequency',
                  label: 'Tank dip frequency',
                  type: 'select',
                  required: true,
                  options: [
                    { value: 'PER_SHIFT', label: 'Every shift' },
                    { value: 'PER_DAY', label: 'Once per day' },
                  ],
                },
                { name: 'dipTolerancePct', label: 'Dip variance tolerance %', type: 'decimal', required: true },
                { name: 'postDipVariance', label: 'Post dip variance to Stock Gain/Loss', type: 'checkbox' },
              ]}
              defaultValues={{
                name: st.data.name,
                phone: st.data.phone ?? '',
                ntn: st.data.ntn ?? '',
                address: st.data.address ?? '',
                shortExcessMode: st.data.shortExcessMode,
                creditLimitMode: st.data.creditLimitMode,
                dipFrequency: st.data.dipFrequency,
                dipTolerancePct: String(st.data.dipTolerancePct ?? '0.5'),
                postDipVariance: !!st.data.postDipVariance,
              }}
              submitLabel="Save settings"
              onSubmit={async (v) => {
                await api.patch('/stations/current/settings', blanksToNull(v));
                toast.success('Settings saved');
                invalidate();
                qc.invalidateQueries({ queryKey: ['stations-mine'] });
              }}
            />
          )}
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle>Financial years</CardTitle>
        </CardHeader>
        <DataTable columns={fyCols} data={fy.data} loading={fy.isLoading} emptyTitle="No financial years yet" />
      </Card>
      <ConfirmDialog
        open={!!closeFy}
        onOpenChange={(o) => !o && setCloseFy(null)}
        title={`Close financial year ${closeFy?.name}?`}
        description="Balance-sheet balances are carried forward and profit & loss is moved to Retained Earnings. Postings into the year are then blocked for non-admins."
        confirmLabel="Close year"
        onConfirm={async () => {
          await api.post(`/financial-years/${closeFy.id}/close`);
          toast.success('Financial year closed');
          invalidate();
        }}
      />
      <Dialog open={newSt} onOpenChange={setNewSt}>
        {newSt && (
          <DialogContent title="New station" description="Creates the station with its chart of accounts and shift templates." size="md">
            <ConfigForm
              fields={[
                { name: 'code', label: 'Code', required: true },
                { name: 'name', label: 'Name', required: true },
                { name: 'phone', label: 'Phone' },
                { name: 'ntn', label: 'NTN' },
                { name: 'address', label: 'Address', span: 2 },
              ]}
              defaultValues={{ code: '', name: '', phone: '', ntn: '', address: '' }}
              onCancel={() => setNewSt(false)}
              submitLabel="Create station"
              onSubmit={async (v) => {
                await api.post('/stations', blanksToNull(v), { noStation: true });
                toast.success('Station created');
                qc.invalidateQueries({ queryKey: ['stations-mine'] });
                qc.invalidateQueries({ queryKey: ['me'] });
                setNewSt(false);
              }}
            />
          </DialogContent>
        )}
      </Dialog>
    </div>
  );
}
