import {expect, test} from '@playwright/test';
import {readFileSync} from 'node:fs';
const appVersion=JSON.parse(readFileSync(new URL('../package.json',import.meta.url),'utf8')).version;

const password='browser-vault-password-185';
async function openVault(page){
 await page.locator('input[autocomplete="current-password"], input[autocomplete="new-password"]').first().fill(password);
 const create=page.getByRole('button',{name:'Vytvořit trezor'});
 if(await create.count()){
  await page.getByLabel('Zopakujte heslo').fill(password);
  await create.click();
 }else await page.getByRole('button',{name:'Odemknout',exact:true}).click();
 await expect(page.getByRole('button',{name:'Přehled',exact:true})).toBeVisible();
}

function testPdf(lines=['LIDL','CELKEM 89.90']){
 const stream='BT /F1 14 Tf 50 760 Td '+lines.map(text=>'('+text+') Tj').join(' 0 -19 Td ')+' ET';
 const objects=[
  '<< /Type /Catalog /Pages 2 0 R >>',
  '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
  '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>',
  '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>',
  '<< /Length '+stream.length+' >>\nstream\n'+stream+'\nendstream',
 ];
 let pdf='%PDF-1.4\n';
 const offsets=objects.map((object,index)=>{
  const offset=pdf.length;
  pdf+=(index+1)+' 0 obj\n'+object+'\nendobj\n';
  return String(offset).padStart(10,'0')+' 00000 n \n';
 });
 const start=pdf.length;
 pdf+='xref\n0 6\n0000000000 65535 f \n'+offsets.join('')+
  'trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n'+start+'\n%%EOF\n';
 return pdf;
}

async function sharePdf(page,pdf,name){
 await page.evaluate(({pdf,name})=>{
  const form=document.createElement('form');
  form.method='POST';form.enctype='multipart/form-data';form.action='./share-receipt';
  const input=document.createElement('input');
  input.type='file';input.name='receipt';
  const selection=new DataTransfer();
  selection.items.add(new File([pdf],name,{type:'application/pdf'}));input.files=selection.files;
  form.append(input);document.body.append(form);form.submit();
 },{pdf,name});
}

test('migrates a legacy expense and reopens encrypted records offline',async({page,context})=>{
 await page.goto('/');
 const id='8072beef-9427-400f-a2f0-c11371c8dffe';
 await page.evaluate(async id=>{
  localStorage.setItem('rf1',JSON.stringify({expenses:[{id:'one',date:'2026-12-07',amount:135,
   cat:'Potraviny',note:'Původní záznam',type:'Jednorázové'}],categories:['Potraviny'],budgets:{},plans:[],shopping:[],receipts:[{id}]}));
  localStorage.setItem('rf-auth-v1','legacy-test-session');
  await new Promise((resolve,reject)=>{
   const request=indexedDB.open('rf-receipts',1);
   request.onupgradeneeded=()=>request.result.createObjectStore('files');
   request.onerror=()=>reject(request.error);
   request.onsuccess=()=>{
    const db=request.result,transaction=db.transaction('files','readwrite');
    transaction.objectStore('files').put(new File(['legacy receipt'],'legacy.pdf',{type:'application/pdf'}),id);
    transaction.oncomplete=()=>{db.close();resolve();};
    transaction.onabort=()=>reject(transaction.error);
   };
  });
 },id);
 await openVault(page);
 await page.evaluate(()=>navigator.serviceWorker.ready);
 await expect.poll(()=>page.evaluate(()=>!!navigator.serviceWorker.controller)).toBe(true);
 expect(await page.evaluate(()=>localStorage.getItem('rf1'))).toBeNull();
 expect(await page.evaluate(()=>localStorage.getItem('rf-auth-v1'))).toBeNull();
 expect(await page.evaluate(id=>window.rfVaultStore.readFile(id).then(file=>file.text()),id)).toBe('legacy receipt');
 expect(await page.evaluate(async()=>(await indexedDB.databases()).map(x=>x.name))).not.toContain('rf-receipts');
 await page.getByRole('button',{name:'Výdaje',exact:true}).click();
 await expect(page.getByText('Původní záznam')).toBeVisible();
 await context.setOffline(true);
 await page.reload();
 await openVault(page);
 await page.getByRole('button',{name:'Výdaje',exact:true}).click();
 await expect(page.getByText('Původní záznam')).toBeVisible();
});

test('accepts a shared PDF offline and opens it after unlock',async({page,context})=>{
 const external=[];
 context.on('request',request=>{if(!request.url().startsWith('http://127.0.0.1:8415'))external.push(request.url());});
 await page.goto('/');
 await openVault(page);
 await expect.poll(()=>page.evaluate(()=>!!navigator.serviceWorker.controller)).toBe(true);
 await context.setOffline(true);
 await sharePdf(page,testPdf(),'lidl.pdf');
 await expect(page.getByRole('button',{name:'Odemknout',exact:true})).toBeVisible();
 await openVault(page);
 await page.getByRole('button',{name:'Účtenka',exact:true}).click();
 await expect(page.getByText('Zkontroluj údaje a položky.')).toBeVisible();
 expect(await page.evaluate(()=>location.hash)).toBe('');
 expect(await page.evaluate(async ()=>(await (await caches.open('rf-receipt-inbox-v1')).keys()).length)).toBe(0);
 expect(external).toEqual([]);
});

test('runs image recognition entirely offline',async({page,context})=>{
 await page.goto('/');
 await openVault(page);
 await expect.poll(()=>page.evaluate(()=>!!navigator.serviceWorker.controller)).toBe(true);
 await context.setOffline(true);
 await page.getByRole('button',{name:'Účtenky',exact:true}).click();
 await page.evaluate(async()=>{
  const canvas=document.createElement('canvas');
  canvas.width=500;canvas.height=200;
  const ctx=canvas.getContext('2d');
  ctx.fillStyle='white';ctx.fillRect(0,0,500,200);ctx.fillStyle='black';ctx.font='36px sans-serif';
  ctx.fillText('LIDL',30,50);ctx.fillText('CELKEM 89.90',30,145);
  const blob=await new Promise(resolve=>canvas.toBlob(resolve,'image/png'));
  void readReceipt(new File([blob],'test.png',{type:'image/png'}));
 });
 await expect(page.getByText('Zkontroluj údaje a položky.')).toBeVisible({timeout:25_000});
});

