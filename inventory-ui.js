let inventoryExpanded=false;
let inventoryEditing='';
function inventoryProducts(){
 return window.rfInventory.inventoryProducts(db.receipts||[],db.expenses,db.productAliases,db.productDiscountAssignments);
}
async function saveInventoryName(event){
 const fields=form(event);
 const name=fields.name.trim();
 const product=inventoryProducts().find(item=>item.key===inventoryEditing);
 if(!product)return;
 const keys=[...new Set(product.purchases.map(purchase=>purchase.sourceKey))];
 if(fields.source&&!keys.includes(fields.source))return;
 const previous=db.productAliases;
 const aliases={...previous};
 for(const key of fields.source?[fields.source]:keys){
  if(name)aliases[key]=name;
  else delete aliases[key];
 }
 db.productAliases=aliases;
 try{await window.rfVaultState.write('rf1',db);}
 catch(error){db.productAliases=previous;return alert(error.message);}
 inventoryEditing='';render();
}
function inventoryNameForm(product,products){
 const variants=new Map(product.purchases.map(row=>[row.sourceKey,[row.originalName,row.shop].filter(Boolean).join(' · ')]));
 const compatible=products.filter(row=>row.key!==product.key&&row.unit===product.unit&&row.category===product.category);
 return '<form onsubmit="saveInventoryName(event)">'+
  '<label>Položky<select name="source">'+choiceOptions([['','Všechny varianty'],...variants],'')+'</select></label>'+
  '<label>Sjednocený název<input name="name" list="inventoryNames" maxlength="160" value="'+esc(product.name)+'"></label>'+
  '<datalist id="inventoryNames">'+compatible.map(row=>'<option value="'+esc(row.name)+'"></option>').join('')+'</datalist>'+
  '<p>Stejný název sloučí položky se stejnou kategorií a jednotkou. Vlastní název vybranou variantu oddělí. Prázdné pole obnoví původní názvy.</p>'+
  '<button>Uložit název</button> <button type="button" onclick="inventoryEditing=\'\';render()">Zrušit</button></form>';
}
async function saveInventoryDiscounts(event,receiptId){
 const selections=form(event);
 const receipt=(db.receipts||[]).find(item=>item.id===receiptId);
 if(!receipt)return;
 const engine=window.rfInventory;
 const previous=db.productDiscountAssignments;
 const assignments={...previous};
 for(const row of engine.discountRows(receipt)){
  const key=engine.discountRuleKey(receipt,row.index);
  const target=selections['discount-'+row.index];
  if(target)assignments[key]=Number(target);
  else delete assignments[key];
 }
 try{engine.assignReceiptDiscounts(receipt,assignments);}
 catch(error){return alert(error.message);}
 db.productDiscountAssignments=assignments;
 try{await window.rfVaultState.write('rf1',db);}
 catch(error){db.productDiscountAssignments=previous;return alert(error.message);}
 render();
}
function inventoryDiscounts(){
 const engine=window.rfInventory;
 const receipts=(db.receipts||[]).filter(receipt=>engine.discountRows(receipt).length);
 if(!receipts.length)return '';
 return '<details><summary>Přiřazení slev z účtenek</summary>'+
  receipts.map(receipt=>{
   const options=[['','Nepřiřazená sleva'],...receipt.items.flatMap((item,index)=>
    !item.discount&&item.amount>0?[[String(index),item.name+' · '+money(item.amount)]]:[])];
   return '<details><summary>'+esc(receipt.date+' · '+receipt.shop)+'</summary>'+
    '<form onsubmit="saveInventoryDiscounts(event,'+esc(JSON.stringify(receipt.id))+')">'+
    engine.discountRows(receipt).map(row=>{
     const key=engine.discountRuleKey(receipt,row.index);
     const selected=db.productDiscountAssignments?.[key];
     return '<label>'+esc(row.name)+' · '+money(row.amount)+
      '<select name="discount-'+row.index+'">'+choiceOptions(options,String(selected??''))+'</select></label>';
    }).join('')+'<button>Uložit přiřazení slev</button></form></details>';
  }).join('')+'</details>';
}
function inventoryView(){
 const engine=window.rfInventory;
 const products=inventoryProducts();
 return '<section><details '+(inventoryExpanded?'open':'')+
  ' ontoggle="if(this.isConnected)inventoryExpanded=this.open"><summary>Inventář produktů a historie cen</summary>'+
  inventoryDiscounts()+(products.length?products.map(product=>{
   const prices=engine.productPrices(product.purchases);
   const price=value=>value===null?'—':money(value)+' / '+esc(product.unit);
   return '<details '+(inventoryEditing===product.key?'open':'')+'><summary>'+esc(product.name)+' · '+prices.sorted.length+' nákupů</summary>'+
    '<p>'+esc(product.category)+'</p>'+
    (inventoryEditing===product.key?inventoryNameForm(product,products):
     '<button type="button" onclick="inventoryEditing='+esc(JSON.stringify(product.key))+';render()">Upravit nebo sloučit názvy</button>')+
    line('Poslední nákup',money(prices.latest.amount))+
    line('Poslední jednotková cena',price(prices.latest.unitPrice))+
    line('Průměrná jednotková cena',price(prices.average))+
    line('Nejnižší / nejvyšší',price(prices.min)+' / '+price(prices.max))+
    (prices.shops.length?'<h3>Průměrné ceny podle obchodů</h3>'+
     prices.shops.map(shop=>line(esc(shop.name||'Bez obchodu'),price(shop.price))).join(''):'')+
    '<h3>Historie nákupů</h3>'+prices.sorted.map(purchase=>
     line(esc([purchase.date,purchase.shop,purchase.person,purchase.originalName].filter(Boolean).join(' · ')),
      esc(purchase.quantity.toLocaleString('cs-CZ')+' '+product.unit)+' · '+money(purchase.amount)+
      (purchase.unitPrice===null?'':' · '+price(purchase.unitPrice))+
      (purchase.discount?' · sleva '+money(purchase.discount):'')+
      ' <button type="button" onclick="openReceipt('+esc(JSON.stringify(purchase.receiptId))+')">Účtenka</button>')).join('')+
    '</details>';
  }).join(''):'<p>Produkty se zobrazí po uložení první účtenky s položkami.</p>')+
  '</details></section>';
}
