import {
  ArrowDownToLine,
  ArrowLeftRight,
  ArrowUpFromLine,
  Banknote,
  BookOpen,
  BookText,
  Boxes,
  Building2,
  Calculator,
  CalendarCheck,
  Clock,
  Coins,
  Container,
  CreditCard,
  Cylinder,
  Database,
  Droplets,
  FileChartColumn,
  Fuel,
  Gauge,
  HandCoins,
  Landmark,
  LayoutDashboard,
  ListTree,
  NotebookPen,
  PackageMinus,
  PackagePlus,
  Receipt,
  Scale,
  Search,
  ListChecks,
  Settings,
  ShoppingCart,
  Tag,
  Truck,
  UserCog,
  Users,
  Wallet,
  type LucideIcon,
} from 'lucide-react';
import type { Me, Role } from './types';

/**
 * Permission module keys used by the backend @Perm('<module>', action) guards.
 * The OPERATOR set mirrors OPERATOR_MODULES in backend/src/common/guards.ts.
 */
export const PERMISSION_MODULES: { key: string; label: string }[] = [
  { key: 'masters', label: 'Masters (products, tanks, nozzles, employees)' },
  { key: 'shifts', label: 'Shift Open/Close' },
  { key: 'meterReading', label: 'Meter Reading' },
  { key: 'tankDip', label: 'Tank Dip' },
  { key: 'accounts', label: 'Accounts' },
  { key: 'purchases', label: 'Purchase Invoice' },
  { key: 'creditSales', label: 'Credit Sales' },
  { key: 'collections', label: 'Cash Sale / Card / Bank' },
  { key: 'lubeSales', label: 'Lubricant Sale' },
  { key: 'directSales', label: 'D Sales' },
  { key: 'supply', label: 'Supply In / Out' },
  { key: 'cashVouchers', label: 'Cash IN / Out / Expense / Bank vouchers' },
  { key: 'bank', label: 'Bank reconciliation' },
  { key: 'journalVouchers', label: 'Journal Voucher' },
  { key: 'denomination', label: 'Denomination' },
  { key: 'dayClose', label: 'Day Close' },
  { key: 'openingBalances', label: 'Opening Balances' },
  { key: 'financialYear', label: 'Financial years' },
  { key: 'reports', label: 'Reports' },
  { key: 'dashboard', label: 'Dashboard' },
];
export const PERMISSION_ACTIONS = ['view', 'add', 'edit', 'delete', 'print'] as const;

const ROLE_DEFAULTS: Record<Role, string[]> = {
  ADMIN: ['view', 'add', 'edit', 'delete', 'print'],
  MANAGER: ['view', 'add', 'edit', 'delete', 'print'],
  ACCOUNTANT: ['view', 'add', 'edit', 'print'],
  OPERATOR: ['view', 'add'],
};
export const OPERATOR_MODULES = new Set(['shifts', 'meterReading', 'tankDip', 'creditSales', 'collections', 'lubeSales', 'denomination', 'masters']);

export interface NavItem {
  href: string;
  label: string;
  icon: LucideIcon;
  module?: string;
  /** visible to OPERATOR */
  operator?: boolean;
  roles?: Role[];
}

export interface NavGroup {
  label: string;
  items: NavItem[];
}

export const NAV: NavGroup[] = [
  { label: 'Home', items: [{ href: '/', label: 'Dashboard', icon: LayoutDashboard, operator: true }] },
  {
    label: 'Shift Operations',
    items: [
      { href: '/shifts', label: 'Shift Open/Close', icon: Clock, module: 'shifts', operator: true },
      { href: '/meter-reading', label: 'Meter Reading', icon: Gauge, module: 'meterReading', operator: true },
      { href: '/tank-dips', label: 'Tank Dip', icon: Droplets, module: 'tankDip', operator: true },
      { href: '/denomination', label: 'Denomination', icon: Coins, module: 'denomination', operator: true },
      { href: '/rates', label: 'Rate Update', icon: Tag, module: 'masters' },
      { href: '/day-close', label: 'Day Close', icon: CalendarCheck, module: 'dayClose' },
    ],
  },
  {
    label: 'Sales',
    items: [
      { href: '/khata', label: 'Khata', icon: BookOpen, module: 'creditSales', operator: true },
      { href: '/credit-sales', label: 'Credit Sales', icon: CreditCard, module: 'creditSales', operator: true },
      { href: '/collections', label: 'Cash Sale / Collections', icon: HandCoins, module: 'collections', operator: true },
      { href: '/lube-sales', label: 'Lubricant Sale', icon: ShoppingCart, module: 'lubeSales', operator: true },
      { href: '/direct-sales', label: 'D Sales', icon: Fuel, module: 'directSales' },
      { href: '/supply-in', label: 'Supply In', icon: PackagePlus, module: 'supply' },
      { href: '/supply-out', label: 'Supply Out', icon: PackageMinus, module: 'supply' },
    ],
  },
  {
    label: 'Purchases',
    items: [{ href: '/purchases', label: 'Purchase Invoice', icon: Truck, module: 'purchases' }],
  },
  {
    label: 'Cash & Bank',
    items: [
      { href: '/cash-in', label: 'Cash IN', icon: ArrowDownToLine, module: 'cashVouchers' },
      { href: '/cash-out', label: 'Cash Out', icon: ArrowUpFromLine, module: 'cashVouchers' },
      { href: '/expenses', label: 'Expense', icon: Receipt, module: 'cashVouchers' },
      { href: '/bank', label: 'Bank', icon: Landmark, module: 'cashVouchers' },
      { href: '/bank/reconciliation', label: 'Bank Reconciliation', icon: ArrowLeftRight, module: 'bank' },
      { href: '/journal-vouchers', label: 'Journal Voucher', icon: NotebookPen, module: 'journalVouchers' },
      { href: '/cash-book', label: 'Cash Book', icon: BookOpen, module: 'accounts' },
    ],
  },
  {
    label: 'Accounts',
    items: [
      { href: '/accounts', label: 'Accounts Reg', icon: ListTree, module: 'accounts' },
      { href: '/account-finder', label: 'Account Finder', icon: Search, module: 'accounts' },
      { href: '/opening-balances', label: 'Opening Balances', icon: Scale, module: 'openingBalances', roles: ['ADMIN', 'MANAGER', 'ACCOUNTANT'] },
    ],
  },
  {
    label: 'Masters',
    items: [
      { href: '/masters/products', label: 'Products', icon: Boxes, module: 'masters' },
      { href: '/masters/tanks', label: 'Tanks', icon: Cylinder, module: 'masters' },
      { href: '/masters/nozzles', label: 'Nozzles / Units', icon: Container, module: 'masters' },
      { href: '/masters/employees', label: 'Employees', icon: Users, module: 'masters' },
      { href: '/masters/shift-templates', label: 'Shift Templates', icon: Clock, module: 'masters' },
    ],
  },
  { label: 'Reports', items: [{ href: '/reports', label: 'Reports', icon: FileChartColumn, module: 'reports' }] },
  {
    label: 'Administration',
    items: [
      { href: '/setup', label: 'New Pump Setup', icon: ListChecks, roles: ['ADMIN', 'MANAGER'] },
      { href: '/admin/users', label: 'Users & Permissions', icon: UserCog, roles: ['ADMIN'] },
      { href: '/settings', label: 'Station Settings', icon: Settings, roles: ['ADMIN', 'MANAGER'] },
    ],
  },
];

