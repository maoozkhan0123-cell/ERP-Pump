import { DatabaseSync } from 'node:sqlite';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

if (!process.env.ERP_DATABASE_URL) throw new Error('ERP_DATABASE_URL is required');
process.env.ERP_SKIP_BOOTSTRAP = '1';

const root = fileURLToPath(new URL('../', import.meta.url));
const source = new DatabaseSync(join(root, 'apps/local-erp/data/local-erp.sqlite'), { readOnly: true });
const { db, transaction } = await import('../apps/local-erp/db.mjs');
await import('../apps/local-erp/station.mjs');
await import('../apps/local-erp/inventory.mjs');

const tables = [
  'branches', 'users', 'tanks', 'nozzles', 'user_branches',
  'shifts', 'meter_readings', 'tank_readings', 'receipts', 'cash_counts', 'reconciliations',
  'treasury_accounts', 'treasury_events', 'commercial_settlements', 'shift_denominations',
  'customer_accounts', 'customer_entries', 'supplier_accounts', 'supplier_entries',
  'inventory_items', 'inventory_movements', 'station_rates', 'station_staff',
  'station_attendance', 'station_tasks', 'bill_attachments', 'audit_events'
];

const counts = tables.map((table) => ({
  table,
  source: source.prepare(`SELECT COUNT(*) AS count FROM "${table}"`).get().count,
  target: db.prepare(`SELECT COUNT(*) AS count FROM "${table}"`).get().count
}));
if (counts.some(({ target }) => target !== 0)) {
  console.log(counts.filter(({ target }) => target !== 0));
  throw new Error('Supabase erp schema already contains data; migration stopped to prevent overwriting records');
}

if (process.argv.includes('--check')) {
  console.log(`Ready to migrate ${counts.reduce((total, item) => total + item.source, 0)} rows across ${tables.length} tables.`);
  process.exit(0);
}

transaction(() => {
  for (const { table, source: expected } of counts) {
    const columns = source.prepare(`PRAGMA table_info("${table}")`).all().map(({ name }) => name);
    const sql = `INSERT INTO "${table}" (${columns.map((name) => `"${name}"`).join(',')}) VALUES (${columns.map(() => '?').join(',')})`;
    const insert = db.prepare(sql);
    for (const row of source.prepare(`SELECT * FROM "${table}"`).all()) {
      insert.run(...columns.map((column) => row[column]));
    }
    const actual = db.prepare(`SELECT COUNT(*) AS count FROM "${table}"`).get().count;
    if (actual !== expected) throw new Error(`Row-count mismatch for ${table}: ${actual} != ${expected}`);
    console.log(`${table}: ${actual}`);
  }
});

console.log('SQLite data migrated to Supabase erp schema.');
