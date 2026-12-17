'use client';
import * as React from 'react';
import { DocPage, saveDoc, type DocFormProps } from '@/components/doc-page';
import { AddLineButton, LineFormFooter, RemoveLineButton, invalid, useLines } from '@/components/line-form';
import { Combobox } from '@/components/ui/combobox';
import { Badge } from '@/components/ui/card';
import { DecimalInput, Field, Input } from '@/components/ui/input';
import { useAccountOpts, s } from '@/lib/doc-helpers';
import { textCol } from '@/lib/cols';
import { D, fmtMoney, sum, todayKhi, ymd } from '@/lib/format';
import { navKeyDown } from '@/lib/hooks';
import { asArray } from '@/lib/utils';

interface Line {
  accountId: string;
  debit: string;
  credit: string;
  narration: string;
}
const blank = (): Line => ({ accountId: '', debit: '', credit: '', narration: '' });

function JvForm({ doc, onDone, onCancel }: DocFormProps) {
  const accounts = useAccountOpts();
  const [date, setDate] = React.useState(doc ? ymd(doc.businessDate) : todayKhi());
  const [narration, setNarration] = React.useState(s(doc?.narration ?? doc?.journal?.narration));
  const srcLines = asArray(doc?.lines ?? doc?.journal?.lines);
  const L = useLines<Line>(
    srcLines.map((l: any) => ({ accountId: l.accountId, debit: D(l.debit).isZero() ? '' : s(l.debit), credit: D(l.credit).isZero() ? '' : s(l.credit), narration: s(l.narration) })),
    blank,
  );
  React.useEffect(() => {
    if (!doc && L.lines.length === 1) L.setLines([blank(), blank()]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const used = L.lines.filter((l) => l.accountId || l.debit || l.credit);
  const dr = sum(used, (l) => l.debit);
  const cr = sum(used, (l) => l.credit);
  const diff = dr.minus(cr);
  const lineErr = used.some((l) => !l.accountId || (D(l.debit).isZero() === D(l.credit).isZero()));
  const balanced = diff.isZero() && dr.gt(0) && used.length >= 2 && !lineErr;

  const save = async () => {
    if (!balanced) invalid('Voucher must balance: every line needs an account and either a debit or a credit');
    await saveDoc('/journal-vouchers', doc, {
      businessDate: date,
      narration,
      lines: used.map((l) => ({ accountId: l.accountId, debit: D(l.debit).toFixed(2), credit: D(l.credit).toFixed(2), narration: l.narration || null })),
    });
    onDone();
  };

  return (
    <div data-nav-root>
      <div className="grid gap-3 sm:grid-cols-4">
        <Field label="Date" required>
          <Input data-nav onKeyDown={navKeyDown} type="date" value={date} onChange={(e) => setDate(e.target.value)} />
        </Field>
        <Field label="Narration" className="sm:col-span-3">
          <Input data-nav onKeyDown={navKeyDown} value={narration} onChange={(e) => setNarration(e.target.value)} />
        </Field>
      </div>
      <div className="mt-4 overflow-auto rounded-md border">
        <table className="w-full min-w-[760px] text-sm">
          <thead className="bg-muted/60 text-xs text-muted-foreground">
            <tr>
              <th className="w-8 px-2 py-1.5">#</th>
              <th className="px-2 py-1.5 text-left">Account</th>
              <th className="px-2 py-1.5 text-left">Line narration</th>
              <th className="w-36 px-2 py-1.5 text-right">Debit</th>
              <th className="w-36 px-2 py-1.5 text-right">Credit</th>
              <th className="w-8" />
            </tr>
          </thead>
          <tbody>
            {L.lines.map((l, i) => (
              <tr key={i} className="border-t">
                <td className="px-2 text-center text-xs text-muted-foreground">{i + 1}</td>
                <td className="px-2 py-1">
                  <Combobox options={accounts.options} value={l.accountId} onChange={(v) => L.update(i, { accountId: v })} />
                </td>
                <td className="px-2 py-1">
                  <Input data-nav onKeyDown={navKeyDown} className="h-8" value={l.narration} onChange={(e) => L.update(i, { narration: e.target.value })} />
                </td>
                <td className="px-2 py-1">
                  <DecimalInput data-nav onKeyDown={navKeyDown} className="h-8" value={l.debit} onChange={(e) => L.update(i, { debit: e.target.value, credit: e.target.value ? '' : l.credit })} />
                </td>
                <td className="px-2 py-1">
                  <DecimalInput
                    data-nav
                    className="h-8"
                    value={l.credit}
                    onChange={(e) => L.update(i, { credit: e.target.value, debit: e.target.value ? '' : l.debit })}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && i === L.lines.length - 1) {
                        e.preventDefault();
                        L.add();
                      } else navKeyDown(e);
                    }}
                  />
                </td>
                <td>
                  <RemoveLineButton onClick={() => L.remove(i)} />
                </td>
              </tr>
            ))}
          </tbody>
          <tfoot className="border-t-2 bg-muted/50 font-semibold">
            <tr>
              <td colSpan={3} className="px-2 py-2">
                <div className="flex items-center gap-2">
                  Total
                  {balanced ? <Badge variant="success">Balanced</Badge> : <Badge variant="destructive">Difference {fmtMoney(diff.abs())}</Badge>}
                </div>
              </td>
              <td className="px-2 py-2 text-right tabular-nums">{fmtMoney(dr)}</td>
              <td className="px-2 py-2 text-right tabular-nums">{fmtMoney(cr)}</td>
              <td />
            </tr>
          </tfoot>
        </table>
      </div>
      <div className="mt-2">
        <AddLineButton onClick={L.add} />
      </div>
      <LineFormFooter onCancel={onCancel} onSave={save} disabled={!balanced} />
    </div>
  );
}

export default function JournalVouchersPage() {
  return (
    <DocPage
      title="Journal Voucher"
      description="Multi-line debit / credit vouchers. Saving is only possible when balanced."
      endpoint="/journal-vouchers"
      module="journalVouchers"
      entityName="Journal voucher"
      formSize="xl"
      Form={JvForm}
      columns={[
        textCol('Narration', 'n', (r) => r.narration ?? r.journal?.narration),
        {
          header: 'Amount',
          id: 'amt',
          meta: { align: 'right' },
          accessorFn: (r) => r.amount ?? r.total ?? sum(asArray(r.lines ?? r.journal?.lines), (l: any) => l.debit).toFixed(2),
          cell: (c) => fmtMoney(c.getValue()),
        },
      ]}
    />
  );
}
