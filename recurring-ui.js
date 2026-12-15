let recurringEdit=null,recurringSource=null,recurringStart='',recurringRange='month',recurringCategory='';
const recurringPanels=new Set();
let recurringProposal=null;
function currentRecurringSuggestions(){
 return window.rfRecurring.suggestRecurringPayments(db.expenses,db.recurringV2||[],db.recurringV2Decisions);
}
function openRecurringProposal(index){
 recurringProposal=currentRecurringSuggestions()[index]?.key??null;
 recurringEdit=null;recurringSource=null;
 recurringPanels.add('payments');render();
 document.querySelector('[data-recurring-panel="payments"] form input')?.focus();
}
async function dismissRecurringProposal(index,ignored){
 const suggestion=currentRecurringSuggestions()[index];
 if(!suggestion)return;
 const previous=db.recurringV2Decisions;
 db.recurringV2Decisions={...previous,[suggestion.key]:{ignored,through:suggestion.rows.at(-1).date}};
 try{await window.rfVaultState.write('rf1',db);}
 catch(error){db.recurringV2Decisions=previous;return alert(error.message);}
 if(recurringProposal===suggestion.key)recurringProposal=null;
 render();
 void syncRecurringPayments();
}
function recurringSuggestionsPanel(){
 const suggestions=currentRecurringSuggestions();
 return recurringSection('suggestions','Návrhy pravidelných plateb ('+suggestions.length+')',
  suggestions.length?suggestions.map(({rows,frequency},index)=>{
   const latest=rows.at(-1);
   return '<details><summary>'+esc(latest.note)+' · '+money(latest.amount)+'</summary>'+
    '<p>'+esc(window.rfRecurring.frequencies[frequency][0])+' · '+rows.length+' podobné platby</p>'+
    rows.map(item=>line(esc(item.date),money(item.amount))).join('')+
    '<button type="button" onclick="openRecurringProposal('+index+')">Otevřít návrh k úpravě</button>'+
    '<button type="button" onclick="dismissRecurringProposal('+index+',false)">Odmítnout návrh</button>'+
    '<button type="button" onclick="dismissRecurringProposal('+index+',true)">Trvale ignorovat</button></details>';
  }).join(''):'<p>V bankovní historii nejsou další dostatečně pravidelné platby.</p>');
}

