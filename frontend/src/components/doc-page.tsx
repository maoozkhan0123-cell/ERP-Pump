'use client';
import * as React from 'react';
import { useQuery } from '@tanstack/react-query';
import type { ColumnDef } from '@tanstack/react-table';
import { toast } from 'sonner';
import { Eye, Pencil, Plus, Search, Trash2 } from 'lucide-react';
import { api } from '@/lib/api';
import { usePerms } from '@/lib/auth';
import { useInvalidateAll } from '@/lib/queries';
import { fmtDate, fmtDateTime, monthStart, todayKhi } from '@/lib/format';
import { asArray, cn } from '@/lib/utils';
import { useDebounced } from '@/lib/hooks';
import { DataTable } from './data-table';
import { DateRange, ErrorState, PageHeader, StatusBadge, TableSkeleton } from './common';
import { JournalView } from './journal-view';
import { Button } from './ui/button';
import { Card } from './ui/card';
import { Dialog, DialogContent, DialogFooter } from './ui/dialog';
import { Input } from './ui/input';
import { CheckboxField } from './ui/checkbox';
import { ConfirmDialog } from './ui/confirm';
import { Tabs, TabsList, TabsTrigger } from './ui/tabs';

export interface DocFormProps {
  /** full document from GET /x/:id when editing, null when creating */
  doc: any | null;
  /** the active type tab, when the page has type tabs */
  type?: string;
  onDone: () => void;
  onCancel: () => void;
}

export interface DocPageProps {
  title: string;
  description?: string;
  endpoint: string;
  module: string;
  entityName: string;
  columns: ColumnDef<any, any>[];
  Form: React.ComponentType<DocFormProps>;
  formSize?: 'md' | 'lg' | 'xl';
  /** fixed list filter, also applied client-side to rows with that field */
  fixed?: Record<string, string>;
  typeTabs?: { value: string; label: string }[];
  Detail?: React.ComponentType<{ doc: any }>;
  editable?: boolean;
}

/** Create/save a posted document: POST when new, PUT when editing. */
export async function saveDoc(endpoint: string, doc: any | null, body: any, form?: FormData) {
  let res: any;
  if (form) res = await api.upload(doc ? `${endpoint}/${doc.id}` : endpoint, form, doc ? 'PUT' : 'POST');
  else res = doc ? await api.put(`${endpoint}/${doc.id}`, body) : await api.post(endpoint, body);
  toast.success(`${doc ? 'Updated' : 'Saved'}${res?.docNo ? ` · ${res.docNo}` : doc?.docNo ? ` · ${doc.docNo}` : ''}`);
  return res;
}

const SKIP = new Set(['id', 'stationId', 'journal', 'journalId', 'lines', 'createdById', 'status', 'deletedAt', 'docNo', 'deliveries']);

function GenericDetail({ doc }: { doc: any }) {
  const entries = Object.entries(doc).filter(([k, v]) => !SKIP.has(k) && !k.endsWith('Id') && (v === null || typeof v !== 'object'));
  return (
    <dl className="grid grid-cols-2 gap-x-4 gap-y-1 text-sm sm:grid-cols-3">
      {entries.map(([k, v]) => (
        <div key={k}>
          <dt className="text-xs capitalize text-muted-foreground">{k.replace(/([A-Z])/g, ' $1')}</dt>
          <dd className="font-medium">{v === null || v === '' ? '—' : k === 'businessDate' ? fmtDate(String(v)) : k.endsWith('At') ? fmtDateTime(String(v)) : String(v)}</dd>
        </div>
      ))}
    </dl>
  );
}