test('exports and restores a vault through the visible UI in two profiles',async({page,browser})=>{
 await page.goto('/');
 await openVault(page);
 await page.getByRole('button',{name:'Výdaje',exact:true}).click();
 await page.locator('input[name="amount"]').fill('199.90');
 const note=page.getByRole('textbox',{name:'Poznámka',exact:true});
 await note.fill('Rodinný nákup');
 await page.getByText('Vytvořit popis nákupu',{exact:true}).click();
 await page.getByLabel('Název položky').fill('Pečivo');
 await page.getByLabel('Obchod nebo e-shop').fill('Lidl');
 await page.getByLabel('Město (volitelné)').fill('Napajedla');
 await page.getByRole('button',{name:'Vložit do poznámky'}).click();
 await expect(note).toHaveValue('Rodinný nákup | Pečivo – Lidl, Napajedla');
 await page.locator('select[name="cat"]').selectOption('Automobily');
 await page.getByRole('combobox',{name:'Podkategorie automobilů',exact:true}).selectOption('Pohonné hmoty');
 await page.getByRole('combobox',{name:'Vozidlo',exact:true}).selectOption('Ford Transit Custom');
 await expect(page.locator('select[name="type"]')).toHaveValue('Pravidelné variabilní');
 await page.getByRole('button',{name:'Uložit',exact:true}).click();
 await expect(page.getByText('Rodinný nákup | Pečivo – Lidl, Napajedla')).toBeVisible();
 await page.getByRole('button',{name:'Plánování',exact:true}).click();
 await page.getByText('Pravidelné platby',{exact:true}).click();
 const recurring=page.locator('[data-recurring-panel="payments"]');
 await recurring.getByLabel('Název platby').fill('Povinné ručení');
 await recurring.getByLabel('Částka Kč').fill('7500');
 await recurring.getByLabel('Frekvence').selectOption('annual');
 await recurring.getByRole('button',{name:'Uložit pravidelnou platbu'}).click();
 await expect(recurring.getByText(/Povinné ručení ·/)).toBeVisible();
 await page.getByRole('button',{name:'Nastavení',exact:true}).click();
 await page.getByText('Účet, synchronizace a úložiště',{exact:true}).click();
 const downloaded=page.waitForEvent('download');
 await page.getByRole('button',{name:'Stáhnout šifrovanou zálohu'}).click();
 const download=await downloaded;
 expect(download.suggestedFilename()).toMatch(/\.rfbackup$/);
 const profile=await browser.newContext();
 try{
  const fresh=await profile.newPage();
  await fresh.goto('http://127.0.0.1:8415/');
  await fresh.locator('input[type="file"]').setInputFiles({
   name:download.suggestedFilename(),mimeType:'application/json',
   buffer:await import('node:fs/promises').then(async fs=>fs.readFile(await download.path())),
  });
  await fresh.getByLabel('Heslo trezoru',{exact:true}).fill(password);
  await fresh.getByRole('button',{name:'Vytvořit trezor'}).click();
  await fresh.getByRole('button',{name:'Výdaje',exact:true}).click();
  await expect(fresh.getByText(/Pohonné hmoty · Ford Transit Custom · Rodinný nákup \| Pečivo – Lidl, Napajedla/)).toBeVisible();
  await fresh.getByRole('button',{name:'Plánování',exact:true}).click();
  await fresh.getByText('Pravidelné platby',{exact:true}).click();
  await expect(fresh.locator('[data-recurring-panel="payments"]').getByText(/Povinné ručení ·/)).toBeVisible();
 }finally{await profile.close();}
});

test('keeps biometric settings out of the header',async({page})=>{
 await page.goto('/');
 await openVault(page);
 const banner=page.getByRole('banner');
 await expect(banner.getByRole('button')).toHaveText(['Přihlášení']);
 await expect(banner.locator('.rf-version')).toHaveText(appVersion);
 const login=banner.getByRole('button',{name:'Přihlášení',exact:true});
 const fingerprint=page.getByRole('button',{name:'Otisk prstu',exact:true});
 await expect(page.getByRole('button',{name:'Zamknout aplikaci'})).toBeHidden();
 await login.click();
 await expect(page.getByRole('heading',{name:'Přihlášení domácnosti'})).toBeVisible();
 await login.click();
 await expect(page.getByRole('heading',{name:'Přihlášení domácnosti'})).toBeHidden();
 await page.getByRole('button',{name:'Nastavení',exact:true}).click();
 await page.getByText('Účet, synchronizace a úložiště',{exact:true}).click();
 await fingerprint.click();
 await expect(page.getByRole('button',{name:'Zapnout otisk prstu'})).toBeVisible();
 await fingerprint.click();
 await expect(page.getByRole('button',{name:'Zapnout otisk prstu'})).toBeHidden();
 await expect(page.getByRole('button',{name:'Zamknout aplikaci'})).toBeHidden();
 await page.getByText('Nastavení trezoru',{exact:true}).click();
 await expect(page.getByRole('button',{name:'Zamknout aplikaci'})).toBeVisible();
 await expect(page.getByRole('button',{name:'Stáhnout šifrovanou zálohu'})).toBeVisible();
 await page.getByRole('button',{name:'Přehled',exact:true}).click();
 await expect(page.getByRole('button',{name:'Stáhnout šifrovanou zálohu'})).toBeHidden();
});

test('reopens the remembered household without a second sign-in',async({page,context})=>{
 await page.goto('/');
 await openVault(page);
 await page.evaluate(()=>window.rfVaultState.write('rf-auth-v1','offline-test-session'));
 await expect.poll(()=>page.evaluate(()=>!!navigator.serviceWorker.controller)).toBe(true);
 await context.setOffline(true);
 await page.reload();
 await openVault(page);
 expect(await page.evaluate(()=>window.rfAuthToken())).toBe('offline-test-session');
 await expect(page.getByRole('button',{name:'Přihlášení',exact:true})).toBeHidden();
 await page.getByRole('button',{name:'Nastavení',exact:true}).click();
 await expect(page.getByRole('button',{name:'Účet',exact:true})).toBeVisible();
});

test('offers fingerprint first and keeps password available',async({page})=>{
 await page.addInitScript(()=>{
  Object.defineProperty(navigator,'credentials',{value:{
   create:async()=>({rawId:new Uint8Array([185]).buffer}),
   get:async()=>({rawId:new Uint8Array([185]).buffer,
    getClientExtensionResults:()=>({prf:{results:{first:new Uint8Array(32).fill(185).buffer}}})}),
  }});
 });
 await page.goto('/');
 await openVault(page);
 await page.getByRole('button',{name:'Nastavení',exact:true}).click();
 await page.getByText('Účet, synchronizace a úložiště',{exact:true}).click();
 await page.getByRole('button',{name:'Otisk prstu',exact:true}).click();
 await page.getByLabel('Heslo trezoru',{exact:true}).fill(password);
 await page.getByRole('button',{name:'Zapnout otisk prstu'}).click();
 await expect(page.getByText('Biometrika aktivována.')).toBeVisible();
 await page.reload();
 const fingerprint=page.getByRole('button',{name:'Odemknout otiskem'});
 await expect(fingerprint).toBeVisible();
 await expect(page.getByLabel('Heslo trezoru',{exact:true})).toBeHidden();
 await page.getByRole('button',{name:'Použít heslo',exact:true}).click();
 await expect(page.getByLabel('Heslo trezoru',{exact:true})).toBeVisible();
 await fingerprint.click();
 await expect(page.getByRole('button',{name:'Přehled',exact:true})).toBeVisible();
});

test('routes a shared Raiffeisenbank PDF into the verified bank import',async({page})=>{
 await page.goto('/');
 await openVault(page);
 await expect.poll(()=>page.evaluate(()=>!!navigator.serviceWorker.controller)).toBe(true);
 const pdf=testPdf(['Raiffeisenbank','Od 01.11.2026 do 30.11.2026','01.12.2026 Platba kartou -89.90 CZK',
  '1234567890 SHELL',String.raw`V\375daje celkem: 89.90`]);
 await sharePdf(page,pdf,'vypis-rb.pdf');
 await expect(page.getByRole('button',{name:'Odemknout',exact:true})).toBeVisible();
 await openVault(page);
 await page.getByRole('button',{name:'Bankovní výpis',exact:true}).click();
 await expect(page.getByRole('heading',{name:'PDF Raiffeisenbank / George'})).toBeVisible();
 // Isolate live household history while exercising the actual PDF parser and preview.
 await page.evaluate(()=>{
  window.rfImportSeen=async()=>{};
  window.rfLoadRules=async()=>{};
  window.statementIdentity=async()=>({household:'home',user:'one',members:[{id:'one',name:'Jiří'},{id:'two',name:'Partnerka'}],months:{}});
 });
 page.on('dialog',dialog=>dialog.dismiss());
 await page.getByRole('button',{name:'Načíst sdílený výpis'}).click();
 await expect(page.getByRole('heading',{name:'Kontrola importu'})).toBeVisible();
 await expect(page.locator('#pdfPerson')).toHaveValue('Jiří');
 await expect(page.locator('#pdfAccount')).toHaveValue('Raiffeisenbank');
 await page.locator('#pdfPerson').selectOption('Společné');
 await page.locator('#pdfAccount').fill('RB – test');
 await expect(page.getByText('Nové transakce: 1')).toBeVisible();
 await expect(page.getByLabel('Období výpisu')).toHaveValue('2026-11');
 await expect(page.getByLabel('Kategorie transakce')).toHaveValue('Automobily');
 await expect(page.getByRole('combobox',{name:'Podkategorie automobilů',exact:true})).toHaveValue('Pohonné hmoty');
 await page.getByRole('combobox',{name:'Vozidlo',exact:true}).selectOption('Ford Transit Custom');
 await page.getByRole('button',{name:'Uložit vybrané'}).click();
 const saved=await page.evaluate(()=>window.rfVaultState.read('rf1'));
 expect(saved.pendingStatementMonths).toEqual([{month:'2026-11',user:'one',household:'home'}]);
 expect(saved.expenses[0]).toMatchObject({cat:'Automobily',subcategory:'Pohonné hmoty',vehicle:'Ford Transit Custom',type:'Pravidelné variabilní'});

 await expect(page.getByRole('button',{name:'Načíst sdílený výpis'})).toBeHidden();
 await expect(page.getByRole('heading',{name:'Účtenky',exact:true})).toBeHidden();
});

