import {test} from 'node:test';
import assert from 'node:assert/strict';
import {calendarPayments,monthRate,monthlyCost,occurrence} from '../recurring-payments.js';

test('normalizes annual, quarterly and multiyear costs in cents',()=>{
 assert.equal(monthRate(600000,{unit:'year',count:1}),50000);
 assert.equal(monthRate(120000,{unit:'month',count:3}),40000);
 assert.equal(monthRate(360000,{unit:'year',count:2}),15000);
 assert.equal(monthRate(1200,{unit:'week',count:1}),5200);
});
test('honors historical prices, partial months and a pause',()=>{
 const interval={unit:'month',count:1};
 const payment={changes:[
  {from:'2026-01-01',cents:31000,interval,status:'active'},
  {from:'2026-01-16',cents:62000,interval,status:'active'},
  {from:'2026-02-01',cents:62000,interval,status:'paused'},
 ]};
 assert.equal(monthlyCost(payment,'2025-12'),0);
 assert.equal(monthlyCost(payment,'2026-01'),47000);
 assert.equal(monthlyCost(payment,'2026-02'),0);
});
test('clamps short months without shifting the original day and tracks confirmed repayments',()=>{
 const interval={unit:'month',count:1};
 assert.equal(occurrence('2026-01-31',interval,1),'2026-02-28');
 assert.equal(occurrence('2026-01-31',interval,2),'2026-03-31');
 const p={name:'Záloha',due:'2026-01-31',changes:[{from:'2026-01-01',cents:30000,interval,status:'active'}],
  links:[{expense:'paid',due:'2026-01-31'}]};
 const rows=calendarPayments([p],'2026-01-01','2026-05-01','2026-03-27',[{id:'paid'}]);
 assert.deepEqual(rows.map(row=>[row.due,row.status]),[
  ['2026-01-31','Uhrazeno'],['2026-02-28','Po splatnosti'],
  ['2026-03-31','Blížící se splatnost'],['2026-04-30','Čeká na úhradu'],
 ]);
});

test('merges different offline payments and preserves conflicting versions',async()=>{
 const {mergeRecurringPayments}=await import('../recurring-payments.js');
 const record=name=>({
  id:crypto.randomUUID(),name,due:'2026-01-01',cat:'Bydlení',person:'',
  changes:[{from:'2026-01-01',frequency:'annual',interval:{unit:'month',count:12},cents:600000,status:'active'}],
  links:[],
 });
 const first=record('Pojištění'),second=record('Revize');
 assert.deepEqual(mergeRecurringPayments([],[first],[second]),[second,first]);
 assert.deepEqual(mergeRecurringPayments([],[first],[first]),[first]);
 assert.deepEqual(mergeRecurringPayments([first],[first],[{...first,name:'Pojištění domu'}]),[{...first,name:'Pojištění domu'}]);
 assert.throws(()=>mergeRecurringPayments([first],[{...first,name:'Pojištění A'}],[{...first,name:'Pojištění B'}]),/zachovány/);
});

test('suggests a matching repayment and applies a changed amount only to future instalments',async()=>{
 const {repaymentCandidates,linkRepayment}=await import('../recurring-payments.js');
 const payment={
  id:crypto.randomUUID(),name:'Pojištění domu',due:'2026-01-31',cat:'Pojištění',person:'Jiří',
  changes:[{from:'2026-01-01',frequency:'monthly',interval:{unit:'month',count:1},cents:10000,status:'active'}],
  links:[],
 };
 const transaction={id:crypto.randomUUID(),date:'2026-02-27',amount:120,person:'Jiri',cat:'Pojištění',note:'Platba POJIŠTĚNÍ DOMU'};
 assert.deepEqual(repaymentCandidates([payment],{...transaction,person:'Partnerka'}),[]);
 const [candidate]=repaymentCandidates([payment],transaction);
 assert.equal(candidate.due,'2026-02-28');
 assert.equal(candidate.changedAmount,true);
 const records=linkRepayment([payment],transaction,payment.id,candidate.due,true);
 assert.deepEqual(records[0].links,[{expense:transaction.id,due:'2026-02-28'}]);
 assert.equal(records[0].changes[0].cents,10000);
 assert.throws(()=>linkRepayment(records,transaction,payment.id,candidate.due,true),/už je přiřazený/);
 assert.deepEqual(records[0].changes.at(-1),{...payment.changes[0],from:'2026-03-31',cents:12000});
 assert.equal(payment.links.length,0);
});

test('projects monthly costs without duplicating repayments and separates forecast days',async()=>{
 const {projectedExpenses}=await import('../recurring-payments.js');
 const expenses=[{id:'paid',date:'2026-02-01',amount:6000},{id:'other',date:'2026-02-05',amount:120}];
 const payment={id:'annual',cat:'Pojištění',name:'Dům',links:[{expense:'paid'}],
  changes:[{from:'2026-02-01',cents:600000,interval:{unit:'year',count:1},status:'active'}]};
 const monthly=projectedExpenses(expenses,[payment],'2026-02','2026-02-14');
 assert.equal(monthly.some(row=>row.id==='paid'),false);
 assert.equal(monthly.find(row=>row.forecast).amount,250);
 assert.equal(monthly.reduce((total,row)=>total+row.amount,0),620);
 const daily=projectedExpenses(expenses,[payment],'2026-02-20','2026-02-14');
 assert.equal(daily[0].forecast,true);
 const annual=projectedExpenses(expenses,[payment],'2026','2026-03-01');
 assert.equal(annual.reduce((total,row)=>total+row.amount,0),5620);
 assert.equal(expenses[0].amount,6000);
});

test('suggests a monthly bank series, learns dismissal and preserves observed amounts on approval',async()=>{
 const {suggestRecurringPayments,suggestionHistory}=await import('../recurring-payments.js');
 const rows=['2026-01-31','2026-02-27','2026-03-31','2026-04-30'].map((date,index)=>({
  id:crypto.randomUUID(),date,note:'POJIŠTĚNÍ DOMU',bankCode:String(index).repeat(64),
  cat:'Pojištění',person:'Jiří',amount:index<2?100:115,
 }));
 const [suggestion]=suggestRecurringPayments(rows.slice(0,3),[]);
 assert.equal(suggestion.frequency,'monthly');
 assert.deepEqual(suggestRecurringPayments(rows.slice(0,3),[],{[suggestion.key]:{through:'2026-03-31'}}),[]);
 assert.equal(suggestRecurringPayments(rows,[],{[suggestion.key]:{through:'2026-03-31'}}).length,1);
 assert.deepEqual(suggestRecurringPayments(rows,[],{[suggestion.key]:{ignored:true}}),[]);
 assert.deepEqual(suggestRecurringPayments(rows,[{links:[{expense:rows[0].id}]}]),[]);
 const result=suggestionHistory(suggestion.rows,rows[0].date,{interval:{unit:'month',count:1},frequency:'monthly',status:'active',cents:11500});
 assert.deepEqual(result.links.map(link=>link.due),['2026-01-31','2026-02-28','2026-03-31']);
 assert.deepEqual(result.changes.map(change=>change.cents),[10000,11500]);
});
