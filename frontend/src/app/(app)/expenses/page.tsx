'use client';
import { CashVoucherPage } from '@/components/cash-voucher-page';

export default function Page() {
  return <CashVoucherPage title="Expense" description="Expenses paid from cash or bank, with receipt upload." entityName="Expense" types={[{ value: 'EXPENSE', label: 'Expense' }]} />;
}