test('automatically saves an economical receipt image without a quality selector',async({page})=>{
 await page.goto('/');
 await openVault(page);
 await page.getByRole('button',{name:'Účtenky',exact:true}).click();
 const saved=await page.evaluate(async()=>{
  const canvas=document.createElement('canvas');
  canvas.width=3000;canvas.height=1200;
  const ctx=canvas.getContext('2d');
  ctx.fillStyle='white';ctx.fillRect(0,0,canvas.width,canvas.height);
  ctx.fillStyle='black';ctx.font='52px sans-serif';ctx.fillText('TEST RECEIPT',30,100);
  const image=await new Promise(resolve=>canvas.toBlob(resolve,'image/png'));
  // Append trailing bytes to make the fixture unambiguously larger than its JPEG.
  receiptSource=new File([image,new Uint8Array(200000)],'test.png',{type:'image/png'});
  receiptDraft={shop:'Test',date:'2026-12-07',total:100,pay:'Hotově',
   items:[{name:'Test',qty:1,unit:'ks',amount:100,cat:'Potraviny'}]};
  showReceiptReview();
  const qualityOption=document.querySelector('#receiptReview option[value="small"]');
  await saveReceipt();
  const data=await window.rfVaultState.read('rf1');
  const file=await window.rfVaultStore.readFile(data.receipts[0].id);
  const bitmap=await createImageBitmap(file);
  const result={type:file.type,width:bitmap.width,smaller:file.size<200000,hasQualityOption:!!qualityOption};
  bitmap.close();
  const pdf=new File(['%PDF-fixture'],'test.pdf',{type:'application/pdf'});
  result.pdfUnchanged=await compressReceipt(pdf)===pdf;
  return result;
 });
 expect(saved).toEqual({type:'image/jpeg',width:2400,smaller:true,hasQualityOption:false,pdfUnchanged:true});
});

test('compares monthly and annual operating costs without including vehicle purchases',async({page})=>{
 await page.goto('/');
 await openVault(page);
 await page.evaluate(async()=>{
  const base={cat:'Automobily',type:'Pravidelné variabilní'};
  db.expenses=[
   {...base,id:'a',date:'2026-12-01',amount:120,vehicle:'Ford Transit Custom',subcategory:'Pohonné hmoty',note:'Palivo prosinec'},
   {...base,id:'b',date:'2026-11-01',amount:60,vehicle:'Ford Transit Custom',subcategory:'Pohonné hmoty',note:'Palivo listopad'},
   {...base,id:'c',date:'2026-12-01',amount:20000,vehicle:'Volkswagen ID.3',subcategory:'Nákup automobilu',note:'Nákup auta'},
   {...base,id:'d',date:'2026-12-01',amount:35,note:'Starší záznam'},
  ];
  await save();
 });
 await expect(page.locator('.vehicle-stats')).toHaveCount(0);
 await page.getByLabel('Měsíc',{exact:true}).selectOption('2026-12');
 await page.locator('#expenseStructure button[data-breakdown-action="category"]').filter({hasText:'Automobily'}).click();
 const panel=page.locator('#expenseBreakdown');
 await expect(panel.locator('#expenseBreakdownTotal')).toHaveText(/20\s155,00.*3 transakcí/);
 await panel.getByText('Statistiky vozidel a porovnání nákladů',{exact:true}).click();
 await expect(page.getByLabel('Vybraný měsíc')).toHaveValue('2026-12');
 await expect(page.getByRole('combobox',{name:'Vybraný rok',exact:true})).toHaveValue('2026');
 const monthly=page.locator('.vehicle-stats').first(),yearly=page.locator('.vehicle-stats').last();
 await expect(monthly.getByRole('row',{name:/Ford Transit Custom/}).getByRole('cell').first()).toHaveText(/120,00/);
 await expect(yearly.getByRole('row',{name:/Ford Transit Custom/}).getByRole('cell').first()).toHaveText(/180,00/);
 await expect(monthly.getByRole('row',{name:/Volkswagen ID.3/}).getByRole('cell').first()).toHaveText(/0,00/);
 await expect(monthly.getByRole('row',{name:/Volkswagen ID.3/}).getByRole('cell').nth(1)).toHaveText(/20\s000,00/);
 await expect(monthly.getByRole('row',{name:/Bez přiřazení/}).getByRole('cell').first()).toHaveText(/35,00/);
 await expect(monthly.locator('tfoot td').last()).toHaveText(/20\s155,00/);
 await panel.getByLabel('Filtrovat podle vozidla').selectOption('Ford Transit Custom');
 await expect(panel.locator('#expenseBreakdownTotal')).toHaveText(/120,00.*1 transakcí/);
 await expect(monthly.locator('tfoot td').last()).toHaveText(/20\s155,00/);
 await panel.getByRole('button',{name:/Palivo prosinec/}).click();
 await panel.getByRole('button',{name:'Upravit výdaj'}).click();
 await expect(page.getByRole('combobox',{name:'Vozidlo',exact:true})).toHaveValue('Ford Transit Custom');
 await page.getByRole('button',{name:'Zrušit a zpět do přehledu'}).click();
 await expect(page.getByLabel('Měsíc',{exact:true})).toHaveValue('2026-12');
 await expect(panel.getByLabel('Filtrovat podle vozidla')).toHaveValue('Ford Transit Custom');
 await panel.getByRole('button',{name:'Zpět na transakce'}).click();
 await expect(monthly).toBeVisible();
 await panel.getByRole('button',{name:'Zavřít výpis'}).click();
 await expect(page.locator('.vehicle-stats')).toHaveCount(0);

 await page.getByRole('button',{name:'Výdaje',exact:true}).click();
 await page.getByText('Filtry výdajů',{exact:true}).click();
 await page.getByRole('combobox',{name:'Vozidlo výdaje',exact:true}).selectOption('Ford Transit Custom');
 await page.getByRole('combobox',{name:'Měsíc výdaje',exact:true}).selectOption('12');
 await expect(page.getByText(/Palivo prosinec/)).toBeVisible();
 await expect(page.getByText(/Palivo listopad|Nákup auta|Starší záznam/)).toHaveCount(0);
 await page.getByRole('button',{name:'✎'}).click();
 await expect(page.getByRole('combobox',{name:'Vozidlo',exact:true})).toHaveValue('Ford Transit Custom');
 await page.getByRole('combobox',{name:'Podkategorie automobilů',exact:true}).selectOption('Neočekávané opravy');
 await expect(page.locator('select[name="type"]')).toHaveValue('Mimořádné');
});

