const dayMs=86400000;
export const frequencies={
 weekly:['Týdně','week',1],monthly:['Měsíčně','month',1],quarterly:['Čtvrtletně','month',3],
 semiannual:['Pololetně','month',6],annual:['Ročně','month',12],
 multiYear:['Jednou za několik let','year',2],custom:['Vlastní interval','month',1],
};
export const paymentStatuses={active:'Aktivní',paused:'Pozastavená',ended:'Ukončená'};
const iso=date=>date.toISOString().slice(0,10);
const asDate=date=>new Date(date+'T00:00:00Z');
export function validDate(value){
 if(typeof value!=='string'||!/^20\d\d-\d\d-\d\d$/.test(value))return false;
 const date=asDate(value);
 return Number.isFinite(+date)&&iso(date)===value;
}
export function monthRate(cents,interval){
 const {unit,count}=interval;
 return unit==='day'?cents*365/(12*count):unit==='week'?cents*52/(12*count):
  unit==='year'?cents/(12*count):cents/count;
}
export function occurrence(first,interval,index){
 const date=asDate(first),{unit,count}=interval;
 const step=count*index;
 if(unit==='day'||unit==='week')return iso(new Date(+date+step*(unit==='week'?7:1)*dayMs));
 const day=date.getUTCDate();
 date.setUTCDate(1);
 date.setUTCMonth(date.getUTCMonth()+step*(unit==='year'?12:1));
 const last=new Date(Date.UTC(date.getUTCFullYear(),date.getUTCMonth()+1,0)).getUTCDate();
 date.setUTCDate(Math.min(day,last));
 return iso(date);
}
export function termsOn(payment,date){
 return (payment.changes||[]).findLast(change=>change.from<=date);
}

export function monthlyCost(payment,month){
 const start=asDate(month+'-01');
 const end=new Date(Date.UTC(start.getUTCFullYear(),start.getUTCMonth()+1,1));
 const days=(end-start)/dayMs;
 let cost=0;
 for(let index=0;index<days;index++){
  const date=iso(new Date(+start+index*dayMs));
  const terms=termsOn(payment,date);
  if(terms?.status==='active')cost+=monthRate(terms.cents,terms.interval)/days;
 }
 return Math.round(cost);
}

export function calendarPayments(payments,start,end,today,expenses=[]){
 const byId=new Map(expenses.map(expense=>[expense.id,expense]));
 const rows=[];
 for(const payment of payments){
  if(!validDate(payment.due))continue;
  const changes=payment.changes||[];
  const byDue=new Map((payment.links||[]).filter(link=>byId.has(link.expense)).map(link=>[link.due,byId.get(link.expense)]));
  for(const [index,terms] of changes.entries()){
   if(terms.status!=='active'||!Number.isInteger(terms.interval?.count)||terms.interval.count<1||
      !['day','week','month','year'].includes(terms.interval.unit))continue;
   const until=changes[index+1]?.from||end;
   if(terms.from>=end||until<=start)continue;
   const lower=[start,terms.from,payment.due].sort().at(-1);
   const upper=[end,until].sort()[0];
   const days=Math.max(0,(asDate(lower)-asDate(payment.due))/dayMs);
   const minStep=terms.interval.count*({day:1,week:7,month:28,year:365}[terms.interval.unit]);
   const maxStep=terms.interval.count*({day:1,week:7,month:31,year:366}[terms.interval.unit]);
   const first=Math.max(0,Math.floor(days/maxStep)-1);
   const limit=Math.ceil((asDate(upper)-asDate(payment.due))/dayMs/minStep)+2;
   for(let index=first;index<limit;index++){
    const due=occurrence(payment.due,terms.interval,index);
    if(due>=upper)break;
    if(due<lower)continue;
    const expense=byDue.get(due);
    const difference=(asDate(due)-asDate(today))/dayMs;
    rows.push({payment,due,cents:terms.cents,expense,status:expense?'Uhrazeno':difference<0?'Po splatnosti':difference<=7?'Blížící se splatnost':'Čeká na úhradu'});
   }
  }
 }
 return rows.sort((a,b)=>a.due.localeCompare(b.due)||a.payment.name.localeCompare(b.payment.name,'cs'));
}

