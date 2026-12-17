(()=>{if(!window.rfApiOrigin)return;const api=window.rfApiOrigin,key='rf-sync-v1';let busy=false;const el=document.createElement('div');document.getElementById('rfAdvancedControls').append(el);const btn=document.createElement('button'),status=document.createElement('span');btn.textContent='Zapnout / synchronizovat výdaje';el.append(btn,status);const msg=s=>status.textContent=' · '+s;const {sharedExpense,initializeHousehold}=window.rfHouseholdSync;
const clean=e=>sharedExpense(e,window.rfVehicles?.vehicleFields);
const withVehicles=path=>path.startsWith('/sync/expenses?')?path+'&vehicle=1&necessity=1':path;
const wire=data=>data.cat===window.rfVehicles.automobileCategory?{...data,subcategory:data.subcategory||'',vehicle:data.vehicle||''}:data;
let activationStatus=document.createElement('span');
activationStatus.setAttribute('role','status');
const activation=document.createElement('button');
activation.type='button';activation.textContent='První synchronizace domácnosti';
const activationPanel=document.createElement('div');
activationPanel.append(activation,activationStatus);
el.before(activationPanel);
const activationMessage=value=>activationStatus.textContent=' · '+value;

async function startHousehold(){
 if(window.rfInitializingSync)return;
 if(!navigator.onLine){activationMessage('Připojte telefon k internetu a zkuste znovu.');return;}
 const token=window.rfAuthToken();
 if(!token){activationMessage('Přihlaste se k účtu ve správné domácnosti.');return;}
 if(busy||window.rfReceiptSyncBusy?.()||window.rfSettingsSyncBusy?.()||window.rfWorkBusy?.()){
  activationMessage('Dokončete rozpracované změny nebo vyčkejte na běžící synchronizaci.');return;
 }
 const previous=db;
 const snapshot=JSON.stringify(previous);
 const main=document.getElementById('main'),nav=document.getElementById('nav');
 const controls=document.getElementById('rfAdvancedControls');
 const cache=controls.querySelector('section');
 const locked=[main,nav,...(cache?[cache]:[])];
 const savedInert=locked.map(node=>node.inert);
 const state=window.rfVaultState;
 const sessionCurrent=()=>{
  if(window.rfAuthToken()!==token||!window.rfVaultStore.isUnlocked())throw Error('Účet nebo trezor se během přenosu změnil.');
 };
 const assertCurrent=()=>{
  sessionCurrent();
  if(snapshot!==JSON.stringify(db))throw Error('Místní data se během přenosu změnila. Zkuste to znovu.');
 };
 async function call(path,body){
  sessionCurrent();
  const file=body instanceof Blob;
  const response=await fetch(api+withVehicles(path),{
   method:body===undefined?'GET':'POST',cache:'no-store',signal:AbortSignal.timeout(20000),
   headers:{Authorization:'Bearer '+token,...(body===undefined?{}:{'Content-Type':file?body.type:'application/json'})},
   ...(body===undefined?{}:{body:file?body:JSON.stringify(body)}),
  });
  if(response.status===401)throw Error('Přihlášení vypršelo. Přihlaste se znovu.');
  if(response.status===409)throw Error('Cloud se během přenosu změnil nebo je právě zaneprázdněný. Přenos můžete zopakovat.');
  if(!response.ok)throw Error('Cloud požadavek odmítl (HTTP '+response.status+').');
  return response.json();
 }
 window.rfInitializingSync=true;activation.disabled=true;locked.forEach(node=>node.inert=true);
 try{
  const keys=['rf-sync-v1','rf-settings-v1','rf-receipt-sync-v1'];
  const old=await Promise.all(keys.map(id=>state.read(id)));
  if(old.every(Boolean)){activationMessage('Domácnost už je nastavená. Použijte běžnou synchronizaci.');return;}
  if(JSON.stringify(await state.read('rf1'))!==snapshot)throw Error('Místní data se změnila. Otevřete aktuální stav v jedné kartě.');
  const bound=new Set(old.filter(Boolean).map(item=>item.household));
  const result=await initializeHousehold({
   call:async(path,body)=>{
    const value=await call(path,body);
    if(path==='/me'&&bound.size&&(bound.size!==1||!bound.has(value.household_id)))throw Error('Telefon je propojený s jinou domácností.');
    return value;
   },
   local:structuredClone(previous),readFile:id=>window.rfVaultStore.readFile(id),assertCurrent,status:activationMessage,clean,
   confirmTransfer:summary=>{
    assertCurrent();
    activationMessage('Cloud: '+summary.cloudCount+' výdajů · '+summary.cloudAmount);
    return confirm('V telefonu: '+summary.localCount+' výdajů. V cloudu: '+summary.cloudCount+' výdajů za '+summary.cloudAmount+'.\nPo spojení: '+summary.expectedCount+' výdajů za '+summary.expectedAmount+' a '+summary.receiptCount+' účtenek. Pokračovat?');
   },
  });
  if(!result){activationMessage('Přenos zrušen.');return;}
  assertCurrent();
  await state.writeMany({
   rf1:result.db,
   'rf-sync-v1':{household:result.household,base:result.expenseBase},
   'rf-settings-v1':{household:result.household,base:result.settingsBase},
   'rf-receipt-sync-v1':{household:result.household,base:result.receiptBase},
  },snapshot);
  db=result.db;
  activationMessage('Ověřeno: '+result.count+' výdajů · '+result.total+' · '+result.receiptCount+' účtenek. Seznamy synchronizovány.');
  window.rfSyncRender?.();
 }catch(error){
  activationMessage((error instanceof TypeError||error.name==='TimeoutError'?'Připojení se přerušilo.':error.message)+' Místní data zůstala v telefonu. První synchronizaci lze zopakovat.');
 }finally{
  locked.forEach((node,index)=>node.inert=savedInert[index]);
  activation.disabled=false;window.rfInitializingSync=false;
 }
}
activation.onclick=startHousehold;
const eq=(a,b)=>JSON.stringify(a)===JSON.stringify(b);const read=async()=>(await window.rfVaultState.read(key)??null);async function sync(enable=false){if(window.rfInitializingSync||busy||!navigator.onLine||!window.rfVaultStore.isUnlocked()||window.rfWorkBusy?.())return;let token=window.rfAuthToken();if(!token){msg('Přihlas se');return}busy=true;try{let state=await read();if(!state){if(enable){busy=false;await startHousehold();}return;}async function call(path,body){if(window.rfAuthToken()!==token)throw Error('Účet se změnil');const r=await fetch(api+withVehicles(path),{cache:'no-store',signal:AbortSignal.timeout(20000),method:body===undefined?'GET':'POST',headers:{Authorization:'Bearer '+token,...(body===undefined?{}:{'Content-Type':'application/json'})},...(body===undefined?{}:{body:JSON.stringify(body)})});if(!r.ok)throw Error(r.status===409?'Konflikt – změny zachovány, synchronizace zastavena':'Server '+r.status);return r.json()}const u=await call('/me');if(state&&state.household!==u.household_id)throw Error('Jiná domácnost');let remote={},after='';for(;;){let rows=await call('/sync/expenses?after='+encodeURIComponent(after));for(const r of rows)remote[r.id]=r;if(rows.length<200)break;after=rows[rows.length-1].id}let snapshot=JSON.stringify(db.expenses),local=Object.fromEntries(db.expenses.map(e=>[e.id,e])),base=state.base;for(const id of new Set([...Object.keys(local),...Object.keys(base),...Object.keys(remote)])){let l=local[id],b=base[id],r=remote[id];let changed=b?(!l?!b.deleted:b.deleted||!eq(clean(l),b.data)):!!l;if(changed&&r&&(!b||r.version!==b.version)){if(l&&!r.deleted&&eq(clean(l),r.data)||!l&&r.deleted){base[id]=r;continue}if(!enable)throw Error('Konflikt výdaje – stiskni synchronizovat pro ruční řešení');const describe=x=>x&&!x.deleted?JSON.stringify(x.data??clean(x),null,2):'Smazaný výdaj';const choice=prompt('Konflikt výdaje:\nMístní: '+describe(l)+'\nServer: '+describe(r)+'\n1 = serverová verze, 2 = místní verze, Zrušit = bez změny');if(!['1','2'].includes(choice))throw Error('Konflikt ponechán bez změny');if(choice==='2'&&r.deleted)throw Error('Smazaný serverový výdaj nelze přepsat; obnov jej jako nový výdaj');if(snapshot!==JSON.stringify(db.expenses))throw Error('Výdaje se změnily');const backupKey='rf-conflict-backup-v1';const backups=(await window.rfVaultState.read(backupKey)??[]);backups.push({time:new Date().toISOString(),household:u.household_id,id,local:l||null,remote:r});await window.rfVaultState.write(backupKey,backups);if(choice==='2'){if(!confirm('Opravdu nahradit serverovou verzi místní?'))throw Error('Konflikt ponechán bez změny');const data=l?clean(l):{id};const result=await call('/sync/expenses',{id,version:r.version,deleted:!l,data:wire(data)});r={id,version:result.version,deleted:l?0:1,data};remote[id]=r;base[id]=r;await window.rfVaultState.write(key,state);}continue}if(changed&&!r&&b)throw Error('Chybí serverový záznam');if(changed){let data=l?clean(l):{id};let result=await call('/sync/expenses',{id,version:b?.version||0,deleted:!l,data:wire(data)});r={id,version:result.version,deleted:l?0:1,data};remote[id]=r;base[id]=r;await window.rfVaultState.write(key,state)}}if(snapshot!==JSON.stringify(db.expenses))throw Error('Výdaje se během synchronizace změnily; opakuji později');if(window.rfAuthToken()!==token)throw Error('Účet se změnil');db.expenses=Object.values(remote).filter(r=>!r.deleted).map(r=>({...local[r.id],receiptId:undefined,bankCode:undefined,subcategory:undefined,vehicle:undefined,...r.data}));for(const e of db.expenses)if(e.cat&&!db.categories.includes(e.cat))db.categories.push(e.cat);await window.rfVaultState.write('rf1',db);state.base=remote;await window.rfVaultState.write(key,state);const pending=[...new Set((db.pdfSeen||[]).filter(h=>/^[a-f0-9]{64}$/.test(h)))];for(let i=0;i<pending.length;i+=100)await call('/sync/import-seen',pending.slice(i,i+100));window.rfSyncRender?.();msg('Synchronizováno '+new Date().toLocaleTimeString('cs-CZ'))}catch(e){msg(e.message)}finally{busy=false}}btn.onclick=()=>sync(true);window.addEventListener('online',()=>sync());setInterval(()=>sync(),30000);sync()})();