test('splits a receipt by vehicle and subcategory and preserves the total',async({page})=>{
 await page.goto('/');
 await openVault(page);
 await page.getByRole('button',{name:'Účtenky',exact:true}).click();
 await page.evaluate(()=>{
  receiptDraft={shop:'Test čerpací stanice',date:'2026-12-07',total:100,pay:'Hotově',items:[
   {name:'Palivo',qty:1,unit:'l',amount:60,cat:'Automobily'},
   {name:'Elektřina',qty:1,unit:'ks',amount:40,cat:'Automobily'},
  ]};
  showReceiptReview();
 });
 const categories=page.getByRole('combobox',{name:'Podkategorie automobilů',exact:true});
 const vehicles=page.getByRole('combobox',{name:'Vozidlo',exact:true});
 await categories.nth(0).selectOption('Pohonné hmoty');
 await vehicles.nth(0).selectOption('Ford Transit Custom');
 await categories.nth(1).selectOption('Nabíjení elektromobilu');
 await vehicles.nth(1).selectOption('Volkswagen ID.3');
 await page.locator('#rmatch').selectOption('new');
 await page.getByRole('button',{name:'Uložit účtenku',exact:true}).click();
 await expect.poll(()=>page.evaluate(async()=>(await window.rfVaultState.read('rf1')).expenses)).toMatchObject([
  {cat:'Automobily',subcategory:'Pohonné hmoty',vehicle:'Ford Transit Custom',amount:60},
  {cat:'Automobily',subcategory:'Nabíjení elektromobilu',vehicle:'Volkswagen ID.3',amount:40},
 ]);
});

test('activates household sync with a local expense and verifies it before enabling sync',async({page,context})=>{
 const origin='http://127.0.0.1:8415';
 await context.route('**/api-config.js',route=>route.fulfill({
  contentType:'text/javascript',body:"Object.defineProperty(window,'rfApiOrigin',{value:'"+origin+"'});",
 }));
 const expenses=[],settings={};
 const transfers=[];
 await context.route(url=>url.origin===origin&&(url.pathname==='/me'||url.pathname.startsWith('/sync/')),async route=>{
  const headers={'access-control-allow-origin':'*','access-control-allow-methods':'GET, POST, OPTIONS',
   'access-control-allow-headers':'authorization, content-type'};
  const request=route.request(),path=new URL(request.url()).pathname;
  if(request.method()==='OPTIONS')return route.fulfill({status:204,headers});
  const body=request.method()==='POST'?request.postDataJSON():null;
  if(body)transfers.push(path);
  let json;
  if(path==='/me')json={household_id:'family',name:'Test'};
  else if(path==='/sync/expenses'){
   if(body){expenses.push({id:body.id,data:body.data,version:1,deleted:0});json={version:1};}else json=expenses;
  }else if(path==='/sync/settings'){
   if(body){settings[body.entity]={data:JSON.stringify(body.data),version:1};json={version:1};}else json=settings;
  }else if(path==='/sync/import-seen'||path==='/sync/receipts')json=[];
  else return route.fulfill({status:404,headers});
  return route.fulfill({json,headers});
 });
 await page.goto('/');
 await openVault(page);
 await page.evaluate(async()=>{
  await window.rfVaultState.write('rf-auth-v1','test-session');
  db.expenses=[{id:crypto.randomUUID(),date:'2026-12-01',amount:189.75,cat:'Potraviny',note:'Místní výdaj'}];
  await save();
 });
 await page.reload();
 await openVault(page);
 await page.getByRole('button',{name:'Nastavení',exact:true}).click();
 await page.getByText('Účet, synchronizace a úložiště',{exact:true}).click();
 page.once('dialog',async dialog=>{
  expect(dialog.message()).toMatch(/V telefonu: 1.*V cloudu: 0/s);
  await dialog.accept();
 });
 await page.getByRole('button',{name:'Zapnout / synchronizovat výdaje'}).click();
 await expect(page.getByText(/Ověřeno: 1 výdajů.*189,75/)).toBeVisible();
 expect(transfers.filter(path=>path==='/sync/expenses')).toHaveLength(1);
 const committed=await page.evaluate(async()=>{
  const keys=['rf-sync-v1','rf-settings-v1','rf-receipt-sync-v1'];
  const settings=await Promise.all(keys.map(id=>window.rfVaultState.read(id)));
  return {settings:settings.map(item=>item.household),expenses:(await window.rfVaultState.read('rf1')).expenses};
 });
 expect(committed.settings).toEqual(['family','family','family']);
 expect(committed.expenses).toHaveLength(1);
 expect(committed.expenses[0].note).toBe('Místní výdaj');
});

test('opens category and subcategory details, sorts, shows a receipt and returns from editing',async({page})=>{
 await page.goto('/');
 await openVault(page);
 await page.evaluate(async()=>{
  const base={cat:'Automobily',type:'Pravidelné variabilní',person:''};
  db.expenses=[
   {...base,id:'a',date:'2026-12-01',amount:150,note:'Nafta',subcategory:'Pohonné hmoty',receiptId:'r'},
   {...base,id:'b',date:'2026-12-03',amount:100,note:'Benzín',subcategory:'Pohonné hmoty'},
   {...base,id:'c',date:'2026-12-02',amount:60,note:'Nabíječka',subcategory:'Nabíjení elektromobilu'},
   {...base,id:'d',date:'2026-11-01',amount:900,note:'Jiné období',subcategory:'Pohonné hmoty'},
   {...base,id:'e',cat:'Potraviny',date:'2026-12-01',amount:50,note:'Rohlíky'},
  ];
  db.receipts=[{id:'r',link:'a',shop:'Čerpací stanice',date:'2026-12-01',total:150,items:[{name:'Nafta na účtence',amount:150}]}];
  await window.rfVaultStore.writeFile('r',new File(['test receipt'],'doklad.pdf',{type:'application/pdf'}));
  anchor='2026-12-07';period='Měsíc';
  await save();
 });
 const graph=page.getByRole('button',{name:'Automobily v grafu',exact:true});
 await graph.focus();
 await graph.press('Enter');
 const panel=page.locator('#expenseBreakdown');
 await expect(panel.getByRole('heading',{name:'Automobily',exact:true})).toBeVisible();
 await expect(panel.locator('#expenseBreakdownTotal')).toHaveText(/310,00.*3 transakcí/);
 await panel.getByRole('button',{name:/Pohonné hmoty/}).click();
 await expect(panel.locator('#expenseBreakdownTotal')).toHaveText(/250,00.*2 transakcí/);
 await expect(panel.locator('[data-breakdown-action="detail"]').first()).toHaveText(/Benzín/);
 await panel.locator('#breakdownSort').selectOption('largest');
 await expect(panel.locator('[data-breakdown-action="detail"]').first()).toHaveText(/Nafta/);
 await panel.getByRole('button',{name:/Nafta/}).click();
 await panel.getByRole('button',{name:'Zobrazit účtenku'}).click();
 await expect(panel.getByText('Nafta na účtence')).toBeVisible();
 const downloaded=page.waitForEvent('download');
 await panel.getByRole('button',{name:'Stáhnout soubor účtenky'}).click();
 expect((await downloaded).suggestedFilename()).toBe('doklad.pdf');
 await panel.getByRole('button',{name:'Upravit výdaj'}).click();
 await page.locator('input[name="amount"]').fill('175');
 await page.getByRole('button',{name:'Uložit',exact:true}).click();
 await expect(panel.getByRole('heading',{name:'Automobily · Pohonné hmoty',exact:true})).toBeVisible();
 await expect(panel.locator('#expenseBreakdownTotal')).toHaveText(/275,00.*2 transakcí/);
 await panel.getByRole('button',{name:'Zpět na transakce'}).click();
 await expect(panel.locator('#breakdownSort')).toHaveValue('largest');
 await expect(page.getByLabel('Měsíc',{exact:true})).toHaveValue('2026-12');
 await expect(panel.getByText(/Jiné období|Rohlíky/)).toHaveCount(0);
});

test('opens a flat category from the list on a touch-sized phone',async({browser})=>{
 const context=await browser.newContext({viewport:{width:360,height:800},isMobile:true,hasTouch:true});
 try{
  const page=await context.newPage();
  await page.goto('http://127.0.0.1:8415/');
  await openVault(page);
  await page.evaluate(async()=>{
   period='Vše';
   db.expenses=[{id:'x',date:'2026-12-01',amount:42,cat:'Potraviny',note:'Pečivo'}];
   await save();
  });
  const button=page.locator('.breakdown-list').getByRole('button',{name:/Potraviny/});
  await button.tap();
  const panel=page.locator('#expenseBreakdown');
  await expect(panel.locator('#expenseBreakdownTotal')).toHaveText(/42,00.*1 transakcí/);
  await expect(panel.getByRole('button',{name:/Pečivo/})).toBeVisible();
  await page.locator('#expenseStructure button[data-breakdown-action="category"]').filter({hasText:'Automobily'}).tap();
  await panel.getByText('Statistiky vozidel a porovnání nákladů',{exact:true}).tap();
  await expect(panel.getByRole('heading',{name:'Roční porovnání'})).toBeVisible();
  expect(await panel.evaluate(el=>el.scrollWidth<=el.clientWidth)).toBe(true);
 }finally{await context.close();}
});

