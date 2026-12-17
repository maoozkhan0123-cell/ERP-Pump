'use client';
import { MasterPage } from '@/components/master-page';
import { Badge } from '@/components/ui/card';
import type { ShiftTemplate } from '@/lib/types';

export default function ShiftTemplatesPage() {
  return (
    <MasterPage<ShiftTemplate>
      title="Shift templates"
      description="If the end time is at or before the start time, the shift crosses midnight and belongs to the date it started."
      entityName="Shift template"
      endpoint="/shift-templates"
      canCreate={false}
      noDelete
      columns={[
        { header: '#', accessorKey: 'sequence' },
        { header: 'Name', accessorKey: 'name', cell: (c) => <span className="font-medium">{c.getValue()}</span> },
        { header: 'Start', accessorKey: 'startTime' },
        { header: 'End', accessorKey: 'endTime' },
        { header: 'Crosses midnight', id: 'x', accessorFn: (r) => (r.endTime <= r.startTime ? 'Yes' : 'No') },
        { header: 'Status', accessorKey: 'active', cell: (c) => (c.getValue() ? <Badge variant="success">Active</Badge> : <Badge variant="secondary">Inactive</Badge>) },
      ]}
      fields={[
        { name: 'name', label: 'Name', required: true },
        { name: 'startTime', label: 'Start time', type: 'time', required: true },
        { name: 'endTime', label: 'End time', type: 'time', required: true },
        { name: 'active', label: 'Active', type: 'checkbox' },
      ]}
      toForm={(r) => ({ name: r?.name ?? '', startTime: r?.startTime ?? '06:00', endTime: r?.endTime ?? '18:00', active: r?.active ?? true })}
      toBody={(v) => v}
    />
  );
}
