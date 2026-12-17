export const defaultCategories = ['Bydlení','Potraviny','Automobily','Energie','Děti','Zdraví','Dovolená','Předplatné','Dům a zahrada','Ostatní'];

export function sharedExpense(e, vehicleFields=()=>({})){
 return {
  id:e.id,amount:e.amount,date:e.date,cat:e.cat??'',note:e.note??'',type:e.type??'',person:e.person??'',
  ...(e.necessity?{necessity:e.necessity}:{}),
  ...(e.receiptId?{receiptId:e.receiptId}:{}),
  ...(/^[a-f0-9]{64}$/.test(e.bankCode||'')?{bankCode:e.bankCode}:{}),
  ...vehicleFields(e),
 };
}

const lists=['categories','budgets','plans','shopping'];
const uuid=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
const digest=/^[a-f0-9]{64}$/;
function canonical(value){
 if(Array.isArray(value))return value.map(canonical);
 if(value&&typeof value==='object')return Object.fromEntries(Object.keys(value).sort().map(key=>[key,canonical(value[key])]));
 return value;
}
const equal=(a,b)=>JSON.stringify(canonical(a))===JSON.stringify(canonical(b));
const cents=rows=>rows.reduce((total,row)=>total+Math.round(row.amount*100),0);
const amount=total=>new Intl.NumberFormat('cs-CZ',{style:'currency',currency:'CZK'}).format(total/100);

async function readRows(call,path,limit){
 const records=new Map();
 let after='';
 for(;;){
  const page=await call(path+'?after='+encodeURIComponent(after));
  if(!Array.isArray(page)||page.length>limit)throw Error('Cloud vrátil neplatný seznam. Zkuste to znovu.');
  for(const row of page){
   if(!row||!uuid.test(row.id)||row.id<=after||!Number.isSafeInteger(row.version)||row.version<1||
      ![0,1,false,true].includes(row.deleted)||row.data?.id!==row.id)throw Error('Cloud vrátil neplatný záznam.');
   records.set(row.id,row);after=row.id;
  }
  if(page.length<limit)return records;
 }
}

async function readImportHistory(call){
 const seen=[];
 let after='';
 for(;;){
  const page=await call('/sync/import-seen?after='+encodeURIComponent(after));
  if(!Array.isArray(page)||page.length>1000)throw Error('Cloud vrátil neplatnou historii importu.');
  for(const entry of page){
   if(typeof entry!=='string'||!/^seen:[a-f0-9]{64}$/.test(entry)||entry<=after)throw Error('Cloud vrátil neplatnou historii importu.');
   seen.push(entry.slice(5));after=entry;
  }
  if(page.length<1000)return seen;
 }
}

function expectedRows(local,remote,section,fingerprint,similar){
 const expected=new Map([...remote.values()].filter(row=>!row.deleted).map(row=>[row.id,row.data]));
 const commonKeys=new Map();
 const similarKeys=new Map();
 for(const entry of expected.values()){
  const key=fingerprint(entry);
  if(key){
   if(commonKeys.has(key)&&commonKeys.get(key)!==entry.id)throw Error(section+': duplicitní záznamy v cloudu.');
   commonKeys.set(key,entry.id);
  }
  const likeness=similar?.(entry);
  if(likeness)similarKeys.set(likeness,entry.id);
 }
 const uploads=[];
 const ids=new Set();
 for(const entry of local){
  if(!uuid.test(entry.id)||ids.has(entry.id))throw Error(section+': některé místní záznamy mají neplatný nebo opakovaný identifikátor.');
  ids.add(entry.id);
  const old=remote.get(entry.id);
  if(old&&(old.deleted||!equal(old.data,entry)))throw Error(section+': místní záznam se liší od cloudového. Přenos neprovedl přepis.');
  const key=fingerprint(entry);
  if(key&&commonKeys.has(key)&&commonKeys.get(key)!==entry.id)throw Error(section+': stejný doklad nebo transakce má dva identifikátory. Přenos je pozastaven.');
  if(!old&&similarKeys.has(similar?.(entry)))throw Error(section+': v cloudu už je podobný výdaj. Ověřte ho před opakováním přenosu.');
  if(key)commonKeys.set(key,entry.id);
  if(!old){uploads.push(entry);expected.set(entry.id,entry);}
 }
 return {expected,uploads};
}