export function nextUnpaidDue(payment,today,expenses=[]){
 const links=payment.links||[];
 const expenseIds=new Set(expenses.map(expense=>expense.id));
 const paid=new Set(links.filter(link=>expenseIds.has(link.expense)).map(link=>link.due));
 for(const [index,terms] of (payment.changes||[]).entries()){
  if(terms.status!=='active')continue;
  const start=[today,terms.from,payment.due].sort().at(-1);
  const end=occurrence(start,terms.interval,paid.size+2);
  const until=payment.changes[index+1]?.from||end;
  if(start>=until)continue;
  const next=calendarPayments([payment],start,[end,until].sort()[0],today,expenses)
   .find(row=>!row.expense);
  if(next)return next;
 }
}

const uuid=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
const within=(value,length)=>typeof value==='string'&&value.length<=length;

export function validRecurringSnapshot(records){
 if(!Array.isArray(records)||records.length>500)return false;
 const ids=new Set(),expenses=new Set();
 for(const record of records){
  if(!record||!uuid.test(record.id)||ids.has(record.id)||!validDate(record.due)||
     !within(record.name,120)||!record.name.trim()||!within(record.person,100)||
     !within(record.cat,200)||!within(record.subcategory??'',200)||!within(record.vehicle??'',200)||
     Object.keys(record).some(key=>!['id','name','due','person','cat','subcategory','vehicle','changes','links'].includes(key))||
     !Array.isArray(record.changes)||!record.changes.length||record.changes.length>500||
     !Array.isArray(record.links)||record.links.length>2000)return false;
  ids.add(record.id);
  let previous='';
  for(const terms of record.changes){
   if(!terms||!validDate(terms.from)||terms.from<=previous||
      !Number.isSafeInteger(terms.cents)||terms.cents<1||terms.cents>1e10||
      !Object.hasOwn(paymentStatuses,terms.status)||!Object.hasOwn(frequencies,terms.frequency)||
      !['day','week','month','year'].includes(terms.interval?.unit)||
      !Number.isInteger(terms.interval.count)||terms.interval.count<1||terms.interval.count>120||
      Object.keys(terms).some(key=>!['from','cents','status','frequency','interval'].includes(key))||
      Object.keys(terms.interval).some(key=>!['unit','count'].includes(key)))return false;
   previous=terms.from;
  }
  const paidDates=new Set();
  for(const link of record.links){
   if(!link||!uuid.test(link.expense)||expenses.has(link.expense)||paidDates.has(link.due)||!validDate(link.due)||
      Object.keys(link).some(key=>!['expense','due'].includes(key)))return false;
   expenses.add(link.expense);
   paidDates.add(link.due);
  }
 }
 return true;
}

export function mergeRecurringPayments(base,local,remote){
 const eq=(left,right)=>JSON.stringify(left)===JSON.stringify(right);
 const indexed=records=>new Map(records.map(record=>[record.id,record]));
 const baseline=indexed(base),current=indexed(local),cloud=indexed(remote);
 const merged=new Map(cloud);
 for(const [id,record] of current){
  if(eq(record,baseline.get(id))||eq(record,cloud.get(id)))continue;
  if(cloud.has(id)&&!eq(cloud.get(id),baseline.get(id)))
   throw Error('Stejná pravidelná platba byla upravena na obou zařízeních. Obě úpravy jsou zachovány.');
  if(baseline.has(id)&&!cloud.has(id))throw Error('V cloudu chybí dříve synchronizovaná platba.');
  merged.set(id,record);
 }
 const records=[...merged.values()];
 if(!validRecurringSnapshot(records))throw Error('Zkontroluj pravidelné platby a duplicitní vazby na výdaje.');
 return records;
}

