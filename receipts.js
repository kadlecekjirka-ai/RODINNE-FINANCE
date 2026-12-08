async function compressReceipt(file){
 if(!file||!['image/jpeg','image/png','image/webp'].includes(file.type))return file;
 try{
  const canvas=await window.rfReceiptImages.imageCanvas(file,2400);
  const blob=await window.rfReceiptImages.canvasJpeg(canvas);
  return blob.size<file.size?new File([blob],file.name.replace(/\.[^.]+$/,'')+'.jpg',{type:'image/jpeg'}):file;
 }catch{return file;}
}

let receiptDraft=null,receiptSource=null,receiptEditing=null,receiptHash='';
window.rfReceiptBusy=()=>!!(receiptDraft||receiptSource||receiptEditing||window.rfReceiptReading||savingReceipt);window.rfSyncRender=()=>{if(!window.rfReceiptBusy())render()};function cancelReceiptReview(){if(window.rfReceiptReading||savingReceipt)return;receiptDraft=null;receiptSource=null;receiptEditing=null;receiptHash='';receiptPhotos=[];render()}
function receiptVault(){const store=window.rfVaultStore;if(!store?.isUnlocked())throw Error('Trezor je zamčen.');return store}
async function receiptFile(key,value){const store=receiptVault();return value===undefined?store.readFile(key):store.writeFile(key,value)}
function receiptPage(){
 const formats='image/jpeg,image/png,image/webp,.jpg,.jpeg,.png,.webp';
 return '<section><h2>Účtenky</h2>'+
  '<label>Vyfotit účtenku<input type="file" accept="image/*" capture="environment" onchange="receiptPhotoInput(this)"></label>'+
  '<label>Vybrat z galerie<input type="file" accept="'+formats+'" multiple onchange="receiptPhotoInput(this)"></label>'+
  '<label>Nahrát PDF<input type="file" accept="application/pdf,.pdf" onchange="receiptPhotoInput(this)"></label>'+
  '<p>V podporovaných aplikacích můžeš také zvolit Sdílet → Finance. Na iPhonu lze soubor otevřít z galerie nebo ze Souborů.</p>'+
  '<div id="receiptStatus" role="status"></div><div id="receiptPhotos"></div>'+
  (receiptPhotos.length?'<label>Vyfotit další část<input type="file" accept="image/*" capture="environment" onchange="receiptPhotoInput(this,true)"></label><label>Přidat části z galerie<input type="file" accept="'+formats+'" multiple onchange="receiptPhotoInput(this,true)"></label>':'')+
  '<div id="receiptReview"></div></section><section><h2>Archiv a historie cen</h2>'+
  '<input placeholder="Výrobek, obchod, datum" oninput="receiptHistory(this.value)"><div id="receiptHistory">'+receiptHistoryHTML('')+'</div></section>';
}
function receiptHistoryHTML(q){q=q.toLowerCase();return (db.receipts||[]).slice().reverse().filter(r=>JSON.stringify([r.shop,r.date,r.items]).toLowerCase().includes(q)).map(r=>'<details><summary>'+esc(r.date+' · '+r.shop)+' · '+money(r.total)+'</summary>'+r.items.map(i=>line(esc(i.name)+' · '+esc(i.qty+' '+i.unit),money(i.amount)+(i.qty>0?' / '+money(i.amount/i.qty)+' za '+esc(i.unit):''))).join('')+'<button onclick="openReceipt(\''+r.id+'\')">Originál</button> <button onclick="editReceipt(\''+r.id+'\')">Upravit</button> <button onclick="deleteReceipt(\''+r.id+'\')">Smazat</button> <button onclick="linkReceipt(\''+r.id+'\')">Párovat</button></details>').join('')||'<p>Žádné účtenky.</p>'}
function receiptHistory(q){$('receiptHistory').innerHTML=receiptHistoryHTML(q)+priceHistory(q)}
async function openReceipt(id){let f=await receiptFile(id);if(!f&&window.rfDownloadReceipt){try{f=await window.rfDownloadReceipt(id)}catch(e){return alert(e.message)}}if(!f)return alert('Originál není v tomto zařízení.');let u=URL.createObjectURL(f),a=document.createElement('a');a.href=u;a.download=f.name||'uctenka';a.click();setTimeout(()=>URL.revokeObjectURL(u),60000)}
function receiptParse(text){
 const result=window.rfReceiptParser.parseReceiptText(text);
 for(const item of result.items){
  const key=item.name.toLowerCase(),suggestion=suggestVehicleSubcategory(item.name);
  item.cat=db.receiptRules?.[key]||(item.discount?'K upřesnění':suggestion?automobileCategory:
   /prací|šampon|mýdlo|toalet|droger/i.test(item.name)?'Drogerie':
   /hračk/i.test(item.name)?'Děti':
   /^(Lidl|Kaufland|Albert|Penny|Tesco|Billa)$/.test(result.shop)?'Potraviny':'K upřesnění');
  if(item.cat===automobileCategory&&suggestion)item.subcategory=suggestion;
  if(item.discount){
   const previous=result.items[result.items.indexOf(item)-1];
   if(previous){item.cat=previous.cat;item.subcategory=previous.subcategory;item.vehicle=previous.vehicle;}
   else item.uncertain=true;
  }
 }
 return result;
}
const defaultReceipt=()=>({shop:'',date:today(),total:0,pay:'Neznámá',items:[]});

