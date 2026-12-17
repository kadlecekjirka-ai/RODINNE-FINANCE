let pdfRows=[],pdfStatements=[],pdfSaving=false,pdfReading=false,pdfIdentity=null;
function bankAccountLabel(value){
 const label=value.normalize('NFKC').trim();
 if(label.length>70||(label.match(/\p{Nd}/gu)||[]).length>3)
  throw Error('Použij krátké označení bez čísla účtu, například RB – osobní.');
 return label;
}
function bankDefaultKey(identity){return JSON.stringify([identity.household,identity.user]);}
function bankAccountDefault(identity){return db.bankImportDefaults?.[bankDefaultKey(identity)]||'';}
function bankImportUser(identity){return identity.members.find(member=>member.id===identity.user)?.name||'';}
async function loadBankAccountDefault(details){
 if(!details.open)return;
 const input=details.querySelector('#bankAccountDefault');
 if(!input||input.dataset.loaded)return;
 try{
  const identity=await statementIdentity();
  if(input.isConnected&&!input.dataset.edited)input.value=bankAccountDefault(identity);
  input.dataset.loaded='true';
 }catch{/* Saving prompts the user to sign in if necessary. */}
}
async function saveBankAccountDefault(event){
 event.preventDefault();
 const form=event.currentTarget,status=form.querySelector('[role=status]'),button=form.querySelector('button');
 if(button.disabled)return;
 button.disabled=true;
 try{
  const label=bankAccountLabel(form.elements.account.value);
  const identity=await statementIdentity();
  const previous=db.bankImportDefaults;
  const next={...previous,[bankDefaultKey(identity)]:label};
  db.bankImportDefaults=next;
  try{await window.rfVaultState.write('rf1',db);}
  catch(error){if(db.bankImportDefaults===next)db.bankImportDefaults=previous;throw error;}
  status.textContent='Výchozí označení uloženo.';
 }catch(error){status.textContent=error.message;}
 finally{button.disabled=false;}
}
function chooseBankStatement(input,fromOverview=false){
 const files=[...input.files];input.value='';
 if(!files.length||pdfReading||pdfSaving)return;
 if(fromOverview)go('Nastavení');
 const importPanel=$('bankStatement').closest('details');
 importPanel.open=true;
 $('pdfPreview').scrollIntoView({block:'nearest'});
 void importPDF(files);
}
function pdfCat(s){s=s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'');for(const [re,c] of [[/hypo/,'Hypotéka'],[/pojist/,'Pojištění'],[/penzijn/,'Spoření'],[/lidl|jednota|kaufland|albert|tesco|penny|billa/,'Potraviny'],[/eon\.cz|kanal/,'Energie'],[/kaktus|t-mobile/,'Telefon'],[/internet kabel/,'Internet'],[/stavebniny|dla[zž]ba|\bobi\b/,'Dům a zahrada'],[/skolkovne|materska skola|jidelna|montessori|kocarkovo/,'Děti'],[/netflix|youtube|prime video|amazon digital|ceskatelevize/,'Předplatné'],[/aquapark|sport centrum|wellness/,'Volný čas'],[/teta|\bdm\b/,'Drogerie'],[/decathlon|altisport/,'Sport'],[/goout/,'Kultura'],[/restaurace|bistro/,'Stravování'],[/poplatek/,'Bankovní poplatky']])if(re.test(s))return c;return 'K upřesnění'}
function parseRB(lines){let rows=[],cur=null;for(let line of lines){line=line.trim();let m=line.match(/^(\d{1,2})\.\s*(\d{1,2})\.\s*(\d{4})\s+(Platba kartou|Trvalá platba|Platba|Inkaso|Poplatek)\s+.*?(-?[\d ]+\.\d{2})\s*CZK\s*$/);if(m){cur={date:m[3]+'-'+m[2].padStart(2,'0')+'-'+m[1].padStart(2,'0'),amount:-Number(m[5].replace(/ /g,'')),type:m[4]==='Trvalá platba'?'Měsíční':'Nárazový',parts:[],code:''};rows.push(cur);continue}if(!cur)continue;let id=line.match(/^(\d{9,14})\b\s*(.*)/);if(id){cur.code=id[1];if(id[2]&&!/PK:/.test(id[2]))cur.parts.push(id[2]);continue}if(/^(?:\d{1,2}\.\s*\d{1,2}\.|Strana|Raiffeisenbank|Výpis|Datum|Valuta|Kód transakce|K000|Zpráva pro klienta|Vklad|Vysvětlení|\/vypisy)/.test(line))continue;if(line&&!/^(?:VS:|KS:|PK:)/.test(line))cur.parts.push(line)}return rows.filter(x=>x.amount>0).map(x=>{let note=x.parts.join(' ').replace(/\s+\d{7,}\s*$/,'').trim()||'Neznámá platba';let key=note.toLowerCase().split(';')[0];return {id:uid(),bankCode:x.code,counter:note.match(/\b(?:\d{1,6}-)?\d{1,10}\s*\/\s*\d{4}\b/)?.[0]||'',date:x.date,amount:x.amount,type:x.type,note,person:'',key,cat:db.pdfRules?.[key]||db.categoryAliases?.[pdfCat(note)]||pdfCat(note),include:true}})}
async function importPDF(files){if(pdfSaving||pdfReading)return false;pdfReading=true;pdfStatements=[];pdfIdentity=null;
 const preview=$('pdfPreview');
 preview.textContent='Načítám výpis…';
 try{
 await rfImportSeen();await rfLoadRules();pdfIdentity=await statementIdentity();let lib=await import('./vendor/pdf/pdf.min.mjs');lib.GlobalWorkerOptions.workerSrc='./vendor/pdf/pdf.worker.min.mjs';pdfRows=[];let reports=[],banks=new Set();for(let f of files){if(f.size>10000000)throw Error('PDF je větší než 10 MB.');let doc=await lib.getDocument({data:new Uint8Array(await f.arrayBuffer()),isEvalSupported:false,cMapPacked:true,cMapUrl:new URL('vendor/pdf/cmaps/',location.href).href,standardFontDataUrl:new URL('vendor/pdf/standard_fonts/',location.href).href,wasmUrl:new URL('vendor/pdf/wasm/',location.href).href}).promise;let lines=[];try{if(doc.numPages>200)throw Error('Výpis smí mít nejvýše 200 stran.');for(let p=1;p<=doc.numPages;p++){let page=await doc.getPage(p),t=await page.getTextContent(),groups=[];for(let i of t.items){if(!i.str.trim()||Math.abs(i.transform[1])>Math.abs(i.transform[0]))continue;let y=i.transform[5],g=groups.find(g=>Math.abs(g.y-y)<3);if(!g){g={y,items:[]};groups.push(g)}g.items.push(i)}lines.push(...groups.sort((a,b)=>b.y-a.y).map(g=>g.items.sort((a,b)=>a.transform[4]-b.transform[4]).map(i=>i.str).join(' ').replace(/\s+/g,' ').replace(/\s*\.\s*(?=\d)/g,'.').replace(/([+-])\s+(?=\d)/g,'$1').trim()))}}finally{await doc.destroy()}let george=/spořitelny|Celkem\s+odešlo|kód\s+banky/i.test(lines.join('\n'));let expected=lines.join('\n').match(george?/Celkem odešlo\s*:\s*-\s*([\d ]+\.\d{2})/:/Výdaje celkem:\s*([\d ]+\.\d{2})/);let rows=george?parseGeorge(lines):parseRB(lines);for(let x of rows){if(!x.bankCode)throw Error('Chybí kód transakce');const rawCode=(george?'CS:':'RB:')+x.bankCode; x.bankCode=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(rawCode))),b=>b.toString(16).padStart(2,'0')).join('');const redact=v=>String(v||'').replace(/\b[A-Z]{2}\d{2}(?:[ ]?[A-Z0-9]){11,30}\b/gi,'[IBAN]').replace(/\b(?:\d{1,6}-)?\d{1,10}\s*\/\s*\d{4}\b/g,'[účet]').replace(/\b(?:VS|SS|KS|variabilní symbol|specifický symbol)\s*:?\s*\d+/gi,'').replace(/\b(?:\d[ -]?){8,19}\b/g,'[číslo]').trim();x.note=redact(x.note);x.key=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(x.note.toLowerCase()))),b=>b.toString(16).padStart(2,'0')).join('');delete x.account;delete x.counter;const savedCategory=db.pdfRules?.[x.key],suggestion=suggestVehicleSubcategory(x.note);x.cat=savedCategory||(suggestion?automobileCategory:db.categoryAliases?.[pdfCat(x.note)]||pdfCat(x.note));if(x.cat===automobileCategory&&suggestion)x.subcategory=suggestion;x.type=convertType({...x,type:db.pdfTypeRules?.[x.key]});x.originalAmount=x.amount;x.amount=db.splitRules?.[x.key]!==undefined?Math.min(x.amount,db.splitRules[x.key]):x.amount;}let total=rows.reduce((s,x)=>s+x.originalAmount,0);if(!expected||Math.abs(total-Number(expected[1].replace(/ /g,'')))>.005)throw Error('Kontrola součtu neprošla: '+f.name+' – nalezeno '+money(total)+'. Banka: '+(george?'George':'RB')+', řádků: '+lines.length+', transakcí: '+rows.length+'. Import zastaven.');const bank=george?'Česká spořitelna / George':'Raiffeisenbank';banks.add(bank);reports.push(bank+' · '+rows.length+' / '+money(total)+' · '+f.name);pdfStatements.push(window.rfStatementMonths.statementMonth(lines));for(let x of rows){if(!x.bankCode)throw Error('Chybí kód transakce');if(!(db.pdfSeen||[]).includes(x.bankCode)&&![...db.expenses,...pdfRows].some(e=>e.bankCode===x.bankCode))pdfRows.push(x)}}if(!preview.isConnected)return false;showPDF(reports,banks.size===1?[...banks][0]:'');return true}catch(e){pdfRows=[];pdfStatements=[];let el=$('pdfPreview');if(el)el.textContent='Chyba importu: '+e.message;alert(e.message);return false}finally{pdfReading=false}}
