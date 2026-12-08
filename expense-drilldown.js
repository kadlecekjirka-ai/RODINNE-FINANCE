const breakdown={category:null,subcategory:null,expense:null,receipt:false,sort:'newest'};
let drillEdit=false;
const expenseOrders={
 newest:['Od nejnovějších',(a,b)=>b.date.localeCompare(a.date)],
 oldest:['Od nejstarších',(a,b)=>a.date.localeCompare(b.date)],
 largest:['Od nejvyšší částky',(a,b)=>b.amount-a.amount],
 smallest:['Od nejnižší částky',(a,b)=>a.amount-b.amount],
};

function breakdownButton(action,value,label,extra=''){
 return '<button type="button" data-breakdown-action="'+action+'" data-breakdown-value="'+esc(value)+'" '+extra+'>'+label+'</button>';
}

function expenseBreakdown(rows){
 if(breakdown.category===null)return '';
 const subcategories=new Map();
 for(const expense of rows){
  if((expense.cat||'')!==breakdown.category)continue;
  const key=expense.subcategory||'';
  if(!subcategories.has(key))subcategories.set(key,[]);
  subcategories.get(key).push(expense);
 }
 const selected=breakdown.subcategory===null?rows.filter(e=>(e.cat||'')===breakdown.category):subcategories.get(breakdown.subcategory)||[];
 const current=selected.find(e=>e.id===breakdown.expense);
 const receipt=current&&(db.receipts||[]).find(r=>r.id===current.receiptId||r.link===current.id);
 let html='<div class="breakdown-toolbar">'+breakdownButton('close','','Zavřít výpis')+
  (breakdown.subcategory!==null?breakdownButton('all','','Všechny podkategorie'):'')+
  '</div><h3 id="expenseBreakdownTitle" tabindex="-1">'+esc(breakdown.category||'Bez kategorie')+
  (breakdown.subcategory===null?'':' · '+esc(breakdown.subcategory||'Bez podkategorie'))+'</h3>'+
  '<p id="expenseBreakdownTotal">'+money(sum(selected))+' · '+selected.length+' transakcí</p>';
 if([...subcategories.keys()].some(Boolean)){
  html+='<h4>Podkategorie</h4><div class="breakdown-list">'+[...subcategories].map(([name,items])=>
   breakdownButton('subcategory',name,line(esc(name||'Bez podkategorie'),money(sum(items))+' · '+items.length),
    'aria-pressed="'+(breakdown.subcategory===name)+'"')).join('')+'</div>';
 }
 if(current){
  html+='<h4>Detail výdaje</h4>'+line(esc(current.date),money(current.amount))+
   '<p>'+esc(current.note||'Výdaj bez poznámky')+'</p>'+
   '<p>'+esc([current.cat,current.subcategory,current.vehicle,current.type,current.person].filter(Boolean).join(' · '))+'</p>'+
   '<div class="breakdown-toolbar">'+breakdownButton('edit',current.id,'Upravit výdaj')+
   breakdownButton('back','','Zpět na transakce')+
   (receipt?breakdownButton('receipt','','Zobrazit účtenku','aria-expanded="'+breakdown.receipt+'"'):'')+'</div>';
  if(receipt&&breakdown.receipt){
   html+='<h4>Připojená účtenka</h4>'+line(esc([receipt.shop,receipt.date].filter(Boolean).join(' · ')),money(receipt.total))+
    (receipt.items||[]).map(item=>line(esc(item.name),money(item.amount))).join('')+
    breakdownButton('file',receipt.id,'Stáhnout soubor účtenky');
  }
  return html;
 }
 const sort='<label>Řazení transakcí<select id="breakdownSort" onchange="setBreakdownSort(this.value)">'+
  Object.entries(expenseOrders).map(([key,[label]])=>'<option value="'+key+'"'+(key===breakdown.sort?' selected':'')+'>'+label+'</option>').join('')+'</select></label>';
 const ordered=[...selected].sort(expenseOrders[breakdown.sort][1]);
 return html+sort+'<div class="breakdown-list">'+(ordered.length?ordered.map(e=>
  breakdownButton('detail',e.id,line(esc([e.date,e.note||e.subcategory||'Výdaj',e.person].filter(Boolean).join(' · ')),money(e.amount)))).join(''):
  '<p>V tomto období nejsou žádné výdaje.</p>')+'</div>';
}