export function repaymentCandidates(payments,transaction){
 if(!validDate(transaction.date)||!Number.isFinite(transaction.amount)||transaction.amount<=0)return [];
 const date=asDate(transaction.date);
 const start=iso(new Date(+date-15*dayMs));
 const end=iso(new Date(+date+16*dayMs));
 const normalize=value=>String(value??'').normalize('NFD').replace(/\p{M}/gu,'').toLowerCase()
  .replace(/[^a-z0-9]+/g,' ').trim();
 const note=normalize(transaction.note);
 const matches=[];
 for(const payment of payments){
  if(payment.person&&normalize(payment.person)!==normalize(transaction.person))continue;
  const occupied=new Set((payment.links||[]).map(link=>link.due));
  const nearest=calendarPayments([payment],start,end,transaction.date)
   .filter(row=>!occupied.has(row.due))
   .sort((a,b)=>Math.abs(asDate(a.due)-date)-Math.abs(asDate(b.due)-date))[0];
  if(!nearest)continue;
  const name=normalize(payment.name);
  const similar=name.length>=4&&(' '+note+' ').includes(' '+name+' ');
  const sameCategory=transaction.cat!=='K upřesnění'&&transaction.cat===payment.cat&&
   (!payment.subcategory||transaction.subcategory===payment.subcategory);
  const cents=Math.round(transaction.amount*100);
  if(!similar&&!(sameCategory&&Math.abs(nearest.cents-cents)<=nearest.cents*.10))continue;
  matches.push({...nearest,changedAmount:cents!==nearest.cents});
 }
 return matches;
}

export function linkRepayment(payments,transaction,paymentId,due,updateAmount){
 if(payments.some(payment=>payment.links.some(link=>link.expense===transaction.id)))
  throw Error('Tento výdaj už je přiřazený k pravidelné platbě.');
 const match=repaymentCandidates(payments,transaction)
  .find(row=>row.payment.id===paymentId&&row.due===due);
 if(!match)throw Error('Zvolená splátka už není dostupná. Zkontroluj přiřazení v náhledu výpisu.');
 const payment=match.payment;
 let changes=payment.changes;
 if(updateAmount&&match.changedAmount){
  const terms=termsOn(payment,due);
  const end=occurrence(due,terms.interval,2);
  const next=calendarPayments([payment],due,end,due).find(row=>row.due>due)?.due;
  if(!next)throw Error('Další splatnost není dostupná. Ulož import bez změny budoucí částky.');
  // A separately scheduled change takes precedence over an import suggestion.
  if(changes.some(change=>change.from>due))throw Error('Platba už má naplánovanou změnu částky. Ulož import bez změny budoucí částky.');
  changes=[...changes,{...terms,from:next,cents:Math.round(transaction.amount*100)}];
 }
 const updated={...payment,changes,links:[...payment.links,{expense:transaction.id,due}]};
 const records=payments.map(record=>record===payment?updated:record);
 if(!validRecurringSnapshot(records))throw Error('Přiřazení nelze uložit. Zkontroluj údaje pravidelné platby.');
 return records;
}

// Rows are a projection for reports. Only actual expenses and links are persisted.
export function projectedExpenses(expenses,payments,period,today){
 const replaced=new Set(payments.flatMap(payment=>(payment.links||[]).map(link=>link.expense)));
 const prefix=period||'';
 const rows=expenses.filter(expense=>expense.date.startsWith(prefix)&&!replaced.has(expense.id));
 const currentMonth=today.slice(0,7);
 const lastMonth=period?.length>=7?period.slice(0,7):period?period+'-12':currentMonth;
 for(const payment of payments){
  const first=payment.changes?.[0]?.from;
  if(!validDate(first))continue;
  const firstMonth=first.slice(0,7);
  const windowStart=period?.length>=7?lastMonth:period?period+'-01':firstMonth;
  for(let month=firstMonth>windowStart?firstMonth:windowStart;month<=lastMonth;
      month=occurrence(month+'-01',{unit:'month',count:1},1).slice(0,7)){
   const start=asDate(month+'-01');
   const end=occurrence(month+'-01',{unit:'month',count:1},1);
   const days=(asDate(end)-start)/dayMs;
   let accumulated=0;
   const parts=new Map();
   for(let index=0;index<days;index++){
    const date=iso(new Date(+start+index*dayMs));
    const terms=termsOn(payment,date);
    if(terms?.status!=='active')continue;
    const before=Math.round(accumulated);
    accumulated+=monthRate(terms.cents,terms.interval)/days;
    const cents=Math.round(accumulated)-before;
    if(!cents||!date.startsWith(prefix))continue;
    const forecast=date>today;
    if(!parts.has(forecast))parts.set(forecast,{date,cents:0,forecast});
    parts.get(forecast).cents+=cents;
   }
   for(const {date,cents,forecast} of parts.values())rows.push({
    id:'recurring:'+payment.id+':'+date,recurringId:payment.id,date,amount:cents/100,
    cat:payment.cat,subcategory:payment.subcategory,vehicle:payment.vehicle,person:payment.person,
    note:payment.name+(forecast?' · Odhad':' · Rozpočítaný náklad'),forecast,
   });
  }
 }
 return rows;
}

