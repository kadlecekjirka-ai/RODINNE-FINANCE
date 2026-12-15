let inventoryExpanded=false;
let inventoryEditing='';
function inventoryProducts(){
 return window.rfInventory.inventoryProducts(db.receipts||[],db.expenses,db.productAliases);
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
function inventoryView(){
 const engine=window.rfInventory;
 const products=inventoryProducts();
 return '<section><details '+(inventoryExpanded?'open':'')+
  ' ontoggle="if(this.isConnected)inventoryExpanded=this.open"><summary>Inventář produktů a historie cen</summary>'+
  (products.length?products.map(product=>{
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
      ' <button type="button" onclick="openReceipt('+esc(JSON.stringify(purchase.receiptId))+')">Účtenka</button>')).join('')+
    '</details>';
  }).join(''):'<p>Produkty se zobrazí po uložení první účtenky s položkami.</p>')+
  '</details></section>';
}