function pdfCategoryChanged(select,index){
 const row=pdfRows[index];
 row.cat=select.value;
 const editor=select.nextElementSibling;
 toggleVehicleEditor(editor,row.cat);
 const subcategory=editor.querySelector('[data-vehicle-field="subcategory"]');
 if(row.cat===automobileCategory&&!subcategory.value)subcategory.value=suggestVehicleSubcategory(row.note);
 pdfVehicleChanged(subcategory,index);
}
function pdfVehicleChanged(select,index){
 const row=pdfRows[index],editor=select.closest('[data-vehicle-editor]');
 for(const field of editor.querySelectorAll('select'))row[field.dataset.vehicleField]=field.value;
 applyVehicleFields(row);
 row.type=defaultType(row.cat,row.subcategory);
 $('pdfType'+index).value=row.type;
 const necessity=$('pdfNecessity'+index);
 if(necessity){necessity.innerHTML=necessityOptions(row.cat,row.subcategory);row.necessity=necessity.value;}
}
function refreshPdfRepayments(){
 const person=$('pdfPerson')?.value;
 for(const [index,row] of pdfRows.entries()){
  const container=$('pdfRepayment'+index);
  if(!container)continue;
  const selected=container.querySelector('select')?.value||'';
  const update=container.querySelector('input')?.checked;
  const candidates=row.include?window.rfRecurring.repaymentCandidates(db.recurringV2||[],{...row,person}):[];
  if(!candidates.length){container.replaceChildren();continue;}
  container.innerHTML='<label>Pravidelná platba<select onchange="const option=this.parentElement.nextElementSibling?.querySelector(\'input\');if(option)option.checked=false;refreshPdfRepayments()">'+
   '<option value="">Bez přiřazení</option>'+candidates.map(match=>{
    const value=match.payment.id+'|'+match.due;
    return '<option value="'+esc(value)+'" '+(value===selected?'selected':'')+'>'+
     esc(match.payment.name+' · '+match.due+' · '+money(match.cents/100))+'</option>';
   }).join('')+'</select></label>';
  const match=candidates.find(item=>item.payment.id+'|'+item.due===selected);
  if(match?.changedAmount)container.insertAdjacentHTML('beforeend',
   '<label><input type="checkbox" style="width:auto" '+(update?'checked':'')+'> Použít novou částku od příští splátky</label>');
 }
}
function showPDF(reports,bank){let el=document.getElementById('pdfPreview');const people=[...new Set([bankImportUser(pdfIdentity),...pdfIdentity.members.map(member=>member.name),'Manžel','Manželka','Společné'].filter(Boolean))];
 el.innerHTML='<h3>Kontrola importu</h3>'+
 '<label>Uživatel výdajů<select id="pdfPerson" onchange="refreshPdfRepayments()">'+opts(people,bankImportUser(pdfIdentity))+'</select></label>'+
 '<label>Označení účtu<input id="pdfAccount" maxlength="70" value="'+esc(bankAccountDefault(pdfIdentity)||bank)+'" placeholder="Např. RB – osobní"></label>'+reports.map((report,index)=>'<div><p>'+esc(report)+'</p><label>Období výpisu <input type="month" required data-statement-month value="'+esc(pdfStatements[index])+'" '+(pdfStatements[index]?'readonly':'')+'></label></div>').join('')+'<p>Dokončení importu se zaznamená přihlášenému uživateli. Výběr uživatele výdajů mění jejich přiřazení.</p>'+'<p>Nové transakce: '+pdfRows.length+'</p>'+pdfRows.map((x,i)=>'<div style="border-bottom:1px solid #aaa;padding:8px"><label><input style="width:auto" type=checkbox checked onchange="pdfRows['+i+'].include=this.checked;refreshPdfRepayments()"> '+esc(x.date+' '+x.note)+' · '+money(x.originalAmount)+'</label>'+(x.transferSuggestion?'<p style="color:#A37B27;font-weight:bold">Možný interní převod: '+esc(x.transferSuggestion)+'</p><button type=button onclick="markInternal('+i+')">Potvrdit celý převod</button>':'')+'<p>Skutečný výdaj (0 = převod)</p><input id="pdfAmount'+i+'" type=number min=0 max="'+x.originalAmount+'" step=.01 value="'+x.amount+'" onchange="pdfRows['+i+'].amount=Number(this.value);refreshPdfRepayments()"><label><input type=checkbox style="width:auto" onchange="pdfRows['+i+'].remember=this.checked"> Zapamatovat částku pro tento typ platby</label><select aria-label="Kategorie transakce" onchange="pdfCategoryChanged(this,'+i+');refreshPdfRepayments()">'+opts([...new Set([...db.categories,...pdfRows.map(r=>r.cat)])],x.cat)+'</select>'+vehicleEditor(x,'pdfVehicleChanged(this,'+i+');refreshPdfRepayments()','pdf-'+i+'-')+'<select aria-label="Typ transakce" id="pdfType'+i+'" onchange="pdfRows['+i+'].type=this.value">'+opts(types,x.type)+'</select><label>Nezbytnost<select id="pdfNecessity'+i+'" onchange="pdfRows['+i+'].necessity=this.value">'+necessityOptions(x.cat,x.subcategory,x.necessity)+'</select></label><div id="pdfRepayment'+i+'"></div></div>').join('')+'<button id="commitPDFButton" onclick="commitPDF()">Uložit vybrané</button> <button type="button" onclick="cancelBankPreview()">Zrušit import</button>';refreshPdfRepayments()}
