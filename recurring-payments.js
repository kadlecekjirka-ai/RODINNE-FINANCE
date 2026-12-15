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