export function DocPage(p: DocPageProps) {
  const perms = usePerms(p.module);
  const invalidate = useInvalidateAll();
  const [from, setFrom] = React.useState(monthStart());
  const [to, setTo] = React.useState(todayKhi());
  const [search, setSearch] = React.useState('');
  const [deleted, setDeleted] = React.useState(false);
  const [type, setType] = React.useState(p.typeTabs?.[0]?.value ?? '');
  const dsearch = useDebounced(search, 350);
  const [mode, setMode] = React.useState<{ kind: 'new' | 'edit' | 'view'; id?: string } | null>(null);
  const [del, setDel] = React.useState<any>(null);
  const filter = { ...(p.fixed ?? {}), ...(type ? { type } : {}) };

  const list = useQuery({
    queryKey: [p.endpoint.replace(/^\//, ''), 'list', from, to, dsearch, deleted, filter],
    queryFn: () => api.get<any[]>(p.endpoint, { from, to, search: dsearch || undefined, includeDeleted: deleted ? 'true' : undefined, ...filter }),
    select: (r) => asArray(r).filter((row: any) => Object.entries(filter).every(([k, v]) => row[k] === undefined || row[k] === v)),
  });

  const detail = useQuery({
    queryKey: [p.endpoint.replace(/^\//, ''), 'detail', mode?.id],
    queryFn: () => api.get<any>(`${p.endpoint}/${mode!.id}`),
    enabled: !!mode?.id,
  });

  const columns: ColumnDef<any, any>[] = [
    { header: 'Doc No', accessorKey: 'docNo', cell: (c) => <span className="font-medium text-primary">{c.getValue()}</span> },
    { header: 'Date', accessorKey: 'businessDate', cell: (c) => fmtDate(c.getValue()) },
    ...p.columns,
    ...(deleted ? [{ header: 'Status', accessorKey: 'status', cell: (c: any) => <StatusBadge status={c.getValue()} /> } as ColumnDef<any, any>] : []),
    {
      id: '_a',
      header: '',
      enableSorting: false,
      meta: { align: 'right' },
      cell: ({ row }) => {
        const r = row.original;
        const live = r.status !== 'DELETED';
        return (
          <div className="flex justify-end gap-0.5" onClick={(e) => e.stopPropagation()}>
            <Button variant="ghost" size="iconSm" aria-label="View" onClick={() => setMode({ kind: 'view', id: r.id })}>
              <Eye />
            </Button>
            {live && perms.canEdit && p.editable !== false && (
              <Button variant="ghost" size="iconSm" aria-label="Edit" onClick={() => setMode({ kind: 'edit', id: r.id })}>
                <Pencil />
              </Button>
            )}
            {live && perms.canDelete && (
              <Button variant="ghost" size="iconSm" aria-label="Delete" onClick={() => setDel(r)}>
                <Trash2 className="text-destructive" />
              </Button>
            )}
          </div>
        );
      },
    },
  ];

  const close = () => setMode(null);
  const done = () => {
    invalidate();
    close();
  };
  const Form = p.Form;
  const Detail = p.Detail ?? GenericDetail;
  const typeLabel = p.typeTabs?.find((t) => t.value === type)?.label;

  return (
    <div>
      <PageHeader
        title={p.title}
        description={p.description}
        actions={
          perms.canAdd && (
            <Button onClick={() => setMode({ kind: 'new' })}>
              <Plus /> New {typeLabel ?? p.entityName}
            </Button>
          )
        }
      />
      {p.typeTabs && (
        <Tabs value={type} onValueChange={setType} className="mb-3">
          <TabsList>
            {p.typeTabs.map((t) => (
              <TabsTrigger key={t.value} value={t.value}>
                {t.label}
              </TabsTrigger>
            ))}
          </TabsList>
        </Tabs>
      )}
      <Card>
        <div className="flex flex-wrap items-end gap-3 border-b p-3">
          <DateRange from={from} to={to} onChange={(f, t) => (setFrom(f), setTo(t))} />
          <div className="relative w-full max-w-xs">
            <Search className="absolute left-2.5 top-2.5 size-4 text-muted-foreground" />
            <Input className="pl-8" placeholder="Search…" value={search} onChange={(e) => setSearch(e.target.value)} />
          </div>
          <div className="pb-2">
            <CheckboxField label="Show deleted" checked={deleted} onChange={setDeleted} />
          </div>
        </div>
        {list.isError ? (
          <ErrorState error={list.error} className="m-3" />
        ) : (
          <DataTable
            columns={columns}
            data={list.data}
            loading={list.isLoading}
            onRowClick={(r) => setMode({ kind: 'view', id: r.id })}
            rowClassName={(r) => cn(r.status === 'DELETED' && 'text-muted-foreground line-through')}
            emptyTitle={`No ${p.entityName.toLowerCase()} entries in this period`}
          />
        )}
      </Card>

      <Dialog open={mode?.kind === 'new' || mode?.kind === 'edit'} onOpenChange={(o) => !o && close()}>
        {(mode?.kind === 'new' || mode?.kind === 'edit') && (
          <DialogContent title={`${mode.kind === 'new' ? 'New' : 'Edit'} ${typeLabel ?? p.entityName}${mode.kind === 'edit' && detail.data?.docNo ? ` · ${detail.data.docNo}` : ''}`} size={p.formSize ?? 'lg'}>
            {mode.kind === 'edit' && detail.isLoading ? <TableSkeleton rows={4} cols={3} /> : <Form doc={mode.kind === 'edit' ? (detail.data ?? null) : null} type={type || p.fixed?.type || undefined} onDone={done} onCancel={close} />}
          </DialogContent>
        )}
      </Dialog>

      <Dialog open={mode?.kind === 'view'} onOpenChange={(o) => !o && close()}>
        {mode?.kind === 'view' && (
          <DialogContent title={`${p.entityName} ${detail.data?.docNo ?? ''}`} size="lg">
            {detail.isLoading && <TableSkeleton rows={4} cols={3} />}
            {detail.isError && <ErrorState error={detail.error} />}
            {detail.data && (
              <div className="space-y-4">
                {detail.data.status === 'DELETED' && <StatusBadge status="DELETED" />}
                <Detail doc={detail.data} />
                <JournalView journal={detail.data.journal ?? detail.data.journals} />
              </div>
            )}
            <DialogFooter>
              {detail.data && detail.data.status !== 'DELETED' && perms.canEdit && p.editable !== false && (
                <Button variant="outline" onClick={() => setMode({ kind: 'edit', id: mode.id })}>
                  <Pencil /> Edit
                </Button>
              )}
              <Button onClick={close}>Close</Button>
            </DialogFooter>
          </DialogContent>
        )}
      </Dialog>

      <ConfirmDialog
        open={!!del}
        onOpenChange={(o) => !o && setDel(null)}
        title={`Delete ${p.entityName.toLowerCase()} ${del?.docNo ?? ''}?`}
        description="The document is marked deleted and a reversal journal is posted. It will appear in Delete History."
        confirmLabel="Delete"
        requireReason
        onConfirm={async (reason) => {
          await api.del(`${p.endpoint}/${del.id}`, { reason });
          toast.success('Deleted and reversed');
          invalidate();
        }}
      />
    </div>
  );
}
