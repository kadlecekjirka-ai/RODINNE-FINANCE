import {vault} from './local-vault.js';
import {backupLimit, decodeBackup, encodeBackup, isBackupRecord} from './vault-backup.js';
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
 db.onversionchange=()=>{lock();db.close();};
 const get=id=>transaction('readonly',s=>s.get(id));
 function readPrf(credential,id){
  const expected=new Uint8Array(id),actual=new Uint8Array(credential?.rawId);
  const secret=credential?.getClientExtensionResults()?.prf?.results?.first;
  if(!expected.length||actual.length!==expected.length||!actual.every((b,i)=>b===expected[i])||secret?.byteLength!==32){
   throw Error('Ověřovací prostředek neposkytl WebAuthn PRF pro tento trezor.');
  }
  return secret;
 }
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
 async function enableBiometric(password){
  if(!key||!navigator.credentials||!window.PublicKeyCredential)throw Error('Biometrika není dostupná.');
  const start=epoch,config=await get('config'),raw=await vault.unwrapPassword(password,config);
  try{
   const candidate=await vault.importDataKey(raw);
   await vault.open(candidate,'check',config.check);
   const salt=crypto.getRandomValues(new Uint8Array(32));
   const credential=await navigator.credentials.create({publicKey:{challenge:crypto.getRandomValues(new Uint8Array(32)),rp:{name:'Rodinné finance'},user:{id:crypto.getRandomValues(new Uint8Array(32)),name:'local-vault',displayName:'Rodinné finance – trezor'},pubKeyCredParams:[{type:'public-key',alg:-7},{type:'public-key',alg:-257}],authenticatorSelection:{authenticatorAttachment:'platform',residentKey:'required',userVerification:'required'},attestation:'none',timeout:60000,extensions:{prf:{eval:{first:salt}}}}});
   if(!credential)throw Error('Registrace zrušena.');
   const result=await navigator.credentials.get({publicKey:{challenge:crypto.getRandomValues(new Uint8Array(32)),allowCredentials:[{type:'public-key',id:credential.rawId}],userVerification:'required',timeout:60000,extensions:{prf:{eval:{first:salt}}}}});
   const secret=readPrf(result,credential.rawId);
   const wrapping=await vault.importDataKey(secret);
   new Uint8Array(secret).fill(0);
   const wrapped=await vault.seal(wrapping,'biometric-key',raw);
   if(start!==epoch||!key)throw Error('Trezor byl zamčen.');
   await transaction('readwrite',s=>s.put({...config,biometric:{id:credential.rawId,salt,wrapped}},'config'));
  }finally{raw.fill(0)}
 }
 async function unlockBiometric(){
  const start=++epoch;key=null;
  const config=await get('config'),b=config?.biometric;
  if(!b)throw Error('Biometrika není nastavena.');
  const result=await navigator.credentials.get({publicKey:{challenge:crypto.getRandomValues(new Uint8Array(32)),allowCredentials:[{type:'public-key',id:b.id}],userVerification:'required',timeout:60000,extensions:{prf:{eval:{first:b.salt}}}}});
  const secret=readPrf(result,b.id);
  const wrapping=await vault.importDataKey(secret);new Uint8Array(secret).fill(0);
  const raw=await vault.open(wrapping,'biometric-key',b.wrapped);
  try{const candidate=await vault.importDataKey(raw);await vault.open(candidate,'check',config.check);if(start!==epoch)throw Error('Trezor byl zamčen.');key=candidate;}finally{raw.fill(0)}
 }
 async function disableBiometric(password){
  if(!key)throw Error('Trezor je zamčen.');
  const start=epoch,config=await get('config');await vault.unlock(password,config);
  if(start!==epoch||!key)throw Error('Trezor byl zamčen.');
  delete config.biometric;await transaction('readwrite',s=>s.put(config,'config'));
 }
 function lock(){epoch++;key=null}
 async function write(id,value){
  if(!key||id==='config')throw Error('Trezor je zamčen.');
  const start=epoch,record=await vault.sealJSON(key,id,value);
  if(start!==epoch||!key)throw Error('Trezor byl zamčen.');
  await transaction('readwrite',s=>s.put(record,id));
 }
 async function writeMany(values,expectedState){
  if(!key||Object.hasOwn(values,'config'))throw Error('Trezor je zamčen.');
  const start=epoch,k=key;
  const stale=()=>{
   const error=Error('Místní data změnila jiná karta. Otevřete aktuální stav v jedné kartě.');
   error.name='VaultSnapshotChanged';
   return error;
  };
  const old=await get('rf1');
  if(!old||JSON.stringify(await vault.openJSON(k,'rf1',old))!==expectedState)throw stale();
  const records=await Promise.all(Object.entries(values).map(async([id,value])=>[id,await vault.sealJSON(k,id,value)]));
  if(start!==epoch||!key)throw Error('Trezor byl zamčen.');
  let mismatch=false;
  try{
   await transaction('readwrite',store=>{
    const current=store.get('rf1');
    current.onsuccess=()=>{
     if(current.result?.iv!==old.iv||current.result?.cipher!==old.cipher){
      mismatch=true;store.transaction.abort();return;
     }
     for(const [id,record] of records)store.put(record,id);
    };
    return current;
   });
  }catch(error){throw mismatch?stale():error;}
 }
 async function read(id){
  if(!key||id==='config')throw Error('Trezor je zamčen.');
  const start=epoch,k=key,record=await get(id);
  const value=record===undefined?undefined:await vault.openJSON(k,id,record);
  if(start!==epoch||!key)throw Error('Trezor byl zamčen.');
  return value;
 }
 async function encryptFile(k,recordId,file){
  const content=await vault.seal(k,recordId+':content',await file.arrayBuffer());
  const meta=await vault.sealJSON(k,recordId+':meta',{name:file.name||'uctenka',type:file.type,lastModified:file.lastModified||0});
  return {content,meta,bytes:JSON.stringify({content,meta}).length};
 }
 async function writeFile(id,file){
  if(!key||!(file instanceof Blob)||!id)throw Error('Trezor je zamčen nebo soubor není platný.');
  const start=epoch,k=key,recordId='file:'+id;
  const record=await encryptFile(k,recordId,file);
  if(start!==epoch||!key)throw Error('Trezor byl zamčen.');
  await transaction('readwrite',s=>s.put(record,recordId));
 }
 async function writeWithFile(id,value,fileId,file){
  if(!key||id==='config'||!(file instanceof Blob)||!fileId)throw Error('Neplatný zápis do trezoru.');
  const start=epoch,k=key,fileKey='file:'+fileId;
  const [record,original]=await Promise.all([vault.sealJSON(k,id,value),encryptFile(k,fileKey,file)]);
  if(start!==epoch||!key)throw Error('Trezor byl zamčen.');
  await transaction('readwrite',s=>{s.put(original,fileKey);return s.put(record,id);});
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
 async function fileUsage(){
  if(!key)throw Error('Trezor je zamčen.');
  const start=epoch;
  const files=await new Promise((resolve,reject)=>{
   const tx=db.transaction('records','readonly'),req=tx.objectStore('records').openCursor(IDBKeyRange.bound('file:','file:\uffff')),items=[];
   req.onsuccess=()=>{const c=req.result;if(!c)return;const v=c.value;items.push({id:String(c.key).slice(5),bytes:v.bytes??JSON.stringify(v).length});c.continue()};
   tx.oncomplete=()=>resolve(items);tx.onabort=()=>reject(tx.error);tx.onerror=()=>reject(tx.error);
  });
  if(start!==epoch||!key)throw Error('Trezor byl zamčen.');
  return {files,bytes:files.reduce((n,f)=>n+f.bytes,0)};
 }
 async function removeFile(id){
  if(!key)throw Error('Trezor je zamčen.');
  await transaction('readwrite',s=>s.delete('file:'+id));
 }
 async function exportBackup(){
  if(!key)throw Error('Trezor je zamčen.');
  const start=epoch,k=key;
  const snapshot=await new Promise((resolve,reject)=>{
   const tx=db.transaction('records','readonly'),req=tx.objectStore('records').openCursor();
   const records=[];
   let config,size=0,tooLarge=false;
   req.onsuccess=()=>{
    const cursor=req.result;
    if(!cursor)return;
    if(cursor.key==='config')config=cursor.value;
    if(isBackupRecord(cursor.key)){
     size+=JSON.stringify(cursor.value).length;
     if(size>backupLimit){tooLarge=true;tx.abort();return;}
     records.push([cursor.key,cursor.value]);
    }
    cursor.continue();
   };
   tx.oncomplete=()=>resolve({config,records});
   tx.onabort=()=>reject(tooLarge?Error('Záloha přesahuje 128 MiB.'):tx.error||Error('Čtení zálohy bylo přerušeno.'));
  });
  const result=await encodeBackup(k,snapshot.config,snapshot.records);
  if(start!==epoch||!key)throw Error('Trezor byl zamčen.');
  return result;
 }
 async function restoreBackup(file,password){
  if(await get('config'))throw Error('Obnovu lze provést pouze do prázdného trezoru.');
  const restored=await decodeBackup(file,password);
  await transaction('readwrite',s=>{
   const request=s.add(restored.config,'config');
   for(const [id,value] of restored.records)s.add(value,id);
   return request;
  });
  key=restored.key;epoch++;
 }
 return {exportBackup,restoreBackup,fileUsage,enableBiometric,unlockBiometric,disableBiometric,hasBiometric:async()=>!!(await get('config'))?.biometric,writeFile,writeWithFile,readFile,removeFile,exists:async()=>!!await get('config'),setup,unlock,lock,write,writeMany,read,isUnlocked:()=>!!key,close(){lock();db.close()}};
}