async function receiptWorker(status){
 if(!window.Tesseract)await new Promise((resolve,reject)=>{
  const script=document.createElement('script');
  script.src='./vendor/ocr/tesseract.min.js';script.onload=resolve;
  script.onerror=()=>{script.remove();reject(Error('OCR knihovnu nelze načíst.'));};
  document.head.append(script);
 });
 return Tesseract.createWorker('ces+eng',1,{
  workerPath:'./vendor/ocr/worker.min.js',workerBlobURL:false,
  corePath:new URL('vendor/ocr/tesseract-core-lstm.wasm.js',location.href).href,
  langPath:new URL('vendor/ocr/',location.href).href,cacheMethod:'none',
  logger:message=>status.textContent='Rozpoznávání '+Math.round((message.progress||0)*100)+' %',
 });
}

async function receiptPdfText(file,status){
 const lib=await import('./vendor/pdf/pdf.min.mjs');
 lib.GlobalWorkerOptions.workerSrc='./vendor/pdf/pdf.worker.min.mjs';
 const doc=await lib.getDocument({data:new Uint8Array(await file.arrayBuffer()),isEvalSupported:false,cMapPacked:true,
  cMapUrl:new URL('vendor/pdf/cmaps/',location.href).href,standardFontDataUrl:new URL('vendor/pdf/standard_fonts/',location.href).href,
  wasmUrl:new URL('vendor/pdf/wasm/',location.href).href}).promise;
 let worker,text=[];
 try{
  if(doc.numPages>50)throw Error('Účtenka smí mít nejvýše 50 stran.');
  for(let n=1;n<=doc.numPages;n++){
   const page=await doc.getPage(n),content=await page.getTextContent(),rows=[];
   for(const item of content.items){
    if(!item.str?.trim())continue;
    let row=rows.find(row=>Math.abs(row.y-item.transform[5])<3);
    if(!row){row={y:item.transform[5],items:[]};rows.push(row);}
    row.items.push(item);
   }
   if(rows.length){
    text.push(rows.sort((a,b)=>b.y-a.y).map(row=>row.items.sort((a,b)=>a.transform[4]-b.transform[4]).map(item=>item.str).join(' ')).join('\n'));
   }else{
    worker??=await receiptWorker(status);
    const original=page.getViewport({scale:1});
    const viewport=page.getViewport({scale:Math.min(3,2400/Math.max(original.width,original.height))});
    const canvas=document.createElement('canvas');
    canvas.width=Math.ceil(viewport.width);canvas.height=Math.ceil(viewport.height);
    await page.render({canvas,viewport}).promise;
    text.push((await worker.recognize(canvas)).data.text);
   }
  }
  return text.join('\n');
 }finally{
  try{await worker?.terminate();}finally{await doc.destroy();}
 }
}
const receiptDigest=async file=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',await file.arrayBuffer())),
 byte=>byte.toString(16).padStart(2,'0')).join('');

