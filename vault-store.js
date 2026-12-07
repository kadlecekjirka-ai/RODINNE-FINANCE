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
 return {exists:async()=>!!await get('config'),setup,unlock,lock,write,read,isUnlocked:()=>!!key,close(){lock();db.close()}};
}