function mergeByKey(local,cloud,key,label){
 const result=new Map(cloud.map(row=>[key(row),row]));
 for(const row of local){
  const id=key(row);
  if(result.has(id)&&!equal(result.get(id),row))throw Error('Nastavení: rozdílná místní a cloudová hodnota ('+label+'). Přenos neprovedl přepis.');
  result.set(id,row);
 }
 return [...result.values()];
}

function settingsPlan(local,cloud){
 const categories=local.categories;
 const merged={};
 for(const name of lists){
  const row=cloud[name];
  const own=local[name];
  if(!row){merged[name]={data:own,version:0,write:true};continue;}
  const remote=JSON.parse(row.data);
  let data;
  if(name==='categories'){
   data=equal(categories,defaultCategories)?remote:[...new Set([...remote,...categories])];
  }else if(name==='budgets'){
   data=Object.fromEntries(mergeByKey(Object.entries(own),Object.entries(remote),item=>item[0],'rozpočty'));
  }else data=mergeByKey(own,remote,item=>item.id,name==='plans'?'plánované platby':'nákupy');
  merged[name]={data,version:row.version,write:!equal(data,remote)};
 }
 return merged;
}

function verifyRows(expected,actual,section){
 const visible=[...actual.values()].filter(row=>!row.deleted);
 if(visible.length!==expected.size||visible.some(row=>!expected.has(row.id)||!equal(expected.get(row.id),row.data))){
  throw Error(section+': cloudová kontrola nesouhlasí. Záznamy v telefonu jsou zachovány. Zkuste synchronizaci znovu.');
 }
 return visible;
}

function checkReceiptFile(file,receipt){
 if(!file?.size||file.size>10000000||!['image/jpeg','image/png','image/webp','application/pdf'].includes(file.type)){
  throw Error('Účtenka „'+receipt.shop+'“ nemá dostupný podporovaný soubor do 10 MB. Spusťte první přenos z telefonu s originálem.');
 }
}
export async function fileDigest(file){
 return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',await file.arrayBuffer())),n=>n.toString(16).padStart(2,'0')).join('');
}
async function verifiedFile(readFile,receipt){
 const file=await readFile(receipt.id);
 checkReceiptFile(file,receipt);
 if(await fileDigest(file)!==receipt.hash)throw Error('Kontrolní součet účtenky „'+receipt.shop+'“ nesouhlasí.');
 return file;
}

