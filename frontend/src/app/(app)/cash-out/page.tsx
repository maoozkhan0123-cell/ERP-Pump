'use client';
import { CashVoucherPage } from '@/components/cash-voucher-page';

export default function Page() {
  return <CashVoucherPage title="Cash Out" description="Cash paid out (Dr account / Cr Cash)." entityName="Cash Out" types={[{ value: 'CASH_OUT', label: 'Cash Out' }]} />;
}
