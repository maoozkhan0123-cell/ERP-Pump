'use client';
import Link from 'next/link';
import { BookOpen } from 'lucide-react';
import { MasterPage } from '@/components/master-page';
import { blanksToNull } from '@/components/config-form';
import { Badge } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import type { Employee } from '@/lib/types';

export default function EmployeesPage() {
  return (
    <MasterPage<Employee>
      title="Employees / Nozzle men"
      description="Each employee gets a linked ledger account for advances, salary and shortages."
      entityName="Employee"
      endpoint="/employees"
      columns={[
        { header: 'Name', accessorKey: 'name', cell: (c) => <span className="font-medium">{c.getValue()}</span> },
        { header: 'Designation', accessorKey: 'designation' },
        { header: 'Phone', accessorKey: 'phone' },
        { header: 'CNIC', accessorKey: 'cnic' },
        { header: 'Status', accessorKey: 'active', cell: (c) => (c.getValue() ? <Badge variant="success">Active</Badge> : <Badge variant="secondary">Inactive</Badge>) },
      ]}
      rowActions={(r) =>
        r.accountId ? (
          <Button variant="ghost" size="iconSm" asChild aria-label="Ledger">
            <Link href={`/accounts/${r.accountId}/ledger`}>
              <BookOpen />
            </Link>
          </Button>
        ) : null
      }
      fields={[
        { name: 'name', label: 'Name', required: true },
        { name: 'designation', label: 'Designation' },
        { name: 'phone', label: 'Phone' },
        { name: 'cnic', label: 'CNIC', placeholder: '00000-0000000-0' },
        { name: 'active', label: 'Active', type: 'checkbox' },
      ]}
      toForm={(r) => ({ name: r?.name ?? '', designation: r?.designation ?? 'Nozzle Man', phone: r?.phone ?? '', cnic: r?.cnic ?? '', active: r?.active ?? true })}
      toBody={(v) => blanksToNull(v)}
    />
  );
}