async function isDuplicateReceiptFile(hash){
 for(const saved of db.receipts||[]){
  if(saved.hash===hash||saved.sourceHash===hash)return true;
  if(!saved.hash){
   const original=await receiptFile(saved.id);
   if(original&&await receiptDigest(original)===hash)return true;
  }
 }
 return false;
}

function receiptPhotoInput(input,append=false){
 const files=[...input.files];input.value='';
 if(files.length)void readReceipt(files,append);
}

function showReceiptPhotos(){
 const panel=$('receiptPhotos');
 if(!panel||!receiptPhotos.length)return;
 panel.innerHTML='<details><summary>Oříznutí a části účtenky ('+receiptPhotos.length+')</summary>'+
  '<p>Seřaď fotografie od horní části účtenky. U překrývajících se částí ořízni opakující se řádky.</p>'+
  receiptPhotos.map((part,index)=>'<fieldset><legend>Část '+(index+1)+'</legend><div data-receipt-preview="'+index+'"></div>'+
   [['top','Nahoře'],['right','Vpravo'],['bottom','Dole'],['left','Vlevo']].map(([key,label])=>
    '<label>'+label+' <input type="range" min="0" max="45" value="'+(part.crop[key]||0)+'" oninput="adjustReceiptPhoto('+index+',\''+key+'\',Number(this.value))"></label>').join('')+
   '<button type="button" onclick="adjustReceiptPhoto('+index+',\'rotation\')">Otočit o 90°</button> '+
   (index?'<button type="button" onclick="moveReceiptPhoto('+index+')">Posunout nahoru</button> ':'')+
   (receiptPhotos.length>1?'<button type="button" onclick="removeReceiptPhoto('+index+')">Odebrat část</button>':'')+'</fieldset>').join('')+
  '<button type="button" onclick="recognizeReceiptPhotos()">Použít úpravy a znovu rozpoznat</button></details>';
 receiptPhotos.forEach((_,index)=>previewReceiptPhoto(index));
}
function previewReceiptPhoto(index){
 const part=receiptPhotos[index],target=$('receiptPhotos')?.querySelector('[data-receipt-preview="'+index+'"]');
 if(!part?.canvas||!target)return;
 const image=window.rfReceiptImages.prepareReceiptImage(part.canvas,part.crop);
 const preview=document.createElement('canvas');
 const scale=Math.min(1,240/image.width,380/image.height);
 preview.width=Math.max(1,Math.round(image.width*scale));preview.height=Math.max(1,Math.round(image.height*scale));
 preview.getContext('2d').drawImage(image,0,0,preview.width,preview.height);
 preview.style.maxWidth='100%';
 preview.setAttribute('aria-label','Náhled části '+(index+1));
 target.replaceChildren(preview);
}
function adjustReceiptPhoto(index,key,value){
 const part=receiptPhotos[index];
 if(!part)return;
 part.crop[key]=key==='rotation'?((part.crop.rotation||0)+90)%360:value;
 previewReceiptPhoto(index);
}
function moveReceiptPhoto(index){
 if(index<1||window.rfReceiptReading)return;
 [receiptPhotos[index-1],receiptPhotos[index]]=[receiptPhotos[index],receiptPhotos[index-1]];
 showReceiptPhotos();$('receiptPhotos').firstElementChild.open=true;
}
function removeReceiptPhoto(index){
 if(receiptPhotos.length<2||window.rfReceiptReading)return;
 receiptPhotos.splice(index,1);
 showReceiptPhotos();$('receiptPhotos').firstElementChild.open=true;
}
let receiptPhotos=[];
async function recognizeReceiptPhotos(){
 if(!receiptPhotos.length||window.rfReceiptReading)return;
 window.rfReceiptReading=true;
 try{await processReceiptPhotos($('receiptStatus'));}
 finally{window.rfReceiptReading=false;}
}

