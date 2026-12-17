import { BadRequestException, Injectable } from '@nestjs/common';
import { AccountNature, AccountType, Product } from '@prisma/client';
import { Tx } from '../prisma/prisma.service';

/** System account keys (seeded per station, non-deletable). */
export const SYS = {
  // groups
  GRP_ASSETS: 'GRP_ASSETS',
  GRP_CURRENT_ASSETS: 'GRP_CURRENT_ASSETS',
  GRP_BANKS: 'GRP_BANKS',
  GRP_CUSTOMERS: 'GRP_CUSTOMERS',
  GRP_INVENTORY: 'GRP_INVENTORY',
  GRP_EMPLOYEES: 'GRP_EMPLOYEES',
  GRP_LIABILITIES: 'GRP_LIABILITIES',
  GRP_SUPPLIERS: 'GRP_SUPPLIERS',
  GRP_OTHER_LIAB: 'GRP_OTHER_LIAB',
  GRP_EQUITY: 'GRP_EQUITY',
  GRP_PARTNERS: 'GRP_PARTNERS',
  GRP_INCOME: 'GRP_INCOME',
  GRP_FUEL_SALES: 'GRP_FUEL_SALES',
  GRP_OTHER_INCOME: 'GRP_OTHER_INCOME',
  GRP_EXPENSES: 'GRP_EXPENSES',
  GRP_DIRECT_COSTS: 'GRP_DIRECT_COSTS',
  GRP_OPEX: 'GRP_OPEX',
  // ledgers
  CASH_IN_HAND: 'CASH_IN_HAND',
  PUMP_SALES_CONTROL: 'PUMP_SALES_CONTROL',
  LUBE_INVENTORY: 'LUBE_INVENTORY',
  SUPPLY_STOCK: 'SUPPLY_STOCK',
  LUBE_SALES: 'LUBE_SALES',
  SUPPLY_SALES: 'SUPPLY_SALES',
  COGS: 'COGS',
  SUPPLY_COST: 'SUPPLY_COST',
  STOCK_GAIN_LOSS: 'STOCK_GAIN_LOSS',
  CASH_SHORT_EXCESS: 'CASH_SHORT_EXCESS',
  FREIGHT_EXPENSE: 'FREIGHT_EXPENSE',
  DISCOUNT_ALLOWED: 'DISCOUNT_ALLOWED',
  RETAINED_EARNINGS: 'RETAINED_EARNINGS',
  OPENING_EQUITY: 'OPENING_EQUITY',
  // per product (suffix :<productId>)
  FUEL_SALES: 'FUEL_SALES',
  FUEL_INVENTORY: 'FUEL_INVENTORY',
} as const;

interface Def {
  key: string;
  code: string;
  name: string;
  nature: AccountNature;
  type: AccountType;
  isGroup?: boolean;
  parent?: string;
}

