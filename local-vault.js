// Cryptographic primitives only; persistence integration is separate.
export const vault = (() => {
 const enc=new TextEncoder(),dec=new TextDecoder();
 const random=n=>crypto.getRandomValues(new Uint8Array(n));
 const b64=b=>{let s='';for(let i=0;i<b.length;i+=8192)s+=String.fromCharCode(...b.subarray(i,i+8192));return btoa(s)};
 const bytes=s=>Uint8Array.from(atob(s),c=>c.charCodeAt(0));
 const aad=id=>enc.encode('rodinne-finance:v1:'+id);
 async function derive(password,salt){
  if(typeof password!=='string'||password.length<12)throw Error('Heslo musí mít alespoň 12 znaků.');
  const material=await crypto.subtle.importKey('raw',enc.encode(password),'PBKDF2',false,['deriveKey']);
  return crypto.subtle.deriveKey({name:'PBKDF2',hash:'SHA-256',salt,iterations:600000},material,{name:'AES-GCM',length:256},false,['encrypt','decrypt']);
 }
 async function seal(key,id,data){
  const iv=random(12);
  const cipher=await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:aad(id),tagLength:128},key,data);
  return {v:1,iv:b64(iv),cipher:b64(new Uint8Array(cipher))};
 }
 async function open(key,id,record){
  if(record?.v!==1)throw Error('Nepodporovaný formát trezoru.');
  const iv=bytes(record.iv);if(iv.length!==12)throw Error('Neplatný IV.');
  return new Uint8Array(await crypto.subtle.decrypt({name:'AES-GCM',iv,additionalData:aad(id),tagLength:128},key,bytes(record.cipher)));
 }
 async function create(password){
  const salt=random(32),wrapping=await derive(password,salt),raw=random(32);
  try{
   const key=await importDataKey(raw);
   return {key,config:{v:2,salt:b64(salt),wrapped:await seal(wrapping,'password-key',raw),check:await seal(key,'check',enc.encode('RF-VAULT-1'))}};
  }finally{raw.fill(0)}
 }
 const importDataKey=raw=>crypto.subtle.importKey('raw',raw,'AES-GCM',false,['encrypt','decrypt']);
 async function unwrapPassword(password,config){
  if(config?.v!==2)throw Error('Nepodporovaný formát klíče.');
  const salt=bytes(config.salt);if(salt.length!==32)throw Error('Neplatná sůl.');
  const raw=await open(await derive(password,salt),'password-key',config.wrapped);
  if(raw.length!==32){raw.fill(0);throw Error('Neplatný klíč.');}return raw;
 }
 async function unlock(password,config){
  if(config?.v===2){const raw=await unwrapPassword(password,config);try{const key=await importDataKey(raw);if(dec.decode(await open(key,'check',config.check))!=='RF-VAULT-1')throw Error('Neplatný trezor.');return key;}finally{raw.fill(0)}}
  if(config?.v!==1)throw Error('Nepodporovaný trezor.');
  const salt=bytes(config.salt);if(salt.length!==32)throw Error('Neplatná sůl.');
  const key=await derive(password,salt);
  if(dec.decode(await open(key,'check',config.check))!=='RF-VAULT-1')throw Error('Neplatný trezor.');
  return key;
 }
 return {create,unlock,unwrapPassword,importDataKey,seal,open,sealJSON:(key,id,value)=>seal(key,id,enc.encode(JSON.stringify(value))),openJSON:async(key,id,value)=>JSON.parse(dec.decode(await open(key,id,value)))};
})();