function cancelBankPreview(){
 if(pdfReading||pdfSaving)return;
 pdfRows=[];pdfStatements=[];pdfIdentity=null;
 $('pdfPreview').replaceChildren();
}
async function commitPDF(){
 if(pdfSaving)return;
 const months=[...document.querySelectorAll('#pdfPreview [data-statement-month]')].map(input=>input.value);
 if(!months.length||months.some(month=>!window.rfStatementMonths.isStatementMonth(month))){
  alert('Vyber měsíc uvedený na každém výpisu.');return;
 }
 if(pdfRows.some(x=>x.include&&(!Number.isFinite(x.amount)||x.amount<0||x.amount>x.originalAmount))){alert('Neplatná částka výdaje');return}
 const button=$('commitPDFButton');
 let accountLabel;
 try{accountLabel=bankAccountLabel($('pdfAccount').value);}
 catch(error){alert(error.message);return;}
 const person=$('pdfPerson').value;
 const validRows=pdfRows;
 const repayments=pdfRows.map((_row,index)=>{
  const container=$('pdfRepayment'+index);
  return {value:container?.querySelector('select')?.value,update:container?.querySelector('input')?.checked};
 });
 const token=window.rfAuthToken();
 pdfSaving=true;button.disabled=true;
 try{
 const identity=await statementIdentity();
 if(window.rfAuthToken()!==token||!window.rfVaultStore.isUnlocked()||!button.isConnected)return;
 if(!pdfIdentity||bankDefaultKey(identity)!==bankDefaultKey(pdfIdentity))throw Error('Přihlášený uživatel se změnil. Otevři výpis znovu.');
 let linked=db.recurringV2;
 for(const [index,row] of validRows.entries()){
  const {value,update}=repayments[index];
  if(!value||!row.include||!row.amount)continue;
  const [id,due]=value.split('|');
  linked=window.rfRecurring.linkRepayment(linked||[],{...row,person},id,due,update);
 }
 const previous=db;
 db=structuredClone(db);
 if(linked)db.recurringV2=structuredClone(linked);
 if(db.statementMonths?.household!==identity.household||db.statementMonths?.user!==identity.user)db.statementMonths=identity;
 const pending=db.pendingStatementMonths??=[];
 for(const month of new Set(months)){
  if(identity.months[month]?.includes(identity.user)||pending.some(record=>record.month===month&&record.user===identity.user&&record.household===identity.household))continue;
  pending.push({month,user:identity.user,household:identity.household});
 }
 db.pdfRules??={};db.pdfTypeRules??={};db.pdfSeen??=[];db.splitRules??={};db.transfers??=[];for(const row of pdfRows){if(!row.include)continue;const x={...row,person,accountLabel,necessity:window.rfExpenseCharacters.expenseNecessity(row.cat,row.subcategory,db.necessityDefaults,row.necessity)};db.pdfSeen.push(x.bankCode);if(x.remember)db.splitRules[x.key]=x.amount;if(x.originalAmount>x.amount)db.transfers.push({...x,amount:Math.round((x.originalAmount-x.amount)*100)/100});if(!x.amount)continue;if(!db.categories.includes(x.cat))db.categories.push(x.cat);if(x.cat!=='K upřesnění')db.pdfRules[x.key]=x.cat;db.pdfTypeRules[x.key]=x.type;db.expenses.push(x)}const rules=[];for(const x of pdfRows){if(!x.include||! /^[a-f0-9]{64}$/.test(x.key))continue;if(x.amount&&x.cat!=='K upřesnění')rules.push({id:'rule:cat:'+x.key,data:x.cat});if(x.remember)rules.push({id:'rule:split:'+x.key,data:x.amount});if(x.amount)rules.push({id:'rule:type:'+x.key,data:x.type})}try{await save()}catch(error){db=previous;throw error}
 pdfRows=[];pdfStatements=[];
 try{if(window.rfAuthToken()!==token)return;for(let i=0;i<rules.length;i+=100){const r=await fetch(window.rfApiOrigin+ '/sync/import-rules',{method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify(rules.slice(i,i+100))});if(!r.ok)throw Error('Server '+r.status)}}catch(e){alert('Výdaje uloženy, sdílení pravidel selhalo: '+e.message)}
 }catch(e){pdfRows=validRows;alert(e.message)}
 finally{pdfSaving=false;button.disabled=false;void syncStatementMonths();void syncRecurringPayments()}
}