const TREE: Def[] = [
  { key: SYS.GRP_ASSETS, code: '1', name: 'Assets', nature: 'ASSET', type: 'GROUP', isGroup: true },
  { key: SYS.GRP_CURRENT_ASSETS, code: '11', name: 'Current Assets', nature: 'ASSET', type: 'GROUP', isGroup: true, parent: SYS.GRP_ASSETS },
  { key: SYS.CASH_IN_HAND, code: '1101', name: 'Cash in Hand', nature: 'ASSET', type: 'CASH', parent: SYS.GRP_CURRENT_ASSETS },
  { key: SYS.PUMP_SALES_CONTROL, code: '1102', name: 'Pump Sales Control', nature: 'ASSET', type: 'GENERAL', parent: SYS.GRP_CURRENT_ASSETS },
  { key: SYS.GRP_BANKS, code: '12', name: 'Banks', nature: 'ASSET', type: 'GROUP', isGroup: true, parent: SYS.GRP_ASSETS },
  { key: SYS.GRP_CUSTOMERS, code: '13', name: 'Customers (Receivables)', nature: 'ASSET', type: 'GROUP', isGroup: true, parent: SYS.GRP_ASSETS },
  { key: SYS.GRP_INVENTORY, code: '14', name: 'Inventory', nature: 'ASSET', type: 'GROUP', isGroup: true, parent: SYS.GRP_ASSETS },
  { key: SYS.LUBE_INVENTORY, code: '1401', name: 'Lubricant Inventory', nature: 'ASSET', type: 'INVENTORY', parent: SYS.GRP_INVENTORY },
  { key: SYS.SUPPLY_STOCK, code: '1402', name: 'Supply Stock (In Transit)', nature: 'ASSET', type: 'INVENTORY', parent: SYS.GRP_INVENTORY },
  { key: SYS.GRP_EMPLOYEES, code: '15', name: 'Employees (Advances / Shortages)', nature: 'ASSET', type: 'GROUP', isGroup: true, parent: SYS.GRP_ASSETS },

  { key: SYS.GRP_LIABILITIES, code: '2', name: 'Liabilities', nature: 'LIABILITY', type: 'GROUP', isGroup: true },
  { key: SYS.GRP_SUPPLIERS, code: '21', name: 'Suppliers / OMC', nature: 'LIABILITY', type: 'GROUP', isGroup: true, parent: SYS.GRP_LIABILITIES },
  { key: SYS.GRP_OTHER_LIAB, code: '22', name: 'Other Payables', nature: 'LIABILITY', type: 'GROUP', isGroup: true, parent: SYS.GRP_LIABILITIES },

  { key: SYS.GRP_EQUITY, code: '3', name: 'Equity', nature: 'EQUITY', type: 'GROUP', isGroup: true },
  { key: SYS.GRP_PARTNERS, code: '31', name: 'Partners / Capital', nature: 'EQUITY', type: 'GROUP', isGroup: true, parent: SYS.GRP_EQUITY },
  { key: SYS.RETAINED_EARNINGS, code: '3201', name: 'Retained Earnings', nature: 'EQUITY', type: 'GENERAL', parent: SYS.GRP_EQUITY },
  { key: SYS.OPENING_EQUITY, code: '3202', name: 'Opening Balance Equity', nature: 'EQUITY', type: 'GENERAL', parent: SYS.GRP_EQUITY },

  { key: SYS.GRP_INCOME, code: '4', name: 'Income', nature: 'INCOME', type: 'GROUP', isGroup: true },
  { key: SYS.GRP_FUEL_SALES, code: '41', name: 'Fuel Sales', nature: 'INCOME', type: 'GROUP', isGroup: true, parent: SYS.GRP_INCOME },
  { key: SYS.GRP_OTHER_INCOME, code: '42', name: 'Other Sales & Income', nature: 'INCOME', type: 'GROUP', isGroup: true, parent: SYS.GRP_INCOME },
  { key: SYS.LUBE_SALES, code: '4201', name: 'Lubricant Sales', nature: 'INCOME', type: 'INCOME', parent: SYS.GRP_OTHER_INCOME },
  { key: SYS.SUPPLY_SALES, code: '4202', name: 'Supply Sales', nature: 'INCOME', type: 'INCOME', parent: SYS.GRP_OTHER_INCOME },

  { key: SYS.GRP_EXPENSES, code: '5', name: 'Expenses', nature: 'EXPENSE', type: 'GROUP', isGroup: true },
  { key: SYS.GRP_DIRECT_COSTS, code: '51', name: 'Direct Costs', nature: 'EXPENSE', type: 'GROUP', isGroup: true, parent: SYS.GRP_EXPENSES },
  { key: SYS.COGS, code: '5101', name: 'Cost of Goods Sold', nature: 'EXPENSE', type: 'EXPENSE', parent: SYS.GRP_DIRECT_COSTS },
  { key: SYS.SUPPLY_COST, code: '5102', name: 'Supply Cost', nature: 'EXPENSE', type: 'EXPENSE', parent: SYS.GRP_DIRECT_COSTS },
  { key: SYS.STOCK_GAIN_LOSS, code: '5103', name: 'Stock Gain / Loss', nature: 'EXPENSE', type: 'EXPENSE', parent: SYS.GRP_DIRECT_COSTS },
  { key: SYS.CASH_SHORT_EXCESS, code: '5104', name: 'Cash Short / Excess', nature: 'EXPENSE', type: 'EXPENSE', parent: SYS.GRP_DIRECT_COSTS },
  { key: SYS.FREIGHT_EXPENSE, code: '5105', name: 'Freight Expense', nature: 'EXPENSE', type: 'EXPENSE', parent: SYS.GRP_DIRECT_COSTS },
  { key: SYS.DISCOUNT_ALLOWED, code: '5106', name: 'Discount Allowed', nature: 'EXPENSE', type: 'EXPENSE', parent: SYS.GRP_DIRECT_COSTS },
  { key: SYS.GRP_OPEX, code: '52', name: 'Operating Expenses', nature: 'EXPENSE', type: 'GROUP', isGroup: true, parent: SYS.GRP_EXPENSES },
];

/** Standard operating expense heads created for a new station (editable/deletable by the user). */
const DEFAULT_EXPENSE_HEADS = ['Salaries & Wages', 'Electricity', 'Generator Fuel', 'Repair & Maintenance', 'Rent', 'Telephone & Internet', 'Entertainment', 'Miscellaneous'];

/** Which group a new account of a given type goes under by default. */
export const DEFAULT_PARENT: Partial<Record<AccountType, string>> = {
  CUSTOMER: SYS.GRP_CUSTOMERS,
  SUPPLIER: SYS.GRP_SUPPLIERS,
  BANK: SYS.GRP_BANKS,
  CASH: SYS.GRP_CURRENT_ASSETS,
  EMPLOYEE: SYS.GRP_EMPLOYEES,
  EXPENSE: SYS.GRP_OPEX,
  PARTNER: SYS.GRP_PARTNERS,
  INCOME: SYS.GRP_OTHER_INCOME,
  GENERAL: SYS.GRP_OTHER_LIAB,
};

