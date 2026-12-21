'use client';
import * as React from 'react';
import { flexRender, getCoreRowModel, getSortedRowModel, useReactTable, type ColumnDef, type SortingState, type RowData } from '@tanstack/react-table';
import { ArrowDown, ArrowUp, ArrowUpDown } from 'lucide-react';
import { cn } from '@/lib/utils';
import { EmptyState, TableSkeleton } from './common';

declare module '@tanstack/react-table' {
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  interface ColumnMeta<TData extends RowData, TValue> {
    align?: 'left' | 'right' | 'center';
    footer?: (rows: TData[]) => React.ReactNode;
    className?: string;
  }
}

export function DataTable<T>({
  columns,
  data,
  loading,
  emptyTitle,
  emptyDescription,
  onRowClick,
  rowClassName,
  className,
  maxHeight,
  initialSort,
}: {
  columns: ColumnDef<T, any>[];
  data: T[] | undefined;
  loading?: boolean;
  emptyTitle?: string;
  emptyDescription?: React.ReactNode;
  onRowClick?: (row: T) => void;
  rowClassName?: (row: T) => string | undefined;
  className?: string;
  maxHeight?: string;
  initialSort?: SortingState;
}) {
  const [sorting, setSorting] = React.useState<SortingState>(initialSort ?? []);
  const rows = React.useMemo(() => data ?? [], [data]);
  const table = useReactTable({
    data: rows,
    columns,
    state: { sorting },
    onSortingChange: setSorting,
    getCoreRowModel: getCoreRowModel(),
    getSortedRowModel: getSortedRowModel(),
  });
  const hasFooter = columns.some((c) => c.meta?.footer);
  const align = (a?: string) => (a === 'right' ? 'text-right' : a === 'center' ? 'text-center' : 'text-left');

  if (loading) return <TableSkeleton cols={Math.min(columns.length, 7)} />;
  return (
    <div className={cn('relative w-full overflow-auto focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring', className)} style={maxHeight ? { maxHeight } : undefined} role="region" aria-label="Records table" tabIndex={0}>
      <table className="min-w-full border-collapse text-[13px]">
        <thead className="bg-muted">
          {table.getHeaderGroups().map((hg) => (
            <tr key={hg.id} className="border-b">
              {hg.headers.map((h) => {
                const sortable = h.column.getCanSort() && h.column.columnDef.enableSorting !== false;
                const dir = h.column.getIsSorted();
                return (
                  <th
                    key={h.id}
                    className={cn(
                      'sticky top-0 z-[1] h-10 whitespace-nowrap border-b bg-muted px-3 text-[11px] font-semibold uppercase tracking-[0.07em] text-muted-foreground',
                      align(h.column.columnDef.meta?.align),
                    )}
                    aria-sort={sortable ? dir === 'asc' ? 'ascending' : dir === 'desc' ? 'descending' : 'none' : undefined}
                  >
                    {sortable ? <button type="button" className={cn('inline-flex items-center gap-1 rounded text-inherit transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring', h.column.columnDef.meta?.align === 'right' && 'flex-row-reverse')} onClick={h.column.getToggleSortingHandler()} aria-label={`Sort by ${typeof h.column.columnDef.header === 'string' ? h.column.columnDef.header : h.column.id}`}>
                      {h.isPlaceholder ? null : flexRender(h.column.columnDef.header, h.getContext())}
                      {dir === 'asc' ? <ArrowUp className="size-3" /> : dir === 'desc' ? <ArrowDown className="size-3" /> : <ArrowUpDown className="size-3 opacity-50" />}
                    </button> : <span>{h.isPlaceholder ? null : flexRender(h.column.columnDef.header, h.getContext())}</span>}
                  </th>
                );
              })}
            </tr>
          ))}
        </thead>
        <tbody>
          {table.getRowModel().rows.map((r) => (
            <tr
              key={r.id}
              className={cn('h-11 border-b transition-colors hover:bg-primary-soft/35 focus-visible:bg-primary-soft/35 focus-visible:outline-none', onRowClick && 'cursor-pointer', rowClassName?.(r.original))}
              onClick={onRowClick ? () => onRowClick(r.original) : undefined}
              tabIndex={onRowClick ? 0 : undefined}
              onKeyDown={onRowClick ? (event) => { if (event.key === 'Enter') onRowClick(r.original); } : undefined}
            >
              {r.getVisibleCells().map((c) => (
                <td key={c.id} className={cn('px-3 py-2.5', align(c.column.columnDef.meta?.align), c.column.columnDef.meta?.align === 'right' && 'tabular-nums', c.column.columnDef.meta?.className)}>
                  {flexRender(c.column.columnDef.cell, c.getContext())}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
        {hasFooter && rows.length > 0 && (
          <tfoot>
            <tr className="border-t-2 bg-muted/50 font-semibold">
              {table.getAllLeafColumns().map((col) => (
                <td key={col.id} className={cn('px-2.5 py-2 tabular-nums', align(col.columnDef.meta?.align))}>
                  {col.columnDef.meta?.footer?.(rows)}
                </td>
              ))}
            </tr>
          </tfoot>
        )}
      </table>
      {rows.length === 0 && <EmptyState title={emptyTitle ?? 'No records'} description={emptyDescription} />}
    </div>
  );
}
