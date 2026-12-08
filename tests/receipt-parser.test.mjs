import test from 'node:test';
import assert from 'node:assert/strict';
import {parseReceiptText} from '../receipt-parser.js';

const formats=[
 ['LIDL','Lidl','1.12.2026','Chléb 44,90 A','CELKEM 44,90','VISA'],
 ['Kaufland','Kaufland','01/12/26','Pečivo 44,90','K ÚHRADĚ: 44,90 Kč','PLATBA KARTOU'],
 ['Albert','Albert','01.12.2026','Banány 44,90','K platbě 44,90','Kartou'],
 ['PENNY MARKET','Penny','01.12.2026','Jogurt 44,90 B','CELKOVÁ ČÁSTKA 44,90 CZK','KARTA'],
 ['TESCO','Tesco','01.12.2026','Rohlíky 44.90','TOTAL 44.90','Mastercard'],
 ['BILLA','Billa','01.12.2026','Rajčata 44,90','CELKEM S DPH 44,90','Platební karta'],
 ['ORLEN','ORLEN','2026-12-01','Natural 95 44,90','K ÚHRADĚ 44,90','bez­hotovostně Mastercard'],
 ['Restaurace U lípy','Restaurace U lípy','01.12.2026','Polévka 44,90','Suma 44,90','Hotově'],
];
for(const [header,shop,date,item,total,pay] of formats){
 test('parses a synthetic Czech '+shop+' receipt',()=>{
  const parsed=parseReceiptText(['Daňový doklad',header,date,item,total,pay].join('\n'));
  assert.equal(parsed.shop,shop);assert.equal(parsed.date,'2026-12-01');
  assert.equal(parsed.total,44.9);assert.equal(parsed.items.length,1);assert.equal(parsed.items[0].amount,44.9);
  assert.equal(parsed.pay,pay==='Hotově'?'Hotově':'Kartou');
 });
}
test('reads weight, unit price, discounts and a total printed on the following line',()=>{
 const parsed=parseReceiptText('Řeznictví U parku\n01.12.2026\nŠunka 0,500 kg × 200,00 100,00\nSleva 10,00-\nK platbě\n90,00 Kč\nHotovost');
 assert.equal(parsed.total,90);
 assert.equal(parsed.items[0].qty,.5);
 assert.equal(parsed.items[0].unit,'kg');
 assert.equal(parsed.items[0].unitPrice,200);
 assert.equal(parsed.items[1].amount,-10);
 assert.equal(parsed.items[1].discount,true);
});
