import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import test from 'node:test';
import worker from '../api-build/dist/worker.js';
import {defaultCategories,initializeHousehold} from '../household-sync.js';

function localDb(){
 const sql=new DatabaseSync(':memory:');
 sql.exec(`
 CREATE TABLE households(id TEXT PRIMARY KEY,name TEXT);
 CREATE TABLE users(id TEXT PRIMARY KEY,email TEXT UNIQUE,name TEXT,password_hash TEXT,password_salt TEXT,active INT DEFAULT 1);
 CREATE TABLE members(household_id TEXT,user_id TEXT,role TEXT);
 CREATE TABLE sessions(id TEXT PRIMARY KEY,user_id TEXT,token_hash TEXT,expires_at INT);
 CREATE TABLE auth_attempts(identifier TEXT PRIMARY KEY,attempts INT,window_start INT,blocked_until INT);
 CREATE TABLE receipts(household_id TEXT,id TEXT,data TEXT,version INT,updated_by TEXT,deleted INT,updated_at TEXT,file_hash TEXT,storage_key TEXT,PRIMARY KEY(household_id,id));
 CREATE TABLE receipt_upload_reservations(household_id TEXT,id TEXT,bytes INT,created_at INT,PRIMARY KEY(household_id,id));
 CREATE TABLE expenses(household_id TEXT,id TEXT,data TEXT,version INT,updated_by TEXT,deleted INT,updated_at TEXT,PRIMARY KEY(household_id,id));
 CREATE TABLE import_rules(household_id TEXT,id TEXT,data TEXT,version INT,deleted INT,PRIMARY KEY(household_id,id));
 `);
 for(const table of ['categories','budgets','plans','shopping']){
  sql.exec('CREATE TABLE '+table+'(household_id TEXT,id TEXT,data TEXT,version INT,deleted INT,PRIMARY KEY(household_id,id))');
 }
 return {
  prepare(query){
   const statement=sql.prepare(query);
   const bind=(...args)=>({
    first:async()=>statement.get(...args)??null,
    all:async()=>({results:statement.all(...args)}),
    run:async()=>({meta:{changes:statement.run(...args).changes}}),
   });
   return {...bind(),bind};
  },
  async batch(statements){
   sql.exec('BEGIN');
   try{
    const responses=[];
    for(const statement of statements)responses.push(await statement.run());
    sql.exec('COMMIT');
    return responses;
   }catch(error){sql.exec('ROLLBACK');throw error;}
  },
 };
}

function fixture(){
 const origin='https://rf-preview.example';
 const env={AUTH_SECRET:'test-only-auth-secret-0123456789-abc',SETUP_SECRET:'test-only-setup-secret-0123456789-abc',APP_ORIGIN:origin,DB:localDb()};
 const objects=new Map();
 env.RECEIPTS={
  async list({prefix}){return {truncated:false,objects:[...objects].filter(([key])=>key.startsWith(prefix)).map(([key,bytes])=>({key,size:bytes.byteLength}))};},
  async put(key,value){objects.set(key,value.slice());},
  async get(key){return objects.has(key)?{body:objects.get(key)}:null;},
  async delete(key){objects.delete(key);},
 };
 const payload={email:'test@example.com',password:'integration-password',name:'Test'};
 const request=(path,{body,token,headers={}}={})=>worker.fetch(new Request('https://api-preview.example'+path,{
  method:body===undefined?'GET':'POST',
  headers:{Origin:origin,...(token?{Authorization:'Bearer '+token}:{}),...headers},
  body:body===undefined||body instanceof Blob?body:JSON.stringify(body),
 }),env);
 const login=async details=>{
  const response=await request('/login',{body:details});
  assert.equal(response.status,200);
  return (await response.json()).token;
 };
 return {env,objects,request,payload,login};
}

