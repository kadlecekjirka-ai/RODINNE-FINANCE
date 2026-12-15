function createExpenseBreakdown(section,panel,title,sortId,byType=false){
 return {section,panel,title,sortId,byType,category:null,subcategory:null,expense:null,receipt:false,sort:'newest'};
}
const breakdown=createExpenseBreakdown('expenseStructure','expenseBreakdown','expenseBreakdownTitle','breakdownSort');
const typeBreakdown=createExpenseBreakdown('expenseTypes','typeBreakdown','typeBreakdownTitle','typeBreakdownSort',true);
let drillEdit=null;
let automobileFilter='';
const expenseOrders={
 newest:['Od nejnovějších',(a,b)=>b.date.localeCompare(a.date)],
 oldest:['Od nejstarších',(a,b)=>a.date.localeCompare(b.date)],
 largest:['Od nejvyšší částky',(a,b)=>b.amount-a.amount],
 smallest:['Od nejnižší částky',(a,b)=>a.amount-b.amount],
};

function breakdownButton(action,value,label,extra=''){
 return '<button type="button" data-breakdown-action="'+action+'" data-breakdown-value="'+esc(value)+'" '+extra+'>'+label+'</button>';
}

function expenseBreakdown(rows,state=breakdown){
 if(state.category===null)return '';
 const automobiles=!state.byType&&state.category===automobileCategory;
 const subcategories=new Map();
 for(const expense of rows){
  if((state.byType?convertType(expense):expense.cat||'')!==state.category)continue;
  if(automobiles&&automobileFilter&&(vehicleFields(expense).vehicle||'unassigned')!==automobileFilter)continue;
  const key=(state.byType?expense.cat:expense.subcategory)||'';
  if(!subcategories.has(key))subcategories.set(key,[]);
  subcategories.get(key).push(expense);
 }
 const selected=state.subcategory===null?[...subcategories.values()].flat():subcategories.get(state.subcategory)||[];
 const current=selected.find(e=>e.id===state.expense);
 const receipt=current&&(db.receipts||[]).find(r=>r.id===current.receiptId||r.link===current.id);
 let html='<div class="breakdown-toolbar">'+breakdownButton('close','','Zavřít výpis')+
  (state.subcategory!==null?breakdownButton('all','',state.byType?'Všechny kategorie':'Všechny podkategorie'):'')+
  '</div><h3 id="'+state.title+'" tabindex="-1">'+esc(state.category||'Bez kategorie')+
  (state.subcategory===null?'':' · '+esc(state.subcategory||(state.byType?'Bez kategorie':'Bez podkategorie')))+'</h3>'+
  '<p id="'+state.panel+'Total">'+money(sum(selected))+' · '+selected.length+(overviewMonthlyCosts?' položek':' transakcí')+'</p>';
 if(automobiles){
  html+='<label>Filtrovat podle vozidla<select id="automobileFilter" onchange="setAutomobileFilter(this.value)">'+
   choiceOptions([['','Všechna vozidla'],['unassigned','Bez přiřazení'],...vehicleNames.map(vehicle=>[vehicle,vehicle])],automobileFilter)+
   '</select></label>';
  if(!current)html+=vehicleOverview();
 }
 if(subcategories.size&&(state.byType||[...subcategories.keys()].some(Boolean))){
  html+='<h4>'+(state.byType?'Kategorie':'Podkategorie')+'</h4><div class="breakdown-list">'+[...subcategories].map(([name,items])=>
   breakdownButton('subcategory',name,line(esc(name||(state.byType?'Bez kategorie':'Bez podkategorie')),money(sum(items))+' · '+items.length),
    'aria-pressed="'+(state.subcategory===name)+'"')).join('')+'</div>';
 }
 if(current?.recurringId){
  const payment=(db.recurringV2||[]).find(item=>item.id===current.recurringId);
  const sources=new Map(db.expenses.map(expense=>[expense.id,expense]));
  const links=(payment?.links||[]).map(link=>sources.get(link.expense)).filter(Boolean);
  const month=current.date.slice(0,7),engine=window.rfRecurring;
  const firstDay=month+'-01';
  const end=engine.occurrence(firstDay,{unit:'month',count:1},1);
  const rates=[engine.termsOn(payment,firstDay),...payment.changes.filter(change=>change.from>firstDay&&change.from<end)]
   .filter(change=>change?.status==='active');
  return html+'<h4>'+esc(current.note)+'</h4>'+line(esc(month),money(current.amount))+
   '<p>Sazba pravidelné platby se přepočte na měsíc a rozdělí podle počtu dní a změn účinných v daném měsíci.</p>'+
   rates.map(change=>line('Sazba od '+esc(change.from),money(engine.monthRate(change.cents,change.interval)/100)+' / měsíc')).join('')+
   '<h4>Související skutečné úhrady</h4>'+
   (links.length?links.map(expense=>line(esc(expense.date+' · '+(expense.note||payment.name)),money(expense.amount))).join(''):'<p>Žádné spárované úhrady.</p>')+
   breakdownButton('back','','Zpět na výpis');
 }
 if(current){
  html+='<h4>Detail výdaje</h4>'+line(esc(current.date),money(current.amount))+
   '<p>'+esc(current.note||'Výdaj bez poznámky')+'</p>'+
   '<p>'+esc([current.cat,current.subcategory,current.vehicle,current.type,current.person].filter(Boolean).join(' · '))+'</p>'+
   '<div class="breakdown-toolbar">'+breakdownButton('edit',current.id,'Upravit výdaj')+breakdownButton('recurring',current.id,'Vytvořit pravidelnou platbu')+
   breakdownButton('back','','Zpět na transakce')+
   (receipt?breakdownButton('receipt','','Zobrazit účtenku','aria-expanded="'+state.receipt+'"'):'')+'</div>';
  if(receipt&&state.receipt){
   html+='<h4>Připojená účtenka</h4>'+line(esc([receipt.shop,receipt.date].filter(Boolean).join(' · ')),money(receipt.total))+
    (receipt.items||[]).map(item=>line(esc(item.name),money(item.amount))).join('')+
    breakdownButton('file',receipt.id,'Stáhnout soubor účtenky');
  }
  return html;
 }
 const sort='<label>Řazení transakcí<select id="'+state.sortId+'" onchange="setBreakdownSort(this)">'+
  Object.entries(expenseOrders).map(([key,[label]])=>'<option value="'+key+'"'+(key===state.sort?' selected':'')+'>'+label+'</option>').join('')+'</select></label>';
 const ordered=[...selected].sort(expenseOrders[state.sort][1]);
 return html+sort+'<div class="breakdown-list">'+(ordered.length?ordered.map(e=>
  breakdownButton('detail',e.id,line(esc([e.date,e.note||e.subcategory||'Výdaj',automobiles?e.vehicle:'',state.byType?(e.cat||'Bez kategorie'):'',state.byType?(e.person||'Bez přiřazeného uživatele'):e.person].filter(Boolean).join(' · ')),money(e.amount)))).join(''):
  '<p>V tomto období nejsou žádné výdaje.</p>')+'</div>';
}

