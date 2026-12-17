'use client';
import { DocPage, saveDoc, type DocFormProps } from '@/components/doc-page';
import { ConfigForm, blanksToNull } from '@/components/config-form';
import { useAccountOpts, useDocDefaults, s } from '@/lib/doc-helpers';
import { useNameMaps } from '@/lib/queries';
import { moneyCol, textCol } from '@/lib/cols';
import { pick } from '@/lib/utils';

const TYPES = [
  { value: 'CASH_SALE', label: 'Cash Sale' },
  { value: 'CARD', label: 'Card' },
  { value: 'BANK', label: 'Bank' },
];

function CollectionForm({ doc, type, onDone, onCancel }: DocFormProps) {
  const cash = useAccountOpts('CASH');
  const bank = useAccountOpts('BANK');
  const d = useDocDefaults(doc);
  const t = doc?.type ?? type ?? 'CASH_SALE';
  return (
    <ConfigForm
      fields={[
        { name: 'type', label: 'Type', type: 'select', required: true, options: TYPES, onChangeSet: () => ({ accountId: '' }) },
        { name: 'businessDate', label: 'Date', type: 'date', required: true },
        { name: 'shiftId', label: 'Shift', type: 'select', options: d.shiftOpts, placeholder: '— none —' },
        {
          name: 'accountId',
          label: 'Received in',
          type: 'combobox',
          required: true,
          options: (v) => (v.type === 'CASH_SALE' ? cash.options : bank.options),
          hint: (v) => (v.type === 'CASH_SALE' ? 'Cash account' : 'Bank account (card settlements go to the bank)'),
        },
        { name: 'amount', label: 'Amount', type: 'decimal', required: true },
        { name: 'reference', label: 'Reference', placeholder: 'Card slip / txn ref' },
        { name: 'remarks', label: 'Remarks', span: 2 },
      ]}
      defaultValues={{
        type: t,
        businessDate: d.date,
        shiftId: d.shiftId,
        accountId: s(doc?.accountId) || (t === 'CASH_SALE' ? (cash.accounts[0]?.id ?? '') : ''),
        amount: s(doc?.amount),
        reference: s(doc?.reference),
        remarks: s(doc?.remarks),
      }}
      onCancel={onCancel}
      onSubmit={async (v) => {
        await saveDoc('/collections', doc, blanksToNull(v));
        onDone();
      }}
    />
  );
}

export default function CollectionsPage() {
  const names = useNameMaps();
  return (
    <DocPage
      title="Cash Sale / Card / Bank collections"
      description="Collections against pump sales (Dr Cash or Bank / Cr Pump Sales Control)."
      endpoint="/collections"
      module="collections"
      entityName="Collection"
      typeTabs={TYPES}
      formSize="md"
      Form={CollectionForm}
      columns={[
        textCol('Account', 'acc', (r) => pick(r, 'account.name', 'accountName') ?? names.account.get(r.accountId)),
        textCol('Reference', 'ref', (r) => r.reference),
        textCol('Shift', 'shift', (r) => pick(r, 'shift.docNo', 'shift.template.name')),
        moneyCol('Amount', 'amount'),
      ]}
    />
  );
}
