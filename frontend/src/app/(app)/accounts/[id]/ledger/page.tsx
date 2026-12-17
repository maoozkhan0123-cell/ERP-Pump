'use client';
import { useParams, useRouter } from 'next/navigation';
import { ArrowLeft } from 'lucide-react';
import { LedgerView } from '@/components/ledger-view';
import { PageHeader } from '@/components/common';
import { Button } from '@/components/ui/button';

export default function LedgerPage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  return (
    <div>
      <PageHeader
        title="Account Ledger"
        actions={
          <Button variant="outline" size="sm" onClick={() => router.back()}>
            <ArrowLeft /> Back
          </Button>
        }
      />
      <LedgerView accountId={id} />
    </div>
  );
}
