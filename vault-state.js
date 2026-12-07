// Async state persistence with serialized writes. Not a localStorage polyfill.
const allowed=new Set(['rf1','rf-auth-v1','rf-sync-v1','rf-settings-v1','rf-receipt-sync-v1','rf-conflict-backup-v1']);
export function createVaultState(store){
 let tail=Promise.resolve(),accepting=true;
 const check=id=>{if(!allowed.has(id))throw Error('Neznámý typ záznamu.');if(!accepting||!store.isUnlocked())throw Error('Trezor je zamčen.');};
 function write(id,value){
  check(id);
  const snapshot=structuredClone(value);
  const job=tail.then(()=>store.write(id,snapshot));
  tail=job.catch(()=>{});
  return job;
 }
 async function read(id){check(id);await tail;check(id);return store.read(id);}
 async function lock(){accepting=false;await tail;store.lock();}
 return {read,write,remove:id=>write(id,null),lock};
}
