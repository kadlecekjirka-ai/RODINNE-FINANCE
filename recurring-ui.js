let recurringEdit=null,recurringSource=null,recurringStart='',recurringRange='month',recurringCategory='';
const recurringPanels=new Set();
function recurringSection(id,title,content){
 return '<details class="rf-main-setting" data-recurring-panel="'+id+'" '+(recurringPanels.has(id)?'open':'')+
  ' ontoggle="if(this.isConnected){if(this.open)recurringPanels.add(this.dataset.recurringPanel);else recurringPanels.delete(this.dataset.recurringPanel)}"><summary>'+
  title+'</summary>'+content+'</details>';
}
function startRecurringFromExpense(id){
 recurringEdit=null;recurringSource=id;recurringPanels.add('payments');go('Plánování');
}
function recurringEditor(payment){
 const source=db.expenses.find(item=>item.id===recurringSource);
 const record=payment||source||{};
 const {frequencies,paymentStatuses}=window.rfRecurring;
 const terms=payment?.changes.at(-1),interval=terms?.interval||{unit:'month',count:1};
 const cat=record.cat||db.categories[0];
 return '<form onsubmit="saveRecurring(event)">'+
  '<label>Název platby<input required maxlength="120" name="name" value="'+esc(payment?.name||source?.note||'')+'"></label>'+
  '<label>Částka Kč<input required type="number" min=".01" max="100000000" step=".01" name="amount" value="'+esc(terms?terms.cents/100:source?.amount||'')+'"></label>'+
  '<label>Kategorie<select name="cat" onchange="toggleVehicleEditor(this.form.querySelector(\'[data-vehicle-editor]\'),this.value)">'+opts(db.categories,cat)+'</select></label>'+
  vehicleEditor({...record,cat},'','recurring-')+
  '<label>Uživatel<input name="person" maxlength="100" value="'+esc(record.person||'')+'"></label>'+
  '<label>Frekvence<select name="frequency" onchange="this.form.querySelector(\'[data-custom-period]\').hidden=!['+"'custom','multiYear'"+'].includes(this.value)">'+
  choiceOptions(Object.entries(frequencies).map(([key,[label]])=>[key,label]),terms?.frequency||'monthly')+'</select></label>'+
  '<div data-custom-period '+(['custom','multiYear'].includes(terms?.frequency)?'':'hidden')+'><label>Počet jednotek<input name="count" type="number" min="1" max="120" step="1" value="'+interval.count+'"></label>'+
  '<label>Jednotka intervalu<select name="unit">'+choiceOptions([['day','Dny'],['week','Týdny'],['month','Měsíce'],['year','Roky']],interval.unit)+'</select></label></div>'+
  '<label>První splatnost<input required name="due" type="date" '+(payment?'readonly':'')+' value="'+esc(payment?.due||source?.date||today())+'"></label>'+
  '<label>Platí od<input required name="from" type="date" value="'+esc(payment?today():source?.date||today())+'"></label>'+
  '<label>Stav<select name="status">'+choiceOptions(Object.entries(paymentStatuses),terms?.status||'active')+'</select></label>'+
  '<button>Uložit pravidelnou platbu</button>'+
  (payment||source?'<button type="button" onclick="recurringEdit=null;recurringSource=null;render()">Zrušit úpravu</button>':'')+'</form>';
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
 const changes=[...(payment?.changes||[]).filter(entry=>entry.from!==change.from),change].sort((a,b)=>a.from.localeCompare(b.from));
 const record={id:payment?.id||uid(),name,due,person:values.person.trim(),cat:values.cat,...fields,changes,
  links:payment?.links||(source?[{expense:source.id,due:source.date}]:[])};
 const previous=db.recurringV2;
 const next=[...(previous||[]).filter(item=>item.id!==record.id),record];
 db.recurringV2=next;
 try{await window.rfVaultState.write('rf1',db);}
 catch(error){if(db.recurringV2===next)db.recurringV2=previous;return alert('Platbu se nepodařilo uložit: '+error.message);}
 recurringEdit=null;recurringSource=null;render();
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
   '<button type="button" onclick="recurringEdit=\''+esc(payment.id)+'\';recurringSource=null;render()">Upravit platbu</button></details>';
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
 return recurringSection('payments','Pravidelné platby',paymentList+recurringEditor(edited))+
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
