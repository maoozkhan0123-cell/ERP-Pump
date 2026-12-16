import {randomUUID} from 'node:crypto';
import {db,transaction} from './db.mjs';
import {scaled,decimal} from './money.mjs';
db.exec(`
CREATE TABLE IF NOT EXISTS station_rates(id TEXT PRIMARY KEY,branch_id TEXT NOT NULL REFERENCES branches(id),product TEXT NOT NULL,rate TEXT NOT NULL,effective_at TEXT NOT NULL,reference TEXT NOT NULL,created_by TEXT NOT NULL REFERENCES users(id),created_at TEXT NOT NULL,UNIQUE(branch_id,reference),UNIQUE(branch_id,product,effective_at));
CREATE TABLE IF NOT EXISTS station_staff(id TEXT PRIMARY KEY,branch_id TEXT NOT NULL REFERENCES branches(id),code TEXT NOT NULL,name TEXT NOT NULL,job_title TEXT NOT NULL,phone TEXT NOT NULL,created_at TEXT NOT NULL,UNIQUE(branch_id,code));
CREATE TABLE IF NOT EXISTS station_attendance(staff_id TEXT NOT NULL REFERENCES station_staff(id),business_date TEXT NOT NULL,status TEXT NOT NULL,remarks TEXT NOT NULL,recorded_by TEXT NOT NULL REFERENCES users(id),recorded_at TEXT NOT NULL,PRIMARY KEY(staff_id,business_date));
CREATE TABLE IF NOT EXISTS station_tasks(id TEXT PRIMARY KEY,branch_id TEXT NOT NULL REFERENCES branches(id),reference TEXT NOT NULL,title TEXT NOT NULL,category TEXT NOT NULL,due_date TEXT NOT NULL,status TEXT NOT NULL,notes TEXT NOT NULL,created_by TEXT NOT NULL REFERENCES users(id),created_at TEXT NOT NULL,completed_by TEXT REFERENCES users(id),completed_at TEXT,completion_note TEXT,UNIQUE(branch_id,reference));
`);
export function stationData(branch){return{
 products:db.prepare('SELECT DISTINCT product FROM tanks WHERE branch_id=? ORDER BY product').all(branch).map(r=>r.product),
 rates:db.prepare('SELECT * FROM station_rates WHERE branch_id=? ORDER BY effective_at DESC').all(branch),
 staff:db.prepare('SELECT * FROM station_staff WHERE branch_id=? ORDER BY name').all(branch),
 attendance:db.prepare('SELECT a.*,s.name,s.code FROM station_attendance a JOIN station_staff s ON s.id=a.staff_id WHERE s.branch_id=? ORDER BY a.business_date DESC,s.name').all(branch),
 tasks:db.prepare('SELECT * FROM station_tasks WHERE branch_id=? ORDER BY due_date,created_at').all(branch)
};}
export function stationWrite(branch,actor,body,audit,fail){
 if(!body||typeof body!=='object'||Array.isArray(body))fail(400,'Expected request object');
 const text=(v,max=160)=>typeof v==='string'?v.trim().slice(0,max):'';
 const date=v=>{if(typeof v!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(v)||Number.isNaN(Date.parse(v))||new Date(v).toISOString().slice(0,10)!==v)fail(400,'Enter a valid date');return v;};
 const manager=['BRANCH_MANAGER','TENANT_ADMIN'].includes(actor.roleCode);
 const reference=()=>{const r=text(body.reference,40);if(!/^[A-Za-z0-9/-]{1,40}$/.test(r))fail(400,'Enter a unique reference');return r;};
 return transaction(()=>{
  const now=new Date().toISOString(),id=randomUUID();
  if(['RATE','STAFF','TASK'].includes(body.action)&&!manager)fail(403,'Branch manager permission required');
  if(body.action==='RATE'){
   const product=text(body.product,80);if(!stationData(branch).products.includes(product))fail(400,'Choose a fuel product in this branch');
   let rate;try{rate=decimal(scaled(body.rate,2));}catch{fail(400,'Enter a valid rate');}if(scaled(rate,2)<=0n)fail(400,'Rate must be greater than zero');
   if(typeof body.effectiveAt!=='string'||!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(body.effectiveAt))fail(400,'Enter effective date and time in Pakistan');
   date(body.effectiveAt.slice(0,10));if(Number(body.effectiveAt.slice(11,13))>23||Number(body.effectiveAt.slice(14,16))>59)fail(400,'Enter a valid effective time');
   const effective=new Date(`${body.effectiveAt}:00+05:00`);if(Number.isNaN(effective.getTime())||effective.toISOString().slice(0,10)< '2000-01-01')fail(400,'Invalid effective time');
   const effectiveAt=effective.toISOString(),ref=reference();
   const old=db.prepare('SELECT * FROM station_rates WHERE branch_id=? AND reference=?').get(branch,ref);
   if(old){if(old.product!==product||old.rate!==rate||old.effective_at!==effectiveAt)fail(409,'Rate reference already used');return stationData(branch);}
   db.prepare('INSERT INTO station_rates VALUES (?,?,?,?,?,?,?,?)').run(id,branch,product,rate,effectiveAt,ref,actor.id,now);
   audit(branch,actor,'FuelRate',id,'RATE_RECORDED',{product,rate,effectiveAt,reference:ref});
  }else if(body.action==='STAFF'){
   const code=text(body.code,30),name=text(body.name,100),job=text(body.jobTitle,60);if(!/^[A-Za-z0-9/-]+$/.test(code)||name.length<2||!job)fail(400,'Staff code, name and job title are required');
   db.prepare('INSERT INTO station_staff VALUES (?,?,?,?,?,?,?)').run(id,branch,code,name,job,text(body.phone,30),now);audit(branch,actor,'Staff',id,'CREATED',{code,name,jobTitle:job});
  }else if(body.action==='ATTENDANCE'){
   if(typeof body.staffId!=='string'||!db.prepare('SELECT 1 FROM station_staff WHERE id=? AND branch_id=?').get(body.staffId,branch))fail(400,'Select staff from this branch');
   const businessDate=date(body.date);if(!['PRESENT','ABSENT','LEAVE','HALF_DAY'].includes(body.status))fail(400,'Choose attendance status');
   const old=db.prepare('SELECT * FROM station_attendance WHERE staff_id=? AND business_date=?').get(body.staffId,businessDate);
   const remarks=text(body.remarks,500);if(old&&old.status!==body.status&&remarks.length<5)fail(400,'Explain the attendance correction');
   db.prepare('INSERT INTO station_attendance VALUES (?,?,?,?,?,?) ON CONFLICT(staff_id,business_date) DO UPDATE SET status=excluded.status,remarks=excluded.remarks,recorded_by=excluded.recorded_by,recorded_at=excluded.recorded_at').run(body.staffId,businessDate,body.status,remarks,actor.id,now);
   audit(branch,actor,'Attendance',body.staffId,'RECORDED',{businessDate,status:body.status,previous:old||null,remarks});
  }else if(body.action==='TASK'){
   const title=text(body.title,120),category=text(body.category,60),ref=reference();if(title.length<3||!['Maintenance','Safety check','License / renewal','Calibration','Housekeeping'].includes(category))fail(400,'Title and task category are required');
   const due=date(body.dueDate),notes=text(body.notes,500);
   const old=db.prepare('SELECT * FROM station_tasks WHERE branch_id=? AND reference=?').get(branch,ref);
   if(old){if(old.title!==title||old.category!==category||old.due_date!==due||old.notes!==notes)fail(409,'Task reference already used');return stationData(branch);}
   db.prepare('INSERT INTO station_tasks VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)').run(id,branch,ref,title,category,due,'OPEN',notes,actor.id,now,null,null,null);audit(branch,actor,'StationTask',id,'CREATED',{reference:ref,title,category,dueDate:due});
  }else if(body.action==='COMPLETE_TASK'){
   if(typeof body.taskId!=='string')fail(400,'Select a task');const task=db.prepare('SELECT * FROM station_tasks WHERE id=? AND branch_id=?').get(body.taskId,branch);if(!task)fail(404,'Task not found');
   const note=text(body.completionNote,500);if(note.length<5)fail(400,'Enter the work completed or inspection evidence');
   if(task.status==='DONE'){if(task.completion_note===note)return stationData(branch);fail(409,'Task already completed');}
   db.prepare("UPDATE station_tasks SET status='DONE',completed_by=?,completed_at=?,completion_note=? WHERE id=?").run(actor.id,now,note,task.id);audit(branch,actor,'StationTask',task.id,'COMPLETED',{note});
  }else fail(400,'Unknown station action');
  return stationData(branch);
 });
}