test('opens the latest shared statement month and preserves a manual choice during sync',async({page,context})=>{
 const origin='http://127.0.0.1:8415';
 const headers={'Access-Control-Allow-Origin':'http://127.0.0.1:8415','Access-Control-Allow-Headers':'authorization,content-type','Access-Control-Allow-Methods':'GET,POST,OPTIONS'};
 const members=[{id:'one',name:'Jiří'},{id:'two',name:'Partnerka'}];
 const months={'2026-11':['one','two'],'2026-12':['one']};
 await context.route('**/api-config.js',route=>route.fulfill({
  contentType:'application/javascript',body:'window.rfApiOrigin='+JSON.stringify(origin),
 }));
 await context.route(url=>url.origin===origin&&['/me','/sync/statement-months'].includes(url.pathname),async route=>{
  if(route.request().method()==='OPTIONS')return route.fulfill({status:204,headers});
  const path=new URL(route.request().url()).pathname;
  if(path==='/me')return route.fulfill({headers,json:{id:'one',name:'Jiří',household_id:'home'}});
  if(path==='/sync/statement-months')return route.fulfill({headers,json:{household:'home',user:'one',members,months}});
  return route.fulfill({status:404,headers});
 });
 await page.goto('/');
 await openVault(page);
 await page.evaluate(async()=>{
  await window.rfVaultState.write('rf-auth-v1','test-statement-session');
 });
 await page.reload();
 await openVault(page);
 const month=page.getByLabel('Měsíc',{exact:true});
 await expect(month).toHaveValue('2026-11');
 await expect(page.locator('#statementStatus')).toHaveText('Jiří · importováno / Partnerka · importováno');
 await month.selectOption('2026-12');
 await month.dispatchEvent('change');
 await expect(page.locator('#statementStatus')).toContainText('Partnerka · čeká na výpis');
 months['2027-01']=['one','two'];
 await page.evaluate(()=>window.dispatchEvent(new Event('online')));
 await expect.poll(()=>page.evaluate(async()=>(await window.rfVaultState.read('rf1')).statementMonths.months['2027-01'])).toEqual(['one','two']);
 await expect(month).toHaveValue('2026-12');
 await page.reload();
 await openVault(page);
 await expect(month).toHaveValue('2027-01');
});

test('accepts a mobile camera JPEG with missing MIME and preserves it when OCR fails',async({browser})=>{
 const profile=await browser.newContext({hasTouch:true,isMobile:true,viewport:{width:390,height:844}});
 try{
  const page=await profile.newPage();
  await page.goto('/');
  await openVault(page);
  await page.getByRole('button',{name:'Účtenky',exact:true}).click();
  const bytes=await page.evaluate(async()=>{
   window.createImageBitmap=async()=>{throw Error('Bitmap decoder unavailable');};
   window.Tesseract={createWorker:async()=>{throw Error('OCR unavailable');}};
   const canvas=document.createElement('canvas');
   return [...new Uint8Array(await (await new Promise(resolve=>canvas.toBlob(resolve,'image/jpeg'))).arrayBuffer())];
  });
  const camera=page.getByLabel('Vyfotit účtenku',{exact:true});
  await expect(camera).toHaveAttribute('capture','environment');
  await camera.setInputFiles({name:'camera.jpg',mimeType:'',buffer:Buffer.from(bytes)});
  await expect(page.getByRole('status').filter({hasText:'Údaje můžeš zadat ručně'})).toBeVisible();
  await page.evaluate(()=>{
   receiptDraft.shop='Restaurace U lípy';receiptDraft.total=89;
   receiptDraft.items=[{name:'Polévka',amount:89,qty:1,unit:'porce',cat:'Potraviny'}];
   showReceiptReview();
  });
  await page.getByRole('button',{name:'Uložit účtenku',exact:true}).click();
  await expect.poll(()=>page.evaluate(async()=>{
   const state=await window.rfVaultState.read('rf1');
   const receipt=state.receipts?.[0];
   return receipt&&{shop:receipt.shop,type:(await window.rfVaultStore.readFile(receipt.id)).type};
  })).toEqual({shop:'Restaurace U lípy',type:'image/jpeg'});
  await camera.setInputFiles({name:'camera-again.jpg',mimeType:'image/jpeg',buffer:Buffer.from(bytes)});
  await expect(page.getByText('Totožný soubor již byl uložen.')).toBeVisible();
 }finally{await profile.close();}
});

test('combines multiple supported photographs and lets the user adjust the crop',async({page})=>{
 await page.goto('/');
 await openVault(page);
 await page.getByRole('button',{name:'Účtenky',exact:true}).click();
 const files=await page.evaluate(async()=>{
  window.Tesseract={createWorker:async()=>({
   recognize:async()=>({data:{text:'',confidence:0}}),terminate:async()=>{},
  })};
  const canvas=document.createElement('canvas');
  return Promise.all(['image/png','image/webp'].map(async type=>({
   type,bytes:[...new Uint8Array(await (await new Promise(resolve=>canvas.toBlob(resolve,type))).arrayBuffer())],
  })));
 });
 await page.getByLabel('Vybrat z galerie').setInputFiles(files.map(({type,bytes})=>({
  name:'part.'+type.split('/')[1],mimeType:type,buffer:Buffer.from(bytes),
 })));
 await expect(page.getByRole('status').filter({hasText:'Údaje můžeš zadat ručně'})).toBeVisible();
 await page.getByText('Oříznutí a části účtenky (2)',{exact:true}).click();
 await expect(page.getByLabel('Náhled části 2')).toBeVisible();
 await page.getByRole('button',{name:'Otočit o 90°'}).first().click();
 await expect.poll(()=>page.evaluate(()=>receiptPhotos[0].crop.rotation)).toBe(90);
 expect(await page.evaluate(()=>receiptSource.type)).toBe('image/jpeg');
});

test('opens all expense types from the graph and updates totals after editing a type',async({page})=>{
 await page.goto('/');
 await openVault(page);
 await page.evaluate(async()=>{
  db.expenses=[
   {id:'a',date:'2026-11-02',amount:150,note:'Nafta',cat:'Automobily',type:types[1],person:'Jiří',receiptId:'r'},
   {id:'b',date:'2026-11-03',amount:50,note:'Pečivo',cat:'Potraviny',type:types[1],person:'Partnerka'},
   {id:'c',date:'2026-12-01',amount:900,note:'Jiný měsíc',cat:'Automobily',type:types[1],person:'Jiří'},
  ];
  db.receipts=[{id:'r',shop:'Čerpací stanice',date:'2026-11-02',total:150,items:[{name:'Nafta na účtence',amount:150}]}];
  await save();
 });
 await page.getByLabel('Měsíc',{exact:true}).selectOption('2026-11');
 const section=page.locator('#expenseTypes'),panel=section.locator('#typeBreakdown');
 const graph=section.locator('svg.breakdown-ring');
 const names=await page.evaluate(()=>types);
 await expect(graph.getByRole('button')).toHaveCount(6);
 for(const name of names){
  await graph.getByRole('button',{name:name+' v grafu',exact:true}).press('Enter');
  await expect(panel.getByRole('heading',{name,exact:true})).toBeVisible();
 }
 await graph.getByRole('button',{name:names[1]+' v grafu',exact:true}).press('Space');
 const transactions=panel.locator('[data-breakdown-action="detail"]');
 await expect(panel.locator('#typeBreakdownTotal')).toHaveText(/200,00.*2 transakcí/);
 await expect(transactions.first()).toHaveText(/2026-11-03.*Pečivo.*Potraviny.*Partnerka.*50,00/);
 await panel.getByLabel('Řazení transakcí').selectOption('largest');
 await expect(transactions.first()).toHaveText(/2026-11-02.*Nafta.*Automobily.*Jiří.*150,00/);
 await panel.getByRole('button',{name:/^Automobily/}).click();
 await expect(transactions).toHaveCount(1);
 await transactions.first().click();
 await panel.getByRole('button',{name:'Zobrazit účtenku'}).click();
 await expect(panel.getByText('Nafta na účtence')).toBeVisible();
 await panel.getByRole('button',{name:'Upravit výdaj'}).click();
 await page.locator('select[name="type"]').selectOption(names[0]);
 await page.getByRole('button',{name:'Uložit',exact:true}).click();
 await expect(page.getByLabel('Měsíc',{exact:true})).toHaveValue('2026-11');
 await expect(panel.getByRole('heading',{name:names[1]+' · Automobily',exact:true})).toBeVisible();
 await expect(panel.getByLabel('Řazení transakcí')).toHaveValue('largest');
 await expect(transactions).toHaveCount(0);
 await expect(section.locator('button[data-breakdown-action="category"]').nth(0)).toHaveText(/150,00/);
 await expect(section.locator('button[data-breakdown-action="category"]').nth(1)).toHaveText(/50,00/);
});

