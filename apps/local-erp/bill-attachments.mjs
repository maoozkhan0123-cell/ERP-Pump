import {createHash, randomUUID} from 'node:crypto';
import {db, transaction} from './db.mjs';

export const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
db.exec(`CREATE TABLE IF NOT EXISTS bill_attachments (
 id TEXT PRIMARY KEY, branch_id TEXT NOT NULL REFERENCES branches(id), scope TEXT NOT NULL CHECK(scope IN ('customer','supplier')),
 entry_id TEXT NOT NULL, filename TEXT NOT NULL, media_type TEXT NOT NULL, byte_size INTEGER NOT NULL,
 sha256 TEXT NOT NULL, content BLOB NOT NULL, uploaded_by TEXT NOT NULL REFERENCES users(id), uploaded_at TEXT NOT NULL,
 UNIQUE(scope,entry_id,sha256)
); CREATE INDEX IF NOT EXISTS bill_attachments_branch_entry ON bill_attachments(branch_id,scope,entry_id);`);

export function requireBill(branch, scope, entryId, fail) {
 if (!['customer','supplier'].includes(scope)) fail(400,'Invalid register');
 const bill=db.prepare(`SELECT id FROM ${scope}_entries WHERE id=? AND branch_id=? AND kind='BILL'`).get(entryId,branch);
 if(!bill) fail(404,'Bill not found in this branch');
}
export function attachmentList(branch,scope,entryId){
 return db.prepare('SELECT id,filename,media_type,byte_size,uploaded_at FROM bill_attachments WHERE branch_id=? AND scope=? AND entry_id=? ORDER BY uploaded_at,id').all(branch,scope,entryId);
}
export function imageType(bytes){
 if(bytes.length>=8&&bytes.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10]))) return 'image/png';
 if(bytes.length>=3&&bytes[0]===255&&bytes[1]===216&&bytes[2]===255) return 'image/jpeg';
 if(bytes.length>=12&&bytes.toString('ascii',0,4)==='RIFF'&&bytes.toString('ascii',8,12)==='WEBP') return 'image/webp';
 return null;
}
export function saveAttachment(branch,scope,entryId,actor,filename,declaredType,bytes,audit,fail){
 requireBill(branch,scope,entryId,fail);
 if(!bytes.length||bytes.length>MAX_IMAGE_BYTES) fail(413,'Image must be between 1 byte and 5 MB');
 const mediaType=imageType(bytes);
 if(!mediaType||mediaType!==declaredType) fail(415,'Use a valid JPG, PNG or WebP image');
 const safeName=String(filename||'bill-image').replace(/[\\/\x00-\x1f\x7f]/g,'_').slice(0,120);
 const hash=createHash('sha256').update(bytes).digest('hex');
 return transaction(()=>{
  const existing=db.prepare('SELECT id FROM bill_attachments WHERE scope=? AND entry_id=? AND sha256=?').get(scope,entryId,hash);
  if(existing) return attachmentList(branch,scope,entryId);
  if(attachmentList(branch,scope,entryId).length>=5) fail(409,'A bill can have up to 5 images');
  const id=randomUUID();
  db.prepare('INSERT INTO bill_attachments VALUES (?,?,?,?,?,?,?,?,?,?,?)').run(id,branch,scope,entryId,safeName,mediaType,bytes.length,hash,bytes,actor.id,new Date().toISOString());
  audit(branch,actor,'BillAttachment',id,'IMAGE_ATTACHED',{entryId,scope,filename:safeName,bytes:bytes.length,sha256:hash});
  return attachmentList(branch,scope,entryId);
 });
}
export function readAttachment(branch,scope,entryId,id,fail){
 requireBill(branch,scope,entryId,fail);
 const record=db.prepare('SELECT * FROM bill_attachments WHERE id=? AND branch_id=? AND scope=? AND entry_id=?').get(id,branch,scope,entryId);
 if(!record) fail(404,'Image not found');
 return record;
}