function parseGeorge(lines){let rows=[],cur=null;let account=lines.join('\n').match(/Číslo účtu\s*\/\s*kód banky\s*:\s*([\d-]+\s*\/\s*\d{4})/)?.[1];if(!account)throw Error('George: nepodařilo se přečíst číslo účtu.');let counts={};for(let line of lines){line=line.trim();let m=line.match(/(?:^|\s)(\d{2})\s*\.\s*(\d{2})\s*\.\s*(\d{4})\s+(.+?)()\s+([+\-−]\s*[\d ]+\s*\.\s*\d{2})(?:\s|$)/);if(m){cur={date:m[3]+'-'+m[2]+'-'+m[1],amount:-Number(m[6].replace(/\s/g,'').replace('−','-')),head:m[4]+m[5],parts:[]};rows.push(cur);continue}if(!cur)continue;if(/^(?:Výpis|Plus účet|Číslo účtu|Zaúčtováno|Provedeno|Částka obratu|Popis$|Pokračování|Česká spořitelna|zapsaná|SBV|M\||Konečný|SLUŽBY|Cena za vedení|\d{2}\.\d{2}\.\d{4}$|[0-9 ]+$)/.test(line))continue;if(/^[A-Z]{3}\s+[\d.]+\s+d\./.test(line))continue;if(/^[Xx*]+\d+\s+d\.tran\./.test(line)){cur.parts.push(line.replace(/^[Xx*]+\d+\s+d\.tran\.\d{2}\.\d{2}\.\d{4}\s*/,''));continue}if(line.length<180)cur.parts.push(line)}
return rows.filter(x=>x.amount>0).map(x=>{let note=x.parts.join(' ').trim()||x.head;let counter=x.head.match(/[\d-]+\/\d{4}/)?.[0]||'';let key=counter||note.toLowerCase();let base=JSON.stringify([account,x.date,x.amount,x.head]);let seq=counts[base]=(counts[base]||0)+1;let bankCode='CS:'+base+':'+seq;let cat=db.pdfRules?.[key]||db.categoryAliases?.[pdfCat(note)]||pdfCat(note);return {id:uid(),bankCode,account,counter,date:x.date,amount:x.amount,type:/Trvalý příkaz|Inkaso/.test(x.head)?'Měsíční':'Nárazový',note,person:'',key,cat,include:true}})}

