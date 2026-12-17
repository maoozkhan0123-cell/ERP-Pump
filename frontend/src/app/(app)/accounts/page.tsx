'use client';
import * as React from 'react';
import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import { toast } from 'sonner';
import { BookOpen, ChevronDown, ChevronRight, Folder, FolderOpen, Lock, Plus, Search, Trash2, X } from 'lucide-react';
import { api } from '@/lib/api';
import { usePerms } from '@/lib/auth';
import { useInvalidateAll } from '@/lib/queries';
import { D, fmtMoney } from '@/lib/format';
import { asArray, cn } from '@/lib/utils';
import type { Account, AccountType } from '@/lib/types';
import { EmptyState, PageHeader, TableSkeleton } from '@/components/common';
import { ConfigForm, blanksToNull, type FieldDef } from '@/components/config-form';
import { Button } from '@/components/ui/button';
import { Badge, Card } from '@/components/ui/card';
import { Field, Input } from '@/components/ui/input';
import { ConfirmDialog } from '@/components/ui/confirm';

const TYPES: AccountType[] = ['CUSTOMER', 'SUPPLIER', 'BANK', 'CASH', 'EMPLOYEE', 'EXPENSE', 'PARTNER', 'INCOME', 'GENERAL', 'INVENTORY', 'GROUP'];

function flatten(nodes: Account[], out: Account[] = []) {
  for (const n of nodes) {
    out.push(n);
    if (n.children?.length) flatten(n.children, out);
  }
  return out;
}

function matches(n: Account, s: string): boolean {
  const hay = `${n.name} ${n.code} ${n.phone ?? ''} ${n.cnic ?? ''} ${(n.vehicleNumbers ?? []).join(' ')}`.toLowerCase();
  return hay.includes(s) || !!n.children?.some((c) => matches(c, s));
}

function TreeNode({ n, depth, selected, onSelect, open, toggle, search }: { n: Account; depth: number; selected?: string; onSelect: (a: Account) => void; open: Set<string>; toggle: (id: string) => void; search: string }) {
  if (search && !matches(n, search)) return null;
  const kids = n.children ?? [];
  const isOpen = open.has(n.id) || !!search;
  return (
    <div>
      <div
        className={cn('flex cursor-pointer items-center gap-1 rounded px-1 py-1 text-sm hover:bg-muted', selected === n.id && 'bg-primary/10 text-primary')}
        style={{ paddingLeft: depth * 14 + 4 }}
        onClick={() => onSelect(n)}
      >
        {kids.length ? (
          <span
            onClick={(e) => {
              e.stopPropagation();
              toggle(n.id);
            }}
            className="text-muted-foreground"
          >
            {isOpen ? <ChevronDown className="size-4" /> : <ChevronRight className="size-4" />}
          </span>
        ) : (
          <span className="w-4" />
        )}
        {n.isGroup ? isOpen ? <FolderOpen className="size-4 text-amber-500" /> : <Folder className="size-4 text-amber-500" /> : null}
        <span className="text-xs text-muted-foreground">{n.code}</span>
        <span className={cn('truncate', n.isGroup && 'font-medium')}>{n.name}</span>
        {n.isSystem && <Lock className="size-3 text-muted-foreground" />}
        {n.balance !== undefined && !n.isGroup && <span className={cn('ml-auto pl-2 text-xs tabular-nums', D(n.balance).isNegative() && 'text-destructive')}>{fmtMoney(n.balance)}</span>}
      </div>
      {isOpen && kids.map((c) => <TreeNode key={c.id} n={c} depth={depth + 1} selected={selected} onSelect={onSelect} open={open} toggle={toggle} search={search} />)}
    </div>
  );
}

function VehicleChips({ value, onChange }: { value: string[]; onChange: (v: string[]) => void }) {
  const [t, setT] = React.useState('');
  const add = () => {
    const v = t.trim().toUpperCase();
    if (v && !value.includes(v)) onChange([...value, v]);
    setT('');
  };
  return (
    <div className="flex min-h-9 flex-wrap items-center gap-1 rounded-md border border-input bg-card px-2 py-1">
      {value.map((v) => (
        <Badge key={v} variant="secondary" className="gap-1">
          {v}
          <X className="size-3 cursor-pointer" onClick={() => onChange(value.filter((x) => x !== v))} />
        </Badge>
      ))}
      <input
        className="min-w-24 flex-1 bg-transparent text-sm outline-none"
        placeholder="Add vehicle no, Enter"
        value={t}
        onChange={(e) => setT(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ',') {
            e.preventDefault();
            add();
          } else if (e.key === 'Backspace' && !t && value.length) onChange(value.slice(0, -1));
        }}
        onBlur={add}
      />
    </div>
  );
}

