'use client';
import * as React from 'react';
import { useQuery } from '@tanstack/react-query';
import { toast } from 'sonner';
import { Trash2 } from 'lucide-react';
import { api } from '@/lib/api';
import { usePerms } from '@/lib/auth';
import { accountOptions, useAccounts, useInvalidateAll, useNozzles, useProducts, useTanks } from '@/lib/queries';
import { D, fmtDate, fmtMoney, fmtQty, isDecimalString, sum, todayKhi } from '@/lib/format';
import { asArray, pick } from '@/lib/utils';
import { useSaveShortcut } from '@/lib/hooks';
import { EmptyState, PageHeader, TableSkeleton } from '@/components/common';
import { JournalView } from '@/components/journal-view';
import { AddLineButton, RemoveLineButton, useLines } from '@/components/line-form';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Combobox } from '@/components/ui/combobox';
import { DecimalInput, Field, Input, Select } from '@/components/ui/input';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { ConfirmDialog } from '@/components/ui/confirm';

type AccLine = { accountId: string; amount: string; type: 'DR' | 'CR' };
type StockLine = { id: string; qty: string; rate: string };
type MeterLine = { nozzleId: string; meter: string };

export default function OpeningBalancesPage() {
  const { canAdd, canDelete } = usePerms('openingBalances');
  const invalidate = useInvalidateAll();
  const accounts = useAccounts();
  const tanks = useTanks();
  const lubes = useProducts('LUBRICANT');
  const nozzles = useNozzles();
  const existing = useQuery({ queryKey: ['opening-balances'], queryFn: () => api.get<any>('/opening-balances') });
  const [asOf, setAsOf] = React.useState(todayKhi());
  const acc = useLines<AccLine>([], () => ({ accountId: '', amount: '', type: 'DR' }));
  const tk = useLines<StockLine>([], () => ({ id: '', qty: '', rate: '' }));
  const lb = useLines<StockLine>([], () => ({ id: '', qty: '', rate: '' }));
  const mt = useLines<MeterLine>([], () => ({ nozzleId: '', meter: '' }));
  const [busy, setBusy] = React.useState(false);
  const [del, setDel] = React.useState<string | null>(null);

  const accUsed = acc.lines.filter((l) => l.accountId && l.amount);
  const dr = sum(accUsed.filter((l) => l.type === 'DR'), (l) => l.amount);
  const cr = sum(accUsed.filter((l) => l.type === 'CR'), (l) => l.amount);
  const stockVal = (ls: StockLine[]) => sum(ls.filter((l) => l.id && l.qty), (l) => D(l.qty).times(D(l.rate || 0)).toDecimalPlaces(2));

  const post = async () => {
    const body = {
      asOfDate: asOf,
      accounts: accUsed.map((l) => ({ accountId: l.accountId, amount: l.amount, type: l.type })),
      tanks: tk.lines.filter((l) => l.id && l.qty).map((l) => ({ tankId: l.id, qty: l.qty, rate: l.rate || '0' })),
      lubricants: lb.lines.filter((l) => l.id && l.qty).map((l) => ({ productId: l.id, qty: l.qty, rate: l.rate || '0' })),
      meters: mt.lines.filter((l) => l.nozzleId && l.meter !== '').map((l) => ({ nozzleId: l.nozzleId, meter: l.meter })),
    };
    const bad = [...body.accounts.map((a) => a.amount), ...body.tanks.map((t) => t.qty), ...body.lubricants.map((t) => t.qty)].some((v) => !isDecimalString(v) || D(v).lte(0));
    if (bad) return toast.error('Amounts and quantities must be positive numbers');
    if (!body.accounts.length && !body.tanks.length && !body.lubricants.length && !body.meters.length) return toast.error('Nothing to post');
    setBusy(true);
    try {
      await api.post('/opening-balances', body);
      toast.success('Opening balances posted');
      acc.setLines([{ accountId: '', amount: '', type: 'DR' }]);
      tk.setLines([{ id: '', qty: '', rate: '' }]);
      lb.setLines([{ id: '', qty: '', rate: '' }]);
      mt.setLines([{ nozzleId: '', meter: '' }]);
      invalidate();
    } catch {
      /* toasted */
    } finally {
      setBusy(false);
    }
  };
  useSaveShortcut(post, canAdd);

  const stockGrid = (L: ReturnType<typeof useLines<StockLine>>, opts: { value: string; label: string }[], label: string) => (
    <div className="space-y-2">
      <table className="w-full text-sm">
        <thead className="text-xs text-muted-foreground">
          <tr>
            <th className="text-left">{label}</th>
            <th className="w-36 text-right">Qty</th>
            <th className="w-36 text-right">Cost rate</th>
            <th className="text-right">Value</th>
            <th className="w-8" />
          </tr>
        </thead>
        <tbody>
          {L.lines.map((l, i) => (
            <tr key={i}>
              <td className="py-1 pr-2">
                <Select className="h-8" value={l.id} onChange={(e) => L.update(i, { id: e.target.value })}>
                  <option value="">Select…</option>
                  {opts.map((o) => (
                    <option key={o.value} value={o.value}>
                      {o.label}
                    </option>
                  ))}
                </Select>
              </td>
              <td className="px-1">
                <DecimalInput className="h-8" value={l.qty} onChange={(e) => L.update(i, { qty: e.target.value })} />
              </td>
              <td className="px-1">
                <DecimalInput className="h-8" value={l.rate} onChange={(e) => L.update(i, { rate: e.target.value })} />
              </td>
              <td className="text-right tabular-nums">{fmtMoney(D(l.qty || 0).times(D(l.rate || 0)))}</td>
              <td>
                <RemoveLineButton onClick={() => L.remove(i)} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <div className="flex justify-between">
        <AddLineButton onClick={L.add} />
        <span className="text-sm">
          Total value <b className="tabular-nums">{fmtMoney(stockVal(L.lines))}</b>
        </span>
      </div>
    </div>
  );

  const journals = asArray(existing.data?.journals);
  const stock = asArray(existing.data?.stock);
  const meters = asArray(existing.data?.meters);

  return (
    <div className="space-y-4">
      <PageHeader title="Opening Balances" description="Go-live balances: ledgers, tank stock, lubricant stock and nozzle meters. The difference is posted to Opening Balance Equity." />
      {canAdd && (
        <Card>
          <CardHeader className="flex-row flex-wrap items-end justify-between gap-3">
            <CardTitle>New opening entry</CardTitle>
            <div className="flex items-end gap-2">
              <Field label="As of date">
                <Input type="date" value={asOf} onChange={(e) => setAsOf(e.target.value)} />
              </Field>
              <Button onClick={post} loading={busy}>
                Post (Ctrl+S)
              </Button>
            </div>
          </CardHeader>
          <CardContent>
            <Tabs defaultValue="acc">
              <TabsList>
                <TabsTrigger value="acc">Accounts</TabsTrigger>
                <TabsTrigger value="tanks">Tank stock</TabsTrigger>
                <TabsTrigger value="lubes">Lubricant stock</TabsTrigger>
                <TabsTrigger value="meters">Meters</TabsTrigger>
              </TabsList>
              <TabsContent value="acc" className="space-y-2">
                <table className="w-full text-sm">
                  <thead className="text-xs text-muted-foreground">
                    <tr>
                      <th className="text-left">Account</th>
                      <th className="w-28 text-left">Dr / Cr</th>
                      <th className="w-40 text-right">Amount</th>
                      <th className="w-8" />
                    </tr>
                  </thead>
                  <tbody>
                    {acc.lines.map((l, i) => (
                      <tr key={i}>
                        <td className="py-1 pr-2">
                          <Combobox options={accountOptions(accounts.data, false)} value={l.accountId} onChange={(v) => acc.update(i, { accountId: v })} />
                        </td>
                        <td className="px-1">
                          <Select className="h-8" value={l.type} onChange={(e) => acc.update(i, { type: e.target.value as 'DR' | 'CR' })}>
                            <option value="DR">Debit</option>
                            <option value="CR">Credit</option>
                          </Select>
                        </td>
                        <td className="px-1">
                          <DecimalInput className="h-8" value={l.amount} onChange={(e) => acc.update(i, { amount: e.target.value })} />
                        </td>
                        <td>
                          <RemoveLineButton onClick={() => acc.remove(i)} />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                <div className="flex flex-wrap justify-between gap-2">
                  <AddLineButton onClick={acc.add} />
                  <span className="text-sm">
                    Dr <b className="tabular-nums">{fmtMoney(dr)}</b> · Cr <b className="tabular-nums">{fmtMoney(cr)}</b> · to Opening Equity <b className="tabular-nums">{fmtMoney(dr.minus(cr))}</b>
                  </span>
                </div>
              </TabsContent>
              <TabsContent value="tanks">{stockGrid(tk, (tanks.data ?? []).map((t) => ({ value: t.id, label: `${t.name} — ${pick(t, 'product.name') ?? ''}` })), 'Tank')}</TabsContent>
              <TabsContent value="lubes">{stockGrid(lb, (lubes.data ?? []).map((p) => ({ value: p.id, label: p.name })), 'Lubricant')}</TabsContent>
              <TabsContent value="meters" className="space-y-2">
                <table className="w-full text-sm">
                  <thead className="text-xs text-muted-foreground">
                    <tr>
                      <th className="text-left">Nozzle</th>
                      <th className="text-right">Current</th>
                      <th className="w-44 text-right">Opening meter</th>
                      <th className="w-8" />
                    </tr>
                  </thead>
                  <tbody>
                    {mt.lines.map((l, i) => (
                      <tr key={i}>
                        <td className="py-1 pr-2">
                          <Select className="h-8" value={l.nozzleId} onChange={(e) => mt.update(i, { nozzleId: e.target.value })}>
                            <option value="">Select…</option>
                            {nozzles.data?.map((n) => (
                              <option key={n.id} value={n.id}>
                                Unit {n.unitNo} — {pick(n, 'product.name')}
                              </option>
                            ))}
                          </Select>
                        </td>
                        <td className="text-right tabular-nums">{fmtQty(nozzles.data?.find((n) => n.id === l.nozzleId)?.currentMeter ?? '', 3)}</td>
                        <td className="px-1">
                          <DecimalInput className="h-8" value={l.meter} onChange={(e) => mt.update(i, { meter: e.target.value })} />
                        </td>
                        <td>
                          <RemoveLineButton onClick={() => mt.remove(i)} />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                <AddLineButton onClick={mt.add} />
              </TabsContent>
            </Tabs>
          </CardContent>
        </Card>
      )}
      <Card>
        <CardHeader>
          <CardTitle>Posted opening entries</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          {existing.isLoading && <TableSkeleton rows={3} cols={4} />}
          {existing.data && !journals.length && !stock.length && !meters.length && <EmptyState title="No opening balances posted yet" className="py-4" />}
          {journals.map((j: any) => (
            <div key={j.id} className="space-y-1">
              <div className="flex items-center justify-between text-sm">
                <span>
                  {fmtDate(j.businessDate)} · {j.narration}
                </span>
                {canDelete && j.sourceId && !j.isReversed && (
                  <Button size="sm" variant="ghost" onClick={() => setDel(j.sourceId)}>
                    <Trash2 className="text-destructive" /> Delete batch
                  </Button>
                )}
              </div>
              <JournalView journal={j} title="Opening" />
            </div>
          ))}
          {stock.length > 0 && (
            <table className="w-full text-sm">
              <thead className="text-xs text-muted-foreground">
                <tr>
                  <th className="text-left">Opening stock date</th>
                  <th className="text-left">Item</th>
                  <th className="text-right">Qty</th>
                  <th className="text-right">Rate</th>
                  <th className="text-right">Value</th>
                </tr>
              </thead>
              <tbody>
                {stock.map((m: any) => (
                  <tr key={m.id} className="border-t">
                    <td>{fmtDate(m.businessDate)}</td>
                    <td>{m.tankId ? tanks.data?.find((t) => t.id === m.tankId)?.name : (lubes.data?.find((p) => p.id === m.productId)?.name ?? m.productId)}</td>
                    <td className="text-right tabular-nums">{fmtQty(m.qty)}</td>
                    <td className="text-right tabular-nums">{fmtMoney(m.costRate, 4)}</td>
                    <td className="text-right tabular-nums">{fmtMoney(m.value)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          {meters.length > 0 && (
            <div className="text-sm">
              <div className="mb-1 text-xs font-semibold uppercase text-muted-foreground">Opening meters</div>
              {meters.map((m: any) => (
                <div key={m.id}>
                  Unit {nozzles.data?.find((n) => n.id === m.nozzleId)?.unitNo ?? '?'}: {fmtQty(m.oldMeter, 3)} → <b>{fmtQty(m.newMeter, 3)}</b>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>
      <ConfirmDialog
        open={!!del}
        onOpenChange={(o) => !o && setDel(null)}
        title="Delete this opening batch?"
        description="The opening journal and stock are reversed."
        confirmLabel="Delete"
        onConfirm={async () => {
          await api.del(`/opening-balances/${del}`);
          toast.success('Opening batch deleted');
          invalidate();
        }}
      />
    </div>
  );
}
