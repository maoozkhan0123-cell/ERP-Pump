'use client';
import {useEffect,useState} from 'react';
import {ImagePlus,Image as ImageIcon,X} from 'lucide-react';
export type BillImage={id:string;filename:string;media_type:string;byte_size:number;uploaded_at:string};
export function validateBillImages(files:File[]){
 if(files.length>5)throw Error('Select up to 5 bill images.');
 for(const file of files){if(!['image/jpeg','image/png','image/webp'].includes(file.type))throw Error('Choose JPG, PNG or WebP images.');if(!file.size||file.size>5*1024*1024)throw Error(`${file.name}: image must be at most 5 MB.`);}
}
export async function uploadBillImages(base:string,user:string,files:File[]){
 validateBillImages(files);
 for(const file of files){const response=await fetch(`${base}/attachments`,{method:'POST',headers:{'x-demo-user':user,'x-file-name':encodeURIComponent(file.name),'content-type':file.type},body:file});const data=await response.json();if(!response.ok)throw Error(data.error||'Image upload failed');}
}
export function BillImages({base,user,images,canPost,onChange}:{base:string;user:string;images:BillImage[];canPost:boolean;onChange:()=>Promise<void>}){
 const[busy,setBusy]=useState(false);const[error,setError]=useState('');const[preview,setPreview]=useState<{url:string;name:string}|null>(null);
 useEffect(()=>()=>{if(preview)URL.revokeObjectURL(preview.url);},[preview]);
 useEffect(()=>{setPreview(null);setError('');},[user,base]);
 useEffect(()=>{if(!preview)return;const close=(event:KeyboardEvent)=>{if(event.key==='Escape')setPreview(null);};window.addEventListener('keydown',close);return()=>window.removeEventListener('keydown',close);},[preview]);
 async function view(image:BillImage){setError('');try{const r=await fetch(`${base}/attachments/${image.id}`,{headers:{'x-demo-user':user}});if(!r.ok){const e=await r.json();throw Error(e.error);}setPreview({url:URL.createObjectURL(await r.blob()),name:image.filename});}catch(e){setError((e as Error).message);}}
 return <div className="bill-images"><div className="bill-image-actions">{images.map(image=><button type="button" className="row-link" key={image.id} onClick={()=>view(image)} title={image.filename}><ImageIcon size={15}/>{image.filename.length>18?image.filename.slice(0,15)+'…':image.filename}</button>)}{canPost&&images.length<5&&<label className="attach-button"><ImagePlus size={15}/>{busy?'Uploading…':'Attach image'}<input aria-label="Attach bill images" type="file" accept="image/jpeg,image/png,image/webp" multiple disabled={busy} onChange={async event=>{const input=event.currentTarget;const files=Array.from(input.files||[]);setBusy(true);setError('');try{await uploadBillImages(base,user,files);await onChange();}catch(e){setError((e as Error).message);await onChange();}finally{setBusy(false);input.value='';}}}/></label>}</div>{!images.length&&!canPost&&<span>No images</span>}{error&&<small role="alert" className="negative">{error}</small>}{preview&&<div className="bill-image-overlay" role="dialog" aria-modal="true" aria-label="Bill image preview"><div className="bill-image-dialog"><header><strong>{preview.name}</strong><button type="button" autoFocus aria-label="Close image preview" onClick={()=>setPreview(null)}><X size={22}/></button></header><img src={preview.url} alt={`Original bill: ${preview.name}`}/><a href={preview.url} download={preview.name} className="outline-button">Download original</a></div></div>}</div>;
}
