'use client';

import { useQuery } from '@tanstack/react-query';
import { api } from '@/lib/api';

export type Section = 'dashboard' | 'pos' | 'jobs' | 'inventory' | 'accounts' | 'access';
export type BusinessDashboardData = {
  kpis: { cashAndBank: string; receivables: string; payables: string; stockValue: string; itemCount: number; lowStockCount: number; incomeTotal: string; expenseTotal: string; netProfit: string; todaySales: string };
  jobsSummary: { activeCount: number; totalContractValue: string; totalBilled: string; totalReceived: string; totalCost: string; profit: string; todayProductionTons: string; todayDispatchedTons: string; totalProductionTons: string; totalDispatchedTons: string };
  lowStockItems: { id: string; name: string; stockQty: string; reorderLevel: string; unit: string }[];
  trend: { date: string; sales: string; expense: string }[];
};
export type DashboardProps = { companyId: string; companyName: string; currency: string; branchId?: string; data: BusinessDashboardData; onSection: (section: Section) => void };
export type Item = { id: string; sku: string; name: string; category: string; unit: string; stockQty: string; reorderLevel: string; purchaseRate: string; sellingRate: string; stockValue: string; lowStock: boolean };
export type Account = { id: string; name: string; type: string; balance: string; absBalance: string; side: string };
export type Order = { id: string; code: string; kind: 'SALE' | 'PURCHASE'; businessDate: string; expectedDate: string | null; status: string; total: string; account: { name: string }; lines: { item: { name: string }; quantity: string }[] };
export type Job = { id: string; code: string; name: string; kind: 'PROJECT' | 'BATCH_MIX'; status: string; progressPct: string | null; budgetCost: string; contractValue: string; targetQty: string; mixGrade?: string | null; clientAccount?: { name: string } | null; totals: { billed: string; received: string; due: string; cost: string; profit: string; produced: string; dispatched: string }; entries: { id: string; entryType: string; itemId?: string | null; quantity: string; amount: string; businessDate: string }[] };
export type StockMove = { id: string; kind: string; status: string; businessDate: string; amount: string; quantity: string; paymentMode?: string | null; item: { id: string; name: string; unit: string } };

const endpoint = (id: string, resource: string) => `/organizations/companies/${id}/${resource}`;
export function useBusinessItems(id: string) { return useQuery({ queryKey: ['biz-items', id], queryFn: () => api.get<Item[]>(endpoint(id, 'items'), undefined, { noStation: true }) }); }
export function useBusinessAccounts(id: string) { return useQuery({ queryKey: ['biz-accounts', id], queryFn: () => api.get<Account[]>(endpoint(id, 'accounts'), undefined, { noStation: true }) }); }
export function useBusinessJobs(id: string) { return useQuery({ queryKey: ['biz-jobs', id], queryFn: () => api.get<Job[]>(endpoint(id, 'jobs'), undefined, { noStation: true }) }); }
export function useBusinessOrders(id: string, branchId?: string) { return useQuery({ queryKey: ['biz-orders', id, branchId], queryFn: () => api.get<Order[]>(endpoint(id, 'orders'), branchId ? { branchId } : undefined, { noStation: true }) }); }
export function useBusinessStockMoves(id: string) { return useQuery({ queryKey: ['biz-stock-moves', id], queryFn: () => api.get<StockMove[]>(endpoint(id, 'stock-moves'), undefined, { noStation: true }) }); }
