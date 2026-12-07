const stateIds = ['rf1','rf-sync-v1','rf-settings-v1','rf-receipt-sync-v1','rf-conflict-backup-v1'];
const legacyDatabase = 'rf-receipts';

function openLegacy() {
 return new Promise((resolve,reject) => {
  const request = indexedDB.open(legacyDatabase);
  request.onsuccess = () => resolve(request.result);
  request.onerror = () => reject(request.error);
  request.onupgradeneeded = () => request.result.createObjectStore('files');
 });
}

function readLegacy(db, action) {
 return new Promise((resolve,reject) => {
  const request = action(db.transaction('files','readonly').objectStore('files'));
  request.onsuccess = () => resolve(request.result);
  request.onerror = () => reject(request.error);
 });
}

function eraseLegacyFiles() {
 return new Promise((resolve,reject) => {
  const request = indexedDB.deleteDatabase(legacyDatabase);
  request.onsuccess = resolve;
  request.onerror = () => reject(request.error);
  request.onblocked = () => reject(Error('Zavřete starší otevřené karty Rodinných financí.'));
 });
}

export async function migrateLegacyVault(state, store, initial) {
 const legacy = localStorage.getItem('rf1');
 if (!legacy) return initial;
 if (initial && !initial.legacyMigrationComplete) {
  throw Error('Byla nalezena starší data vedle existujícího trezoru. Automatické sloučení vyžaduje ruční kontrolu.');
 }
 const source = JSON.parse(legacy);
 if (!source || !Array.isArray(source.expenses) || !Array.isArray(source.categories)) {
  throw Error('Starší data nelze přečíst.');
 }
 if (!initial) {
  const old = await openLegacy();
  try {
   for (const id of new Set((source.receipts || []).map(receipt => receipt.id))) {
    const file = await readLegacy(old, files => files.get(id));
    if (file instanceof Blob) await store.writeFile(id,file);
   }
  } finally {old.close();}
  for (const id of stateIds.slice(1)) {
   const value = localStorage.getItem(id);
   if (value !== null) await state.write(id, JSON.parse(value));
  }
  initial = {...source,legacyMigrationComplete:true};
  await state.write('rf1',initial);
 }
 if (localStorage.getItem('rf1') !== legacy) throw Error('Starší data se změnila. Zavřete ostatní karty.');
 await eraseLegacyFiles();
 for (const id of [...stateIds.slice(1),'rf-auth-v1','rf1']) localStorage.removeItem(id);
 return initial;
}
