import { db, persistence } from '../apps/local-erp/db.mjs';
import { randomUUID } from 'node:crypto';

if (persistence !== 'postgresql') throw new Error('ERP_DATABASE_URL is not configured');
const id = `connection-probe-${Date.now()}`;
const attachmentId = randomUUID();
const content = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
db.exec('BEGIN');
try {
  db.prepare('INSERT INTO users VALUES (?, ?, ?)').run(id, 'Connection Probe', 'AUDITOR');
  if (!db.prepare('SELECT id FROM users WHERE id = ?').get(id)) throw new Error('Insert not visible');
  db.prepare('INSERT INTO bill_attachments VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)').run(
    attachmentId, 'central', 'customer', 'probe', 'probe.png', 'image/png', content.length,
    attachmentId, content, id, new Date().toISOString()
  );
  const saved = db.prepare('SELECT content FROM bill_attachments WHERE id = ?').get(attachmentId);
  if (!Buffer.isBuffer(saved?.content) || !saved.content.equals(content)) throw new Error('Binary data roundtrip failed');
} finally {
  db.exec('ROLLBACK');
}
if (db.prepare('SELECT id FROM users WHERE id = ?').get(id)) throw new Error('Rollback failed');
if (db.prepare('SELECT id FROM bill_attachments WHERE id = ?').get(attachmentId)) throw new Error('Attachment rollback failed');
console.log('Supabase read, write, and rollback passed');
