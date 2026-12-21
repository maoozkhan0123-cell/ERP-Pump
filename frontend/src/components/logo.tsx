import { Compass } from 'lucide-react';
import { cn } from '@/lib/utils';

export function Logo({ className, compact }: { className?: string; compact?: boolean }) {
  return (
    <div className={cn('flex items-center gap-2 font-semibold', className)}>
      <span className="flex size-8 items-center justify-center rounded-md bg-primary text-primary-foreground">
        <Compass className="size-4.5" />
      </span>
      {!compact && <span className="text-lg tracking-tight">Northstar<span className="text-primary"> ERP</span></span>}
    </div>
  );
}