// Only create records or update lists with an explicit version. Stable IDs plus
// a fresh preflight make a retry safe even when the last response was lost.
export async function initializeHousehold({call,local,readFile,assertCurrent,status=()=>{},clean=sharedExpense,confirmTransfer=()=>true}){
 const household=(await call('/me')).household_id;
 if(typeof household!=='string'||!household)throw Error('Domácnost se nepodařilo ověřit.');
 status('Kontroluji obsah cloudu…');
 const endpoints=['/sync/expenses','/sync/receipts','/sync/settings'];
 const readCloud=()=>Promise.all([readRows(call,endpoints[0],200),readRows(call,endpoints[1],100),call(endpoints[2])]);
 const [[remoteExpenses,remoteReceipts,remoteSettings],cloudSeen]=await Promise.all([readCloud(),readImportHistory(call)]);
 const localExpenses=local.expenses.map(expense=>clean(expense));
 if(localExpenses.some(e=>!Number.isFinite(e.amount)||e.amount<=0||!/^\d{4}-\d{2}-\d{2}$/.test(e.date)))throw Error('Některý výdaj má neplatnou částku nebo datum.');
 const expenses=expectedRows(localExpenses,remoteExpenses,'Výdaje',e=>e.bankCode,
  e=>e.bankCode?undefined:JSON.stringify([e.date,Math.round(e.amount*100),e.note.trim().toLowerCase(),e.person.trim().toLowerCase()]));
 const localReceipts=[];
 for(const receipt of local.receipts||[]){
  if(receipt.hash){localReceipts.push(receipt);continue;}
  const file=await readFile(receipt.id);
  if(!file){localReceipts.push(receipt);continue;}
  checkReceiptFile(file,receipt);
  if(remoteReceipts.has(receipt.id)&&!remoteReceipts.get(receipt.id).data.hash){
   throw Error('Starší cloudová účtenka „'+receipt.shop+'“ nemá identifikovaný originál. Přenos neprovedl přepis.');
  }
  localReceipts.push({...receipt,hash:await fileDigest(file)});
 }
 const receipts=expectedRows(localReceipts,remoteReceipts,'Účtenky',r=>r.hash);
 const knownImportKeys=new Set(cloudSeen);
 if(expenses.uploads.some(row=>row.bankCode&&knownImportKeys.has(row.bankCode))){
  throw Error('Historie cloudu už obsahuje bankovní transakci, která v aktivních výdajích chybí. Přenos neobnovil dříve zpracovanou transakci.');
 }
 const settings=settingsPlan(local,remoteSettings);
 const files=[...receipts.expected.values()].filter(r=>r.hash&&!remoteReceipts.get(r.id)?.storage_key);
 for(const receipt of files){
  if(!digest.test(receipt.hash))throw Error('Účtenka má neplatný kontrolní součet.');
  await verifiedFile(readFile,receipt);
 }
 const expected=[...expenses.expected.values()];
 const remote=[...remoteExpenses.values()].filter(row=>!row.deleted).map(row=>row.data);
 if(remote.some(row=>!Number.isFinite(row.amount)||row.amount<=0))throw Error('Cloud obsahuje výdaj s neplatnou částkou.');
 const expectedSeen=new Set([...cloudSeen,...(local.pdfSeen||[]).filter(key=>digest.test(key)),...expected.map(row=>row.bankCode).filter(key=>digest.test(key))]);
 const newSeen=[...expectedSeen].filter(key=>!knownImportKeys.has(key));
 if(!await confirmTransfer({localCount:localExpenses.length,cloudCount:remote.length,cloudAmount:amount(cents(remote)),
  expectedCount:expected.length,expectedAmount:amount(cents(expected)),receiptCount:receipts.expected.size}))return null;
 let done=0;
 const tasks=expenses.uploads.length+receipts.uploads.length+files.length+lists.filter(name=>settings[name].write).length+Math.ceil(newSeen.length/100);
 async function write(label,path,data){
  assertCurrent();status(label+' '+(++done)+' / '+tasks+'…');
  await call(path,data);
 }
 for(const data of expenses.uploads)await write('Nahrávám výdaje',endpoints[0],{id:data.id,version:0,deleted:false,data});
 for(const data of receipts.uploads)await write('Nahrávám účtenky',endpoints[1],{id:data.id,version:0,deleted:false,data});
 for(const receipt of files)await write('Nahrávám soubory účtenek','/receipt-file/'+receipt.id,await verifiedFile(readFile,receipt));
 for(const name of lists){
  const {data,version,write:changed}=settings[name];
  if(changed)await write('Synchronizuji seznamy',endpoints[2],{entity:name,version,data});
 }
 for(let start=0;start<newSeen.length;start+=100)await write('Synchronizuji historii importu','/sync/import-seen',newSeen.slice(start,start+100));
 status('Ověřuji výdaje, účtenky a seznamy v cloudu…');
 const [[afterExpenses,afterReceipts,afterSettings],afterSeen]=await Promise.all([readCloud(),readImportHistory(call)]);
 const verifiedSeen=new Set(afterSeen);
 if([...expectedSeen].some(key=>!verifiedSeen.has(key)))throw Error('Kontrola historie importu nesouhlasí.');
 const expenseRows=verifyRows(expenses.expected,afterExpenses,'Výdaje');
 const receiptRows=verifyRows(receipts.expected,afterReceipts,'Účtenky');
 const total=cents(expenseRows.map(row=>row.data));
 if(total!==cents(expected))throw Error('Celková částka výdajů v cloudu nesouhlasí.');
 if(receiptRows.some(row=>row.data.hash&&!row.storage_key))throw Error('V cloudu chybí soubor účtenky.');
 for(const name of lists){
  if(!afterSettings[name]||!equal(JSON.parse(afterSettings[name].data),settings[name].data))throw Error('Kontrola nastavení v cloudu nesouhlasí.');
 }
 const localById=new Map(local.expenses.map(e=>[e.id,e]));
 const db={...local,pdfSeen:[...new Set([...(local.pdfSeen||[]),...afterSeen])],expenses:expenseRows.map(row=>({...localById.get(row.id),...row.data})),receipts:receiptRows.map(row=>row.data)};
 const settingsBase={};
 for(const name of lists){
  db[name]=JSON.parse(afterSettings[name].data);
  settingsBase[name]={version:afterSettings[name].version,data:db[name]};
 }
 assertCurrent();
 return {household,db,expenseBase:Object.fromEntries(afterExpenses),receiptBase:Object.fromEntries(afterReceipts),
  settingsBase,count:expenseRows.length,total:amount(total),receiptCount:receiptRows.length};
}
