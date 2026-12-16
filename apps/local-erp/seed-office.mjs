// Optional, repeatable fictional records. Does not update or replace user entries.
import {randomUUID} from 'node:crypto';
import {db} from './db.mjs';
import {treasuryData,treasuryWrite} from './treasury.mjs';
import {commercialData,commercialWrite} from './commercial.mjs';
import {inventoryData,inventoryWrite} from './inventory.mjs';
import {stationData,stationWrite} from './station.mjs';
const branch='central',actor={id:'manager',roleCode:'BRANCH_MANAGER'};
const fail=(_status,message)=>{throw Error(message);};
const audit=(b,who,type,id,action,detail)=>db.prepare('INSERT INTO audit_events VALUES (?,?,?,?,?,?,?,?)').run(randomUUID(),b,who.id,type,id,action,JSON.stringify(detail),new Date().toISOString());
const write=(fn,body)=>fn(branch,actor,body,audit,fail);
for(const [name,kind,opening] of [['DEMO - Station cash','CASH','100000'],['DEMO - Bank account','BANK','0']])if(!treasuryData(branch).accounts.some(a=>a.name===name))write(treasuryWrite,{action:'ACCOUNT',name,kind,opening});
const accounts=treasuryData(branch).accounts,cash=accounts.find(a=>a.name==='DEMO - Station cash').id,bank=accounts.find(a=>a.name==='DEMO - Bank account').id;
write(treasuryWrite,{action:'TRANSFER',reference:'DEMO-DEP-001',date:'2026-12-11',sourceId:cash,destinationId:bank,amount:'25000',remarks:'Fictional sample bank deposit'});
write(treasuryWrite,{action:'EXPENSE',reference:'DEMO-EXP-001',date:'2026-12-11',sourceId:cash,amount:'3000',category:'Repairs & maintenance',remarks:'Fictional sample repair expense'});
const parties={};
for(const [scope,name] of [['customer','DEMO - Walk-in counter'],['supplier','DEMO - Lubricant supplier']]){
 if(!commercialData(branch,scope).customers.some(c=>c.name===name))commercialWrite(branch,actor,{action:'CUSTOMER',name},audit,fail,scope);
 parties[scope]=commercialData(branch,scope).customers.find(c=>c.name===name).id;
}
if(!inventoryData(branch).items.some(i=>i.sku==='DEMO-OIL-4L'))write(inventoryWrite,{action:'ITEM',sku:'DEMO-OIL-4L',name:'DEMO - Engine oil 4 litre pack',unit:'PACK',reorderLevel:'2'});
const item=inventoryData(branch).items.find(i=>i.sku==='DEMO-OIL-4L').id;
write(inventoryWrite,{action:'PURCHASE',reference:'DEMO-LUB-P001',date:'2026-12-11',itemId:item,quantity:'12',rate:'1500',partyId:parties.supplier,remarks:'Fictional sample stock receipt and supplier bill'});
write(inventoryWrite,{action:'SALE',reference:'DEMO-LUB-S001',date:'2026-12-11',itemId:item,quantity:'2',rate:'1750',partyId:parties.customer,paymentMode:'CASH',treasuryAccountId:cash,remarks:'Fictional sample cash sale, not a current market price'});
if(!stationData(branch).staff.some(s=>s.code==='DEMO-EMP-001'))write(stationWrite,{action:'STAFF',code:'DEMO-EMP-001',name:'DEMO - Pump attendant',jobTitle:'Forecourt attendant'});
const staff=stationData(branch).staff.find(s=>s.code==='DEMO-EMP-001').id;
if(!stationData(branch).attendance.some(a=>a.staff_id===staff&&a.business_date==='2026-12-11'))write(stationWrite,{action:'ATTENDANCE',staffId:staff,date:'2026-12-11',status:'PRESENT',remarks:'Fictional attendance example'});
write(stationWrite,{action:'TASK',reference:'DEMO-CHECK-001',title:'DEMO - Inspect fire extinguishers',category:'Safety check',dueDate:'2026-12-12',notes:'Sample reminder only; record actual inspection evidence before completion'});
console.log('Office samples saved with DEMO names/references. Fuel rates were not populated.');
