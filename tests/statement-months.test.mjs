import assert from 'node:assert/strict';
import test from 'node:test';
import {historicBankMonths,overviewMonth,statementMonth} from '../statement-months.js';

test('extracts a full calendar statement period and leaves uncertain periods for manual confirmation',()=>{
 assert.equal(statementMonth(['Výpis za období: 1. 11. 2026 – 30. 11. 2026','01.12.2026 transakce']),'2026-11');
 assert.equal(statementMonth(['Od 01.02.2028 do 29.02.2028']),'2028-02');
 assert.equal(statementMonth(['Od 01.02.2026 do 28.03.2026']),'');
 assert.equal(statementMonth(['Období: 7.11.2026 – 30.11.2026']),'');
 assert.equal(statementMonth(['01.12.2026 Platba kartou']),'');
});

test('picks the latest shared month, then a confirmed month, then an expense month',()=>{
 const members=[{id:'a'},{id:'b'}];
 assert.equal(overviewMonth(members,{'2026-11':['a','b'],'2026-12':['a']},'2027-01','2027-02'),'2026-11');
 assert.equal(overviewMonth(members,{'2026-11':['b'],'2026-12':['a']},'2027-01','2027-02'),'2026-12');
 assert.equal(overviewMonth(members,{},'2027-01','2027-02'),'2027-01');
 assert.equal(overviewMonth([],{},'','2027-02'),'2027-02');
});

test('uses legacy bank evidence before recent manual expenses without counting it as a complete import',()=>{
 const history=historicBankMonths([
  {date:'2026-11-18',person:'Manžel',bankCode:'a'.repeat(64)},
  {date:'2026-12-01',person:'Manželka'},
 ],[{date:'2026-10-10',person:'Manželka',bankCode:'1234567890'}]);
 const members=[{id:'a'},{id:'b'}];
 assert.deepEqual([...history.get('2026-11')],['Manžel']);
 assert.equal(history.has('2026-12'),false);
 assert.equal(overviewMonth(members,{},'2026-12','2026-12',history),'2026-11');
 assert.equal(overviewMonth(members,{'2026-10':['a']},'2026-12','2026-12',history),'2026-10');
 assert.equal(overviewMonth(members,{'2026-09':['a','b'],'2026-10':['a']},'2026-12','2026-12',history),'2026-09');
});