test('opens expense types from the list and the chart on a touch-sized phone',async({browser})=>{
 const context=await browser.newContext({viewport:{width:360,height:800},isMobile:true,hasTouch:true});
 try{
  const page=await context.newPage();
  await page.goto('http://127.0.0.1:8415/');
  await openVault(page);
  const section=page.locator('#expenseTypes'),panel=section.locator('#typeBreakdown');
  const list=section.locator('button[data-breakdown-action="category"]');
  await expect(list).toHaveCount(6);
  await list.nth(1).tap();
  await expect(panel.getByRole('heading',{name:'Pravidelné variabilní',exact:true})).toBeVisible();
  await section.locator('.breakdown-marker').first().tap();
  await expect(panel.getByRole('heading',{name:'Pravidelné fixní',exact:true})).toBeVisible();
  await expect(panel.getByText('V tomto období nejsou žádné výdaje.')).toBeVisible();
  expect(await section.evaluate(el=>el.scrollWidth<=el.clientWidth)).toBe(true);
 }finally{await context.close();}
});

test('prefers legacy imported transactions to a newer manual expense and supports wheel selection',async({page})=>{
 await page.goto('/');
 await openVault(page);
 await page.evaluate(async()=>{
  db.statementMonths={household:'home',user:'one',members:[{id:'one',name:'Jiří'},{id:'two',name:'Partnerka'}],months:{}};
  db.expenses=[
   {id:'historic',date:'2026-11-20',amount:120,cat:'Potraviny',bankCode:'a'.repeat(64),person:'Manžel'},
   {id:'manual',date:'2026-12-02',amount:30,cat:'Potraviny'},
  ];
  await save();
 });
 const month=page.getByLabel('Měsíc',{exact:true});
 await expect(month).toHaveValue('2026-11');
 await expect(page.locator('#statementStatus')).toContainText('Starší bankovní transakce (Manžel) · období výpisu neověřeno.');
 await month.focus();
 await month.dispatchEvent('wheel',{deltaY:100,cancelable:true});
 await expect(month).toHaveValue('2026-12');
 await expect(page.locator('#statementStatus')).toContainText('Partnerka · čeká na výpis');
 await expect(page.locator('#statementStatus')).not.toContainText('Starší bankovní transakce');
});

test('signs in two mobile profiles and keeps vault sessions and lock settings device-specific',async({browser})=>{
 const origin='http://127.0.0.1:8415';
 const identities=[
  {login:'jirka',name:'Jiří',role:'admin',token:'a'.repeat(64),id:'owner'},
  {login:'partnerka',name:'Partnerka',role:'member',token:'b'.repeat(64),id:'partner'},
 ];
 const contexts=await Promise.all(identities.map(()=>browser.newContext({hasTouch:true,isMobile:true,viewport:{width:390,height:844}})));
 try{
  for(const [index,context] of contexts.entries()){
   const identity=identities[index];
   await context.route('**/api-config.js',route=>route.fulfill({contentType:'text/javascript',body:'window.rfApiOrigin='+JSON.stringify(origin)}));
   await context.route(url=>url.origin===origin&&['/me','/login'].includes(url.pathname),async route=>{
    const incoming=route.request();
    if(new URL(incoming.url()).pathname==='/login'){
     expect(incoming.postDataJSON()).toEqual({login:identity.login,password:'test-cloud-password'});
     return route.fulfill({json:{token:identity.token}});
    }
    expect(incoming.headers().authorization).toBe('Bearer '+identity.token);
    return route.fulfill({json:{id:identity.id,username:identity.login,email:'private@example.com',name:identity.name,role:identity.role,household_id:'home',expires_at:Date.now()+30*86400000}});
   });
   const page=await context.newPage();
   await page.goto(origin+'/');
   await expect(page.getByText(/^Krok 1 ze 2/)).toBeVisible();
   await openVault(page);
   await expect(page.getByRole('heading',{name:'Krok 2 ze 2 – Přihlášení domácnosti'})).toBeVisible();
   await page.getByLabel('Uživatel nebo e-mail',{exact:true}).fill(identity.login);
   await page.locator('#rfAccountPanel form').first().getByLabel('Heslo',{exact:true}).fill('test-cloud-password');
   await page.getByRole('button',{name:'Přihlásit',exact:true}).click();
   await expect.poll(()=>page.evaluate(()=>window.rfVaultState.read('rf-auth-v1'))).toBe(identity.token);
   const banner=page.getByRole('banner');
   await expect(banner.getByRole('button',{name:identity.login,exact:true})).toBeVisible();
   await expect(banner.locator('.rf-cloud')).toHaveAttribute('title','Cloud dostupný');
   await expect(banner).not.toContainText('private@example.com');
   await banner.getByRole('button',{name:identity.login,exact:true}).click();
   await expect(page.getByRole('button',{name:'Zamknout trezor',exact:true})).toBeVisible();
   await expect(page.getByRole('button',{name:'Odhlásit',exact:true})).toBeVisible();
   await page.getByRole('button',{name:'Nastavení účtu',exact:true}).click();
   await expect(page.locator('[data-username]').getByLabel('Uživatel',{exact:true})).toHaveValue(identity.login);
   await expect(page.getByText('Přihlášení ověřeno',{exact:true})).toHaveCount(0);
   await expect(page.locator('[data-change]').getByLabel('Současné heslo',{exact:true})).toBeHidden();
   await page.getByText('Změna hesla',{exact:true}).click();
   await expect(page.locator('[data-change]').getByLabel('Současné heslo',{exact:true})).toBeVisible();
   await page.getByText('Změna hesla',{exact:true}).click();
   await expect(page.locator('[data-change]').getByLabel('Současné heslo',{exact:true})).toBeHidden();
   await context.setOffline(true);
   await expect(banner.locator('.rf-cloud')).toHaveAttribute('title','Cloud nedostupný');
   await expect(banner.getByRole('button',{name:identity.login,exact:true})).toBeVisible();
   await context.setOffline(false);
   await page.getByRole('button',{name:'Nastavení',exact:true}).click();
   await page.getByText('Účet, synchronizace a úložiště',{exact:true}).click();
   await page.getByText('Nastavení trezoru',{exact:true}).click();
   const lock=page.getByLabel('Automatické zamykání');
   await expect(lock).toHaveValue('15');
   if(index===0)await lock.selectOption('60');
   await page.reload();
   await openVault(page);
   await expect(page.getByRole('button',{name:'Přihlášení',exact:true})).toBeHidden();
   await expect.poll(()=>page.evaluate(()=>window.rfAuthToken?.())).toBe(identity.token);
   await page.getByRole('button',{name:'Nastavení',exact:true}).click();
   await page.getByText('Účet, synchronizace a úložiště',{exact:true}).click();
   await page.getByText('Nastavení trezoru',{exact:true}).click();
   await expect(lock).toHaveValue(index===0?'60':'15');
  }
 }finally{await Promise.all(contexts.map(context=>context.close()));}
});

