const backend = process.env.ERP_DATABASE_URL
  ? await import('./postgres-db.mjs')
  : await import('./sqlite-db.mjs');

export const db = backend.db;
export const transaction = backend.transaction;
export const persistence = process.env.ERP_DATABASE_URL ? 'postgresql' : 'sqlite';
