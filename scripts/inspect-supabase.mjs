import { db, persistence } from '../apps/local-erp/db.mjs';

if (persistence !== 'postgresql') throw new Error('ERP_DATABASE_URL is not configured');
const schemas = ['erp', 'public'];
for (const schema of schemas) {
  const tables = db.prepare(`SELECT table_name FROM information_schema.tables WHERE table_schema = ? AND table_type = 'BASE TABLE' ORDER BY table_name`).all(schema);
  console.log(`${schema}: ${tables.length} tables`);
  let total = 0;
  for (const { table_name: table } of tables) {
    const count = db.prepare(`SELECT COUNT(*) AS count FROM "${schema}"."${table}"`).get().count;
    total += count;
    if (schema === 'erp') console.log(`  ${table}: ${count}`);
  }
  console.log(`${schema}: ${total} rows`);
}