function recurringSection(id,title,content){
 return '<details class="rf-main-setting" data-recurring-panel="'+id+'" '+(recurringPanels.has(id)?'open':'')+
  ' ontoggle="if(this.isConnected){if(this.open)recurringPanels.add(this.dataset.recurringPanel);else recurringPanels.delete(this.dataset.recurringPanel)}"><summary>'+
  title+'</summary>'+content+'</details>';
}
function startRecurringFromExpense(id){
 recurringEdit=null;recurringProposal=null;recurringSource=id;recurringPanels.add('payments');go('Plánování');
}
function recurringEditor(payment){
 const source=db.expenses.find(item=>item.id===recurringSource);
 const proposal=recurringProposal&&currentRecurringSuggestions().find(item=>item.key===recurringProposal);
 const suggested=proposal?.rows.at(-1);
 const record=payment||source||suggested||{};
 const {frequencies,paymentStatuses}=window.rfRecurring;
 const terms=payment?.changes.at(-1),interval=terms?.interval||{unit:'month',count:1};
 const cat=record.cat||db.categories[0];
 return '<form onsubmit="saveRecurring(event)">'+
  (proposal?'<p>Návrh z bankovní historie. Uložením potvrdíš platbu. Při změně termínu nebo frekvence se historie propojí jen tehdy, když odpovídá novému plánu.</p>':'')+
  '<label>Název platby<input required maxlength="120" name="name" value="'+esc(payment?.name||source?.note||suggested?.note?.slice(0,120)||'')+'"></label>'+
  '<label>Částka Kč<input required type="number" min=".01" max="100000000" step=".01" name="amount" value="'+esc(terms?terms.cents/100:source?.amount||suggested?.amount||'')+'"></label>'+
  '<label>Kategorie<select name="cat" onchange="toggleVehicleEditor(this.form.querySelector(\'[data-vehicle-editor]\'),this.value)">'+opts(db.categories,cat)+'</select></label>'+
  vehicleEditor({...record,cat},'','recurring-')+
  '<label>Uživatel<input name="person" maxlength="100" value="'+esc(record.person||'')+'"></label>'+
  '<label>Frekvence<select name="frequency" onchange="this.form.querySelector(\'[data-custom-period]\').hidden=!['+"'custom','multiYear'"+'].includes(this.value)">'+
  choiceOptions(Object.entries(frequencies).map(([key,[label]])=>[key,label]),terms?.frequency||proposal?.frequency||'monthly')+'</select></label>'+
  '<div data-custom-period '+(['custom','multiYear'].includes(terms?.frequency)?'':'hidden')+'><label>Počet jednotek<input name="count" type="number" min="1" max="120" step="1" value="'+interval.count+'"></label>'+
  '<label>Jednotka intervalu<select name="unit">'+choiceOptions([['day','Dny'],['week','Týdny'],['month','Měsíce'],['year','Roky']],interval.unit)+'</select></label></div>'+
  '<label>První splatnost<input required name="due" type="date" '+(payment?'readonly':'')+' value="'+esc(payment?.due||source?.date||proposal?.rows[0].date||today())+'"></label>'+
  '<label>Platí od<input required name="from" type="date" value="'+esc(payment?today():source?.date||proposal?.rows[0].date||today())+'"></label>'+
  '<label>Stav<select name="status">'+choiceOptions(Object.entries(paymentStatuses),terms?.status||'active')+'</select></label>'+
  '<button>Uložit pravidelnou platbu</button>'+
  (payment||source||proposal?'<button type="button" onclick="recurringEdit=null;recurringSource=null;recurringProposal=null;render()">Zrušit úpravu</button>':'')+'</form>';
}
async function saveRecurring(event){
 const values=form(event),engine=window.rfRecurring;
 const name=values.name.trim(),cents=Math.round(Number(values.amount)*100);
 const payment=(db.recurringV2||[]).find(item=>item.id===recurringEdit);
 const source=db.expenses.find(item=>item.id===recurringSource);
 const [_,unit,count]=engine.frequencies[values.frequency]||[];
 const custom=['custom','multiYear'].includes(values.frequency);
 const interval={unit:custom?values.frequency==='multiYear'?'year':values.unit:unit,count:custom?Number(values.count):count};
 const due=payment?.due||values.due;
 if(!name||!Number.isSafeInteger(cents)||cents<=0||!engine.validDate(due)||!engine.validDate(values.from)||
    !Number.isInteger(interval.count)||interval.count<1||interval.count>120||(values.frequency==='multiYear'&&interval.count<2)||
    !['day','week','month','year'].includes(interval.unit)||!Object.hasOwn(engine.paymentStatuses,values.status)){
  return alert('Zkontroluj částku, data a interval platby.');
 }
 if(source&&(db.recurringV2||[]).some(item=>item.links?.some(link=>link.expense===source.id)))
  return alert('Tento výdaj už je přiřazený k pravidelné platbě.');
 const fields=vehicleFields({cat:values.cat,subcategory:values['recurring-subcategory'],vehicle:values['recurring-vehicle']});
 const change={from:values.from,cents,interval,frequency:values.frequency,status:values.status};
 const proposal=recurringProposal&&currentRecurringSuggestions().find(item=>item.key===recurringProposal);
 if(recurringProposal&&!proposal)return alert('Návrh se změnil. Otevři ho znovu.');
 const history=proposal&&values.from===due?engine.suggestionHistory(proposal.rows,due,change):null;
 if(proposal&&!history&&!confirm('Historické úhrady časově neodpovídají plánu. Uložit platbu bez jejich propojení?'))return;
 const changes=[...(payment?.changes||[]).filter(entry=>entry.from!==change.from),change].sort((a,b)=>a.from.localeCompare(b.from));
 const record={id:payment?.id||uid(),name,due,person:values.person.trim(),cat:values.cat,...fields,changes:history?.changes||changes,
  links:history?.links||payment?.links||(source?[{expense:source.id,due:source.date}]:[])};
 const previous=db.recurringV2;
 const next=[...(previous||[]).filter(item=>item.id!==record.id),record];
 if(!engine.validRecurringSnapshot(next))return alert('Zkontroluj údaje platby a její vazby na transakce.');
 db.recurringV2=next;
 try{await window.rfVaultState.write('rf1',db);}
 catch(error){if(db.recurringV2===next)db.recurringV2=previous;return alert('Platbu se nepodařilo uložit: '+error.message);}
 recurringEdit=null;recurringSource=null;recurringProposal=null;render();
 void syncRecurringPayments();
}
function recurringNextMonth(month,step){
 return window.rfRecurring.occurrence(month+'-01',{unit:'month',count:1},step).slice(0,7);
}
function recurringPlanning(){
 const payments=db.recurringV2||[],engine=window.rfRecurring;
 const now=today(),month=recurringStart||now.slice(0,7);
 const edited=payments.find(payment=>payment.id===recurringEdit);
 const nextYear=engine.occurrence(now,{unit:'year',count:1},1);
 const upcoming=engine.calendarPayments(payments,now,nextYear,now,db.expenses);
 const byExpense=new Map(db.expenses.map(expense=>[expense.id,expense]));
 const paymentList=payments.map(payment=>{
  const last=payment.links?.map(link=>byExpense.get(link.expense)?.date).filter(Boolean).sort().at(-1);
  const next=engine.nextUnpaidDue(payment,now,db.expenses);
  const current=engine.termsOn(payment,now)||payment.changes[0];
  return '<details><summary>'+esc(payment.name)+' · '+money(current.cents/100)+'</summary>'+
   '<p>'+esc([payment.cat,payment.subcategory,payment.vehicle,payment.person,engine.paymentStatuses[current.status]].filter(Boolean).join(' · '))+'</p>'+
   '<p>Poslední úhrada '+esc(last||'—')+' · Další splatnost '+esc(next?.due||'—')+'</p>'+
   '<ul>'+payment.changes.map(change=>'<li>'+esc(change.from)+' · '+money(change.cents/100)+' · '+esc(engine.paymentStatuses[change.status])+'</li>').join('')+'</ul>'+
   '<button type="button" onclick="recurringEdit=\''+esc(payment.id)+'\';recurringSource=null;recurringProposal=null;render()">Upravit platbu</button></details>';
 }).join('');
 const monthly=payments.map(payment=>{
  const terms=engine.termsOn(payment,now);
  if(terms?.status!=='active'||engine.monthRate(terms.cents,terms.interval)>=terms.cents)return null;
  return {payment,cents:Math.round(engine.monthRate(terms.cents,terms.interval))};
 }).filter(Boolean);
 const byCategory=new Map();
 for(const entry of monthly)byCategory.set(entry.payment.cat,(byCategory.get(entry.payment.cat)||0)+entry.cents);
 const dueForecast=upcoming.filter(row=>!row.expense);
 const rangeEnd=recurringNextMonth(month,recurringRange==='year'?12:1)+'-01';
 const calendar=engine.calendarPayments(payments,month+'-01',rangeEnd,now,db.expenses)
  .filter(row=>!recurringCategory||row.payment.cat===recurringCategory);
 return recurringSection('payments','Pravidelné platby','<p id="recurringSyncStatus" role="status">'+esc(recurringSyncMessage)+'</p>'+paymentList+recurringEditor(edited))+recurringSuggestionsPanel()+
  recurringSection('reserve','Finanční rezervy',
   '<p>Doporučená měsíční rezerva '+money(monthly.reduce((total,row)=>total+row.cents,0)/100)+'</p>'+
   [...byCategory].map(([cat,cents])=>line(esc(cat),money(cents/100))).join('')+
   monthly.map(row=>line(esc(row.payment.name),money(row.cents/100))).join('')+
   '<h3>Odhad nejbližších splatností</h3>'+dueForecast.slice(0,8).map(row=>line(esc(row.due+' · '+row.payment.name),money(row.cents/100))).join('')+
   '<p>Odhad na 12 měsíců '+money(dueForecast.reduce((total,row)=>total+row.cents,0)/100)+'</p>')+
  recurringSection('calendar','Kalendář splatnosti',
   '<label>Od měsíce<input type="month" value="'+esc(month)+'" onchange="if(this.value){recurringStart=this.value;render()}"></label>'+
   '<label>Rozsah<select onchange="recurringRange=this.value;render()">'+choiceOptions([['month','Měsíc'],['year','12 měsíců']],recurringRange)+'</select></label>'+
   '<label>Kategorie<select onchange="recurringCategory=this.value;render()">'+choiceOptions([['','Všechny kategorie'],...db.categories.map(name=>[name,name])],recurringCategory)+'</select></label>'+
   (calendar.length?calendar.map(row=>line(esc(row.due+' · '+row.payment.name+' · '+row.status),money(row.cents/100))).join(''):'<p>V tomto období nejsou splatnosti.</p>'));
}

