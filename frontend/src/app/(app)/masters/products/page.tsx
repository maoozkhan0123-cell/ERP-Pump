'use client';
import * as React from 'react';
import type { ColumnDef } from '@tanstack/react-table';
import { MasterPage } from '@/components/master-page';
import { blanksToNull, dropEmpty, type FieldDef } from '@/components/config-form';
import { PageHeader } from '@/components/common';
import { Badge } from '@/components/ui/card';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { D, fmtMoney, fmtQty } from '@/lib/format';
import type { Product } from '@/lib/types';

function columns(category: 'FUEL' | 'LUBRICANT'): ColumnDef<Product, any>[] {
  const c: ColumnDef<Product, any>[] = [
    { header: 'Name', accessorKey: 'name', cell: (c) => <span className="font-medium">{c.getValue()}</span> },
    { header: 'Code', accessorKey: 'code' },
  ];
  if (category === 'LUBRICANT') c.push({ header: 'Brand', accessorKey: 'brand' }, { header: 'Pack', accessorKey: 'packSize' }, { header: 'Barcode', accessorKey: 'barcode' });
  c.push(
    { header: 'Unit', accessorKey: 'unit' },
    {
      header: 'Stock',
      accessorKey: 'stockQty',
      meta: { align: 'right' },
      cell: ({ row }) => {
        const p = row.original;
        const low = category === 'LUBRICANT' && D(p.stockQty).lte(D(p.reorderLevel)) && !D(p.reorderLevel).isZero();
        return <span className={low ? 'font-semibold text-destructive' : ''}>{fmtQty(p.stockQty)}</span>;
      },
    },
    ...(category === 'LUBRICANT' ? [{ header: 'Reorder', accessorKey: 'reorderLevel', meta: { align: 'right' as const }, cell: (c: any) => fmtQty(c.getValue()) }] : []),
    { header: 'Avg cost', accessorKey: 'avgCost', meta: { align: 'right' }, cell: (c) => fmtMoney(c.getValue(), 4) },
    { header: 'Sale rate', accessorKey: 'sellingRate', meta: { align: 'right' }, cell: (c) => fmtMoney(c.getValue()) },
    { header: 'Purchase rate', accessorKey: 'purchaseRate', meta: { align: 'right' }, cell: (c) => fmtMoney(c.getValue()) },
    { header: 'Status', accessorKey: 'active', cell: (c) => (c.getValue() ? <Badge variant="success">Active</Badge> : <Badge variant="secondary">Inactive</Badge>) },
  );
  return c;
}

function fields(category: 'FUEL' | 'LUBRICANT') {
  return (row: Product | null): FieldDef[] => {
    const f: FieldDef[] = [
      { name: 'name', label: 'Name', required: true },
      { name: 'code', label: 'Code' },
      { name: 'unit', label: 'Unit', required: true, placeholder: category === 'FUEL' ? 'Ltr' : 'Pcs' },
    ];
    if (category === 'LUBRICANT')
      f.push({ name: 'brand', label: 'Brand' }, { name: 'packSize', label: 'Pack size', placeholder: 'e.g. 1 L, 4 L' }, { name: 'barcode', label: 'Barcode' }, { name: 'reorderLevel', label: 'Reorder level', type: 'decimal' });
    if (!row)
      f.push(
        { name: 'sellingRate', label: 'Selling rate', type: 'decimal', hint: 'Later changes go through Rate Update.' },
        { name: 'purchaseRate', label: 'Purchase rate', type: 'decimal' },
      );
    f.push({ name: 'active', label: 'Active', type: 'checkbox' });
    return f;
  };
}

function ProductTab({ category }: { category: 'FUEL' | 'LUBRICANT' }) {
  return (
    <MasterPage<Product>
      hideHeader
      title="Products"
      entityName={category === 'FUEL' ? 'Fuel product' : 'Lubricant'}
      endpoint="/products"
      query={{ category }}
      columns={columns(category)}
      fields={fields(category)}
      searchKeys={(p) => `${p.name} ${p.code ?? ''} ${p.brand ?? ''} ${p.barcode ?? ''}`}
      toForm={(r) => ({
        name: r?.name ?? '',
        code: r?.code ?? '',
        unit: r?.unit ?? (category === 'FUEL' ? 'Ltr' : 'Pcs'),
        brand: r?.brand ?? '',
        packSize: r?.packSize ?? '',
        barcode: r?.barcode ?? '',
        reorderLevel: r?.reorderLevel ?? '0',
        sellingRate: '',
        purchaseRate: '',
        active: r?.active ?? true,
      })}
      toBody={(v, r) => {
        const b: any = dropEmpty(blanksToNull({ ...v, category }), ['reorderLevel', 'sellingRate', 'purchaseRate']);
        if (category === 'FUEL') {
          delete b.brand;
          delete b.packSize;
          delete b.barcode;
          delete b.reorderLevel;
        }
        if (r) {
          delete b.sellingRate;
          delete b.purchaseRate;
        } else {
          if (!b.sellingRate) delete b.sellingRate;
          if (!b.purchaseRate) delete b.purchaseRate;
        }
        return b;
      }}
    />
  );
}

export default function ProductsPage() {
  return (
    <div>
      <PageHeader title="Products" description="Fuel products and lubricants / items. Creating a fuel product also creates its sales and inventory ledgers." />
      <Tabs defaultValue="FUEL">
        <TabsList>
          <TabsTrigger value="FUEL">Fuel</TabsTrigger>
          <TabsTrigger value="LUBRICANT">Lubricants / Items</TabsTrigger>
        </TabsList>
        <TabsContent value="FUEL">
          <ProductTab category="FUEL" />
        </TabsContent>
        <TabsContent value="LUBRICANT">
          <ProductTab category="LUBRICANT" />
        </TabsContent>
      </Tabs>
    </div>
  );
}
