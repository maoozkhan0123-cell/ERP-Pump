'use client';
import { CashVoucherPage } from '@/components/cash-voucher-page';

export default function Page() {
  return <CashVoucherPage title="Cash IN" description="Money received into cash (Dr Cash / Cr account)." entityName="Cash IN" types={[{ value: 'CASH_IN', label: 'Cash IN' }]} />;
}
