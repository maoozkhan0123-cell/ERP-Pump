'use client';
import { useQuery } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { useDebounced } from '@/lib/hooks';
import { fmtQty } from '@/lib/format';

/** Live mm → liters lookup via GET /tanks/:id/convert?mm= */
export function useMmToLiters(tankId: string | undefined, mm: string | undefined) {
  const dmm = useDebounced(mm ?? '', 300);
  return useQuery({
    queryKey: ['tank-convert', tankId, dmm],
    queryFn: () => api.get<{ mm: string; liters: string }>(`/tanks/${tankId}/convert`, { mm: dmm }, { silent: true }),
    enabled: !!tankId && /^\d+(\.\d+)?$/.test(dmm),
    staleTime: 5 * 60_000,
    retry: false,
  });
}

export function MmLiters({ tankId, mm }: { tankId?: string; mm?: string }) {
  const q = useMmToLiters(tankId, mm);
  if (!tankId || !mm) return null;
  if (q.isFetching) return <span className="text-xs text-muted-foreground">converting…</span>;
  if (q.isError) return <span className="text-xs text-destructive">{(q.error as any)?.message ?? 'No calibration'}</span>;
  if (q.data) return <span className="text-xs text-muted-foreground">≈ {fmtQty(q.data.liters)} L</span>;
  return null;
}
