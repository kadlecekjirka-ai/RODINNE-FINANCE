const units = new Map([
 ['kg',['kg',1]], ['g',['kg',.001]], ['l',['l',1]], ['ml',['l',.001]],
 ['ks',['ks',1]], ['bal',['bal',1]], ['porce',['porce',1]],
]);
const normalize = value => String(value ?? '').normalize('NFC').trim().replace(/\s+/gu,' ').toLocaleLowerCase('cs');

export function inventoryProducts(receipts, expenses = [], aliases = {}, discountAssignments = {}) {
 const seen = new Set(), products = new Map();
 const people = new Map(expenses.filter(expense => expense.receiptId && expense.person)
  .map(expense => [expense.receiptId, expense.person]));
 for (const receipt of receipts) {
  const identities = [receipt.id, receipt.hash, receipt.sourceHash].filter(Boolean);
  if (!receipt.id || !Array.isArray(receipt.items) || identities.some(id => seen.has(id))) continue;
  identities.forEach(id => seen.add(id));
  const discounts = assignReceiptDiscounts(receipt,discountAssignments,{strict:false});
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
   const discount=(discounts.get(index)||0)/100;
   const amount=(Math.round(item.amount*100)-Math.round(discount*100))/100;
   products.get(key).purchases.push({
    id:JSON.stringify([receipt.id,item.id ?? index]),receiptId:receipt.id,sourceKey,packSize,
    originalName:item.name,shop:receipt.shop,date:receipt.date,
    person:receipt.person || people.get(receipt.id) || '',quantity,amount,discount,
    unitPrice:baseUnit ? amount / quantity : null,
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

export function discountRows(receipt){
 return (receipt.items||[]).flatMap((item,index)=>
  Number.isFinite(item.amount)&&item.amount<0?[{index,name:item.name,amount:-item.amount}]:[]);
}

export function assignReceiptDiscounts(receipt, assignments={}, {strict=true}={}){
 const items=receipt.items||[];
 const totals=new Map();
 for(const discount of discountRows(receipt)){
  const key=discountRuleKey(receipt,discount.index);
  if(!Object.hasOwn(assignments,key))continue;
  const index=assignments[key];
  const item=items[index];
  if(!item||item.discount||!Number.isFinite(item.amount)||item.amount<=0)continue;
  const cents=(totals.get(index)||0)+Math.round(discount.amount*100);
  totals.set(index,cents);
 }
 for(const [index,cents] of totals){
  if(cents<=Math.round(items[index].amount*100))continue;
  if(strict)throw Error('Přiřazené slevy převyšují cenu položky.');
  totals.delete(index);
 }
 return totals;
}

export function discountRuleKey(receipt,index){
 const signature=(receipt.items||[]).map(item=>[item.name,item.amount,item.qty,item.unit]);
 return JSON.stringify([receipt.id,signature,index]);
}

export const inventoryFields=['productAliases','productDiscountAssignments'];

export function validInventorySettings(data){
 return data && inventoryFields.every(field=>{
  const values=data[field];
  if(!values||typeof values!=='object'||Array.isArray(values))return false;
  const entries=Object.entries(values);
  return entries.length<=2000&&entries.every(([key,value])=>{
   if(key.length>60000)return false;
   try{
    const parts=JSON.parse(key);
    if(!Array.isArray(parts))return false;
    return field==='productAliases'
     ?parts.length===4&&parts.every(part=>typeof part==='string')&&
      typeof value==='string'&&value.length<=160&&!!value.trim()
     :parts.length===3&&typeof parts[0]==='string'&&Array.isArray(parts[1])&&
      Number.isInteger(parts[2])&&parts[2]>=0&&parts[2]<parts[1].length&&
      Number.isInteger(value)&&value>=0&&value<parts[1].length;
   }catch{return false;}
  });
 });
}

export function mergeInventorySettings(base,local,remote){
 return Object.fromEntries(inventoryFields.map(field=>{
  const baseline=base?.[field]||{},current=local?.[field]||{},cloud=remote?.[field]||{};
  const merged=new Map();
  for(const key of new Set([...Object.keys(baseline),...Object.keys(current),...Object.keys(cloud)].sort())){
   const before=baseline[key],device=current[key],server=cloud[key];
   if(device!==before&&server!==before&&device!==server)
    throw Error('Stejné pravidlo inventáře bylo upraveno na obou zařízeních. Obě úpravy jsou zachovány.');
   const value=device===before?server:device;
   if(value!==undefined)merged.set(key,value);
  }
  return [field,Object.fromEntries(merged)];
 }));
}