test('API auth, household scopes, optimistic sync and request size limits',async()=>{
 const {env,objects,request,payload,login}=fixture();
 assert.equal((await request('/me')).status,401);
 assert.equal((await request('/login',{body:{...payload,name:'x'.repeat(8200)}})).status,413);
 assert.equal((await request('/',{headers:{Origin:'https://other.example'}})).status,403);
 assert.equal((await request('/setup',{body:{...payload,setup:env.SETUP_SECRET}})).status,201);
 const first=await login(payload),second=await login(payload);
 const account=await env.DB.prepare('SELECT password_hash,password_salt FROM users WHERE email=?').bind(payload.email).first();
 await env.DB.prepare('INSERT INTO users(id,email,name,password_hash,password_salt) VALUES(?,?,?,?,?)')
  .bind('outside','outside@example.com','Outside',account.password_hash,account.password_salt).run();
 await env.DB.prepare('INSERT INTO members(household_id,user_id,role) VALUES(?,?,?)').bind('other','outside','member').run();
 const outside=await login({...payload,email:'outside@example.com'});
 const id='8072beef-9427-400f-a2f0-c11371c8dffe';
 const data={id,date:'2026-12-07',amount:245,note:'Test'};
 const create=await request('/sync/expenses',{token:first,body:{id,version:0,deleted:false,data}});
 assert.equal(create.status,200);
 assert.equal((await create.json()).version,1);
 const incoming=(await (await request('/sync/expenses',{token:second})).json())[0];
 assert.equal(incoming.data.amount,245);
 assert.equal(incoming.version,1);
 assert.deepEqual(await (await request('/sync/expenses',{token:outside})).json(),[]);
 assert.equal((await request('/sync/expenses',{token:second,body:{id,version:0,deleted:false,data}})).status,409);
 assert.equal((await request('/sync/expenses',{token:second,body:{id,version:1,deleted:false,data:{...data,amount:300}}})).status,200);
 const auto={...data,cat:'Automobily',subcategory:'Pohonné hmoty',vehicle:'Ford Transit Custom'};
 assert.equal((await request('/sync/expenses',{token:first,body:{id,version:2,deleted:false,data:auto}})).status,200);
 const synced=(await (await request('/sync/expenses?vehicle=1',{token:second})).json())[0];
 const legacy=(await (await request('/sync/expenses',{token:second})).json())[0];
 assert.equal(legacy.data.vehicle,undefined);
 assert.equal(synced.data.subcategory,auto.subcategory);
 assert.equal(synced.data.vehicle,auto.vehicle);
 assert.equal((await request('/sync/expenses',{token:second,body:{id,version:3,deleted:false,data:{...auto,vehicle:'Neznámé vozidlo'}}})).status,400);
 assert.equal((await request('/sync/expenses',{token:second,body:{id,version:3,deleted:false,data:{...data,cat:'Automobily',note:'Starší klient'}}})).status,200);
 let edited=(await (await request('/sync/expenses?vehicle=1',{token:first})).json())[0];
 assert.equal(edited.data.vehicle,auto.vehicle);
 assert.equal(edited.data.subcategory,auto.subcategory);
 assert.equal((await request('/sync/expenses',{token:second,body:{id,version:4,deleted:false,data:{...auto,vehicle:''}}})).status,200);
 edited=(await (await request('/sync/expenses?vehicle=1',{token:first})).json())[0];
 assert.equal(edited.data.vehicle,undefined);
 assert.equal(edited.data.subcategory,auto.subcategory);

 const pdf=new TextEncoder().encode('%PDF-1.4 test document');
 const hash=Buffer.from(await crypto.subtle.digest('SHA-256',pdf)).toString('hex');
 const receipt={id,date:'2026-12-07',shop:'Lidl',total:245,items:[],hash};
 assert.equal((await request('/sync/receipts',{token:first,body:{id,version:0,deleted:false,data:{
  ...receipt,items:[{name:'Invalid',cat:'Potraviny',amount:'not a number',qty:1}],
 }}})).status,400);
 assert.equal((await request('/sync/settings',{token:first,body:{entity:'plans',version:0,data:[{
  id,name:'Invalid',cat:'Potraviny',date:'2026-12-07',amount:'not a number',interval:'Měsíčně',
 }]}})).status,400);
 assert.equal((await request('/sync/receipts',{token:first,body:{id,version:0,deleted:false,data:receipt}})).status,200);
 const fileCommand=(token,body)=>worker.fetch(new Request('https://api-preview.example/receipt-file/'+id,{
  method:body?'POST':'GET',headers:{Authorization:'Bearer '+token,'Content-Type':'application/pdf'},body,
 }),env);
 assert.equal((await fileCommand(second)).status,404);
 assert.equal((await fileCommand(first,new Uint8Array([0]))).status,400);
 assert.equal((await fileCommand(first,pdf)).status,200);
 assert.equal((await fileCommand(outside)).status,404);
 assert.deepEqual(new Uint8Array(await (await fileCommand(second)).arrayBuffer()),pdf);
 const usage=await (await request('/storage/usage',{token:second})).json();
 assert.deepEqual(usage,{bytes:pdf.byteLength,files:1,limit:5000000000});
 assert.equal((await request('/sync/receipts',{token:second,body:{id,version:1,deleted:true,data:{id}}})).status,200);
 assert.equal((await fileCommand(first)).status,404);
 assert.equal(objects.size,0);
 assert.equal((await request('/logout',{token:second,body:{}})).status,200);
 assert.equal((await request('/me',{token:second})).status,401);
 assert.equal((await request('/me',{token:first})).status,200);
});