function setAutomobileFilter(value){
 automobileFilter=value;
 breakdown.expense=null;
 breakdown.receipt=false;
 render();
 $('automobileFilter')?.focus();
}

function setBreakdownSort(select){
 const state=select.id===typeBreakdown.sortId?typeBreakdown:breakdown;
 if(!Object.hasOwn(expenseOrders,select.value))return;
 state.sort=select.value;render();$(state.sortId)?.focus();
}

function handleExpenseBreakdown(event){
 const state=event.currentTarget.id===typeBreakdown.section?typeBreakdown:breakdown;
 const control=event.target.closest('[data-breakdown-action]');
 if(!control||!event.currentTarget.contains(control))return;
 if(event.type==='keydown'){
  if(control.tagName.toLowerCase()!=='g'||!['Enter',' '].includes(event.key))return;
  event.preventDefault();
 }
 const {breakdownAction:action,breakdownValue:value}=control.dataset;
 if(action==='file'){void openReceipt(value);return;}
 if(action==='recurring'){startRecurringFromExpense(value);return;}
 if(action==='edit'){drillEdit=state;page='Výdaje';editExpense(value);return;}
 if(action==='category'||action==='close'){
  Object.assign(state,{category:action==='close'?null:value,subcategory:null,expense:null,receipt:false});
 }
 if(action==='subcategory'||action==='all'){state.subcategory=action==='all'?null:value;state.expense=null;state.receipt=false;}
 if(action==='detail'||action==='back'){state.expense=action==='back'?null:value;state.receipt=false;}
 if(action==='receipt')state.receipt=!state.receipt;
 render();
 const panel=$(state.panel);
 if(action==='receipt'){panel?.querySelector('[data-breakdown-action="receipt"]')?.focus();return;}
 if(action==='close'){$(state.section)?.querySelector('.breakdown-list button')?.focus();return;}
 $(state.title)?.focus({preventScroll:true});
 panel?.scrollIntoView({block:'start'});
}