async function processReceiptPhotos(status){
 const {prepareReceiptImage,combineReceiptImages}=window.rfReceiptImages;
 const parts=receiptPhotos.filter(part=>part.canvas);
 try{
  if(receiptPhotos.length===1)receiptSource=receiptPhotos[0].file;
  else if(parts.length===receiptPhotos.length)receiptSource=await combineReceiptImages(parts.map(part=>part.canvas));
  else throw Error('Některou část nelze otevřít. Odeber ji nebo ji vyfoť znovu.');
  if(!parts.length)throw Error('Fotografii nelze otevřít.');
  receiptHash=await receiptDigest(receiptSource);
  const worker=await receiptWorker(status);
  const text=[];
  let uncertain=false;
  try{
   for(const part of parts){
    const prepared=prepareReceiptImage(part.canvas,part.crop,true);
    let {data}=await worker.recognize(prepared);
    if(!part.crop.rotation&&prepared.width>prepared.height*1.25&&data.confidence<55){
     let best=data,bestAngle=0;
     for(const rotation of [90,270]){
      const candidate=(await worker.recognize(prepareReceiptImage(part.canvas,{...part.crop,rotation},true))).data;
      if(candidate.confidence>best.confidence){best=candidate;bestAngle=rotation;}
     }
     if(bestAngle){part.crop.rotation=bestAngle;previewReceiptPhoto(receiptPhotos.indexOf(part));}
     data=best;
    }
    uncertain||=data.confidence<65;
    text.push(data.text);
   }
  }finally{await worker.terminate();}
  if(!text.join('').trim())throw Error('Text se nepodařilo rozpoznat.');
  applyReceiptText(text.join('\n'),status,uncertain);
 }catch(error){showReceiptFallback(status,error);}
}

function applyReceiptText(text,status,uncertain=false){
 receiptDraft=receiptParse(text);
 if(uncertain)for(const item of receiptDraft.items)item.uncertain=true;
 if(!receiptDraft.items.length)receiptDraft.date||=today();
 status.textContent='Zkontroluj údaje a položky.';
 showReceiptReview();
}
function showReceiptFallback(status,error){
 status.textContent='Načtení textu se nezdařilo. Údaje můžeš zadat ručně. '+error.message;
 receiptDraft??=defaultReceipt();
 showReceiptReview();
}

