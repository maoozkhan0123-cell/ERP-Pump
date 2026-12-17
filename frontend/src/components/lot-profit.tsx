'use client';
import { useQuery } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { fmtQty } from '@/lib/format';
import { Money, Stat } from './common';

export function LotProfit({ lotId }: { lotId: string }) {
  const q = useQuery({ queryKey: ['supply', 'profit', lotId], queryFn: () => api.get<any>(`/supply/lots/${lotId}/profit`), enabled: !!lotId });
  if (!q.data) return null;
  const p = q.data;
  return (
    <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
      {['purchaseCost', 'freight', 'otherExpense', 'saleValue', 'deliveredQty', 'remainingQty', 'profit']
        .filter((k) => p[k] !== undefined)
        .map((k) => (
          <Stat key={k} label={k.replace(/([A-Z])/g, ' $1').replace(/^./, (c) => c.toUpperCase())} value={k.endsWith('Qty') ? fmtQty(p[k]) : <Money v={p[k]} signed={k === 'profit'} />} />
        ))}
      {p.profit === undefined && <pre className="col-span-4 text-xs">{JSON.stringify(p, null, 2)}</pre>}
    </div>
  );
}
