import test from 'node:test';
import assert from 'node:assert/strict';
import {expenseCharacters,migrateExpenseCharacter,savingsBreakdown} from '../expense-characters.js';
import {projectedExpenses} from '../recurring-payments.js';

test('migrates historic investment types and keeps unlinked investments out of monthly cash need',()=>{
 assert.equal(expenseCharacters.length,6);
 assert.equal(migrateExpenseCharacter('Majetkové investice'),'Nepravidelné plánované');
 const expenses=[
  {id:'etf',date:'2026-03-01',amount:250,type:'Spoření'},
  {id:'pension',date:'2026-03-01',amount:1200,type:'Spoření'},
  {id:'utilities',date:'2026-03-01',amount:400,type:'Pravidelné variabilní'},
 ];
 const plans=[{id:'pension-plan',cat:'Ostatní',links:[{expense:'pension'}],
  changes:[{from:'2026-01-01',status:'active',cents:120000,interval:{unit:'year',count:1}}]}];
 const {isSavings,savingsPlans}=savingsBreakdown(expenses,plans);
 assert.deepEqual(expenses.filter(isSavings).map(item=>item.id),['etf','pension']);
 const regular=projectedExpenses([],plans.filter(plan=>savingsPlans.has(plan.id)),'2026-03','2026-03-31');
 const cost=expenses.filter(expense=>!isSavings(expense)).reduce((total,expense)=>total+expense.amount,0);
 assert.equal(cost+regular.reduce((total,row)=>total+row.amount,0),500);
});
