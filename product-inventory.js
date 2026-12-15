const units = new Map([
 ['kg',['kg',1]], ['g',['kg',.001]], ['l',['l',1]], ['ml',['l',.001]],
 ['ks',['ks',1]], ['bal',['bal',1]], ['porce',['porce',1]],
]);
const normalize = value => String(value ?? '').normalize('NFC').trim().replace(/\s+/gu,' ').toLocaleLowerCase('cs');

export function inventoryProducts(receipts, expenses = [], aliases = {}) {
 const seen = new Set(), products = new Map();
 const people = new Map(expenses.filter(expense => expense.receiptId && expense.person)
  .map(expense => [expense.receiptId, expense.person]));
 for (const receipt of receipts) {
  const identities = [receipt.id, receipt.hash, receipt.sourceHash].filter(Boolean);
  if (!receipt.id || !Array.isArray(receipt.items) || identities.some(id => seen.has(id))) continue;
  identities.forEach(id => seen.add(id));
  for (const [index,item] of receipt.items.entries()) {
   const name = normalize(item.name), unit = normalize(item.unit);
   if (!name || item.discount || item.amount < 0 || !Number.isFinite(item.amount) ||
       !Number.isFinite(item.qty) || item.qty <= 0) continue;
   const packaging = ['ks','bal'].includes(unit) && name.match(/(?:^|\s)(\d+(?:[.,]\d+)?)\s*(kg|g|l|ml)$/u);
   const [baseUnit,scale] = units.get(packaging ? packaging[2] : unit) ?? [unit,1];
   const packSize = packaging ? Number(packaging[1].replace(',','.')) * scale : null;
   const category = item.cat || 'Bez kategorie';
   const sourceKey = JSON.stringify([normalize(receipt.shop),name,category,baseUnit]);
   const displayName = Object.hasOwn(aliases,sourceKey) ? aliases[sourceKey] : item.name;
   const key = JSON.stringify([normalize(displayName),category,baseUnit]);
   if (!products.has(key)) products.set(key,{key,name:displayName,category,unit:baseUnit,purchases:[]});
   const quantity = item.qty * (packSize || scale);
   products.get(key).purchases.push({
    id:JSON.stringify([receipt.id,item.id ?? index]),receiptId:receipt.id,sourceKey,packSize,
    originalName:item.name,shop:receipt.shop,date:receipt.date,
    person:receipt.person || people.get(receipt.id) || '',quantity,amount:item.amount,
    unitPrice:baseUnit ? item.amount / quantity : null,
   });
  }
 }
 return [...products.values()].sort((a,b)=>a.name.localeCompare(b.name,'cs'));
}

export function productPrices(purchases){
 const sorted=[...purchases].sort((a,b)=>b.date.localeCompare(a.date)||a.id.localeCompare(b.id));
 const priced=sorted.filter(purchase=>purchase.unitPrice!==null);
 const prices=priced.map(purchase=>purchase.unitPrice);
 const shops=new Map();
 for(const purchase of priced){
  if(!shops.has(purchase.shop))shops.set(purchase.shop,{amount:0,quantity:0});
  const shop=shops.get(purchase.shop);
  shop.amount+=purchase.amount;
  shop.quantity+=purchase.quantity;
 }
 const quantity=priced.reduce((sum,row)=>sum+row.quantity,0);
 return {
  sorted,latest:sorted[0],
  average:quantity?priced.reduce((sum,row)=>sum+row.amount,0)/quantity:null,
  min:prices.length?Math.min(...prices):null,max:prices.length?Math.max(...prices):null,
  shops:[...shops].map(([name,value])=>({name,price:value.amount/value.quantity})),
 };
}