function cancelDrillEdit(){
 const state=drillEdit;
 drillEdit=null;edit=null;page='Přehled';render();
 if(state)$(state.title)?.focus();
}

function interactiveExpenseChart(rows,state=breakdown){
 const totals=new Map();
 for(const expense of rows){
  const key=state.byType?convertType(expense):expense.cat||'';
  totals.set(key,(totals.get(key)||0)+expense.amount);
 }
 const groups=(state.byType?types:[...new Set([...db.categories,...totals.keys()])]).map((category,index)=>(
  {category,total:totals.get(category)||0,index,color:palette[index%palette.length]}
 ));
 const entries=state.byType?groups:groups.filter(entry=>entry.total>0||entry.category===automobileCategory).sort((a,b)=>b.total-a.total);
 const total=entries.reduce((sum,entry)=>sum+entry.total,0);
 if(!entries.length)return '<p>V tomto období nejsou žádné výdaje.</p>';
 let offset=0;
 const arc=entries.map(({category,total:subtotal,color,index})=>{
  const share=total?subtotal/total*100:0;
  const item='<g tabindex="0" role="button" aria-label="'+esc((category||'Bez kategorie')+' v grafu')+
   '" aria-pressed="'+(state.category===category)+'" data-breakdown-action="category" data-breakdown-value="'+esc(category)+'">'+
   (share>0?'<circle class="breakdown-segment" cx="80" cy="80" r="63" pathLength="100" fill="none" stroke="'+color+'" stroke-width="20" stroke-dasharray="'+share+
   ' '+(100-share)+'" stroke-dashoffset="'+(-offset)+'" transform="rotate(-90 80 80)"/>':
    '<circle class="breakdown-marker" cx="'+(state.byType?55+(index%3)*25:80)+'" cy="'+(state.byType?67+Math.floor(index/3)*26:80)+'" r="9" fill="'+color+'" stroke="var(--card)" stroke-width="2"/>')+'</g>';
  offset+=share;return item;
 }).join('');
 const chart='<svg class="breakdown-ring" viewBox="0 0 160 160" aria-label="'+(state.byType?'Graf charakteru výdajů':'Graf struktury výdajů')+'">'+arc+'</svg>';
 const list=entries.map(({category,total:subtotal,index,color})=>
  breakdownButton('category',category,line(tile(state.byType?['clock','cart','calendar','bag','wrench','house'][index]:catIcon(category),index)+esc(category||'Bez kategorie'),
   money(subtotal)+' · '+(total?subtotal/total*100:0).toFixed(1)+' %')+
   '<div class="bar"><i style="background:'+color+';width:'+(total?subtotal/total*100:0)+'%"></i></div>',
   'aria-pressed="'+(state.category===category)+'"')).join('');
 return chart+'<div class="breakdown-list">'+list+'</div>';
}