async function readReceipt(input,append=false){
 const files=Array.isArray(input)?input:[input];
 if(!files[0]||window.rfReceiptReading||savingReceipt)return;
 if(files.length+(append?receiptPhotos.length:0)>6)return alert('Použij nejvýše 6 fotografií.');
 if(files.some(file=>file.size>30_000_000))return alert('Jeden soubor smí mít nejvýše 30 MB.');
 window.rfReceiptReading=true;
 try{
  const typed=await Promise.all(files.map(async file=>{
   const type=await window.rfReceiptImages.receiptFileType(file);
   if(!type)throw Error('Vyber obrázek JPEG, PNG nebo WebP, případně PDF.');
   if(type==='application/pdf'&&file.size>10_000_000)throw Error('PDF smí mít nejvýše 10 MB.');
   return file.type===type?file:new File([file],file.name,{type});
  }));
  const pdf=typed.some(file=>file.type==='application/pdf');
  if(pdf&&(append||typed.length!==1))throw Error('PDF otevři samostatně.');
  if(append&&!receiptPhotos.length)append=false;
  receiptEditing=null;
  if(!append){receiptDraft=null;receiptSource=null;receiptHash='';receiptPhotos=[];}
  go('Účtenky');
  const status=$('receiptStatus');
  status.textContent='Načítám účtenku…';
  if(!append&&typed.length===1){
   receiptSource=typed[0];
   receiptHash=await receiptDigest(receiptSource);
   if(await isDuplicateReceiptFile(receiptHash)){
    status.textContent='Totožný soubor již byl uložen.';receiptSource=null;return;
   }
  }
  if(pdf){
   try{applyReceiptText(await receiptPdfText(receiptSource,status),status);}
   catch(error){showReceiptFallback(status,error);}
   return;
  }
  for(const file of typed){
   let canvas;
   try{canvas=await window.rfReceiptImages.imageCanvas(file);}catch{}
   receiptPhotos.push({file,canvas,crop:{}});
  }
  showReceiptPhotos();
  await processReceiptPhotos(status);
 }catch(error){alert(error.message);}
 finally{window.rfReceiptReading=false;}
}
function receiptMatches(){let r=receiptDraft;if(!r||r.pay==='Hotově')return [];return db.expenses.filter(e=>!e.receiptId&&Math.abs(e.amount-r.total)<.005&&Math.abs(new Date(e.date)-new Date(r.date))<=3*86400000)}
function receiptItemCategory(select,index){
 const item=receiptDraft.items[index];
 item.cat=select.value;
 const editor=select.nextElementSibling;
 toggleVehicleEditor(editor,item.cat);
 if(item.cat===automobileCategory){
  const field=editor.querySelector('[data-vehicle-field="subcategory"]');
  field.value=suggestVehicleSubcategory(item.name);
  if(field.value)item.subcategory=field.value;
 }else applyVehicleFields(item);
}
function receiptVehicleChanged(select,index){
 receiptDraft.items[index][select.dataset.vehicleField]=select.value;
}
function receiptExpenseGroups(items,match){
 const groups=new Map();
 for(const item of items){
  const cat=item.cat==='K upřesnění'&&match?.cat===automobileCategory?automobileCategory:item.cat;
  const inherited=match?.cat===cat?vehicleFields(match):{};
  const metadata=vehicleFields({...inherited,...item,cat});
  const key=JSON.stringify([cat,metadata.subcategory,metadata.vehicle]);
  if(!groups.has(key))groups.set(key,{cat,...metadata,amount:0});
  groups.get(key).amount+=Math.round(item.amount*100);
 }
 return [...groups.values()].map(group=>({...group,amount:group.amount/100}));
}
function receiptExpense(match,group,receipt,index){
 const e=applyVehicleFields({...match,subcategory:undefined,vehicle:undefined,...group});
 return {...e,id:index?uid():match?.id||receipt.id,date:match?.date||receipt.date,
  note:receipt.shop,type:defaultType(e.cat,e.subcategory),person:match?.person||'',
  bankCode:index?undefined:match?.bankCode,receiptId:receipt.id};
}
function showReceiptReview(){let r=receiptDraft,el=$('receiptReview');if(!el||!r)return;el.innerHTML='<label>Obchod</label><input id="rshop" value="'+esc(r.shop)+'" onchange="receiptDraft.shop=this.value"><label>Datum</label><input type=date value="'+esc(r.date)+'" onchange="receiptDraft.date=this.value;showReceiptReview()"><label>Celkem Kč</label><input type=number step=.01 value="'+esc(r.total)+'" onchange="receiptDraft.total=Number(this.value);showReceiptReview()"><select onchange="receiptDraft.pay=this.value;showReceiptReview()">'+opts(['Kartou','Hotově','Neznámá'],r.pay)+'</select>'+(r.unread?.length?'<details><summary>Nepřiřazené řádky ('+r.unread.length+')</summary><pre style="white-space:pre-wrap">'+esc(r.unread.join('\n'))+'</pre></details>':'')+r.items.map((i,n)=>'<div style="border-top:1px solid #aaa">'+(i.uncertain?'<strong>Nejisté rozpoznání – zkontroluj položku</strong>':'')+
 '<input aria-label="Název položky" value="'+esc(i.name)+'" onchange="receiptDraft.items['+n+'].name=this.value"><label>Množství / jednotka</label><input type=number step=.001 value="'+esc(i.qty)+'" onchange="receiptDraft.items['+n+'].qty=Number(this.value)"><select onchange="receiptDraft.items['+n+'].unit=this.value">'+opts(['ks','kg','g','l','ml','bal','porce'],i.unit)+'</select><label>Jednotková cena<input type=number step=.01 value="'+esc(i.unitPrice??'')+'" onchange="receiptDraft.items['+n+'].unitPrice=this.value?Number(this.value):undefined"></label><label>Celková cena položky</label><input type=number step=.01 value="'+esc(i.amount)+'" onchange="receiptDraft.items['+n+'].amount=Number(this.value);showReceiptReview()"><select aria-label="Kategorie položky" onchange="receiptItemCategory(this,'+n+')">'+opts([...new Set([...db.categories,i.cat,'K upřesnění','Drogerie'])],i.cat)+'</select>'+vehicleEditor(i,'receiptVehicleChanged(this,'+n+')','receipt-'+n+'-')+'<button onclick="receiptDraft.items.splice('+n+',1);showReceiptReview()">Odebrat položku</button></div>').join('')+'<button onclick="receiptDraft.items.push({name:\'\',qty:1,unit:\'ks\',amount:0,cat:db.categories[0]});showReceiptReview()">+ Položka</button><p>Rozdíl: '+money(r.total-sum(r.items))+'</p><label>Zaúčtování</label><select id="rmatch"><option value="archive">Pouze archiv – čeká na bankovní výpis</option><option value="new">Nový výdaj (např. hotovost)</option>'+receiptMatches().map(e=>'<option value="'+esc(e.id)+'">'+esc(e.date+' '+e.note)+' · '+money(e.amount)+'</option>').join('')+'</select><button onclick="saveReceipt()">Uložit účtenku</button> <button onclick="cancelReceiptReview()">Zrušit kontrolu</button>'}