@Injectable()
export class AccountsSetupService {
  /** Find a system account by key; throws if missing. */
  async sys(tx: Tx, stationId: string, key: string) {
    const a = await tx.account.findUnique({ where: { stationId_systemKey: { stationId, systemKey: key } } });
    if (!a) throw new BadRequestException(`System account ${key} missing for station`);
    return a;
  }
  async sysId(tx: Tx, stationId: string, key: string) {
    return (await this.sys(tx, stationId, key)).id;
  }
  fuelSalesId(tx: Tx, stationId: string, productId: string) {
    return this.sysId(tx, stationId, `${SYS.FUEL_SALES}:${productId}`);
  }
  fuelInventoryId(tx: Tx, stationId: string, productId: string) {
    return this.sysId(tx, stationId, `${SYS.FUEL_INVENTORY}:${productId}`);
  }
  /** Sales account for any product (fuel → per-product, lubricant → Lubricant Sales). */
  async salesAccountId(tx: Tx, p: Pick<Product, 'id' | 'stationId' | 'category'>) {
    return p.category === 'FUEL' ? this.fuelSalesId(tx, p.stationId, p.id) : this.sysId(tx, p.stationId, SYS.LUBE_SALES);
  }
  async inventoryAccountId(tx: Tx, p: Pick<Product, 'id' | 'stationId' | 'category'>) {
    return p.category === 'FUEL' ? this.fuelInventoryId(tx, p.stationId, p.id) : this.sysId(tx, p.stationId, SYS.LUBE_INVENTORY);
  }

  /** Next child code under a parent: parent.code + 2/3-digit running number. */
  async nextCode(tx: Tx, stationId: string, parentId: string) {
    const parent = await tx.account.findUniqueOrThrow({ where: { id: parentId } });
    const siblings = await tx.account.findMany({ where: { stationId, parentId }, select: { code: true } });
    const width = parent.code.length <= 1 ? 2 : 3;
    let max = 0;
    for (const s of siblings) {
      if (s.code.startsWith(parent.code)) {
        const n = parseInt(s.code.slice(parent.code.length), 10);
        if (!Number.isNaN(n) && n > max) max = n;
      }
    }
    return parent.code + String(max + 1).padStart(width, '0');
  }

  /** Seed the full chart of accounts + default expense heads for a new station. Idempotent. */
  async seedStation(tx: Tx, stationId: string) {
    const idByKey: Record<string, string> = {};
    for (const d of TREE) {
      const existing = await tx.account.findUnique({ where: { stationId_systemKey: { stationId, systemKey: d.key } } });
      if (existing) {
        idByKey[d.key] = existing.id;
        continue;
      }
      const a = await tx.account.create({
        data: {
          stationId, code: d.code, name: d.name, nature: d.nature, type: d.type, isGroup: !!d.isGroup,
          systemKey: d.key, isSystem: true, parentId: d.parent ? idByKey[d.parent] : null,
        },
      });
      idByKey[d.key] = a.id;
    }
    const opexCount = await tx.account.count({ where: { stationId, parentId: idByKey[SYS.GRP_OPEX] } });
    if (opexCount === 0) {
      for (const name of DEFAULT_EXPENSE_HEADS) {
        const code = await this.nextCode(tx, stationId, idByKey[SYS.GRP_OPEX]);
        await tx.account.create({ data: { stationId, code, name, nature: 'EXPENSE', type: 'EXPENSE', parentId: idByKey[SYS.GRP_OPEX] } });
      }
    }
  }

  /** Create the per-product sales + inventory ledgers for a fuel product. Idempotent. */
  async ensureFuelAccounts(tx: Tx, stationId: string, product: { id: string; name: string }) {
    const salesKey = `${SYS.FUEL_SALES}:${product.id}`;
    const invKey = `${SYS.FUEL_INVENTORY}:${product.id}`;
    if (!(await tx.account.findUnique({ where: { stationId_systemKey: { stationId, systemKey: salesKey } } }))) {
      const parent = await this.sys(tx, stationId, SYS.GRP_FUEL_SALES);
      await tx.account.create({
        data: { stationId, code: await this.nextCode(tx, stationId, parent.id), name: `${product.name} Sales`, nature: 'INCOME', type: 'INCOME', parentId: parent.id, systemKey: salesKey, isSystem: true },
      });
    }
    if (!(await tx.account.findUnique({ where: { stationId_systemKey: { stationId, systemKey: invKey } } }))) {
      const parent = await this.sys(tx, stationId, SYS.GRP_INVENTORY);
      await tx.account.create({
        data: { stationId, code: await this.nextCode(tx, stationId, parent.id), name: `${product.name} Inventory`, nature: 'ASSET', type: 'INVENTORY', parentId: parent.id, systemKey: invKey, isSystem: true },
      });
    }
  }

  /** Default shift templates: Morning 06:00–18:00, Night 18:00–06:00. */
  async seedShiftTemplates(tx: Tx, stationId: string) {
    if (await tx.shiftTemplate.count({ where: { stationId } })) return;
    await tx.shiftTemplate.createMany({
      data: [
        { stationId, name: 'Morning', startTime: '06:00', endTime: '18:00', sequence: 1 },
        { stationId, name: 'Night', startTime: '18:00', endTime: '06:00', sequence: 2 },
      ],
    });
  }
}
