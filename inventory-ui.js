let inventoryExpanded=false;
function inventoryView(){
 const engine=window.rfInventory;
 const products=engine.inventoryProducts(db.receipts||[],db.expenses);
 return '<section><details '+(inventoryExpanded?'open':'')+
  ' ontoggle="if(this.isConnected)inventoryExpanded=this.open"><summary>Inventář produktů a historie cen</summary>'+
  (products.length?products.map(product=>{
   const prices=engine.productPrices(product.purchases);
   const price=value=>value===null?'—':money(value)+' / '+esc(product.unit);
   return '<details><summary>'+esc(product.name)+' · '+prices.sorted.length+' nákupů</summary>'+
    '<p>'+esc(product.category)+'</p>'+
    line('Poslední nákup',money(prices.latest.amount))+
    line('Poslední jednotková cena',price(prices.latest.unitPrice))+
    line('Průměrná jednotková cena',price(prices.average))+
    line('Nejnižší / nejvyšší',price(prices.min)+' / '+price(prices.max))+
    (prices.shops.length?'<h3>Průměrné ceny podle obchodů</h3>'+
     prices.shops.map(shop=>line(esc(shop.name||'Bez obchodu'),price(shop.price))).join(''):'')+
    '<h3>Historie nákupů</h3>'+prices.sorted.map(purchase=>
     line(esc([purchase.date,purchase.shop,purchase.person].filter(Boolean).join(' · ')),
      esc(purchase.quantity.toLocaleString('cs-CZ')+' '+product.unit)+' · '+money(purchase.amount)+
      (purchase.unitPrice===null?'':' · '+price(purchase.unitPrice))+
      ' <button type="button" onclick="openReceipt('+esc(JSON.stringify(purchase.receiptId))+')">Účtenka</button>')).join('')+
    '</details>';
  }).join(''):'<p>Produkty se zobrazí po uložení první účtenky s položkami.</p>')+
  '</details></section>';
}
