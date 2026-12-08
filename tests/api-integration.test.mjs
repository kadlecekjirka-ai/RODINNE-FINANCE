import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import test from 'node:test';
import worker from '../api-build/dist/worker.js';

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
 `);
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

test('API auth, household scopes, optimistic sync and request size limits',async()=>{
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
  body:body===undefined?undefined:JSON.stringify(body),
 }),env);
 assert.equal((await request('/me')).status,401);
 assert.equal((await request('/login',{body:{...payload,name:'x'.repeat(8200)}})).status,413);
 assert.equal((await request('/',{headers:{Origin:'https://other.example'}})).status,403);
 assert.equal((await request('/setup',{body:{...payload,setup:env.SETUP_SECRET}})).status,201);
 const login=async details=>{
  const response=await request('/login',{body:details});
  assert.equal(response.status,200);
  return (await response.json()).token;
 };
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
 const synced=(await (await request('/sync/expenses',{token:second})).json())[0];
 assert.equal(synced.data.subcategory,auto.subcategory);
 assert.equal(synced.data.vehicle,auto.vehicle);
 assert.equal((await request('/sync/expenses',{token:second,body:{id,version:3,deleted:false,data:{...auto,vehicle:'Neznámé vozidlo'}}})).status,400);
 assert.equal((await request('/sync/expenses',{token:second,body:{id,version:3,deleted:false,data:{...data,cat:'Automobily',note:'Starší klient'}}})).status,200);
 let edited=(await (await request('/sync/expenses',{token:first})).json())[0];
 assert.equal(edited.data.vehicle,auto.vehicle);
 assert.equal(edited.data.subcategory,auto.subcategory);
 assert.equal((await request('/sync/expenses',{token:second,body:{id,version:4,deleted:false,data:{...auto,vehicle:''}}})).status,200);
 edited=(await (await request('/sync/expenses',{token:first})).json())[0];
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
