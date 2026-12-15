import test from 'node:test';
import assert from 'node:assert/strict';
import {inventoryProducts,productPrices} from '../product-inventory.js';

test('builds inventory once per receipt and compares equivalent weights',()=>{
 const first={id:'a',sourceHash:'photo',shop:'Lidl',date:'2026-01-01',items:[
  {name:'Jablka',qty:500,unit:'g',amount:20,cat:'Ovoce'},
  {name:'Sleva',qty:1,unit:'ks',amount:-2,discount:true},
 ]};
 const second={id:'b',shop:'Albert',date:'2026-01-02',items:[
  {name:' JABLKA ',qty:1,unit:'kg',amount:30,cat:'Ovoce'},
  {name:'Jablka',qty:1,unit:'bal',amount:60,cat:'Ovoce'},
 ]};
 const products=inventoryProducts([first,{...first,id:'duplicate'},second],[{receiptId:'a',person:'Jiří'}]);
 assert.equal(products.length,2);
 const weight=products.find(product=>product.unit==='kg');
 const history=productPrices(weight.purchases);
 assert.equal(history.sorted.length,2);
 assert.equal(history.sorted[1].person,'Jiří');
 assert.equal(history.latest.receiptId,'b');
 assert.equal(history.min,30);
 assert.equal(history.max,40);
 assert.equal(history.average,50/1.5);
 assert.equal(history.shops.length,2);
});

test('merges explicitly named variants, converts pack sizes and splits by changing one alias',()=>{
 const receipts=[
  {id:'a',shop:'Lidl',date:'2026-01-01',items:[{name:'Rýže 500 g',qty:2,unit:'ks',amount:40,cat:'Potraviny'}]},
  {id:'b',shop:'Albert',date:'2026-01-02',items:[{name:'Rýže 1 kg',qty:1,unit:'ks',amount:55,cat:'Potraviny'}]},
 ];
 const original=inventoryProducts(receipts);
 const keys=original.map(product=>product.purchases[0].sourceKey);
 const aliases=Object.fromEntries(keys.map(key=>[key,'Rýže']));
 const merged=inventoryProducts(receipts,[],aliases);
 assert.equal(merged.length,1);
 assert.deepEqual(merged[0].purchases.map(row=>row.unitPrice),[40,55]);
 assert.equal(merged[0].purchases[0].packSize,.5);
 assert.equal(merged[0].purchases[0].originalName,'Rýže 500 g');
 assert.equal(inventoryProducts(receipts,[],{...aliases,[keys[0]]:'Rýže dlouhozrnná'}).length,2);
});

test('allocates only confirmed discounts without changing the saved receipt',async()=>{
 const {discountRuleKey}=await import('../product-inventory.js');
 const receipt={id:'a',shop:'Lidl',date:'2026-03-01',items:[
  {name:'Jablka',qty:1,unit:'kg',amount:40},
  {name:'Sleva',qty:1,unit:'ks',amount:-10,discount:true},
 ]};
 const key=discountRuleKey(receipt,1);
 assert.equal(inventoryProducts([receipt])[0].purchases[0].unitPrice,40);
 const [product]=inventoryProducts([receipt],[],{}, {[key]:0});
 assert.equal(product.purchases[0].discount,10);
 assert.equal(product.purchases[0].unitPrice,30);
 assert.equal(receipt.items[0].amount,40);
 const changed={...receipt,items:[{...receipt.items[0],amount:45},receipt.items[1]]};
 assert.equal(inventoryProducts([changed],[],{}, {[key]:0})[0].purchases[0].amount,45);
});

test('merges independent inventory rules and refuses conflicting edits',async()=>{
 const {discountRuleKey,mergeInventorySettings,validInventorySettings}=await import('../product-inventory.js');
 const key=JSON.stringify(['lidl','jablka','Ovoce','kg']);
 const receipt={id:'a',items:[{name:'Jablka',amount:40,qty:1,unit:'kg'},{name:'Sleva',amount:-10,qty:1,unit:'ks'}]};
 const discount=discountRuleKey(receipt,1);
 const local={productAliases:{[key]:'Jablka'},productDiscountAssignments:{}};
 const remote={productAliases:{},productDiscountAssignments:{[discount]:0}};
 const merged=mergeInventorySettings(null,local,remote);
 assert.equal(merged.productAliases[key],'Jablka');
 assert.equal(merged.productDiscountAssignments[discount],0);
 assert.equal(validInventorySettings(merged),true);
 assert.deepEqual(mergeInventorySettings(merged,remote,merged),remote);
 assert.throws(()=>mergeInventorySettings(null,local,{...remote,productAliases:{[key]:'Jablka červená'}}),/obou zařízeních/);
});