let recurringSyncBusy=false;
let recurringSyncMessage='Pravidelné platby jsou uložené v tomto telefonu.';
function showRecurringSync(message){
 recurringSyncMessage=message;
 const status=document.getElementById('recurringSyncStatus');
 if(status)status.textContent=message;
}

async function syncRecurringPayments(){
 const token=window.rfAuthToken?.();
 if(recurringSyncBusy||!token||!window.rfApiOrigin||!navigator.onLine||
    !window.rfVaultStore.isUnlocked()||window.rfInitializingSync||window.rfWorkBusy?.())return;
 recurringSyncBusy=true;
 const state=window.rfVaultState;
 const sameSession=()=>window.rfAuthToken()===token&&window.rfVaultStore.isUnlocked();
 async function request(body){
  if(!sameSession())throw Error('Přihlášení se změnilo.');
  const url=window.rfApiOrigin+'/sync/recurring-payments';
  const response=await fetch(url,{
   method:body?'POST':'GET',cache:'no-store',signal:AbortSignal.timeout(20000),
   headers:{Authorization:'Bearer '+token,...(body?{'Content-Type':'application/json'}:{})},
   body:body?JSON.stringify(body):undefined,
  });
  if(response.status===409)throw Error('Cloud se mezitím změnil. Synchronizace se zopakuje.');
  if(response.status===404)throw Error('Sdílení pravidelných plateb vyžaduje novější verzi serveru.');
  if(!response.ok)throw Error('Synchronizace plateb se nezdařila (HTTP '+response.status+').');
  if(!sameSession())throw Error('Přihlášení se změnilo.');
  return response.json();
 }
 try{
  const sharing=await state.read('rf-sync-v1');
  if(!sharing||!sameSession())return;
  const remote=await request();
  const baseline=db.recurringV2Sync;
  if(remote.household!==sharing.household||(baseline&&baseline.household!==remote.household))
   throw Error('Pravidelné platby patří jiné domácnosti.');
  if(baseline?.version>remote.version)throw Error('Cloud má starší data. Místní platby zůstaly zachovány.');
  if(window.rfWorkBusy?.())return;
  const local=db.recurringV2,localDecisions=db.recurringV2Decisions;
  const engine=window.rfRecurring;
  const records=engine.mergeRecurringPayments(baseline?.records||[],local||[],remote.records);
  const remoteDecisions=remote.decisions||{};
  const decisions=engine.mergeRecurringDecisions(localDecisions,remoteDecisions);
  const same=(left,right)=>JSON.stringify(left)===JSON.stringify(right);
  const {version}=same(records,remote.records)&&same(decisions,remoteDecisions)?remote:
   await request({household:remote.household,version:remote.version,records,decisions});
  if(!sameSession()||local!==db.recurringV2||localDecisions!==db.recurringV2Decisions||baseline!==db.recurringV2Sync)return;
  if(!same(local||[],records)||!same(localDecisions||{},decisions)||baseline?.version!==version){
   const next={household:remote.household,version,records};
   db.recurringV2=records;
   db.recurringV2Decisions=decisions;
   db.recurringV2Sync=next;
   try{await state.write('rf1',db);}
   catch(error){
    if(db.recurringV2===records)db.recurringV2=local;
    if(db.recurringV2Decisions===decisions)db.recurringV2Decisions=localDecisions;
    if(db.recurringV2Sync===next)db.recurringV2Sync=baseline;
    throw error;
   }
   if(page==='Plánování')window.rfSyncRender?.();
  }
  showRecurringSync('Pravidelné platby jsou synchronizované.');
 }catch(error){showRecurringSync(error.message);}
 finally{recurringSyncBusy=false;}
}
window.addEventListener('online',syncRecurringPayments);
addEventListener('click',event=>{
 if(event.target.closest?.('#nav button')?.textContent==='Plánování')
  queueMicrotask(syncRecurringPayments);
},true);
setInterval(syncRecurringPayments,30000);
