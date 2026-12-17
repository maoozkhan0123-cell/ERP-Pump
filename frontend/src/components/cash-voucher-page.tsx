'use client';
import * as React from 'react';
import { toast } from 'sonner';
import { DocPage, saveDoc, type DocFormProps } from './doc-page';
import { ConfigForm, blanksToNull, type FieldDef } from './config-form';
import { useAccountOpts, s } from '@/lib/doc-helpers';
import { useAccounts, useNameMaps } from '@/lib/queries';
import { moneyCol, textCol } from '@/lib/cols';
import { todayKhi, ymd } from '@/lib/format';
import { pick } from '@/lib/utils';
import { getStation } from '@/lib/session';

export type CvType = 'CASH_IN' | 'CASH_OUT' | 'EXPENSE' | 'BANK_DEPOSIT' | 'BANK_WITHDRAWAL' | 'BANK_TRANSFER';

/** Map stored from/to accounts back to the API's accountId / counterAccountId by type. */
function fromDoc(doc: any): { accountId: string; counterAccountId: string } {
  if (!doc) return { accountId: '', counterAccountId: '' };
  if (doc.accountId) return { accountId: doc.accountId, counterAccountId: doc.counterAccountId ?? '' };
  switch (doc.type as CvType) {
    case 'CASH_IN':
    case 'BANK_WITHDRAWAL':
      return { accountId: doc.fromAccountId, counterAccountId: doc.toAccountId };
    default:
      return { accountId: doc.toAccountId, counterAccountId: doc.fromAccountId };
  }
}

function CashVoucherForm({ doc, type, onDone, onCancel }: DocFormProps) {
  const t = (doc?.type ?? type) as CvType;
  const all = useAccountOpts();
  const cash = useAccountOpts('CASH');
  const bank = useAccountOpts('BANK');
  const exp = useAccountOpts('EXPENSE');
  const cashBank = React.useMemo(() => [...cash.options, ...bank.options], [cash.options, bank.options]);
  const init = fromDoc(doc);
  const nonCash = all.options.filter((o) => !cash.accounts.some((c) => c.id === o.value));

  const fields: FieldDef[] = [{ name: 'businessDate', label: 'Date', type: 'date', required: true }];
  if (t === 'CASH_IN') fields.push({ name: 'accountId', label: 'Received from (Cr)', type: 'combobox', required: true, options: nonCash });
  if (t === 'CASH_OUT') fields.push({ name: 'accountId', label: 'Paid to (Dr)', type: 'combobox', required: true, options: nonCash });
  if (t === 'EXPENSE') {
    fields.push({ name: 'accountId', label: 'Expense head (Dr)', type: 'combobox', required: true, options: exp.options });
    fields.push({ name: 'counterAccountId', label: 'Paid from (Cr)', type: 'combobox', required: true, options: cashBank });
  }
  if (t === 'BANK_DEPOSIT') fields.push({ name: 'accountId', label: 'Deposit into bank', type: 'combobox', required: true, options: bank.options });
  if (t === 'BANK_WITHDRAWAL') fields.push({ name: 'accountId', label: 'Withdraw from bank', type: 'combobox', required: true, options: bank.options });
  if (t === 'BANK_TRANSFER') {
    fields.push({ name: 'counterAccountId', label: 'From bank (Cr)', type: 'combobox', required: true, options: bank.options });
    fields.push({ name: 'accountId', label: 'To bank (Dr)', type: 'combobox', required: true, options: bank.options });
  }
  fields.push({ name: 'amount', label: 'Amount', type: 'decimal', required: true });
  if (t.startsWith('BANK') || t === 'EXPENSE') fields.push({ name: 'chequeNo', label: 'Cheque no' });
  fields.push({ name: 'narration', label: 'Narration', type: 'textarea', span: 2 });
  if (t === 'EXPENSE') fields.push({ name: 'receipt', label: 'Receipt (image / PDF)', type: 'file', span: 2, hint: doc?.receiptUrl ? 'A receipt is already attached; choose a file to replace it.' : undefined });

  return (
    <ConfigForm
      fields={fields}
      defaultValues={{
        businessDate: doc ? ymd(doc.businessDate) : todayKhi(),
        accountId: init.accountId,
        counterAccountId: init.counterAccountId || (t === 'EXPENSE' ? (cash.accounts[0]?.id ?? '') : ''),
        amount: s(doc?.amount),
        chequeNo: s(doc?.chequeNo),
        narration: s(doc?.narration),
        receipt: null,
      }}
      onCancel={onCancel}
      onSubmit={async (v) => {
        if (t === 'BANK_TRANSFER' && v.accountId === v.counterAccountId) {
          toast.error('From and to bank must differ');
          throw new Error('same bank');
        }
        const { receipt, ...rest } = v;
        const body: any = blanksToNull({ ...rest, type: t });
        if (!['EXPENSE', 'BANK_TRANSFER'].includes(t)) delete body.counterAccountId;
        if (receipt instanceof File) {
          const fd = new FormData();
          for (const [k, val] of Object.entries(body)) if (val !== null && val !== undefined) fd.append(k, String(val));
          fd.append('receipt', receipt);
          await saveDoc('/cash-vouchers', doc, null, fd);
        } else await saveDoc('/cash-vouchers', doc, body);
        onDone();
      }}
    />
  );
}

