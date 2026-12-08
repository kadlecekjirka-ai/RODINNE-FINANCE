let statementSyncBusy=false;
let statementSessionToken='';

async function statementRequest(token,body){
 if(!token||window.rfAuthToken()!==token||!window.rfVaultStore.isUnlocked())throw Error('Přihlášení se změnilo.');
 const response=await fetch(window.rfApiOrigin+'/sync/statement-months',{
  method:body===undefined?'GET':'POST',cache:'no-store',signal:AbortSignal.timeout(20000),
  headers:{Authorization:'Bearer '+token,...(body===undefined?{}:{'Content-Type':'application/json'})},
  ...(body===undefined?{}:{body:JSON.stringify(body)}),
 });
 if(!response.ok)throw Error('Evidenci výpisů nelze synchronizovat (HTTP '+response.status+').');
 if(window.rfAuthToken()!==token||!window.rfVaultStore.isUnlocked())throw Error('Přihlášení se změnilo.');
 return response.json();
}

async function statementIdentity(){
 const token=window.rfAuthToken();
 if(token===statementSessionToken&&db.statementMonths)return db.statementMonths;
 return statementRequest(token);
}

async function syncStatementMonths(){
 const token=window.rfAuthToken();
 if(pdfSaving||statementSyncBusy||!window.rfApiOrigin||!token||!navigator.onLine||!window.rfVaultStore.isUnlocked()||window.rfInitializingSync)return;
 statementSyncBusy=true;
 try{
  let remote=await statementRequest(token);
  const ownScope=record=>record.household===remote.household&&record.user===remote.user;
  const pending=[...new Set((db.pendingStatementMonths||[]).filter(ownScope).map(record=>record.month))];
  if(pending.length){
   for(let start=0;start<pending.length;start+=100)await statementRequest(token,pending.slice(start,start+100));
   remote=await statementRequest(token);
  }
  const confirmed=new Set(pending.filter(month=>remote.months[month]?.includes(remote.user)));
  const remaining=(db.pendingStatementMonths||[]).filter(record=>!ownScope(record)||!confirmed.has(record.month));
  statementSessionToken=token;
  if(JSON.stringify(remote)!==JSON.stringify(db.statementMonths)||confirmed.size){
   db.statementMonths=remote;
   db.pendingStatementMonths=remaining;
   await window.rfVaultState.write('rf1',db);
  }
  if(page==='Přehled'&&!window.rfWorkBusy?.()&&($('statementStatus')?.textContent!==statementStatusText()||(!manualOverviewPeriod&&anchor.slice(0,7)!==automaticOverviewMonth())))render();
 }catch{
  // The encrypted queue remains available after interruptions and on the next launch.
 }finally{statementSyncBusy=false;}
}

window.addEventListener('online',syncStatementMonths);
setInterval(syncStatementMonths,15000);
void syncStatementMonths();
