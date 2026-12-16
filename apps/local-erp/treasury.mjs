import {randomUUID} from 'node:crypto';
import {db,transaction} from './db.mjs';
import {scaled,decimal} from './money.mjs';
db.exec(`
CREATE TABLE IF NOT EXISTS treasury_accounts(id TEXT PRIMARY KEY,branch_id TEXT NOT NULL REFERENCES branches(id),name TEXT NOT NULL,kind TEXT NOT NULL CHECK(kind IN ('CASH','BANK','WALLET')),opening TEXT NOT NULL,created_at TEXT NOT NULL,UNIQUE(branch_id,name));
CREATE TABLE IF NOT EXISTS treasury_events(id TEXT PRIMARY KEY,branch_id TEXT NOT NULL REFERENCES branches(id),reference TEXT NOT NULL,business_date TEXT NOT NULL,kind TEXT NOT NULL,source_id TEXT REFERENCES treasury_accounts(id),destination_id TEXT REFERENCES treasury_accounts(id),amount TEXT NOT NULL,category TEXT NOT NULL,remarks TEXT NOT NULL,reversal_of TEXT UNIQUE REFERENCES treasury_events(id),created_by TEXT NOT NULL REFERENCES users(id),created_at TEXT NOT NULL,UNIQUE(branch_id,reference));
CREATE TABLE IF NOT EXISTS commercial_settlements(scope TEXT NOT NULL,entry_id TEXT NOT NULL,account_id TEXT NOT NULL REFERENCES treasury_accounts(id),event_id TEXT NOT NULL UNIQUE REFERENCES treasury_events(id),PRIMARY KEY(scope,entry_id));
CREATE TABLE IF NOT EXISTS shift_denominations(shift_id TEXT PRIMARY KEY REFERENCES shifts(id),counts_json TEXT NOT NULL);
`);
export const denominations=['5000','1000','500','100','50','20','10','5','2','1'];
export function countCash(counts){
 if(!counts||typeof counts!=='object'||Array.isArray(counts))throw Error('Provide denomination counts');
 let total=0n;
 for(const[key,value]of Object.entries(counts)){
  if(!denominations.includes(key)||typeof value!=='string'||!/^\d{1,8}$/.test(value))throw Error('Invalid denomination or note count');
  total+=BigInt(key)*BigInt(value)*100n;
 }
 return decimal(total);
}
export function treasuryData(branch){
 const accounts=db.prepare('SELECT * FROM treasury_accounts WHERE branch_id=? ORDER BY kind,name').all(branch);
 const events=db.prepare(`SELECT e.*,s.name AS source_name,d.name AS destination_name FROM treasury_events e LEFT JOIN treasury_accounts s ON s.id=e.source_id LEFT JOIN treasury_accounts d ON d.id=e.destination_id WHERE e.branch_id=? ORDER BY e.business_date,e.created_at,e.id`).all(branch);
 for(const account of accounts){let balance=scaled(account.opening,2);for(const event of events){if(event.source_id===account.id)balance-=scaled(event.amount,2);if(event.destination_id===account.id)balance+=scaled(event.amount,2);}account.balance=decimal(balance);}
 return {accounts,events,denominations};
}
function verifyHistory(branch,fail){
 const {accounts,events}=treasuryData(branch);
 for(const account of accounts){let balance=scaled(account.opening,2);for(const event of events){if(event.source_id===account.id)balance-=scaled(event.amount,2);if(event.destination_id===account.id)balance+=scaled(event.amount,2);if(balance<0n)fail(409,'Entry would create a negative recorded balance on '+event.business_date);}}
}
export function treasuryWrite(branch,actor,body,audit,fail){
 if(!body||typeof body!=='object')fail(400,'Expected request object');
 const text=(value,max=200)=>typeof value==='string'?value.trim().slice(0,max):'';
 const money=value=>{try{return decimal(scaled(value,2));}catch{fail(400,'Enter a positive amount with at most two decimal places');}};
 return transaction(()=>{
  if(body.action==='ACCOUNT'){
   if(!['BRANCH_MANAGER','TENANT_ADMIN','CFO','ACCOUNTANT'].includes(actor.roleCode))fail(403,'Manager or finance permission required to open an account');
   const name=text(body.name,80);if(name.length<2||!['CASH','BANK','WALLET'].includes(body.kind))fail(400,'Account name and kind are required');
   const opening=money(body.opening||'0');const id=randomUUID();
   db.prepare('INSERT INTO treasury_accounts VALUES (?,?,?,?,?,?)').run(id,branch,name,body.kind,opening,new Date().toISOString());
   audit(branch,actor,'TreasuryAccount',id,'CREATED',{name,kind:body.kind,opening});
  }else{
   let source=body.sourceId||null,destination=body.destinationId||null,kind=body.action,amount,original=null;
   const reference=text(body.reference,50),date=text(body.date,10),remarks=text(body.remarks,500),category=text(body.category,80);
   if(!/^[A-Za-z0-9/-]{1,50}$/.test(reference))fail(400,'Enter a unique reference');
   if(!/^\d{4}-\d{2}-\d{2}$/.test(date)||Number.isNaN(Date.parse(date))||new Date(date).toISOString().slice(0,10)!==date)fail(400,'Enter a valid date');
   if(kind==='REVERSAL'){
    if(!['BRANCH_MANAGER','TENANT_ADMIN','CFO'].includes(actor.roleCode))fail(403,'Manager approval required for reversal');
    if(typeof body.reversalOf!=='string'||remarks.length<5)fail(400,'Original entry and reversal reason required');
    original=db.prepare('SELECT * FROM treasury_events WHERE id=? AND branch_id=?').get(body.reversalOf,branch);
    if(!original||original.reversal_of)fail(400,'Original entry is unavailable or is itself a reversal');
    if(db.prepare('SELECT 1 FROM commercial_settlements WHERE event_id=?').get(original.id))fail(409,'Linked customer or supplier settlements cannot be reversed from treasury alone');
    if(date<original.business_date)fail(400,'Reversal date cannot precede original entry');
    source=original.destination_id;destination=original.source_id;amount=original.amount;
   }else{
    if(!['CASH_IN','CASH_OUT','EXPENSE','TRANSFER'].includes(kind))fail(400,'Invalid transaction type');
    amount=money(body.amount);if(scaled(amount,2)===0n)fail(400,'Amount must be greater than zero');
    if(kind==='CASH_IN'){if(!destination||source)fail(400,'Cash in needs only a destination account');}
    else if(kind==='TRANSFER'){if(!source||!destination||source===destination)fail(400,'Choose different source and destination accounts');}
    else{if(!source||destination)fail(400,'Cash out/expense needs only a source account');if(kind==='EXPENSE'&&!category)fail(400,'Expense category is required');}
   }
   const accounts=treasuryData(branch).accounts;
   for(const id of [source,destination].filter(Boolean))if(!accounts.some(a=>a.id===id))fail(400,'Account is not in this branch');
   const existing=db.prepare('SELECT * FROM treasury_events WHERE branch_id=? AND reference=?').get(branch,reference);
   if(existing){if(existing.kind!==kind||existing.source_id!==source||existing.destination_id!==destination||existing.amount!==amount||existing.business_date!==date||existing.remarks!==remarks||existing.category!==category||existing.reversal_of!==(original?.id||null))fail(409,'Reference already used with different details');return treasuryData(branch);}
   if(original&&db.prepare('SELECT 1 FROM treasury_events WHERE reversal_of=?').get(original.id))fail(409,'Entry already reversed');
   if(source){const balance=accounts.find(a=>a.id===source).balance;if(balance.startsWith('-')||scaled(balance,2)<scaled(amount,2))fail(409,'Insufficient recorded balance in source account');}
   const id=randomUUID();db.prepare('INSERT INTO treasury_events VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)').run(id,branch,reference,date,kind,source,destination,amount,category,remarks,original?.id||null,actor.id,new Date().toISOString());
   verifyHistory(branch,fail);
   audit(branch,actor,'TreasuryEvent',id,kind,{reference,source,destination,amount,category,reversalOf:original?.id||null,remarks});
  }
  return treasuryData(branch);
 });
}

// Called inside the commercial posting transaction so both ledgers commit together.
export function postSettlement(branch,actor,{scope,entryId,accountId,reference,date,amount,remarks},audit,fail){
 const account=treasuryData(branch).accounts.find(a=>a.id===accountId);
 if(!account)fail(400,'Select a cash or bank account in this branch');
 const outgoing=scope==='supplier';
 if(outgoing&&(account.balance.startsWith('-')||scaled(account.balance,2)<scaled(amount,2)))fail(409,'Insufficient recorded balance for supplier payment');
 const id=randomUUID(),kind=outgoing?'SUPPLIER_PAYMENT':'CUSTOMER_RECEIPT';
 db.prepare('INSERT INTO treasury_events VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)').run(id,branch,`${scope}/${reference}`,date,kind,outgoing?accountId:null,outgoing?null:accountId,amount,scope,remarks,null,actor.id,new Date().toISOString());
 db.prepare('INSERT INTO commercial_settlements VALUES (?,?,?,?)').run(scope,entryId,accountId,id);
 verifyHistory(branch,fail);
 audit(branch,actor,'TreasuryEvent',id,kind,{entryId,reference,accountId,amount});
}
