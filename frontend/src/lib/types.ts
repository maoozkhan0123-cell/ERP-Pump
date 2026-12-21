export type Role = 'ADMIN' | 'MANAGER' | 'ACCOUNTANT' | 'OPERATOR';
export type Dec = string;

export interface Me {
  id: string;
  username: string;
  name: string;
  role: Role;
  stations: { role?: Role; permissions?: Record<string, string[]> | null; station: { id: string; code: string; name: string; address?: string | null; phone?: string | null } }[];
}

export interface Station {
  id: string;
  code: string;
  name: string;
  address?: string | null;
  phone?: string | null;
  ntn?: string | null;
  shortExcessMode: 'SHORT_EXCESS_ACCOUNT' | 'NOZZLE_MAN_ACCOUNT';
  creditLimitMode: 'WARN' | 'BLOCK';
  dipFrequency: 'PER_SHIFT' | 'PER_DAY';
  dipTolerancePct: Dec;
  postDipVariance: boolean;
}

export type AccountType = 'GROUP' | 'GENERAL' | 'CUSTOMER' | 'SUPPLIER' | 'BANK' | 'CASH' | 'EMPLOYEE' | 'EXPENSE' | 'PARTNER' | 'INCOME' | 'INVENTORY';
export type AccountNature = 'ASSET' | 'LIABILITY' | 'EQUITY' | 'INCOME' | 'EXPENSE';

export interface Account {
  id: string;
  code: string;
  name: string;
  type: AccountType;
  nature: AccountNature;
  isGroup: boolean;
  isSystem: boolean;
  parentId: string | null;
  phone?: string | null;
  cnic?: string | null;
  address?: string | null;
  vehicleNumbers?: string[];
  creditLimit?: Dec | null;
  openingBalance?: Dec;
  openingType?: 'DR' | 'CR';
  bankAccountNo?: string | null;
  active?: boolean;
  balance?: Dec;
  children?: Account[];
}

export interface Product {
  id: string;
  name: string;
  code?: string | null;
  category: 'FUEL' | 'LUBRICANT';
  unit: string;
  brand?: string | null;
  packSize?: string | null;
  barcode?: string | null;
  reorderLevel: Dec;
  avgCost: Dec;
  stockQty: Dec;
  sellingRate: Dec;
  purchaseRate: Dec;
  active: boolean;
}

export interface Tank {
  id: string;
  name: string;
  productId: string;
  product?: { id: string; name: string };
  capacity: Dec;
  deadStock: Dec;
  stockQty: Dec;
  active: boolean;
  pct?: Dec | number;
  fillPct?: Dec | number;
}

export interface Nozzle {
  id: string;
  unitNo: number;
  name?: string | null;
  productId: string;
  tankId: string;
  product?: { id: string; name: string };
  tank?: { id: string; name: string };
  currentMeter: Dec;
  active: boolean;
}

export interface Employee {
  id: string;
  name: string;
  phone?: string | null;
  cnic?: string | null;
  designation: string;
  accountId: string;
  active: boolean;
}

export interface ShiftTemplate {
  id: string;
  name: string;
  startTime: string;
  endTime: string;
  sequence: number;
  active: boolean;
}

export interface Shift {
  id: string;
  docNo: string;
  templateId: string;
  template?: { id: string; name: string };
  templateName?: string;
  businessDate: string;
  openedAt: string;
  closedAt?: string | null;
  status: 'OPEN' | 'CLOSED';
  meterValue?: Dec | null;
  creditValue?: Dec | null;
  cardBankValue?: Dec | null;
  cashExpected?: Dec | null;
  cashCounted?: Dec | null;
  shortExcess?: Dec | null;
  remarks?: string | null;
  [k: string]: any;
}

export interface JournalLineView {
  id?: string;
  accountId: string;
  account?: { id: string; code?: string; name: string };
  accountName?: string;
  debit: Dec;
  credit: Dec;
  narration?: string | null;
}

export interface JournalView {
  id: string;
  voucherRef: string;
  businessDate: string;
  narration?: string | null;
  lines: JournalLineView[];
}
