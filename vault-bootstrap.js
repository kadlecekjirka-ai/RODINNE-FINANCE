import {openVaultStore} from './vault-store.js';
import {requestVaultUnlock} from './vault-screen.js';
import {createVaultState} from './vault-state.js';
// Entry point for the future encrypted application shell.
export async function bootstrapVault(startApplication){
 if(typeof startApplication!=='function')throw Error('Chybí inicializace aplikace.');
 let store;
 try{
  store=await openVaultStore();
  await requestVaultUnlock(store);
  const state=createVaultState(store);
  const initial=await state.read('rf1');
  await startApplication({state,store,initial});
 }catch(error){
  store?.close();
  document.body.replaceChildren();
  const message=document.createElement('p');
  message.textContent='Zabezpečené úložiště nelze inicializovat. Aplikace nebyla spuštěna. Obnovte stránku a zkuste to znovu.';
  document.body.append(message);
  throw error;
 }
}