/** Home tiles, in the order of SPEC §9. */
export const HOME_TILES: NavItem[] = [
  { href: '/setup', label: 'New Pump Setup', icon: ListChecks, roles: ['ADMIN', 'MANAGER'] },
  { href: '/accounts', label: 'Accounts Reg', icon: ListTree, module: 'accounts' },
  { href: '/meter-reading', label: 'Meter Reading', icon: Gauge, module: 'meterReading', operator: true },
  { href: '/tank-dips', label: 'Tank Dip', icon: Droplets, module: 'tankDip', operator: true },
  { href: '/shifts', label: 'Shift Open/Close', icon: Clock, module: 'shifts', operator: true },
  { href: '/cash-in', label: 'Cash IN', icon: ArrowDownToLine, module: 'cashVouchers' },
  { href: '/expenses', label: 'Expense', icon: Receipt, module: 'cashVouchers' },
  { href: '/bank', label: 'Bank', icon: Landmark, module: 'cashVouchers' },
  { href: '/cash-out', label: 'Cash Out', icon: ArrowUpFromLine, module: 'cashVouchers' },
  { href: '/lube-sales', label: 'Lubricant Sale', icon: ShoppingCart, module: 'lubeSales', operator: true },
  { href: '/credit-sales', label: 'Credit Sales', icon: CreditCard, module: 'creditSales', operator: true },
  { href: '/khata', label: 'Khata', icon: BookOpen, module: 'creditSales', operator: true },
  { href: '/journal-vouchers', label: 'Journal Voucher', icon: NotebookPen, module: 'journalVouchers' },
  { href: '/direct-sales', label: 'D Sales', icon: Fuel, module: 'directSales' },
  { href: '/supply-in', label: 'Supply In', icon: PackagePlus, module: 'supply' },
  { href: '/supply-out', label: 'Supply Out', icon: PackageMinus, module: 'supply' },
  { href: '/denomination', label: 'Denomination', icon: Coins, module: 'denomination', operator: true },
  { href: '/cash-book', label: 'Cash Book', icon: BookText, module: 'accounts' },
  { href: '/collections', label: 'Cash Sale', icon: Banknote, module: 'collections', operator: true },
  { href: '/account-finder', label: 'Account Finder', icon: Search, module: 'accounts' },
  { href: '/rates', label: 'Rate Update', icon: Tag, module: 'masters' },
  { href: '/day-close', label: 'Day Close', icon: CalendarCheck, module: 'dayClose' },
  { href: '/reports', label: 'Reports', icon: FileChartColumn, module: 'reports' },
  { href: '/purchases', label: 'Purchase Invoice', icon: Truck, module: 'purchases' },
];

export const EXTRA_ICONS = { Building2, Database, Wallet, Calculator };

/** Allowed actions for a module at a station, mirroring the backend guard. */
export function allowedActions(me: Me | undefined, stationId: string | undefined, module?: string): string[] {
  if (!me || !stationId) return [];
  const st = me.stations.find((s) => s.station.id === stationId);
  if (!st) return [];
  if (me.role === 'ADMIN') return [...PERMISSION_ACTIONS];
  if (!module) return ['view'];
  if (me.role === 'OPERATOR' && !OPERATOR_MODULES.has(module)) return [];
  const custom = st?.permissions?.[module];
  return custom ?? ROLE_DEFAULTS[me.role];
}

export function canSee(me: Me | undefined, stationId: string | undefined, item: NavItem) {
  if (!me || !me.stations.some((s) => s.station.id === stationId)) return false;
  if (item.roles && !item.roles.includes(me.role)) return false;
  if (me.role === 'OPERATOR' && !item.operator) return false;
  if (!item.module) return true;
  return allowedActions(me, stationId, item.module).includes('view');
}
