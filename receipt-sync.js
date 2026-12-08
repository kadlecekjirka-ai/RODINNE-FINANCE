(()=>{if(!window.rfApiOrigin)return;const api=window.rfApiOrigin,key='rf-receipt-sync-v1';let busy=false;window.rfReceiptSyncBusy=()=>busy;const el=document.createElement('div'),btn=document.createElement('button'),status=document.createElement('span');btn.textContent='Sdílet účtenky / synchronizovat';el.append(btn,status);document.getElementById('rfAdvancedControls').append(el);const msg=s=>status.textContent=' · '+s,eq=(a,b)=>JSON.stringify(a)===JSON.stringify(b);async function call(path,body,token=window.rfAuthToken()){if(!token||token!==window.rfAuthToken())throw Error('Přihlas se');const file=body instanceof Blob;const r=await fetch(api+path,{cache:'no-store',signal:AbortSignal.timeout(20000),method:body===undefined?'GET':'POST',headers:{Authorization:'Bearer '+token,...(body===undefined?{}:{'Content-Type':file?body.type:'application/json'})},...(body===undefined?{}:{body:file?body:JSON.stringify(body)})});if(!r.ok)throw Error(r.status===409?'Konflikt nebo duplicitní účtenka':'Server '+r.status);return path.startsWith('/receipt-file/')&&body===undefined?r.blob():r.json()}window.rfDownloadReceipt=async id=>{const state=(await window.rfVaultState.read(key)??null);if(!state)return null;const u=await call('/me');if(u.household_id!==state.household)throw Error('Jiná domácnost');const blob=await call('/receipt-file/'+id);const hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',await blob.arrayBuffer())),b=>b.toString(16).padStart(2,'0')).join('');const r=(db.receipts||[]).find(x=>x.id===id);if(!r||r.hash!==hash)throw Error('Kontrolní součet nesouhlasí');const bytes=new Uint8Array(await blob.slice(0,12).arrayBuffer());const ext=bytes[0]===37?'pdf':bytes[0]===137?'png':bytes[0]===255?'jpg':'webp';const file=new File([blob],'uctenka-'+id+'.'+ext,{type:ext==='pdf'?'application/pdf':ext==='jpg'?'image/jpeg':'image/'+ext});await receiptFile(id,file);return file};const downloadButton=document.createElement('button'),downloadStatus=document.createElement('span');
downloadButton.type='button';downloadButton.textContent='Stáhnout účtenky do telefonu';
downloadStatus.setAttribute('role','status');
const downloadPanel=document.createElement('div');
downloadPanel.append(downloadButton,downloadStatus);el.after(downloadPanel);
downloadButton.onclick=async()=>{
 if(window.rfInitializingSync||busy)return;
 downloadButton.disabled=true;busy=true;
 let complete=0;
 try{
  if(!navigator.onLine||!window.rfAuthToken())throw Error('Připojte se k internetu a přihlaste se.');
  const receipts=(db.receipts||[]).filter(receipt=>receipt.hash);
  for(const receipt of receipts){
   downloadStatus.textContent=' · Ověřuji soubor '+(complete+1)+' / '+receipts.length+'…';
   const existing=await receiptFile(receipt.id).catch(()=>null);
   if(!existing||await window.rfHouseholdSync.fileDigest(existing)!==receipt.hash){
    if(!await window.rfDownloadReceipt(receipt.id))throw Error('Nejdřív zapněte sdílení účtenek.');
   }
   complete++;
  }
  downloadStatus.textContent=' · V telefonu: '+complete+' souborů účtenek.';
 }catch(error){downloadStatus.textContent=' · Ověřeno '+complete+' souborů. '+error.message+' Stažení můžete zopakovat.';}
 finally{downloadButton.disabled=false;busy=false;}
};
window.rfCleanReceiptCache=async(all=false)=>{
 if(window.rfInitializingSync||busy||window.rfWorkBusy?.())throw Error('Probíhá práce s účtenkami.');
 busy=true;
 try{
 const token=window.rfAuthToken(),state=await window.rfVaultState.read(key),store=window.rfVaultStore;
 if(!token||!state)throw Error('Nejdříve zapněte synchronizaci.');
 const u=await call('/me',undefined,token);if(u.household_id!==state.household)throw Error('Jiná domácnost');
 const usage=await store.fileUsage(),limit=([50,100,250,500].includes(db.cacheMB)?db.cacheMB:100)*1000000;
 let remaining=usage.bytes,removed=0;
 const hash=async blob=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',await blob.arrayBuffer())),b=>b.toString(16).padStart(2,'0')).join('');
 for(const item of usage.files){
 if(!all&&remaining<=limit)break;
 const local=(db.receipts||[]).find(x=>x.id===item.id),base=state.base[item.id];
 if(!local?.hash||!base||base.deleted||!base.storage_key||!eq(local,base.data))continue;
 try{
 const file=await store.readFile(item.id);if(!file||await hash(file)!==local.hash)continue;
 const remote=await call('/receipt-file/'+item.id,undefined,token);if(await hash(remote)!==local.hash)continue;
 if(token!==window.rfAuthToken()||window.rfWorkBusy?.()||!store.isUnlocked()||!eq((db.receipts||[]).find(x=>x.id===item.id),base.data))break;
 const current=await store.readFile(item.id);if(!current||await hash(current)!==local.hash)continue;
 await store.removeFile(item.id);remaining-=item.bytes;removed++;
 }catch{continue}
 }
 return {removed,remaining};
 }finally{busy=false}
};async function sync(enable=false){if(window.rfInitializingSync||busy||!navigator.onLine||!window.rfVaultStore.isUnlocked()||window.rfWorkBusy?.())return;busy=true;try{let state=(await window.rfVaultState.read(key)??null);if(!state&&!enable)return;const token=window.rfAuthToken();if(!token){msg('Přihlas se');return}if(receiptDraft)return;const u=await call('/me',undefined,token);if(state&&state.household!==u.household_id)throw Error('Jiná domácnost');if(!state){if(!confirm('Zapnout sdílení účtenek a originálních souborů?'))return;state={household:u.household_id,base:{}};await window.rfVaultState.write(key,state)}let remote={},after='';for(;;){const rows=await call('/sync/receipts?after='+encodeURIComponent(after),undefined,token);for(const r of rows)remote[r.id]=r;if(rows.length<100)break;after=rows.at(-1).id}let pendingOriginals=0;const snapshot=JSON.stringify(db.receipts||[]),local=Object.fromEntries((db.receipts||[]).map(r=>[r.id,r]));for(const id of new Set([...Object.keys(local),...Object.keys(state.base),...Object.keys(remote)])){const l=local[id],b=state.base[id];let r=remote[id];const changed=b?l?b.deleted||!eq(l,b.data):!b.deleted:!!l;if(changed&&r&&(!b||r.version!==b.version)&&!(l&&!r.deleted&&eq(l,r.data)||!l&&r.deleted))throw Error('Konflikt účtenky – místní změny zachovány');if(changed&&!r&&b)throw Error('Chybí serverová účtenka');if(changed&&!(r&&(l&&!r.deleted&&eq(l,r.data)||!l&&r.deleted))){const data=l||{id};const result=await call('/sync/receipts',{id,version:b?.version||0,deleted:!l,data},token);r=remote[id]={id,data,version:result.version,deleted:l?0:1,storage_key:r?.storage_key};state.base[id]=r;await window.rfVaultState.write(key,state)}if(l&&r&&!r.deleted&&!r.storage_key&&l.hash){const file=await receiptFile(id);if(file){await call('/receipt-file/'+id,file,token);r.storage_key=u.household_id+'/'+id}else pendingOriginals++}}if(snapshot!==JSON.stringify(db.receipts||[])||receiptDraft)throw Error('Účtenky se změnily; opakuji později');if(token!==window.rfAuthToken())throw Error('Účet se změnil');db.receipts=Object.values(remote).filter(r=>!r.deleted).map(r=>r.data);await window.rfVaultState.write('rf1',db);state.base=remote;await window.rfVaultState.write(key,state);if(snapshot!==JSON.stringify(db.receipts))window.rfSyncRender?.();msg(pendingOriginals?'Účtenky synchronizovány, čeká se na '+pendingOriginals+' originálů':'Účtenky synchronizovány')}catch(e){msg(e.message)}finally{busy=false}}btn.onclick=()=>sync(true);window.addEventListener('online',()=>sync());setInterval(()=>sync(),30000);sync()})();