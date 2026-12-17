'use client';
import * as React from 'react';
import { useAccounts } from '@/lib/queries';
import { LedgerView } from '@/components/ledger-view';
import { EmptyState, PageHeader } from '@/components/common';
import { Field, Select } from '@/components/ui/input';

export default function CashBookPage() {
  const cash = useAccounts({ type: 'CASH' });
  const [id, setId] = React.useState('');
  React.useEffect(() => {
    if (!id && cash.data?.[0]) setId(cash.data[0].id);
  }, [cash.data, id]);
  return (
    <div>
      <PageHeader title="Cash Book" description="Cash receipts and payments with running balance." />
      {cash.data && cash.data.length === 0 ? (
        <EmptyState title="No cash account found" />
      ) : (
        <LedgerView
          accountId={id}
          toolbar={
            <Field label="Cash account">
              <Select value={id} onChange={(e) => setId(e.target.value)} className="w-56">
                {cash.data?.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name}
                  </option>
                ))}
              </Select>
            </Field>
          }
        />
      )}
    </div>
  );
}