test('personalizes appearance locally and manages vehicles under Automobily',async({browser})=>{
 const origin='http://127.0.0.1:8415';
 const contexts=await Promise.all([0,1].map(()=>browser.newContext({hasTouch:true,isMobile:true,viewport:{width:390,height:844},colorScheme:'dark'})));
 try{
  const page=await contexts[0].newPage();
  await page.goto(origin+'/');await openVault(page);
  await page.evaluate(async()=>{
   db.expenses=[{id:'one',date:'2026-12-01',amount:120,cat:'Automobily',type:'Pravidelné variabilní',vehicle:'Ford Transit Custom',subcategory:'Pohonné hmoty',note:'Palivo'}];
   await save();
  });
  await page.getByRole('button',{name:'Nastavení',exact:true}).click();
  await expect(page.getByLabel('Barevný motiv')).toBeHidden();
  await page.getByText('Vzhled aplikace',{exact:true}).tap();
  const root=page.locator('html');
  await page.getByLabel('Světlý a tmavý režim').selectOption('system');
  await expect(root).toHaveAttribute('data-theme-mode','dark');
  await page.getByLabel('Barevný motiv').selectOption('ocean');
  await page.getByLabel('Tvar tlačítek').selectOption('round');
  await page.getByLabel('Styl tlačítek').selectOption('outline');
  await page.getByLabel('Hustota rozhraní').selectOption('roomy');
  await page.getByLabel('Velikost textu').selectOption('large');
  await expect(root).toHaveAttribute('data-button-shape','round');
  await expect(root).toHaveAttribute('data-density','roomy');
  await expect(root).toHaveAttribute('data-text-size','large');
  await page.getByLabel('Vlastní hlavní barva').fill('#fdfdfd');
  await expect(page.getByLabel('Barevný motiv')).toHaveValue('custom');
  await page.reload();await openVault(page);
  await expect(root).toHaveAttribute('data-button-style','outline');
  const second=await contexts[1].newPage();
  await second.goto(origin+'/');await openVault(second);
  await expect(second.locator('html')).toHaveAttribute('data-theme-mode','light');
  await expect(second.locator('html')).toHaveAttribute('data-density','compact');
  await page.getByRole('button',{name:'Nastavení',exact:true}).click();
  await page.getByText('Vzhled aplikace',{exact:true}).tap();
  await page.getByRole('button',{name:'Obnovit výchozí vzhled'}).tap();
  await expect(page.getByLabel('Barevný motiv')).toHaveValue('forest');
  await page.getByText('Kategorie výdajů',{exact:true}).tap();
  const vehicles=page.locator('[data-settings-panel="automobiles"]');
  await vehicles.locator('summary').tap();
  await expect(vehicles.getByText('Pohonné hmoty',{exact:true})).toBeVisible();
  await expect(vehicles.getByText(/Ford Transit Custom · 1/)).toBeVisible();
  await vehicles.getByRole('button',{name:'Výdaje',exact:true}).first().tap();
  await expect(page.getByLabel('Vozidlo výdaje')).toHaveValue('Ford Transit Custom');
  await expect(page.getByText(/Pohonné hmoty · Ford Transit Custom · Palivo/)).toBeVisible();
 }finally{await Promise.all(contexts.map(context=>context.close()));}
});

test('opens the bank file picker directly and uses editable per-user defaults before saving',async({page})=>{
 await page.goto('/');
 await openVault(page);
 await page.waitForFunction(()=>typeof window.rfLock==='function');
 await page.evaluate(()=>{
  db.recurringV2=[{
   id:crypto.randomUUID(),name:'Shell',due:'2026-12-01',cat:'Automobily',person:'Partnerka',
   changes:[{from:'2026-12-01',cents:10000,frequency:'monthly',interval:{unit:'month',count:1},status:'active'}],
   links:[],
  }];
  window.rfImportSeen=async()=>{};
  window.rfLoadRules=async()=>{};
  window.statementIdentity=async()=>({household:'home',user:'one',members:[{id:'one',name:'Jiří'},{id:'two',name:'Partnerka'}],months:{}});
 });
 await page.getByRole('button',{name:'Nastavení',exact:true}).click();
 await page.getByText('Import a záloha',{exact:true}).click();
 await page.getByText('Výchozí účet pro import',{exact:true}).click();
 await page.getByLabel('Výchozí označení účtu').fill('RB – osobní');
 await page.getByRole('button',{name:'Uložit označení'}).click();
 await expect(page.getByText('Výchozí označení uloženo.')).toBeVisible();
 await page.getByRole('button',{name:'Přehled',exact:true}).click();
 const picking=page.waitForEvent('filechooser');
 await page.getByRole('button',{name:'Import výpisu',exact:true}).click();
 const picker=await picking;
 const pdf=testPdf(['Raiffeisenbank','Od 01.11.2026 do 30.11.2026','01.12.2026 Platba kartou -89.90 CZK',
  '1234567890 SHELL',String.raw`V\375daje celkem: 89.90`]);
 await picker.setFiles({name:'vypis.pdf',mimeType:'application/pdf',buffer:Buffer.from(pdf)});
 await expect(page.getByText('Raiffeisenbank · 1 /',{exact:false})).toBeVisible();
 await expect(page.getByLabel('Období výpisu')).toHaveValue('2026-11');
 await expect(page.locator('#pdfPerson')).toHaveValue('Jiří');
 await expect(page.locator('#pdfAccount')).toHaveValue('RB – osobní');
 await expect(page.getByRole('combobox',{name:'Pravidelná platba',exact:true})).toHaveCount(0);
 await page.locator('#pdfPerson').selectOption('Partnerka');
 const repayment=page.getByRole('combobox',{name:'Pravidelná platba',exact:true});
 await expect(repayment).toHaveValue('');
 await repayment.selectOption({index:1});
 await page.getByLabel('Použít novou částku od příští splátky').check();
 await page.locator('#pdfAccount').fill('123456789/0100');
 page.once('dialog',async dialog=>{
  expect(dialog.message()).toMatch(/bez čísla účtu/);await dialog.accept();
 });
 await page.getByRole('button',{name:'Uložit vybrané'}).click();
 await expect(page.getByRole('heading',{name:'Kontrola importu'})).toBeVisible();
 await page.locator('#pdfAccount').fill('Společný účet');
 await page.getByRole('button',{name:'Uložit vybrané'}).click();
 await expect.poll(()=>page.evaluate(async()=>(await window.rfVaultState.read('rf1')).expenses[0])).toMatchObject({
  person:'Partnerka',accountLabel:'Společný účet',amount:89.9,
 });
 const saved=await page.evaluate(()=>window.rfVaultState.read('rf1'));
 expect(saved.recurringV2[0].links).toEqual([{expense:saved.expenses[0].id,due:'2026-12-01'}]);
 expect(saved.recurringV2[0].changes.at(-1)).toMatchObject({from:'2027-01-01',cents:8990});
 expect(saved.pendingStatementMonths).toEqual([{month:'2026-11',user:'one',household:'home'}]);
 expect(Object.values(saved.bankImportDefaults)).toEqual(['RB – osobní']);
});

test('keeps annual recurring payments in the vault without creating expenses',async ({page})=>{
 await page.goto('/');
 await openVault(page);
 await page.getByRole('button',{name:'Plánování',exact:true}).click();
 await page.getByText('Pravidelné platby',{exact:true}).click();
 const panel=page.locator('[data-recurring-panel="payments"]');
 await panel.getByLabel('Název platby').fill('Pojištění domu');
 await panel.getByLabel('Částka Kč').fill('6000');
 await panel.getByLabel('Frekvence').selectOption('annual');
 await panel.getByRole('button',{name:'Uložit pravidelnou platbu'}).click();
 await expect(panel.getByText(/Pojištění domu/)).toBeVisible();
 await page.reload();
 await openVault(page);
 await page.getByRole('button',{name:'Plánování',exact:true}).click();
 await page.getByText('Pravidelné platby',{exact:true}).click();
 await expect(panel.getByText(/Pojištění domu/)).toBeVisible();
 await page.getByText('Finanční rezervy',{exact:true}).click();
 await expect(page.getByText(/Doporučená měsíční rezerva 500/)).toBeVisible();
 expect(await page.evaluate(()=>[db.expenses.length,db.plans.length])).toEqual([0,0]);
});

