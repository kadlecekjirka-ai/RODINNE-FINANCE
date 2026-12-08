import assert from 'node:assert/strict';
import test from 'node:test';
import 'fake-indexeddb/auto';
import {openVaultStore} from '../vault-store.js';
import {createVaultState} from '../vault-state.js';
const password='offline-vault-password-185';
const receiptId='8072beef-9427-400f-a2f0-c11371c8dffe';

function clearVault(){
 return new Promise((resolve,reject)=>{
  const request=indexedDB.deleteDatabase('rf-encrypted-v1');
  request.onsuccess=resolve;
  request.onerror=()=>reject(request.error);
  request.onblocked=()=>reject(Error('Open test vault'));
 });
}

test('encrypted IndexedDB survives restart; backup restores receipts without a session',async()=>{
 const store=await openVaultStore();
 const state=createVaultState(store);
 await store.setup(password);
 const value={expenses:[{note:'TEST PRIVATE MEMO',amount:250}],receipts:[{id:receiptId}]};
 const file=new File(['PDF CONTENT PRIVATE'],'receipt.pdf',{type:'application/pdf',lastModified:12});
 await state.write('rf1',value,receiptId,file);
 await state.write('rf-auth-v1','TEST PRIVATE SESSION');
 await state.write('rf-sync-v1',{household:'family',base:{}});
 await assert.rejects(state.writeMany({rf1:{expenses:[]},'rf-sync-v1':null},JSON.stringify({expenses:[]})),/jiná karta/);
 assert.deepEqual(await state.read('rf1'),value);
 assert.deepEqual(await state.read('rf-sync-v1'),{household:'family',base:{}});

 const exportFile=await store.exportBackup();
 const serialized=await exportFile.text();
 assert.doesNotMatch(serialized,/TEST PRIVATE|receipt\.pdf|PDF CONTENT PRIVATE|biometric|rf-auth-v1/);
 await assert.rejects(store.restoreBackup(exportFile,password),/prázdného/);
 await state.lock();
 await assert.rejects(state.read('rf1'),/zamčen/);
 await assert.rejects(store.exportBackup(),/zamčen/);
 store.close();

 const reopened=await openVaultStore();
 await assert.rejects(reopened.unlock('wrong-vault-password'));
 await reopened.unlock(password);
 assert.deepEqual(await reopened.read('rf1'),value);
 reopened.close();
 await clearVault();

 const restored=await openVaultStore();
 const tampered=JSON.parse(serialized);
 tampered.records[0][1].cipher='AAAA';
 await assert.rejects(restored.restoreBackup(new Blob([JSON.stringify(tampered)]),password));
 await assert.rejects(restored.restoreBackup(exportFile,'wrong-vault-password'));
 assert.equal(await restored.exists(),false);
 await restored.restoreBackup(exportFile,password);
 assert.deepEqual(await restored.read('rf1'),value);
 assert.deepEqual(await restored.read('rf-sync-v1'),{household:'family',base:{}});
 assert.equal(await restored.read('rf-auth-v1'),undefined);
 const copy=await restored.readFile(receiptId);
 assert.equal(copy.name,file.name);
 assert.equal(copy.type,file.type);
 assert.equal(copy.lastModified,file.lastModified);
 assert.equal(await copy.text(),await file.text());
 restored.close();
 await clearVault();
});

test('WebAuthn PRF enrollment, credential binding, unlock and password fallback',async()=>{
 const store=await openVaultStore();
 const rawId=new Uint8Array([5,12,39]).buffer;
 const prf=crypto.getRandomValues(new Uint8Array(32));
 let returnedId=rawId, unlocked=true;
 const previous=Object.getOwnPropertyDescriptor(navigator,'credentials');
 const previousWindow=Object.getOwnPropertyDescriptor(globalThis,'window');
 Object.defineProperty(globalThis,'window',{configurable:true,value:{PublicKeyCredential:class {}}});
 Object.defineProperty(navigator,'credentials',{configurable:true,value:{
  async create({publicKey}){
   assert.equal(publicKey.authenticatorSelection.userVerification,'required');
   return {rawId};
  },
  async get({publicKey}){
   assert.equal(publicKey.userVerification,'required');
   assert.equal(publicKey.allowCredentials[0].id.byteLength,rawId.byteLength);
   return unlocked ? {rawId:returnedId,getClientExtensionResults:()=>({prf:{results:{first:prf.slice().buffer}}})} : null;
  },
 }});
 try{
  await store.setup(password);
  await store.write('rf1',{value:185});
  await store.enableBiometric(password);
  store.lock();
  returnedId=new Uint8Array([5,12,40]).buffer;
  await assert.rejects(store.unlockBiometric());
  assert.equal(store.isUnlocked(),false);
  unlocked=false;
  await assert.rejects(store.unlockBiometric());
  await store.unlock(password);
  store.lock();
  returnedId=rawId;
  unlocked=true;
  await store.unlockBiometric();
  assert.deepEqual(await store.read('rf1'),{value:185});
  await store.disableBiometric(password);
  assert.equal(await store.hasBiometric(),false);
 }finally{
  store.close();
  await clearVault();
  if(previous)Object.defineProperty(navigator,'credentials',previous);else delete navigator.credentials;
  if(previousWindow)Object.defineProperty(globalThis,'window',previousWindow);else delete globalThis.window;
 }
});