test('first household transfer resumes after an acknowledged write is lost, then imports to a second phone',async()=>{
 const {env,request,payload,login,objects}=fixture();
 assert.equal((await request('/setup',{body:{...payload,setup:env.SETUP_SECRET}})).status,201);
 const source=await login(payload),partner=await login(payload);
 const first={id:crypto.randomUUID(),date:'2026-12-01',amount:157.39,note:'Test A',cat:'Potraviny',bankCode:'a'.repeat(64)};
 const second={id:crypto.randomUUID(),date:'2026-12-02',amount:42.61,note:'Test B',cat:'Potraviny'};
 const original=new File(['%PDF-1.4 example'],'uctenka.pdf',{type:'application/pdf'});
 const receipt={id:crypto.randomUUID(),date:first.date,shop:'Test',total:157.39,items:[],
  hash:Buffer.from(await crypto.subtle.digest('SHA-256',await original.arrayBuffer())).toString('hex')};
 first.receiptId=receipt.id;
 const empty={expenses:[],receipts:[],categories:defaultCategories,budgets:{},plans:[],shopping:[]};
 const local={...empty,expenses:[first,second],receipts:[receipt],categories:[...defaultCategories,'Test vlastní'],
  budgets:{Potraviny:5000},shopping:[{id:crypto.randomUUID(),name:'Test nákup'}],pdfSeen:['b'.repeat(64)]};
 const sourceBefore=JSON.stringify(local);
 const messages=[];
 let abortFile=true;
 const calls=[];
 const transfer=(token,record,readFile,confirmTransfer)=>initializeHousehold({
  local:record,readFile,assertCurrent:()=>{},status:message=>messages.push(message),confirmTransfer,
  call:async(path,body)=>{
   const response=await request(path,{body,token});
   calls.push({path,write:body!==undefined});
   if(!response.ok)throw Error('HTTP '+response.status);
   if(path.startsWith('/receipt-file/')&&abortFile){abortFile=false;throw Error('Přerušené spojení po uložení');}
   return response.json();
  },
 });
 const readFile=async id=>id===receipt.id?original:null;
 const cancelled=await transfer(source,local,readFile,()=>false);
 assert.equal(cancelled,null);
 assert.equal(calls.some(call=>call.write),false);
 await assert.rejects(transfer(source,local,readFile),/Přerušené spojení/);
 assert.equal(JSON.stringify(local),sourceBefore);
 assert.equal(objects.size,1);
 const resumed=await transfer(source,local,readFile);
 assert.equal(resumed.count,2);
 assert.match(resumed.total,/200,00/);
 assert.equal(resumed.receiptCount,1);
 assert(Object.values(resumed.receiptBase)[0].storage_key);
 assert(messages.some(message=>message.includes('Ověřuji výdaje')));
 assert.equal(objects.size,1);

 const before=calls.length;
 const downloaded=await transfer(partner,empty,async()=>assert.fail('The partner phone has no original files'));
 assert.equal(calls.slice(before).some(call=>call.write),false);
 assert.equal(downloaded.count,2);
 assert.equal(downloaded.total,resumed.total);
 assert.equal(downloaded.db.expenses.length,2);
 assert.equal(downloaded.db.receipts[0].id,receipt.id);
 assert.deepEqual(downloaded.db.budgets,local.budgets);
 assert.deepEqual(downloaded.db.categories,local.categories);
 assert.deepEqual(downloaded.db.shopping,local.shopping);
 assert.deepEqual(downloaded.db.pdfSeen.sort(),['a'.repeat(64),'b'.repeat(64)]);
 const remoteFile=await request('/receipt-file/'+receipt.id,{token:partner});
 assert.equal(await remoteFile.text(),await original.text());

 const beforeConflict=calls.length;
 await assert.rejects(transfer(source,{...empty,expenses:[{...first,id:crypto.randomUUID()}]},async()=>null),/dva identifikátory/);
 await assert.rejects(transfer(source,{...empty,expenses:[{...second,amount:99}]},async()=>null),/liší od cloudového/);
 assert.equal(calls.slice(beforeConflict).some(call=>call.write),false);
});