export function suggestRecurringPayments(expenses,payments,decisions={}){
 const linked=new Set(payments.flatMap(payment=>(payment.links||[]).map(link=>link.expense)));
 const groups=new Map();
 for(const expense of expenses){
  if(!/^[a-f0-9]{64}$/.test(expense.bankCode||'')||!uuid.test(expense.id)||
     !validDate(expense.date)||!Number.isFinite(expense.amount)||expense.amount<=0)continue;
  const note=String(expense.note||'').normalize('NFD').replace(/\p{M}/gu,'').toLowerCase()
   .replace(/\b\d{1,2}[./-]\d{1,2}[./-]\d{2,4}\b/g,' ')
   .replace(/[^a-z0-9]+/g,' ').trim();
  if(note.length<4||['neznama platba','platba kartou','trvala platba','inkaso'].includes(note))continue;
  const key=JSON.stringify([note,expense.person||'',expense.cat||'',expense.subcategory||'',expense.vehicle||'']);
  if(!groups.has(key))groups.set(key,[]);
  groups.get(key).push(expense);
 }
 const suggestions=[];
 for(const [key,group] of groups){
  if(Object.hasOwn(decisions,key)&&decisions[key].ignored)continue;
  if(group.some(expense=>linked.has(expense.id)))continue;
  const rows=[...new Map(group.map(expense=>[expense.bankCode,expense])).values()].sort((a,b)=>a.date.localeCompare(b.date));
  if(rows.length<3||rows.at(-1).date<=(decisions[key]?.through||''))continue;
  const amounts=rows.map(expense=>Math.round(expense.amount*100)).sort((a,b)=>a-b);
  const median=amounts[Math.floor(amounts.length/2)];
  if(amounts[0]<median*.75||amounts.at(-1)>median*1.25)continue;
  for(const [frequency,maxError] of [['weekly',2],['monthly',6],['quarterly',8],['semiannual',12],['annual',15]]){
   const [,unit,count]=frequencies[frequency];
   const interval={unit,count};
   if(!rows.every((expense,index)=>Math.abs(asDate(expense.date)-asDate(occurrence(rows[0].date,interval,index)))/dayMs<=maxError))continue;
   suggestions.push({key,rows,frequency});
   break;
  }
 }
 return suggestions.sort((a,b)=>b.rows.at(-1).date.localeCompare(a.rows.at(-1).date));
}

export function suggestionHistory(rows,due,change){
 const links=[],changes=[];
 for(const [index,expense] of rows.entries()){
  const scheduled=occurrence(due,change.interval,index);
  const cents=Math.round(expense.amount*100);
  if(!validDate(scheduled)||Math.abs(asDate(scheduled)-asDate(expense.date))/dayMs>15)return null;
  links.push({expense:expense.id,due:scheduled});
  if(changes.at(-1)?.cents!==cents)changes.push({...change,from:scheduled,cents});
 }
 if(changes.at(-1)?.cents!==change.cents){
  changes.push({...change,from:occurrence(due,change.interval,rows.length)});
 }
 return {links,changes};
}

export function validRecurringDecisions(value){
 if(!value||typeof value!=='object'||Array.isArray(value))return false;
 const entries=Object.entries(value);
 return entries.length<=1000&&entries.every(([key,decision])=>{
  if(key.length>1200||!decision||typeof decision.ignored!=='boolean'||!validDate(decision.through)||
     Object.keys(decision).length!==2)return false;
  try{
   const parts=JSON.parse(key);
   return Array.isArray(parts)&&parts.length===5&&parts.every(part=>typeof part==='string');
  }catch{return false;}
 });
}

export function mergeRecurringDecisions(local={},remote={}){
 const entries=new Map();
 for(const source of [local,remote]){
  for(const [key,decision] of Object.entries(source)){
   const previous=entries.get(key);
   entries.set(key,{
    ignored:decision.ignored||previous?.ignored||false,
    through:previous?.through>decision.through?previous.through:decision.through,
   });
  }
 }
 return Object.fromEntries([...entries].sort(([a],[b])=>a<b?-1:a>b?1:0));
}
