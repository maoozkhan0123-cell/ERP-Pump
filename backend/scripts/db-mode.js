/** Print whether start.bat needs to launch the bundled local PostgreSQL. */
const fs = require('node:fs');
const path = require('node:path');

const file = path.join(__dirname, '..', '.env');
const text = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : '';
const match = text.match(/^\s*DATABASE_URL\s*=\s*(.*)$/m);
const fromFile = match?.[1]?.trim().replace(/^(["'])(.*)\1$/, '$2');
const value = process.env.DATABASE_URL || fromFile;
if (!value) {
  console.error('DATABASE_URL is missing from backend/.env');
  process.exit(1);
}
let url;
try { url = new URL(value); } catch {
  console.error('DATABASE_URL is not a valid PostgreSQL URL');
  process.exit(1);
}
if (!['postgres:', 'postgresql:'].includes(url.protocol)) {
  console.error('DATABASE_URL must be a PostgreSQL URL');
  process.exit(1);
}
const local = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
console.log(local && url.port === '5434' ? 'bundled' : 'external');
