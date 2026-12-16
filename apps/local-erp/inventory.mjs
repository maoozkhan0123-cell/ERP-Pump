import {randomUUID} from 'node:crypto';
import {db,transaction} from './db.mjs';
import {scaled,decimal,billAmount} from './money.mjs';
import {commercialPost} from './commercial.mjs';

db.exec(`
CREATE TABLE IF NOT EXISTS inventory_items(id TEXT PRIMARY KEY,branch_id TEXT NOT NULL REFERENCES branches(id),sku TEXT NOT NULL,name TEXT NOT NULL,unit TEXT NOT NULL,reorder_level TEXT NOT NULL,created_at TEXT NOT NULL,UNIQUE(branch_id,sku));
CREATE TABLE IF NOT EXISTS inventory_movements(id TEXT PRIMARY KEY,branch_id TEXT NOT NULL REFERENCES branches(id),item_id TEXT NOT NULL REFERENCES inventory_items(id),reference TEXT NOT NULL,business_date TEXT NOT NULL,kind TEXT NOT NULL,quantity TEXT NOT NULL,rate TEXT,amount TEXT,party_id TEXT,payment_mode TEXT,treasury_account_id TEXT,remarks TEXT NOT NULL,created_by TEXT NOT NULL REFERENCES users(id),created_at TEXT NOT NULL,UNIQUE(branch_id,reference));
`);
const incoming=kind=>['PURCHASE','ADJUST_IN'].includes(kind);
export function inventoryData(branch){
 const items=db.prepare('SELECT * FROM inventory_items WHERE branch_id=? ORDER BY name').all(branch);
 const movements=db.prepare(`SELECT m.*,i.sku,i.name,i.unit FROM inventory_movements m JOIN inventory_items i ON i.id=m.item_id WHERE m.branch_id=? ORDER BY m.business_date,m.created_at,m.id`).all(branch);
 for(const item of items){const stock=movements.filter(m=>m.item_id===item.id).reduce((n,m)=>n+(incoming(m.kind)?1n:-1n)*scaled(m.quantity,3),0n);item.stock=decimal(stock,3);item.low_stock=stock<=scaled(item.reorder_level,3);}
 return {items,movements};
}
export function inventoryWrite(branch,actor,body,audit,fail){
 if(!body||typeof body!=='object'||Array.isArray(body))fail(400,'Expected request object');
 const text=(value,max=160)=>typeof value==='string'?value.trim().slice(0,max):'';
 const number=(value,places)=>{try{return decimal(scaled(value,places),places);}catch{fail(400,'Enter a valid positive decimal');}};
 const manager=['BRANCH_MANAGER','TENANT_ADMIN'].includes(actor.roleCode);
 return transaction(()=>{
  if(body.action==='ITEM'){
   if(!manager)fail(403,'Manager permission required to register a product');
   const sku=text(body.sku,30),name=text(body.name,100);if(!/^[A-Za-z0-9/-]+$/.test(sku)||name.length<2||!['BOTTLE','PACK','PIECE','LITER','KG'].includes(body.unit))fail(400,'SKU, product name and unit are required');
   const id=randomUUID();db.prepare('INSERT INTO inventory_items VALUES (?,?,?,?,?,?,?)').run(id,branch,sku,name,body.unit,number(body.reorderLevel||'0',3),new Date().toISOString());
   audit(branch,actor,'InventoryItem',id,'CREATED',{sku,name});
  }else{
   const kind=body.action;if(!['PURCHASE','SALE','ADJUST_IN','ADJUST_OUT'].includes(kind))fail(400,'Invalid inventory action');
   const adjustment=kind.startsWith('ADJUST'),remarks=text(body.remarks,500);
   if(adjustment&&(!manager||remarks.length<5))fail(403,'Manager permission and adjustment reason are required');
   if(typeof body.itemId!=='string')fail(400,'Select a product');
   const item=db.prepare('SELECT * FROM inventory_items WHERE id=? AND branch_id=?').get(body.itemId,branch);if(!item)fail(400,'Product is not in this branch');
   const reference=text(body.reference,30),date=text(body.date,10);
   if(!/^[A-Za-z0-9/-]{1,30}$/.test(reference))fail(400,'Enter a unique document reference');
   if(!/^\d{4}-\d{2}-\d{2}$/.test(date)||Number.isNaN(Date.parse(date))||new Date(date).toISOString().slice(0,10)!==date)fail(400,'Enter a valid business date');
   const quantity=number(body.quantity,3);if(scaled(quantity,3)<=0n)fail(400,'Quantity must be greater than zero');
   if(['BOTTLE','PACK','PIECE'].includes(item.unit)&&scaled(quantity,3)%1000n!==0n)fail(400,'Packaged items need whole quantities');
   const rate=adjustment?null:number(body.rate,2),amount=adjustment?null:billAmount(quantity,rate);
   if(!adjustment&&scaled(amount,2)<=0n)fail(400,'Amount must be greater than zero');
   const party=adjustment?null:body.partyId,mode=kind==='SALE'?body.paymentMode:kind==='PURCHASE'?'CREDIT':null,cash=mode==='CASH'?body.treasuryAccountId:null;
   if(!adjustment&&typeof party!=='string')fail(400,'Select a customer or supplier');
   if(kind==='SALE'&&!['CASH','CREDIT'].includes(mode))fail(400,'Select cash or credit sale');
   if(mode==='CASH'&&(typeof cash!=='string'||!cash))fail(400,'Select a cash or bank account');
   const old=db.prepare('SELECT * FROM inventory_movements WHERE branch_id=? AND reference=?').get(branch,reference);
   if(old){if(old.kind!==kind||old.item_id!==item.id||old.business_date!==date||old.quantity!==quantity||old.rate!==rate||old.party_id!==party||old.payment_mode!==mode||old.treasury_account_id!==cash||old.remarks!==remarks)fail(409,'Reference already used with different details');return inventoryData(branch);}
   const id=randomUUID();db.prepare('INSERT INTO inventory_movements VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)').run(id,branch,item.id,reference,date,kind,quantity,rate,amount,party,mode,cash,remarks,actor.id,new Date().toISOString());
   let stock=0n;for(const move of inventoryData(branch).movements.filter(m=>m.item_id===item.id)){stock+=(incoming(move.kind)?1n:-1n)*scaled(move.quantity,3);if(stock<0n)fail(409,'Insufficient stock on '+move.business_date);}
   if(!adjustment){
    const scope=kind==='PURCHASE'?'supplier':'customer';
    commercialPost(branch,actor,{action:'BILL',customerId:party,reference:`INV/${reference}`,date,quantity,rate,product:item.name,remarks},audit,fail,scope);
    if(mode==='CASH')commercialPost(branch,actor,{action:'RECEIPT',customerId:party,reference:`PAY/${reference}`,date,amount,treasuryAccountId:cash,remarks},audit,fail,'customer');
   }
   audit(branch,actor,'InventoryMovement',id,kind,{reference,itemId:item.id,quantity,amount,party,paymentMode:mode,remarks});
  }
  return inventoryData(branch);
 });
}