test('statement confirmations are idempotent and scoped to the signed-in member and household',async()=>{
 const {env,request,payload,login}=fixture();
 assert.equal((await request('/setup',{body:{...payload,setup:env.SETUP_SECRET}})).status,201);
 const owner=await login(payload);
 const account=await env.DB.prepare('SELECT password_hash,password_salt FROM users WHERE email=?').bind(payload.email).first();
 const {household_id:household}=await (await request('/me',{token:owner})).json();
 for(const [id,home] of [['partner',household],['outside','other']]){
  await env.DB.prepare('INSERT INTO users(id,email,name,password_hash,password_salt) VALUES(?,?,?,?,?)')
   .bind(id,id+'@example.com',id,account.password_hash,account.password_salt).run();
  await env.DB.prepare('INSERT INTO members(household_id,user_id,role) VALUES(?,?,?)').bind(home,id,'member').run();
 }
 const partner=await login({...payload,email:'partner@example.com'});
 const outside=await login({...payload,email:'outside@example.com'});
 const path='/sync/statement-months';
 assert.equal((await request(path)).status,401);
 assert.equal((await request(path,{token:owner,body:{user:'partner',month:'2026-11'}})).status,400);
 assert.equal((await request(path,{token:owner,body:['2026-13']})).status,400);
 const november=['2026-11'];
 assert.equal((await request(path,{token:owner,body:[...november,...november,'2026-12']})).status,200);
 assert.equal((await request(path,{token:owner,body:november})).status,200);
 const before=await (await request(path,{token:partner})).json();
 assert.equal(before.months['2026-11'].length,1);
 assert.equal((await request(path,{token:partner,body:november})).status,200);
 const after=await (await request(path,{token:owner})).json();
 assert.deepEqual(new Set(after.months['2026-11']),new Set(after.members.map(member=>member.id)));
 assert.equal(after.months['2026-12'].length,1);
 assert.deepEqual((await (await request(path,{token:outside})).json()).months,{});
 assert.deepEqual(await (await request('/sync/import-seen',{token:owner})).json(),[]);
});

test('existing accounts keep their identity when adding a case-insensitive nickname',async()=>{
 const {env,request,payload,login}=fixture();
 assert.equal((await request('/setup',{body:{...payload,setup:env.SETUP_SECRET}})).status,201);
 const token=await login(payload);
 const first=await (await request('/me',{token})).json();
 assert.equal(first.username,null);
 assert.equal((await request('/profile/username',{token,body:{username:'Jirka',password:'wrong'}})).status,401);
 assert.equal((await request('/profile/username',{token,body:{username:'Jirka',password:payload.password}})).status,200);
 const nickname=await login({login:'JIRKA',password:payload.password});
 const after=await (await request('/me',{token:nickname})).json();
 assert.equal(after.id,first.id);assert.equal(after.role,first.role);assert.equal(after.household_id,first.household_id);
 assert.equal(after.email,payload.email);assert.equal(after.username,'jirka');
 assert.ok(await login(payload));
 assert.equal((await request('/members',{token,body:{username:'JiRkA',name:'Duplicate',password:payload.password}})).status,409);
 assert.equal((await request('/members',{token,body:{username:'partnerka',name:'Partnerka',password:payload.password}})).status,201);
 const memberToken=await login({username:'PARTNERKA',password:payload.password});
 const member=await (await request('/me',{token:memberToken})).json();
 assert.equal(member.email,null);assert.equal(member.household_id,first.household_id);assert.equal(member.role,'member');
 assert.equal((await request('/profile/username',{token,body:{username:'PARTNERKA',password:payload.password}})).status,409);
 assert.equal((await request('/password/reset-member',{token,body:{id:member.id,adminPassword:payload.password,newPassword:'reset-member-password'}})).status,200);
 assert.equal((await request('/me',{token:memberToken})).status,401);
 assert.ok(await login({login:'partnerka',password:'reset-member-password'}));
 assert.equal((await request('/profile/username',{token,body:{username:'jirka-novy',password:payload.password}})).status,200);
 assert.equal((await request('/login',{body:{login:'jirka',password:payload.password}})).status,401);
 assert.ok(await login({login:'jirka-novy',password:payload.password}));
});

