'use client';
import Link from 'next/link';
import { ArrowLeftRight } from 'lucide-react';
import { CashVoucherPage } from '@/components/cash-voucher-page';
import { Button } from '@/components/ui/button';

export default function BankPage() {
  return (
    <div>
      <div className="mb-2 flex justify-end">
        <Button variant="outline" size="sm" asChild>
          <Link href="/bank/reconciliation">
            <ArrowLeftRight /> Bank reconciliation
          </Link>
        </Button>
      </div>
      <CashVoucherPage
        title="Bank"
        description="Deposits, withdrawals and inter-bank transfers."
        entityName="Bank voucher"
        types={[
          { value: 'BANK_DEPOSIT', label: 'Deposit' },
          { value: 'BANK_WITHDRAWAL', label: 'Withdrawal' },
          { value: 'BANK_TRANSFER', label: 'Transfer' },
        ]}
      />
    </div>
  );
}