function setBreakdownSort(sort){
 if(!Object.hasOwn(expenseOrders,sort))return;
 breakdown.sort=sort;render();$('breakdownSort')?.focus();
}

function handleExpenseBreakdown(event){
 const control=event.target.closest('[data-breakdown-action]');
 if(!control||!event.currentTarget.contains(control))return;
 if(event.type==='keydown'){
  if(control.tagName.toLowerCase()!=='g'||!['Enter',' '].includes(event.key))return;
  event.preventDefault();
 }
 const {breakdownAction:action,breakdownValue:value}=control.dataset;
 if(action==='file'){void openReceipt(value);return;}
 if(action==='edit'){drillEdit=true;page='Výdaje';editExpense(value);return;}
 if(action==='category'||action==='close'){
  Object.assign(breakdown,{category:action==='close'?null:value,subcategory:null,expense:null,receipt:false});
 }
 if(action==='subcategory'||action==='all'){breakdown.subcategory=action==='all'?null:value;breakdown.expense=null;breakdown.receipt=false;}
 if(action==='detail'||action==='back'){breakdown.expense=action==='back'?null:value;breakdown.receipt=false;}
 if(action==='receipt')breakdown.receipt=!breakdown.receipt;
 render();
 const panel=$('expenseBreakdown');
 if(action==='receipt'){panel?.querySelector('[data-breakdown-action="receipt"]')?.focus();return;}
 if(action==='close'){$('expenseStructure')?.querySelector('.breakdown-list button')?.focus();return;}
 $('expenseBreakdownTitle')?.focus({preventScroll:true});
 panel?.scrollIntoView({block:'start'});
}

function cancelDrillEdit(){
 drillEdit=false;edit=null;page='Přehled';render();
 $('expenseBreakdownTitle')?.focus();
}

function interactiveCategoryChart(rows){
 const totals=new Map();
 for(const expense of rows){
  const key=expense.cat||'';
  totals.set(key,(totals.get(key)||0)+expense.amount);
 }
 const entries=[...new Set([...db.categories,...totals.keys()])].map((category,index)=>(
  {category,total:totals.get(category)||0,index,color:palette[index%palette.length]}
 )).filter(entry=>entry.total>0).sort((a,b)=>b.total-a.total);
 const total=entries.reduce((sum,entry)=>sum+entry.total,0);
 if(!entries.length)return '<p>V tomto období nejsou žádné výdaje.</p>';
 let offset=0;
 const arc=entries.map(({category,total:subtotal,color})=>{
  const share=subtotal/total*100;
  const item='<g tabindex="0" role="button" aria-label="'+esc((category||'Bez kategorie')+' v grafu')+
   '" aria-pressed="'+(breakdown.category===category)+'" data-breakdown-action="category" data-breakdown-value="'+esc(category)+'">'+
   '<circle cx="80" cy="80" r="63" pathLength="100" fill="none" stroke="'+color+'" stroke-width="20" stroke-dasharray="'+share+
   ' '+(100-share)+'" stroke-dashoffset="'+(-offset)+'" transform="rotate(-90 80 80)"/></g>';
  offset+=share;return item;
 }).join('');
 const chart='<svg class="breakdown-ring" viewBox="0 0 160 160" aria-label="Graf struktury výdajů">'+arc+
  '<text x="80" y="84" text-anchor="middle">'+esc(money(total))+'</text></svg>';
 const list=entries.map(({category,total:subtotal,index,color})=>
  breakdownButton('category',category,line(tile(catIcon(category),index)+esc(category||'Bez kategorie'),
   money(subtotal)+' · '+(subtotal/total*100).toFixed(1)+' %')+
   '<div class="bar"><i style="background:'+color+';width:'+subtotal/total*100+'%"></i></div>',
   'aria-pressed="'+(breakdown.category===category)+'"')).join('');
 return chart+'<div class="breakdown-list">'+list+'</div>';
}