let savingReceipt=false;
async function saveReceipt(){
 if(window.rfReceiptReading||savingReceipt)return;
 savingReceipt=true;
 try{await commitReceipt();}catch(error){alert('Účtenku se nepodařilo uložit: '+error.message);}
 finally{savingReceipt=false;}
}
async function commitReceipt(){let r=receiptDraft,mode=$('rmatch').value;if(receiptEditing)return saveReceiptEdit(r);if(!r.shop.trim()||!r.date||!(r.total>0)||!r.items.length||r.items.some(i=>!i.name.trim()||!Number.isFinite(i.amount)||!(i.qty>0))||Math.abs(r.total-sum(r.items))>.005)return alert('Zkontroluj údaje a součet položek.');if((db.receipts||[]).some(x=>x.date===r.date&&x.shop===r.shop&&x.total===r.total)&&!confirm('Podobná účtenka již existuje. Přesto uložit?'))return;let match=db.expenses.find(e=>e.id===mode);if(!['archive','new'].includes(mode)&&(!match||match.receiptId))return alert('Platba již není dostupná.');r.id=uid();r.hash=receiptHash;if(receiptHash)r.sourceHash=receiptHash;if(receiptPhotos.length>1){
 if(receiptPhotos.some(part=>!part.canvas))return alert('Odeber části, které nelze otevřít, nebo je vyfoť znovu.');
 receiptSource=await window.rfReceiptImages.combineReceiptImages(receiptPhotos.map(part=>part.canvas));
 receiptHash=await receiptDigest(receiptSource);r.sourceHash=receiptHash;
}let file;try{if(receiptSource){file=await compressReceipt(receiptSource);r.hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',await file.arrayBuffer())),b=>b.toString(16).padStart(2,'0')).join('');if((await isDuplicateReceiptFile(r.hash)||r.sourceHash!==r.hash&&await isDuplicateReceiptFile(r.sourceHash)))return alert('Totožný soubor již byl uložen.');}}catch(e){return alert('Originál nelze uložit: '+e.message)}delete r.unread;const priorDb=structuredClone(db);db.receipts??=[];db.receiptRules??={};r.link=mode==='archive'?'':match?.id||r.id;db.receipts.push(r);for(let i of r.items)Object.defineProperty(db.receiptRules,i.name.toLowerCase(),{value:i.cat,writable:true,configurable:true,enumerable:true});if(mode!=='archive'){
 const groups=receiptExpenseGroups(r.items,match);
 if(groups.some(group=>group.amount<=0)){db=priorDb;return alert('Kategorie musí mít kladný součet.');}
 if(match)db.expenses=db.expenses.filter(e=>e.id!==match.id);
 groups.forEach((group,index)=>{
  if(!db.categories.includes(group.cat))db.categories.push(group.cat);
  db.expenses.push(receiptExpense(match,group,r,index));
 });
}try{await window.rfVaultState.write('rf1',db,r.id,file);}catch(error){db=priorDb;throw error;}receiptDraft=null;receiptSource=null;receiptPhotos=[];render()}
function editReceipt(id){let r=(db.receipts||[]).find(x=>x.id===id);if(!r)return;if(r.link)return alert('Zaúčtovanou účtenku nelze zatím měnit bez odpojení výdajů.');receiptEditing=id;receiptDraft=JSON.parse(JSON.stringify(r));receiptSource=null;showReceiptReview();$('receiptReview').scrollIntoView()}
function saveReceiptEdit(r){if(!r.shop.trim()||!r.date||!(r.total>0)||!r.items.length||r.items.some(i=>!i.name.trim()||!Number.isFinite(i.amount)||!(i.qty>0))||Math.abs(r.total-sum(r.items))>.005)return alert('Zkontroluj údaje a součet.');db.receipts=db.receipts.map(x=>x.id===receiptEditing?r:x);receiptEditing=null;receiptDraft=null;save()}
function deleteReceipt(id){let r=(db.receipts||[]).find(x=>x.id===id);if(!r||!confirm('Smazat účtenku? Související výdaje zůstanou zachovány.'))return;for(let e of db.expenses)if(e.receiptId===id)delete e.receiptId;db.receipts=db.receipts.filter(x=>x.id!==id);save();receiptVault().removeFile(id).catch(e=>alert('Místní kopii se nepodařilo odstranit: '+e.message))}
function linkReceipt(id){let r=(db.receipts||[]).find(x=>x.id===id);if(!r||r.link)return alert('Účtenka již byla zaúčtována.');receiptEditing=null;receiptDraft=JSON.parse(JSON.stringify(r));let matches=receiptMatches();if(!matches.length){receiptDraft=null;return alert('Nebyla nalezena odpovídající platba.')}let el=$('receiptReview');el.innerHTML='<h3>Párování '+esc(r.shop)+'</h3><select id="linkExpense">'+matches.map(e=>'<option value="'+esc(e.id)+'">'+esc(e.date+' '+e.note)+' · '+money(e.amount)+'</option>').join('')+'</select><button onclick="confirmReceiptLink(\''+id+'\')">Potvrdit propojení</button> <button onclick="cancelReceiptReview()">Zrušit</button>';el.scrollIntoView()}
function confirmReceiptLink(id){let r=db.receipts.find(x=>x.id===id),e=db.expenses.find(x=>x.id===$('linkExpense').value);if(!r||r.link||!e||e.receiptId||Math.abs(e.amount-r.total)>.005)return alert('Platba není dostupná.');const groups=receiptExpenseGroups(r.items,e);
if(groups.some(group=>group.amount<=0))return alert('Neplatný součet kategorie.');
db.expenses=db.expenses.filter(x=>x.id!==e.id);
groups.forEach((group,index)=>{
 if(!db.categories.includes(group.cat))db.categories.push(group.cat);
 db.expenses.push(receiptExpense(e,group,{...r,shop:e.note},index));
});r.link=e.id;receiptDraft=null;save()}
function priceHistory(q){q=q.trim().toLowerCase();if(!q)return '';let groups=new Map();for(let r of db.receipts||[])for(let i of r.items)if(i.name.toLowerCase().includes(q)&&i.qty>0){let k=i.name+' / '+i.unit;if(!groups.has(k))groups.set(k,[]);groups.get(k).push({date:r.date,price:i.amount/i.qty,shop:r.shop})}return [...groups].map(([k,a])=>{a.sort((x,y)=>x.date.localeCompare(y.date));let max=Math.max(1,...a.map(x=>x.price));return '<h3>'+esc(k)+'</h3>'+a.map(x=>line(esc(x.date+' '+x.shop),money(x.price))+bar(x.price/max*100)).join('')}).join('')}