function CvDetail({ doc }: { doc: any }) {
  const names = useNameMaps();
  return (
    <dl className="grid grid-cols-2 gap-2 text-sm sm:grid-cols-3">
      <div><dt className="text-xs text-muted-foreground">Type</dt><dd className="font-medium">{doc.type}</dd></div>
      <div><dt className="text-xs text-muted-foreground">Debit</dt><dd className="font-medium">{pick(doc, 'toAccount.name') ?? names.account.get(doc.toAccountId)}</dd></div>
      <div><dt className="text-xs text-muted-foreground">Credit</dt><dd className="font-medium">{pick(doc, 'fromAccount.name') ?? names.account.get(doc.fromAccountId)}</dd></div>
      <div><dt className="text-xs text-muted-foreground">Cheque</dt><dd>{doc.chequeNo || '—'}</dd></div>
      <div className="col-span-2"><dt className="text-xs text-muted-foreground">Narration</dt><dd>{doc.narration || '—'}</dd></div>
      {doc.receiptUrl && (
        <div>
          <dt className="text-xs text-muted-foreground">Receipt</dt>
          <dd>
            <a className="text-primary underline" href={`/api/cash-vouchers/${doc.id}/receipt?stationId=${getStation()?.id ?? ''}`} target="_blank" rel="noreferrer">
              Open receipt
            </a>
          </dd>
        </div>
      )}
    </dl>
  );
}

export function CashVoucherPage({ title, description, types, entityName }: { title: string; description: string; types: { value: CvType; label: string }[]; entityName: string }) {
  const names = useNameMaps();
  useAccounts();
  return (
    <DocPage
      title={title}
      description={description}
      endpoint="/cash-vouchers"
      module="cashVouchers"
      entityName={entityName}
      typeTabs={types.length > 1 ? types : undefined}
      fixed={types.length === 1 ? { type: types[0].value } : undefined}
      formSize="md"
      Form={CashVoucherForm}
      Detail={CvDetail}
      columns={[
        textCol('Debit', 'dr', (r) => pick(r, 'toAccount.name') ?? names.account.get(r.toAccountId)),
        textCol('Credit', 'cr', (r) => pick(r, 'fromAccount.name') ?? names.account.get(r.fromAccountId)),
        textCol('Cheque', 'chq', (r) => r.chequeNo),
        textCol('Narration', 'nar', (r) => r.narration),
        moneyCol('Amount', 'amount'),
      ]}
    />
  );
}
