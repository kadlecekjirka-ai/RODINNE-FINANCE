// Async state persistence with serialized writes. Not a localStorage polyfill.
const allowed=new Set(['rf1','rf-auth-v1','rf-auth-profile-v1','rf-sync-v1','rf-settings-v1','rf-receipt-sync-v1','rf-conflict-backup-v1']);
export function createVaultState(store){
 let tail=Promise.resolve(),accepting=true;const failures=new Map();
 const check=id=>{if(!allowed.has(id))throw Error('Neznámý typ záznamu.');if(!accepting||!store.isUnlocked())throw Error('Trezor je zamčen.');};
 function write(id,value,fileId,file){
  check(id);
  const snapshot=structuredClone(value);
  const job=tail.then(async()=>{try{await (file?store.writeWithFile(id,snapshot,fileId,file):store.write(id,snapshot));failures.delete(id)}catch(e){failures.set(id,e);throw e}});
  tail=job.catch(()=>{});
  return job;
 }
 function writeMany(values,expectedState){
  const ids=Object.keys(values);
  if(!ids.length)return Promise.resolve();
  ids.forEach(check);
  const snapshot=structuredClone(values);
  const job=tail.then(async()=>{
   try{await store.writeMany(snapshot,expectedState);ids.forEach(id=>failures.delete(id));}
   catch(error){if(error?.name!=='VaultSnapshotChanged')ids.forEach(id=>failures.set(id,error));throw error;}
  });
  tail=job.catch(()=>{});
  return job;
 }
 async function read(id){check(id);await tail;check(id);return store.read(id);}
 async function lock(){accepting=false;await tail;if(failures.size){accepting=true;throw Error('Některé změny nebyly uloženy. Opakujte zápis před zamknutím.')}store.lock();}
 return {read,write,writeMany,remove:id=>write(id,null),lock};
}
