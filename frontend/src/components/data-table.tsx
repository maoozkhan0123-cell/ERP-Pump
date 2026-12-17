'use client';
import * as React from 'react';
import { flexRender, getCoreRowModel, getSortedRowModel, useReactTable, type ColumnDef, type SortingState, type RowData } from '@tanstack/react-table';
import { ArrowDown, ArrowUp } from 'lucide-react';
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
    <div className={cn('relative w-full overflow-auto', className)} style={maxHeight ? { maxHeight } : undefined}>
      <table className="w-full border-collapse text-sm">
        <thead className="bg-muted/70">
          {table.getHeaderGroups().map((hg) => (
            <tr key={hg.id} className="border-b">
              {hg.headers.map((h) => {
                const sortable = h.column.getCanSort() && h.column.columnDef.enableSorting !== false;
                const dir = h.column.getIsSorted();
                return (
                  <th
                    key={h.id}
                    className={cn(
                      'sticky top-0 z-[1] h-9 whitespace-nowrap bg-muted px-2.5 text-xs font-semibold uppercase tracking-wide text-muted-foreground',
                      align(h.column.columnDef.meta?.align),
                      sortable && 'cursor-pointer select-none hover:text-foreground',
                    )}
                    onClick={sortable ? h.column.getToggleSortingHandler() : undefined}
                  >
                    <span className={cn('inline-flex items-center gap-1', h.column.columnDef.meta?.align === 'right' && 'flex-row-reverse')}>
                      {h.isPlaceholder ? null : flexRender(h.column.columnDef.header, h.getContext())}
                      {dir === 'asc' ? <ArrowUp className="size-3" /> : dir === 'desc' ? <ArrowDown className="size-3" /> : null}
                    </span>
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
              className={cn('border-b transition-colors hover:bg-muted/40', onRowClick && 'cursor-pointer', rowClassName?.(r.original))}
              onClick={onRowClick ? () => onRowClick(r.original) : undefined}
            >
              {r.getVisibleCells().map((c) => (
                <td key={c.id} className={cn('px-2.5 py-1.5', align(c.column.columnDef.meta?.align), c.column.columnDef.meta?.align === 'right' && 'tabular-nums', c.column.columnDef.meta?.className)}>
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