test('rotates a nearing-expiry session once while retaining remote device revocation',async()=>{
 const {env,request,payload,login}=fixture();
 assert.equal((await request('/setup',{body:{...payload,setup:env.SETUP_SECRET}})).status,201);
 const token=await login(payload),other=await login(payload);
 const nickname=await (await request('/me',{token})).json();
 const next='a'.repeat(64),path='/sessions/rotate';
 assert.equal((await request(path,{token,body:{nextToken:next}})).status,409);
 const hash=Buffer.from(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(env.AUTH_SECRET+token))).toString('hex');
 const device=await env.DB.prepare('SELECT id FROM sessions WHERE token_hash=?').bind(hash).first();
 await env.DB.prepare('UPDATE sessions SET expires_at=? WHERE token_hash=?').bind(Date.now()+3600000,hash).run();
 const result=await request(path,{token,body:{nextToken:next}});
 assert.equal(result.status,200);
 const {expires_at}=await result.json();
 assert.ok(Math.abs(expires_at-Date.now()-30*86400000)<3000);
 assert.equal((await request('/me',{token})).status,401);
 const nextProfile=await (await request('/me',{token:next})).json();
 assert.equal(nextProfile.id,nickname.id);
 assert.equal((await request('/sessions/revoke',{token:other,body:{id:device.id}})).status,200);
 assert.equal((await request('/me',{token:next})).status,401);
 assert.equal((await request(path,{token:next,body:{nextToken:'b'.repeat(64)}})).status,401);
 assert.equal((await request('/me',{token:other})).status,200);
});

test('a nickname-only administrator can use a recovery code once',async()=>{
 const {env,request,payload,login}=fixture();
 const admin={username:'spravce',password:payload.password};
 assert.equal((await request('/setup',{body:{...admin,setup:env.SETUP_SECRET}})).status,201);
 const token=await login(admin);
 const result=await request('/recovery/generate',{token,body:{password:admin.password}});
 assert.equal(result.status,200);
 const {codes}=await result.json();
 const body={login:'SPRAVCE',code:codes[0],newPassword:'recovered-admin-password'};
 assert.equal((await request('/recovery/use',{body})).status,200);
 assert.equal((await request('/recovery/use',{body})).status,401);
 assert.equal((await request('/me',{token})).status,401);
 assert.ok(await login({...admin,password:body.newPassword}));
});

test('shares recurring payments within a household and rejects stale versions and duplicate links',async()=>{
 const {env,request,payload,login}=fixture();
 assert.equal((await request('/setup',{body:{...payload,setup:env.SETUP_SECRET}})).status,201);
 const first=await login(payload);
 const account=await env.DB.prepare(
  'SELECT users.id,password_hash,password_salt,household_id FROM users JOIN members ON members.user_id=users.id WHERE email=?'
 ).bind(payload.email).first();
 for(const [id,household] of [['partner',account.household_id],['outsider','other']]){
  await env.DB.prepare('INSERT INTO users(id,email,name,password_hash,password_salt) VALUES(?,?,?,?,?)')
   .bind(id,id+'@example.com',id,account.password_hash,account.password_salt).run();
  await env.DB.prepare('INSERT INTO members(household_id,user_id,role) VALUES(?,?,?)').bind(household,id,'member').run();
 }
 const partner=await login({...payload,email:'partner@example.com'});
 const outsider=await login({...payload,email:'outsider@example.com'});
 const path='/sync/recurring-payments';
 const payment={
  id:crypto.randomUUID(),name:'Pojištění',due:'2026-12-01',person:'',cat:'Bydlení',
  changes:[{from:'2026-12-01',cents:600000,interval:{unit:'month',count:12},frequency:'annual',status:'active'}],
  links:[{expense:crypto.randomUUID(),due:'2026-12-01'}],
 };
 const household=account.household_id;
 assert.equal((await request(path)).status,401);
 const initial={version:0,household,records:[payment]};
 assert.equal((await request(path,{token:first,body:initial})).status,200);
 assert.deepEqual(await (await request(path,{token:partner})).json(),{household,version:1,records:[payment],decisions:{}});
 assert.equal((await request(path,{token:partner,body:initial})).status,409);
 assert.equal((await request(path,{token:partner,body:{...initial,version:1,records:[payment,{...payment,id:crypto.randomUUID()}]}})).status,400);
 assert.deepEqual((await (await request(path,{token:outsider})).json()).records,[]);
 assert.equal((await request(path,{token:outsider,body:initial})).status,403);
 await env.DB.prepare('UPDATE plans SET data=? WHERE household_id=? AND id=?')
  .bind(JSON.stringify([payment]),household,'recurring-v2').run();
 assert.deepEqual((await (await request(path,{token:partner})).json()).decisions,{});
 const key=JSON.stringify(['pojisteni','','Bydlení','','']);
 const ignored={ignored:true,through:'2026-12-01'};
 assert.equal((await request(path,{token:first,body:{...initial,version:1,decisions:{[key]:ignored}}})).status,200);
 assert.deepEqual((await (await request(path,{token:partner})).json()).decisions,{[key]:ignored});
 assert.equal((await request(path,{token:partner,body:{...initial,version:2,decisions:{[key]:{ignored:false,through:'2027-01-01'}}}})).status,200);
 assert.equal((await request(path,{token:first,body:{...initial,version:3}})).status,200);
 assert.deepEqual((await (await request(path,{token:partner})).json()).decisions,{[key]:{ignored:true,through:'2027-01-01'}});
 assert.equal((await (await request('/sync/settings',{token:first})).json()).plans,null);
});

