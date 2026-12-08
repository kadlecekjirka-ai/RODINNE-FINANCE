import {migrateLegacyVault} from './legacy-vault.js';
import {openVaultStore} from './vault-store.js';
import {requestVaultUnlock} from './vault-screen.js';
import {createVaultState} from './vault-state.js';
// Entry point for the future encrypted application shell.
export async function bootstrapVault(startApplication){
 if(typeof startApplication!=='function')throw Error('Chybí inicializace aplikace.');
 let store;
 try{
  store=await openVaultStore();
  const firstVault=!(await store.exists());
  await requestVaultUnlock(store);
  const state=createVaultState(store);
  const initial=await migrateLegacyVault(state,store,await state.read('rf1'));
  await startApplication({state,store,initial,firstVault});
 }catch(error){
  store?.close();
  document.body.replaceChildren();
  const message=document.createElement('p');
  message.textContent='Zabezpečené úložiště nelze inicializovat. Zkontrolujte otevřené karty a obnovte stránku. '+error.message;
  document.body.append(message);
  throw error;
 }
}
