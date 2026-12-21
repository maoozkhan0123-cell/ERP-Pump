import { BusinessType } from '@prisma/client';

export const MODULES = {
  contacts: { label: 'Accounts & Contacts', dependencies: [] },
  catalog: { label: 'Products & Materials', dependencies: [] },
  sales: { label: 'Sales & Billing', dependencies: ['contacts', 'catalog', 'accounting'] },
  purchases: { label: 'Purchases', dependencies: ['contacts', 'catalog', 'accounting'] },
  expenses: { label: 'Expenses', dependencies: ['accounting'] },
  inventory: { label: 'Inventory (Stock In/Out)', dependencies: ['catalog'] },
  pos: { label: 'Counter Sale / POS', dependencies: ['sales', 'inventory'] },
  accounting: { label: 'Accounts & Ledger', dependencies: [] },
  reports: { label: 'Reports', dependencies: ['accounting'] },
  projects: { label: 'Sites & Projects', dependencies: ['contacts'] },
  services: { label: 'Work Execution', dependencies: ['sales', 'projects'] },
  production: { label: 'Batch Mix & Dispatch', dependencies: ['inventory', 'accounting'] },
  fuel: { label: 'Fuel Operations', dependencies: ['inventory', 'accounting'] },
} as const;

export type ModuleKey = keyof typeof MODULES;
const keys = Object.keys(MODULES) as ModuleKey[];

export const DEFAULT_MODULES: Record<BusinessType, ModuleKey[]> = {
  PETROL_PUMP: ['contacts', 'catalog', 'sales', 'purchases', 'expenses', 'inventory', 'accounting', 'reports', 'fuel'],
  AUTO_PARTS: ['contacts', 'catalog', 'sales', 'purchases', 'expenses', 'inventory', 'pos', 'accounting', 'reports'],
  CONTRACTOR: ['contacts', 'catalog', 'sales', 'purchases', 'expenses', 'inventory', 'accounting', 'reports', 'projects', 'services'],
  ASPHALT_PLANT: ['contacts', 'catalog', 'sales', 'purchases', 'expenses', 'inventory', 'accounting', 'reports', 'production'],
  RETAIL: ['contacts', 'catalog', 'sales', 'purchases', 'expenses', 'inventory', 'pos', 'accounting', 'reports'],
  WHOLESALE: ['contacts', 'catalog', 'sales', 'purchases', 'expenses', 'inventory', 'accounting', 'reports'],
  SERVICES: ['contacts', 'catalog', 'sales', 'purchases', 'expenses', 'accounting', 'reports', 'projects', 'services'],
};

export const BUSINESS_PROFILES: Record<BusinessType, { label: string; shortLabel: string; description: string; color: string; primary?: boolean }> = {
  PETROL_PUMP: {
    label: 'Petrol Pump',
    shortLabel: 'Fuel Station',
    description: 'Shifts, meter readings, tank dips, fuel rates, cash sales & accounts',
    color: 'blue',
    primary: true,
  },
  AUTO_PARTS: {
    label: 'Auto Spare Parts Shop',
    shortLabel: 'Spare Parts',
    description: 'Part numbers, racks, stock in/out, counter sale calculator & party accounts',
    color: 'emerald',
    primary: true,
  },
  CONTRACTOR: {
    label: 'Contractor',
    shortLabel: 'Contracting',
    description: 'Sites & projects, bills, labour, materials, equipment rent & client accounts',
    color: 'amber',
    primary: true,
  },
  ASPHALT_PLANT: {
    label: 'Asphalt Plant',
    shortLabel: 'Asphalt Plant',
    description: 'Raw materials (bitumen, crush, diesel), batch mix production, dispatch & accounts',
    color: 'slate',
    primary: true,
  },
  RETAIL: {
    label: 'Retail Store',
    shortLabel: 'Retail',
    description: 'General stock, POS, customers & accounts',
    color: 'violet',
  },
  WHOLESALE: {
    label: 'Wholesale & Distribution',
    shortLabel: 'Wholesale',
    description: 'Bulk purchasing, distribution, inventory & accounts',
    color: 'cyan',
  },
  SERVICES: {
    label: 'Services',
    shortLabel: 'Services',
    description: 'Quotations, projects, invoices & accounts',
    color: 'rose',
  },
};

export function validatedModules(type: BusinessType, requested?: string[]): ModuleKey[] {
  const selected = new Set(requested ?? DEFAULT_MODULES[type]);
  const mandatory = new Set<ModuleKey>(['contacts', 'catalog', 'sales', 'purchases', 'expenses', 'accounting', 'reports']);
  if (type === 'PETROL_PUMP') mandatory.add('fuel');
  if (['RETAIL', 'WHOLESALE', 'PETROL_PUMP', 'AUTO_PARTS', 'ASPHALT_PLANT', 'CONTRACTOR'].includes(type)) mandatory.add('inventory');
  if (type === 'AUTO_PARTS') mandatory.add('pos');
  if (type === 'CONTRACTOR' || type === 'SERVICES') { mandatory.add('projects'); mandatory.add('services'); }
  if (type === 'ASPHALT_PLANT') mandatory.add('production');
  for (const item of selected) if (!keys.includes(item as ModuleKey)) throw new Error(`Unknown module: ${item}`);
  for (const item of mandatory) selected.add(item);
  if (type !== 'PETROL_PUMP' && selected.has('fuel')) throw new Error('Fuel operations require a petrol pump business');
  for (const item of selected) {
    for (const dep of MODULES[item as ModuleKey].dependencies) {
      if (!selected.has(dep)) throw new Error(`${item} requires ${dep}`);
    }
  }
  return keys.filter((key) => selected.has(key));
}