test('shares inventory settings through the household with version checks',async()=>{
 const {env,request,payload,login}=fixture();
 assert.equal((await request('/setup',{body:{...payload,setup:env.SETUP_SECRET}})).status,201);
 const first=await login(payload),second=await login(payload);
 const household=(await (await request('/me',{token:first})).json()).household_id;
 const path='/sync/product-inventory';
 const key=JSON.stringify(['lidl','jablka','Ovoce','kg']);
 const data={productAliases:{[key]:'Jablka'},productDiscountAssignments:{}};
 assert.equal((await request(path)).status,401);
 assert.equal((await request(path,{token:first,body:{household:'other',version:0,data}})).status,403);
 assert.equal((await request(path,{token:first,body:{household,version:0,data}})).status,200);
 assert.deepEqual(await (await request(path,{token:second})).json(),{household,version:1,data});
 assert.equal((await request(path,{token:second,body:{household,version:0,data}})).status,409);
});

test('shares confirmed bank expense characters with compatible clients',async()=>{
 const {env,request,payload,login}=fixture();
 assert.equal((await request('/setup',{body:{...payload,setup:env.SETUP_SECRET}})).status,201);
 const token=await login(payload);
 const type={id:'rule:type:'+'a'.repeat(64),data:'Spoření'};
 const split={id:'rule:split:'+'b'.repeat(64),data:0};
 assert.equal((await request('/sync/import-rules',{token,body:[type,split]})).status,200);
 assert.deepEqual(await (await request('/sync/import-rules',{token})).json(),[split]);
 assert.deepEqual(await (await request('/sync/import-rules?types=1',{token})).json(),[split,type]);
});

test('preserves necessity when an older client edits the same expense',async()=>{
 const {env,request,payload,login}=fixture();
 assert.equal((await request('/setup',{body:{...payload,setup:env.SETUP_SECRET}})).status,201);
 const token=await login(payload), id=crypto.randomUUID();
 const expense={id,amount:80,date:'2026-03-01',cat:'Ostatní',note:'Původní',person:'',type:'Jednorázové'};
 const save=(version,data)=>request('/sync/expenses',{token,body:{id,version,deleted:false,data}});
 assert.equal((await save(0,{...expense,necessity:'optional'})).status,200);
 const old=(await (await request('/sync/expenses',{token})).json())[0];
 assert.equal(old.data.necessity,undefined);
 assert.equal((await save(old.version,{...old.data,note:'Upraveno'})).status,200);
 const current=(await (await request('/sync/expenses?necessity=1',{token})).json())[0];
 assert.equal(current.data.necessity,'optional');
 assert.equal(current.data.note,'Upraveno');
 assert.equal((await save(current.version,{...current.data,necessity:'invalid'})).status,400);
});