test('switches the overview to monthly costs without editing transaction history',async({page})=>{
 await page.goto('/');
 await openVault(page);
 await page.evaluate(()=>{
  db.expenses=[{id:crypto.randomUUID(),date:'2025-02-01',amount:6000,cat:'Pojištění',note:'Roční úhrada',person:'Jiří'}];
  db.recurringV2=[{id:crypto.randomUUID(),name:'Pojištění domu',cat:'Pojištění',due:'2025-02-01',
   changes:[{from:'2025-02-01',cents:600000,interval:{unit:'year',count:1},status:'active'}],
   links:[{expense:db.expenses[0].id,due:'2025-02-01'}]}];
  render();
 });
 const mode=page.getByRole('combobox',{name:'Zobrazení',exact:true});
 await expect(mode).toHaveValue('actual');
 await mode.selectOption('monthly');
 await expect(page.locator('#overviewCostTotal')).toContainText('500,00');
 const section=page.locator('#expenseStructure');
 await section.locator('button[data-breakdown-action=category][data-breakdown-value=Pojištění]').click();
 await section.getByRole('button',{name:/Pojištění domu · Rozpočítaný náklad/}).click();
 await expect(section.getByText('Související skutečné úhrady')).toBeVisible();
 await expect(section.getByText(/Roční úhrada/)).toBeVisible();
 await mode.selectOption('actual');
 await expect(page.locator('#overviewCostTotal')).toHaveCount(0);
 expect(await page.evaluate(()=>db.expenses.map(expense=>expense.amount))).toEqual([6000]);
});

test('shows bank-derived suggestions for review and links history only after approval',async({page})=>{
 await page.goto('/');
 await openVault(page);
 await page.evaluate(()=>{
  db.expenses=['2026-01-15','2026-02-15','2026-03-15'].map((date,index)=>({
   id:crypto.randomUUID(),date,amount:300,note:'Internet domu',person:'Jiří',
   cat:'Internet',bankCode:String(index).repeat(64),
  }));
 });
 await page.getByRole('button',{name:'Plánování',exact:true}).click();
 await page.getByText('Návrhy pravidelných plateb (1)',{exact:true}).click();
 await page.getByText(/Internet domu · 300/).click();
 expect(await page.evaluate(()=>db.recurringV2??[])).toHaveLength(0);
 await page.getByRole('button',{name:'Otevřít návrh k úpravě'}).click();
 await page.getByLabel('Název platby').fill('Internet domácnosti');
 await page.getByRole('button',{name:'Uložit pravidelnou platbu'}).click();
 await expect(page.getByText(/Internet domácnosti · 300/)).toBeVisible();
 expect(await page.evaluate(()=>db.recurringV2[0].links.length)).toBe(3);
 expect(await page.evaluate(()=>db.expenses.length)).toBe(3);
 await expect(page.getByText('Návrhy pravidelných plateb (0)',{exact:true})).toBeVisible();
});

test('shares ignored recurring suggestions with a second household profile',async({browser,page})=>{
 let remote={household:'home',version:0,records:[],decisions:{}};
 const second=await browser.newContext();
 try{
  const partner=await second.newPage();
  for(const client of [page,partner]){
   await client.route('**/api-config.js',route=>route.fulfill({contentType:'text/javascript',body:'window.rfApiOrigin=location.origin;'}));
   await client.goto('/');
   await openVault(client);
   await client.waitForFunction(()=>typeof window.rfLock==='function');
   await client.route('**/sync/recurring-payments',async route=>{
    const body=route.request().postDataJSON();
    if(body)remote={...remote,...body,version:remote.version+1};
    await route.fulfill({json:remote});
   });
   await client.evaluate(async()=>{
    window.rfAuthToken=()=> 'integration';
    await window.rfVaultState.write('rf-sync-v1',{household:'home',base:{}});
    db.expenses=['2026-01-15','2026-02-15','2026-03-15'].map((date,index)=>({
     id:crypto.randomUUID(),date,amount:300,note:'Internet domu',person:'Jiří',
     cat:'Internet',bankCode:String(index).repeat(64),
    }));
   });
  }
  await page.getByRole('button',{name:'Plánování',exact:true}).click();
  await expect(page.locator('#recurringSyncStatus')).toHaveText('Pravidelné platby jsou synchronizované.');
  await page.getByText('Návrhy pravidelných plateb (1)',{exact:true}).click();
  await page.getByText(/Internet domu · 300/).click();
  await page.getByRole('button',{name:'Trvale ignorovat'}).click();
  await expect.poll(()=>Object.values(remote.decisions)[0]?.ignored).toBe(true);
  await partner.getByRole('button',{name:'Plánování',exact:true}).click();
  await expect(partner.getByText('Návrhy pravidelných plateb (0)',{exact:true})).toBeVisible();
  expect(await partner.evaluate(()=>db.expenses.length)).toBe(3);
 }finally{await second.close();}
});

test('keeps household expenses apart from savings and internal transfers',async({page})=>{
 await page.goto('/');
 await openVault(page);
 await page.evaluate(()=>{
  db.expenses=[
   {id:crypto.randomUUID(),date:'2025-02-01',amount:400,cat:'Bydlení',note:'Oprava',type:'Majetkové investice'},
   {id:crypto.randomUUID(),date:'2025-02-05',amount:250,cat:'Ostatní',note:'Jednorázový nákup ETF',type:'Spoření'},
  ];
  db.transfers=[{id:crypto.randomUUID(),date:'2025-02-07',amount:900,note:'Interní převod'}];
  db.recurringV2=[{id:crypto.randomUUID(),name:'Penzijní',cat:'Spoření',due:'2025-02-01',
   changes:[{from:'2025-02-01',cents:120000,interval:{unit:'year',count:1},status:'active'}],links:[]}];
  render();
 });
 await page.getByText('Nákladovost a spoření · 2025-02',{exact:true}).click();
 await expect(page.getByText('Celková měsíční potřeba peněz').locator('..')).toContainText('500,00');
 await expect(page.getByText('Pravidelné spoření a investování',{exact:true}).locator('..')).toContainText('100,00');
 await expect(page.getByText(/Spoření ve vybraném období/)).toContainText('250,00');
 await expect(page.locator('#expenseStructure')).not.toContainText('Spoření');
 expect(await page.evaluate(()=>convertType(db.expenses[0]))).toBe('Nepravidelné plánované');
});

test('prefills necessity independently of expense character and shows the chosen value in the overview',async({page})=>{
 await page.goto('/');
 await openVault(page);
 await page.getByRole('button',{name:'Výdaje',exact:true}).click();
 await page.locator('select[name="cat"]').selectOption('Dovolená');
 const necessity=page.locator('select[name="necessity"]');
 await expect(necessity).toHaveValue('optional');
 await necessity.selectOption('necessary');
 await page.locator('input[name="amount"]').fill('123');
 await page.getByRole('textbox',{name:'Poznámka',exact:true}).fill('Test nezbytnosti');
 await page.getByRole('button',{name:'Uložit',exact:true}).click();
 await expect.poll(()=>page.evaluate(()=>db.expenses[0]?.necessity)).toBe('necessary');
 await page.getByRole('button',{name:'Přehled',exact:true}).click();
 await page.getByText('Nezbytnost výdajů',{exact:true}).click();
 await page.getByText(/Nezbytné · 123/).click();
 await expect(page.getByText(/Test nezbytnosti/)).toBeVisible();
});