function markInternal(i){pdfRows[i].amount=0;document.getElementById('pdfAmount'+i).value=0;refreshPdfRepayments()}

async function rfImportSeen(){
const token=window.rfAuthToken();if(!window.rfApiOrigin||!token)throw Error('Pro bankovní import se přihlas k domácnosti.');
const api=window.rfApiOrigin+ '/sync/import-seen';
async function call(after){const r=await fetch(api+'?after='+encodeURIComponent(after),{headers:{Authorization:'Bearer '+token}});if(!r.ok)throw Error('Nelze ověřit historii importu: '+r.status);return r.json()}
let after='',seen=new Set((db.pdfSeen||[]).filter(h=>/^[a-f0-9]{64}$/.test(h)));for(;;){const rows=await call(after);if(!Array.isArray(rows)||rows.some(x=>typeof x!=='string'||!/^seen:[a-f0-9]{64}$/.test(x)))throw Error('Neplatná historie importu');for(const x of rows)seen.add(x.slice(5));if(rows.length<1000)break;after=rows[rows.length-1]}
if(window.rfAuthToken()!==token)throw Error('Účet se změnil');db.pdfSeen=[...seen];await window.rfVaultState.write('rf1',db);
}

async function rfLoadRules(){
const token=window.rfAuthToken(),url=window.rfApiOrigin+ '/sync/import-rules';
let after='',cats={},splits={},characters={};for(;;){const r=await fetch(url+'?types=1&after='+encodeURIComponent(after),{headers:{Authorization:'Bearer '+token}});if(!r.ok)throw Error('Nelze načíst pravidla importu');const rows=await r.json();for(const x of rows){if(!/^rule:(cat|split|type):[a-f0-9]{64}$/.test(x.id))throw Error('Neplatné pravidlo');(x.id.startsWith('rule:cat:')?cats:x.id.startsWith('rule:type:')?characters:splits)[x.id.split(':')[2]]=x.data}if(rows.length<500)break;after=rows[rows.length-1].id}
if(window.rfAuthToken()!==token)throw Error('Účet se změnil');db.pdfRules={...db.pdfRules,...cats};db.splitRules={...db.splitRules,...splits};db.pdfTypeRules={...db.pdfTypeRules,...characters};
}
