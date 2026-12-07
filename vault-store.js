import {vault} from './local-vault.js';
// Storage adapter. Callers must await writes before reporting success.
export async function openVaultStore(){
 const db=await new Promise((resolve,reject)=>{
  const req=indexedDB.open('rf-encrypted-v1',1);
  req.onupgradeneeded=()=>req.result.createObjectStore('records');
  req.onsuccess=()=>resolve(req.result);
  req.onerror=()=>reject(req.error);
  req.onblocked=()=>reject(Error('Úložiště je blokováno jinou kartou.'));
 });
 let key=null,epoch=0;
 function transaction(mode,action){
  return new Promise((resolve,reject)=>{
   const tx=db.transaction('records',mode),req=action(tx.objectStore('records'));
   tx.oncomplete=()=>resolve(req.result);
   tx.onabort=()=>reject(tx.error||Error('Zápis zrušen.'));
   tx.onerror=()=>reject(tx.error);
  });
 }
 const get=id=>transaction('readonly',s=>s.get(id));
 async function setup(password){
  const created=await vault.create(password);
  await transaction('readwrite',s=>s.add(created.config,'config'));
  key=created.key;epoch++;
 }
 async function unlock(password){
  const start=++epoch;key=null;
  const config=await get('config'),candidate=await vault.unlock(password,config);
  if(start!==epoch)throw Error('Trezor byl zamčen.');
  key=candidate;
 }
 function lock(){epoch++;key=null}
 async function write(id,value){
  if(!key||id==='config')throw Error('Trezor je zamčen.');
  const start=epoch,record=await vault.sealJSON(key,id,value);
  if(start!==epoch||!key)throw Error('Trezor byl zamčen.');
  await transaction('readwrite',s=>s.put(record,id));
 }
 async function read(id){
  if(!key||id==='config')throw Error('Trezor je zamčen.');
  const start=epoch,k=key,record=await get(id);
  const value=record===undefined?undefined:await vault.openJSON(k,id,record);
  if(start!==epoch||!key)throw Error('Trezor byl zamčen.');
  return value;
 }
 async function writeFile(id,file){
  if(!key||!(file instanceof Blob)||!id)throw Error('Trezor je zamčen nebo soubor není platný.');
  const start=epoch,k=key,recordId='file:'+id;
  const data=await file.arrayBuffer();
  const content=await vault.seal(k,recordId+':content',data);
  const meta=await vault.sealJSON(k,recordId+':meta',{name:file.name||'uctenka',type:file.type,lastModified:file.lastModified||0});
  if(start!==epoch||!key)throw Error('Trezor byl zamčen.');
  await transaction('readwrite',s=>s.put({content,meta},recordId));
 }
 async function readFile(id){
  if(!key)throw Error('Trezor je zamčen.');
  const start=epoch,k=key,recordId='file:'+id,record=await get(recordId);
  if(!record)return null;
  const meta=await vault.openJSON(k,recordId+':meta',record.meta);
  const content=await vault.open(k,recordId+':content',record.content);
  if(start!==epoch||!key)throw Error('Trezor byl zamčen.');
  return new File([content],meta.name,{type:meta.type,lastModified:meta.lastModified});
 }
 async function removeFile(id){
  if(!key)throw Error('Trezor je zamčen.');
  await transaction('readwrite',s=>s.delete('file:'+id));
 }
 return {writeFile,readFile,removeFile,exists:async()=>!!await get('config'),setup,unlock,lock,write,read,isUnlocked:()=>!!key,close(){lock();db.close()}};
}
