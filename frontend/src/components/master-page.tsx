'use client';
import * as React from 'react';
import { useQuery } from '@tanstack/react-query';
import type { ColumnDef } from '@tanstack/react-table';
import { toast } from 'sonner';
import { Pencil, Plus, Search, Trash2 } from 'lucide-react';
import { api } from '@/lib/api';
import { usePerms } from '@/lib/auth';
import { useInvalidateAll } from '@/lib/queries';
import { asArray } from '@/lib/utils';
import { DataTable } from './data-table';
import { ConfigForm, type FieldDef } from './config-form';
import { Button } from './ui/button';
import { Card } from './ui/card';
import { Dialog, DialogContent } from './ui/dialog';
import { Input } from './ui/input';
import { ConfirmDialog } from './ui/confirm';
import { PageHeader } from './common';

export interface MasterPageProps<T> {
  title: string;
  description?: string;
  endpoint: string;
  query?: Record<string, string | undefined>;
  module?: string;
  entityName: string;
  columns: ColumnDef<T, any>[];
  fields: FieldDef[] | ((row: T | null) => FieldDef[]);
  toForm: (row: T | null) => Record<string, any>;
  toBody: (v: Record<string, any>, row: T | null) => any;
  rowActions?: (row: T) => React.ReactNode;
  canDeleteRow?: (row: T) => boolean;
  searchKeys?: (row: T) => string;
  hideHeader?: boolean;
  headerActions?: React.ReactNode;
  formSize?: 'sm' | 'md' | 'lg';
  canCreate?: boolean;
  noDelete?: boolean;
}

/** List + create/edit dialog + delete confirm for master data. */
export function MasterPage<T extends { id: string }>(p: MasterPageProps<T>) {
  const perms = usePerms(p.module ?? 'masters');
  const invalidate = useInvalidateAll();
  const list = useQuery({
    queryKey: [p.endpoint.replace(/^\//, ''), p.query ?? {}],
    queryFn: () => api.get<T[]>(p.endpoint, p.query),
    select: (r) => asArray<T>(r),
  });
  const [edit, setEdit] = React.useState<{ row: T | null } | null>(null);
  const [del, setDel] = React.useState<T | null>(null);
  const [q, setQ] = React.useState('');

  const rows = React.useMemo(() => {
    const s = q.trim().toLowerCase();
    if (!s || !list.data) return list.data;
    return list.data.filter((r) => (p.searchKeys ? p.searchKeys(r) : JSON.stringify(r)).toLowerCase().includes(s));
  }, [list.data, q, p]);

  const columns: ColumnDef<T, any>[] = [
    ...p.columns,
    {
      id: '_actions',
      header: '',
      enableSorting: false,
      meta: { align: 'right' },
      cell: ({ row }) => (
        <div className="flex justify-end gap-1" onClick={(e) => e.stopPropagation()}>
          {p.rowActions?.(row.original)}
          {perms.canEdit && (
            <Button variant="ghost" size="iconSm" aria-label="Edit" onClick={() => setEdit({ row: row.original })}>
              <Pencil />
            </Button>
          )}
          {!p.noDelete && perms.canDelete && (p.canDeleteRow?.(row.original) ?? true) && (
            <Button variant="ghost" size="iconSm" aria-label="Delete" onClick={() => setDel(row.original)}>
              <Trash2 className="text-destructive" />
            </Button>
          )}
        </div>
      ),
    },
  ];

  const fields = edit ? (typeof p.fields === 'function' ? p.fields(edit.row) : p.fields) : [];

  return (
    <div>
      {!p.hideHeader && (
        <PageHeader
          title={p.title}
          description={p.description}
          actions={
            <>
              {p.headerActions}
              {perms.canAdd && p.canCreate !== false && (
                <Button onClick={() => setEdit({ row: null })}>
                  <Plus /> New {p.entityName}
                </Button>
              )}
            </>
          }
        />
      )}
      <Card>
        <div className="flex flex-wrap items-center gap-2 border-b p-2">
          <div className="relative w-full max-w-xs">
            <Search className="absolute left-2.5 top-2.5 size-4 text-muted-foreground" />
            <Input className="pl-8" placeholder="Search…" value={q} onChange={(e) => setQ(e.target.value)} />
          </div>
          {p.hideHeader && perms.canAdd && p.canCreate !== false && (
            <Button className="ml-auto" size="sm" onClick={() => setEdit({ row: null })}>
              <Plus /> New {p.entityName}
            </Button>
          )}
        </div>
        <DataTable columns={columns} data={rows} loading={list.isLoading} onRowClick={perms.canEdit ? (r) => setEdit({ row: r }) : undefined} emptyTitle={`No ${p.entityName.toLowerCase()}s yet`} />
      </Card>
      <Dialog open={!!edit} onOpenChange={(o) => !o && setEdit(null)}>
        {edit && (
          <DialogContent title={`${edit.row ? 'Edit' : 'New'} ${p.entityName}`} size={p.formSize ?? 'md'}>
            <ConfigForm
              fields={fields}
              defaultValues={p.toForm(edit.row)}
              onCancel={() => setEdit(null)}
              onSubmit={async (v) => {
                const body = p.toBody(v, edit.row);
                if (edit.row) await api.put(`${p.endpoint}/${edit.row.id}`, body);
                else await api.post(p.endpoint, body);
                toast.success(`${p.entityName} saved`);
                invalidate();
                setEdit(null);
              }}
            />
          </DialogContent>
        )}
      </Dialog>
      <ConfirmDialog
        open={!!del}
        onOpenChange={(o) => !o && setDel(null)}
        title={`Delete ${p.entityName.toLowerCase()}?`}
        confirmLabel="Delete"
        onConfirm={async () => {
          await api.del(`${p.endpoint}/${del!.id}`);
          toast.success(`${p.entityName} deleted`);
          invalidate();
        }}
      />
    </div>
  );
}
