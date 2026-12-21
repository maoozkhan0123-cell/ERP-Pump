'use client';

import * as React from 'react';
import { useRouter } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import { Building2, ChevronDown, Check } from 'lucide-react';
import { api } from '@/lib/api';
import { Button } from '@/components/ui/button';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown';

type HubCompany = { id: string; name: string; businessType: string; active: boolean };
export function BusinessSwitcher({ currentBusinessId, currentName, compact = false }: { currentBusinessId?: string; currentName?: string; compact?: boolean }) {
  const router = useRouter();
  const [search, setSearch] = React.useState('');
  const companies = useQuery({ queryKey: ['organizations-hub'], queryFn: () => api.get<HubCompany[]>('/organizations/hub', undefined, { noStation: true }), staleTime: 60_000 });
  const visible = (companies.data ?? []).filter((company) => company.active && `${company.name} ${company.businessType}`.toLowerCase().includes(search.toLowerCase()));
  return <DropdownMenu><DropdownMenuTrigger asChild><Button variant="ghost" size="sm" aria-label="Switch business" title="Switch business" className={compact ? 'size-9 px-0' : 'max-w-56 gap-2'}><Building2 className="size-4 text-primary" />{!compact && <><span className="truncate">{currentName || 'Businesses'}</span><ChevronDown className="size-3 opacity-60" /></>}</Button></DropdownMenuTrigger><DropdownMenuContent align="start" className="w-72"><DropdownMenuLabel>Switch business</DropdownMenuLabel><input value={search} onChange={(event) => setSearch(event.target.value)} onKeyDown={(event) => event.stopPropagation()} placeholder="Find a business" aria-label="Find a business" className="mx-1 mb-1 h-9 w-[calc(100%-0.5rem)] rounded-md border bg-card px-2 text-sm outline-none focus:border-primary" />{visible.map((company) => <DropdownMenuItem key={company.id} onSelect={() => router.push(`/businesses/${company.id}`)}><Check className={`size-4 ${company.id === currentBusinessId ? 'opacity-100' : 'opacity-0'}`} /><span className="min-w-0 truncate">{company.name}</span><span className="ml-auto text-[10px] text-muted-foreground">{company.businessType.replaceAll('_', ' ')}</span></DropdownMenuItem>)}{!visible.length && <p className="p-3 text-xs text-muted-foreground">No matching business</p>}<DropdownMenuSeparator /><DropdownMenuItem onSelect={() => router.push('/businesses')}>All businesses</DropdownMenuItem></DropdownMenuContent></DropdownMenu>;
}
