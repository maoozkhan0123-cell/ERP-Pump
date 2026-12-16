import {db} from './db.mjs';
import {commercialWrite} from './commercial.mjs';
import {randomUUID} from 'node:crypto';
const actor={id:'supervisor'};
const audit=(branch,who,type,id,action,detail)=>db.prepare('INSERT INTO audit_events VALUES (?,?,?,?,?,?,?,?)').run(randomUUID(),branch,who.id,type,id,action,JSON.stringify(detail),new Date().toISOString());
const fail=(_code,message)=>{throw Error(message);};
for(const scope of ['customer','supplier']){
 const name=scope==='customer'?'DEMO — Fleet Transport':'DEMO — Fuel Supplier';
 let account=db.prepare(`SELECT id FROM ${scope}_accounts WHERE branch_id=? AND name=?`).get('central',name);
 if(!account){commercialWrite('central',actor,{action:'CUSTOMER',name,vehicle:scope==='customer'?'DEMO-101':''},audit,fail,scope);account=db.prepare(`SELECT id FROM ${scope}_accounts WHERE branch_id=? AND name=?`).get('central',name);}
 commercialWrite('central',actor,{action:'BILL',customerId:account.id,reference:`DEMO-${scope}-B001`,date:'2026-12-11',product:'Petrol (sample rate)',quantity:'100',rate:'250',remarks:'Fictional sample; no stock movement generated'},audit,fail,scope);
 commercialWrite('central',actor,{action:'RECEIPT',customerId:account.id,reference:`DEMO-${scope}-R001`,date:'2026-12-11',amount:'10000',remarks:'Fictional sample payment'},audit,fail,scope);
}
console.log('Seeded separate demo receivable and payable ledgers.');