export default function AccountsPage() {
  const perms = usePerms('accounts');
  const invalidate = useInvalidateAll();
  const tree = useQuery({ queryKey: ['accounts', 'tree'], queryFn: () => api.get<Account[]>('/accounts/tree'), select: (r) => asArray<Account>(r) });
  const all = React.useMemo(() => flatten(tree.data ?? []), [tree.data]);
  const groups = all.filter((a) => a.isGroup);
  const [sel, setSel] = React.useState<{ mode: 'new' | 'edit'; acc: Account | null; parentId?: string } | null>(null);
  const [open, setOpen] = React.useState<Set<string>>(new Set());
  const [search, setSearch] = React.useState('');
  const [vehicles, setVehicles] = React.useState<string[]>([]);
  const [del, setDel] = React.useState(false);

  React.useEffect(() => {
    if (tree.data && open.size === 0) setOpen(new Set(tree.data.map((n) => n.id)));
  }, [tree.data, open.size]);

  const select = (a: Account) => {
    setSel({ mode: 'edit', acc: a });
    setVehicles(a.vehicleNumbers ?? []);
  };
  const newUnder = (parentId?: string) => {
    setSel({ mode: 'new', acc: null, parentId });
    setVehicles([]);
  };

  const acc = sel?.acc;
  const readOnly = sel?.mode === 'edit' ? !perms.canEdit : !perms.canAdd;
  const fields: FieldDef[] = [
    { name: 'name', label: 'Account name', required: true, span: 2, hint: acc ? `Code ${acc.code} · opening balances are entered on the Opening Balances screen` : 'Code is assigned automatically under the parent group' },
    { name: 'type', label: 'Type', type: 'select', required: true, options: TYPES.map((t) => ({ value: t, label: t })), disabled: !!acc?.isSystem, onChangeSet: (v) => ({ isGroup: v === 'GROUP' }) },
    { name: 'parentId', label: 'Parent group', type: 'combobox', required: true, options: groups.filter((g) => g.id !== acc?.id).map((g) => ({ value: g.id, label: g.name, sub: `${g.code} · ${g.nature}` })), disabled: !!acc?.isSystem },
    { name: 'isGroup', label: 'Is a group (holds sub-accounts)', type: 'checkbox', disabled: !!acc },
    { name: 'phone', label: 'Phone', hidden: (v) => !!v.isGroup },
    { name: 'cnic', label: 'CNIC', placeholder: '00000-0000000-0', hidden: (v) => !!v.isGroup },
    { name: 'address', label: 'Address', type: 'textarea', span: 2, hidden: (v) => !!v.isGroup },
    { name: 'creditLimit', label: 'Credit limit', type: 'decimal', hidden: (v) => v.type !== 'CUSTOMER', hint: 'Blank = no limit' },
    { name: 'bankAccountNo', label: 'Bank account no', hidden: (v) => v.type !== 'BANK' },
    { name: 'active', label: 'Active', type: 'checkbox' },
  ];

  return (
    <div>
      <PageHeader
        title="Accounts Registration"
        description="Chart of accounts: groups and ledgers for customers, suppliers, banks, employees, expenses and partners."
        actions={
          perms.canAdd && (
            <Button onClick={() => newUnder(acc?.isGroup ? acc.id : (acc?.parentId ?? undefined))}>
              <Plus /> New account
            </Button>
          )
        }
      />
      <div className="grid gap-4 lg:grid-cols-[minmax(320px,2fr)_3fr]">
        <Card className="flex max-h-[calc(100vh-11rem)] flex-col">
          <div className="border-b p-2">
            <div className="relative">
              <Search className="absolute left-2.5 top-2.5 size-4 text-muted-foreground" />
              <Input className="pl-8" placeholder="Search name, code, phone, CNIC, vehicle…" value={search} onChange={(e) => setSearch(e.target.value.toLowerCase())} />
            </div>
          </div>
          <div className="flex-1 overflow-auto p-1">
            {tree.isLoading && <TableSkeleton rows={10} cols={1} />}
            {tree.data?.map((n) => (
              <TreeNode
                key={n.id}
                n={n}
                depth={0}
                selected={acc?.id}
                onSelect={select}
                open={open}
                toggle={(id) => {
                  const s = new Set(open);
                  if (s.has(id)) s.delete(id);
                  else s.add(id);
                  setOpen(s);
                }}
                search={search}
              />
            ))}
            {tree.data?.length === 0 && <EmptyState title="No accounts" />}
          </div>
        </Card>
        <Card className="p-4">
          {!sel ? (
            <EmptyState icon={Folder} title="Select an account" description="Pick an account in the tree to view or edit it, or create a new one." />
          ) : (
            <>
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                <h3 className="font-semibold">
                  {sel.mode === 'new' ? 'New account' : acc?.name}
                  {acc?.isSystem && (
                    <Badge variant="secondary" className="ml-2">
                      <Lock className="size-3" /> System
                    </Badge>
                  )}
                </h3>
                {acc && (
                  <div className="flex gap-2">
                    {acc.balance !== undefined && <Badge variant="outline">Balance {fmtMoney(acc.balance)}</Badge>}
                    {!acc.isGroup && (
                      <Button variant="outline" size="sm" asChild>
                        <Link href={`/accounts/${acc.id}/ledger`}>
                          <BookOpen /> Ledger
                        </Link>
                      </Button>
                    )}
                    {acc.isGroup && perms.canAdd && (
                      <Button variant="outline" size="sm" onClick={() => newUnder(acc.id)}>
                        <Plus /> Sub-account
                      </Button>
                    )}
                    {!acc.isSystem && perms.canDelete && (
                      <Button variant="outline" size="sm" onClick={() => setDel(true)}>
                        <Trash2 className="text-destructive" /> Delete
                      </Button>
                    )}
                  </div>
                )}
              </div>
              <ConfigForm
                key={`${sel.mode}:${acc?.id ?? sel.parentId ?? ''}`}
                fields={readOnly ? fields.map((f) => ({ ...f, disabled: true })) : fields}
                defaultValues={{
                  name: acc?.name ?? '',
                  code: acc?.code ?? '',
                  type: acc?.type ?? (groups.find((g) => g.id === sel.parentId)?.type === 'GROUP' ? 'CUSTOMER' : 'GENERAL'),
                  parentId: acc?.parentId ?? sel.parentId ?? '',
                  isGroup: acc?.isGroup ?? false,
                  phone: acc?.phone ?? '',
                  cnic: acc?.cnic ?? '',
                  address: acc?.address ?? '',
                  creditLimit: acc?.creditLimit ?? '',
                  bankAccountNo: acc?.bankAccountNo ?? '',
                  openingBalance: acc?.openingBalance ?? '0',
                  openingType: acc?.openingType ?? 'DR',
                  active: acc?.active ?? true,
                }}
                submitLabel={sel.mode === 'new' ? 'Create account' : 'Save changes'}
                onSubmit={async (v) => {
                  if (readOnly) throw new Error('read only');
                  const body: any = blanksToNull({ ...v, vehicleNumbers: v.type === 'CUSTOMER' ? vehicles : [] });
                  if (v.isGroup) body.type = 'GROUP';
                  if (sel.mode === 'edit' && acc) {
                    await api.put(`/accounts/${acc.id}`, body);
                    toast.success('Account saved');
                  } else {
                    const r = await api.post<Account>('/accounts', body);
                    toast.success('Account created');
                    if (r?.id) setSel({ mode: 'edit', acc: { ...(r as Account), ...body, id: r.id } });
                  }
                  invalidate();
                }}
              >
                {(form) =>
                  form.watch('type') === 'CUSTOMER' && (
                    <Field label="Vehicle numbers" className="mt-3">
                      <VehicleChips value={vehicles} onChange={setVehicles} />
                    </Field>
                  )
                }
              </ConfigForm>
            </>
          )}
        </Card>
      </div>
      <ConfirmDialog
        open={del}
        onOpenChange={setDel}
        title={`Delete ${acc?.name}?`}
        description="Only non-system accounts without postings can be deleted."
        confirmLabel="Delete"
        onConfirm={async () => {
          await api.del(`/accounts/${acc!.id}`);
          toast.success('Account deleted');
          setSel(null);
          invalidate();
        }}
      />
    </div>
  );
}
