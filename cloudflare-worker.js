import {expenseCharacters,migrateExpenseCharacter,necessityLabels} from './expense-characters.js';
import {validInventorySettings} from './product-inventory.js';
import {version} from './package.json';
import {validRecurringSnapshot,validRecurringDecisions,mergeRecurringDecisions} from './recurring-payments.js';
import {isStatementMonth} from './statement-months.js';
import {automobileCategory,vehicleFields,validVehicleFields} from './vehicle-expenses.js';
import {generateRegistrationOptions,verifyRegistrationResponse,generateAuthenticationOptions,verifyAuthenticationResponse} from './api-build/node_modules/@simplewebauthn/server/esm/index.js';
const enc=new TextEncoder();
const hex=b=>Array.from(new Uint8Array(b),x=>x.toString(16).padStart(2,'0')).join('');
const random=()=>hex(crypto.getRandomValues(new Uint8Array(32)));
async function digest(s){return hex(await crypto.subtle.digest('SHA-256',enc.encode(s)))}
async function password(p,s){const k=await crypto.subtle.importKey('raw',enc.encode(p),'PBKDF2',false,['deriveBits']);return hex(await crypto.subtle.deriveBits({name:'PBKDF2',salt:enc.encode(s),iterations:100000,hash:'SHA-256'},k,256))}
function equal(a,b){if(typeof a!=='string'||typeof b!=='string'||a.length!==b.length)return false;let d=0;for(let i=0;i<a.length;i++)d|=a.charCodeAt(i)^b.charCodeAt(i);return d===0}
class BodyTooLarge extends Error {}
async function readBody(req,limit){
 if(Number(req.headers.get('Content-Length'))>limit)throw new BodyTooLarge();
 if(!req.body)return new Uint8Array();
 const reader=req.body.getReader(), chunks=[];
 let size=0;
 try{
  for(;;){
   const {done,value}=await reader.read();
   if(done)break;
   size+=value.byteLength;
   if(size>limit){await reader.cancel();throw new BodyTooLarge();}
   chunks.push(value);
  }
 }finally{reader.releaseLock();}
 const bytes=new Uint8Array(size);
 let offset=0;
 for(const chunk of chunks){bytes.set(chunk,offset);offset+=chunk.byteLength;}
 return bytes;
}
const decoder=new TextDecoder('utf-8',{fatal:true});
const readText=async(req,limit)=>decoder.decode(await readBody(req,limit));
const SESSION_DURATION = 30 * 86400000;
const SESSION_RENEW_WINDOW = 7 * 86400000;
const loginName = value => String(value??'').trim().toLowerCase();
const validNick = value => /^[a-z0-9][a-z0-9._-]{2,31}$/.test(value);
const privateEmail = email => email?.endsWith('@accounts.invalid');
const validEmail = email => email.length<=254&&!privateEmail(email)&&/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
async function usernameTable(db){
 await db.prepare('CREATE TABLE IF NOT EXISTS account_usernames(user_id TEXT PRIMARY KEY, username TEXT NOT NULL COLLATE NOCASE UNIQUE)').run();
}
async function accountByLogin(db,login){
 if(login.includes('@'))return db.prepare('SELECT * FROM users WHERE email=? AND active=1').bind(login).first();
 await usernameTable(db);
 return db.prepare('SELECT u.* FROM users u JOIN account_usernames n ON n.user_id=u.id WHERE n.username=? AND u.active=1').bind(login).first();
}
async function setUsername(db,id,username){
 const result=await db.prepare(
  'INSERT INTO account_usernames(user_id,username) SELECT ?,? WHERE NOT EXISTS (SELECT 1 FROM account_usernames WHERE username=? AND user_id<>?) ON CONFLICT(user_id) DO UPDATE SET username=excluded.username RETURNING username'
 ).bind(id,username,username,id).first();
 return result?.username;
}
export default {async fetch(req,env){
const origin=env.APP_ORIGIN || 'https://rodinne-finance.kadlecekjirka.workers.dev';
const headers={'Access-Control-Allow-Origin':origin,'Access-Control-Allow-Headers':'Content-Type, Authorization','Access-Control-Allow-Methods':'GET, POST, OPTIONS','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'};
const out=(v,status=200)=>Response.json(v,{status,headers});
const path=new URL(req.url).pathname;
const caller=req.headers.get('Origin');
if(caller&&caller!==origin)return out({error:'Origin not allowed'},403);
if(req.method==='OPTIONS')return new Response(null,{status:204,headers});
if(!env.AUTH_SECRET||env.AUTH_SECRET.length<32)return out({error:'Configuration'},503);
if(path==='/'&&req.method==='GET')return out({version,expenseNecessity:true,productInventory:true,recurringPayments:true,vehicleExpenses:true,statementMonths:true,accountUsernames:true});
const db=env.DB;
try{
if(path==='/admin-recovery'&&req.method==='POST'){
if(!env.RECOVERY_SECRET||env.RECOVERY_SECRET.length<32)return out({error:'Recovery disabled'},403);
const raw=await readText(req,8192);
const b=JSON.parse(raw);
if(!equal(await digest(String(b.secret||'')),await digest(env.RECOVERY_SECRET)))return out({error:'Unauthorized'},401);
const email=String(b.email||'').trim().toLowerCase(),p=String(b.password||'');
if(p.length<12||p.length>256)return out({error:'Password length 12–256'},400);
const u=await db.prepare("SELECT users.id FROM users JOIN members ON members.user_id=users.id WHERE users.email=? AND users.active=1 AND members.role='admin'").bind(email).first();
if(!u)return out({error:'Admin not found'},404);
const salt=random(),hash=await password(p,salt),marker='recovery:'+await digest(env.RECOVERY_SECRET);
await db.batch([db.prepare("INSERT INTO auth_attempts(identifier,attempts,window_start,blocked_until) VALUES(?,1,?,0)").bind(marker,Date.now()),db.prepare("UPDATE users SET password_hash=?,password_salt=? WHERE id=?").bind(hash,salt,u.id),db.prepare("DELETE FROM sessions WHERE user_id=?").bind(u.id)]);
return out({reset:true});
}

if(req.method==='POST'&&['/setup','/login'].includes(path)){
const raw=await readText(req,8192);
const b=JSON.parse(raw),email=loginName(b.email),username=loginName(b.username),login=loginName(b.login??(email||username)),p=String(b.password||'');
if(p.length<12||p.length>256)return out({error:'Invalid credentials'},400);
if(path==='/setup'){
if((email&&!validEmail(email))||(username&&!validNick(username))||(!email&&!username))return out({error:'Invalid credentials'},400);
if(!env.SETUP_SECRET||env.SETUP_SECRET.length<32||!equal(await digest(String(b.setup||'')),await digest(env.SETUP_SECRET)))return out({error:'Unauthorized'},401);
const id=crypto.randomUUID(),salt=random(),hash=await password(p,salt);
if(username)await usernameTable(db);
await db.batch([db.prepare("INSERT INTO households(id,name) VALUES('family','Rodinne finance')"),db.prepare('INSERT INTO users(id,email,name,password_hash,password_salt) VALUES(?,?,?,?,?)').bind(id,email||id+'@accounts.invalid',String(b.name||'Administrator').slice(0,100),hash,salt),db.prepare("INSERT INTO members(household_id,user_id,role) VALUES('family',?,'admin')").bind(id),
 ...(username?[db.prepare('INSERT INTO account_usernames(user_id,username) VALUES(?,?)').bind(id,username)]:[])]);
return out({created:true},201);
}
if(!validEmail(login)&&!validNick(login))return out({error:'Invalid credentials'},400);
const u=await accountByLogin(db,login);
const now=Date.now(),key=await digest('login:'+(u?.email||login));
const attempt=await db.prepare("INSERT INTO auth_attempts(identifier,attempts,window_start,blocked_until) VALUES(?,1,?,0) ON CONFLICT(identifier) DO UPDATE SET attempts=CASE WHEN window_start<? THEN 1 ELSE attempts+1 END,window_start=CASE WHEN window_start<? THEN excluded.window_start ELSE window_start END RETURNING attempts").bind(key,now,now-900000,now-900000).first();
if(attempt.attempts>5)return out({error:'Try later'},429);
const hash=await password(p,u?.password_salt||'dummy-salt');
if(!u||!equal(hash,u.password_hash))return out({error:'Invalid credentials'},401);
await db.prepare('DELETE FROM auth_attempts WHERE identifier=?').bind(key).run();
const token=random();await db.prepare('INSERT INTO sessions(id,user_id,token_hash,expires_at) VALUES(?,?,?,?)').bind(crypto.randomUUID(),u.id,await digest(env.AUTH_SECRET+token),now+SESSION_DURATION).run();
return out({token});
}
if(path==='/recovery/use'&&req.method==='POST'){
const raw=await readText(req,8192);
const b=JSON.parse(raw),login=loginName(b.login??b.email),code=String(b.code||'').trim().toLowerCase(),p=b.newPassword;
if((!validEmail(login)&&!validNick(login))||!/^[a-f0-9]{64}$/.test(code)||typeof p!=='string'||p.length<12||p.length>256)return out({error:'Invalid request'},400);
const account=await accountByLogin(db,login);
const now=Date.now(),key=await digest('recovery:'+(account?.email||login));
const attempt=await db.prepare("INSERT INTO auth_attempts(identifier,attempts,window_start,blocked_until) VALUES(?,1,?,0) ON CONFLICT(identifier) DO UPDATE SET attempts=CASE WHEN window_start<? THEN 1 ELSE attempts+1 END,window_start=CASE WHEN window_start<? THEN excluded.window_start ELSE window_start END RETURNING attempts").bind(key,now,now-900000,now-900000).first();
if(attempt.attempts>5)return out({error:'Try later'},429);
await db.prepare('CREATE TABLE IF NOT EXISTS recovery_codes(user_id TEXT NOT NULL,code_hash TEXT NOT NULL,PRIMARY KEY(user_id,code_hash))').run();
const admin=await db.prepare("SELECT users.id FROM users JOIN members ON members.user_id=users.id WHERE users.id=? AND users.active=1 AND members.role='admin'").bind(account?.id||'').first();
if(!admin)return out({error:'Invalid credentials'},401);
const h=await digest(env.AUTH_SECRET+':recovery:'+code),salt=random(),next=await password(p,salt);
const result=await db.batch([db.prepare('UPDATE users SET password_hash=?,password_salt=? WHERE id=? AND EXISTS(SELECT 1 FROM recovery_codes WHERE user_id=? AND code_hash=?)').bind(next,salt,admin.id,admin.id,h),db.prepare('DELETE FROM sessions WHERE user_id=? AND EXISTS(SELECT 1 FROM users WHERE id=? AND password_hash=?)').bind(admin.id,admin.id,next),db.prepare('DELETE FROM recovery_codes WHERE user_id=? AND code_hash=? AND EXISTS(SELECT 1 FROM users WHERE id=? AND password_hash=?)').bind(admin.id,h,admin.id,next)]);
if(!result[0].meta.changes)return out({error:'Invalid credentials'},401);
await db.prepare('DELETE FROM auth_attempts WHERE identifier=?').bind(key).run();return out({reset:true});
}
if(path==='/passkeys/login/options'&&req.method==='POST'){
const raw=await readText(req,2048);
const b=JSON.parse(raw),login=loginName(b.login??b.email);
if(!validEmail(login)&&!validNick(login))return out({error:'Invalid request'},400);
const account=await accountByLogin(db,login);
const now=Date.now(),key=await digest('passkey-login:'+(account?.email||login));
const attempt=await db.prepare("INSERT INTO auth_attempts(identifier,attempts,window_start,blocked_until) VALUES(?,1,?,0) ON CONFLICT(identifier) DO UPDATE SET attempts=CASE WHEN window_start<? THEN 1 ELSE attempts+1 END,window_start=CASE WHEN window_start<? THEN excluded.window_start ELSE window_start END RETURNING attempts").bind(key,now,now-900000,now-900000).first();
if(attempt.attempts>10)return out({error:'Try later'},429);
if(!account)return out({error:'Passkey unavailable'},401);
const rows=(await db.prepare('SELECT credential_id FROM passkeys WHERE user_id=?').bind(account.id).all()).results;
if(!rows.length)return out({error:'Passkey unavailable'},401);
const options=await generateAuthenticationOptions({rpID:new URL(origin).hostname,userVerification:'required',allowCredentials:rows.map(r=>({id:r.credential_id}))});
const id=crypto.randomUUID();
await db.batch([db.prepare('DELETE FROM passkey_challenges WHERE expires_at<=?').bind(now),db.prepare('INSERT INTO passkey_challenges(id,challenge,purpose,user_id,expires_at) VALUES(?,?,?,?,?)').bind(id,options.challenge,'authentication',account.id,now+300000)]);
return out({id,options});
}
if(path==='/passkeys/login/verify'&&req.method==='POST'){
const raw=await readText(req,65536);
const b=JSON.parse(raw);if(typeof b.id!=='string'||typeof b.response?.id!=='string')return out({error:'Invalid request'},400);
const ch=await db.prepare("DELETE FROM passkey_challenges WHERE id=? AND purpose='authentication' AND expires_at>? RETURNING challenge,user_id").bind(b.id,Date.now()).first();
if(!ch)return out({error:'Expired challenge'},401);
const c=await db.prepare('SELECT p.* FROM passkeys p JOIN users u ON u.id=p.user_id WHERE p.credential_id=? AND p.user_id=? AND u.active=1').bind(b.response.id,ch.user_id).first();
if(!c)return out({error:'Invalid credential'},401);
const result=await verifyAuthenticationResponse({response:b.response,expectedChallenge:ch.challenge,expectedOrigin:origin,expectedRPID:new URL(origin).hostname,requireUserVerification:true,credential:{id:c.credential_id,publicKey:Uint8Array.from(atob(c.public_key),x=>x.charCodeAt(0)),counter:c.counter,transports:JSON.parse(c.transports)}});
if(!result.verified)return out({error:'Verification failed'},401);
const now=Date.now(),token=random(),sessionId=crypto.randomUUID();
const updates=await db.batch([db.prepare('UPDATE passkeys SET counter=?,last_used_at=? WHERE credential_id=? AND user_id=? AND counter=?').bind(result.authenticationInfo.newCounter,now,c.credential_id,c.user_id,c.counter),db.prepare('INSERT INTO sessions(id,user_id,token_hash,expires_at) SELECT ?,?,?,? WHERE changes()=1 AND EXISTS(SELECT 1 FROM users WHERE id=? AND active=1)').bind(sessionId,c.user_id,await digest(env.AUTH_SECRET+token),now+SESSION_DURATION,c.user_id)]);
if(!updates[1].meta.changes)return out({error:'Credential changed'},409);
return out({token});
}
const token=(req.headers.get('Authorization')||'').replace(/^Bearer /,'');
if(!/^[a-f0-9]{64}$/.test(token))return out({error:'Unauthorized'},401);
const hash=await digest(env.AUTH_SECRET+token);
const u=await db.prepare('SELECT u.id,u.email,u.name,m.role,m.household_id,s.id AS session_id,s.expires_at FROM sessions s JOIN users u ON u.id=s.user_id JOIN members m ON m.user_id=u.id WHERE s.token_hash=? AND s.expires_at>? AND u.active=1').bind(hash,Date.now()).first();
if(!u)return out({error:'Unauthorized'},401);
if(path==='/me'&&req.method==='GET'){
 await usernameTable(db);
 const nick=await db.prepare('SELECT username FROM account_usernames WHERE user_id=?').bind(u.id).first();
 const {session_id,...profile}=u;
 return out({...profile,email:privateEmail(u.email)?null:u.email,username:nick?.username||null});
}
if(path==='/profile/username'&&req.method==='POST'){
 const body=JSON.parse(await readText(req,2048)),username=loginName(body.username);
 if(!validNick(username)||typeof body.password!=='string'||body.password.length>256)return out({error:'Invalid username'},400);
 const now=Date.now(),key=await digest('username:'+u.id);
 const attempt=await db.prepare("INSERT INTO auth_attempts(identifier,attempts,window_start,blocked_until) VALUES(?,1,?,0) ON CONFLICT(identifier) DO UPDATE SET attempts=CASE WHEN window_start<? THEN 1 ELSE attempts+1 END,window_start=CASE WHEN window_start<? THEN excluded.window_start ELSE window_start END RETURNING attempts").bind(key,now,now-900000,now-900000).first();
 if(attempt.attempts>5)return out({error:'Try later'},429);
 const account=await db.prepare('SELECT password_hash,password_salt FROM users WHERE id=? AND active=1').bind(u.id).first();
 if(!account||!equal(await password(body.password,account.password_salt),account.password_hash))return out({error:'Invalid credentials'},401);
 await usernameTable(db);
 const nick=await setUsername(db,u.id,username);
 if(!nick)return out({error:'Username already in use'},409);
 await db.prepare('DELETE FROM auth_attempts WHERE identifier=?').bind(key).run();
 return out({username:nick});
}
if(path==='/sessions/rotate'&&req.method==='POST'){
 const body=JSON.parse(await readText(req,1024)),next=body.nextToken,now=Date.now();
 if(typeof next!=='string'||!/^[a-f0-9]{64}$/.test(next)||next===token)return out({error:'Invalid session token'},400);
 if(u.expires_at>now+SESSION_RENEW_WINDOW)return out({error:'Renewal is not due'},409);
 const expires=now+SESSION_DURATION;
 const nextHash=await digest(env.AUTH_SECRET+next);
 const row=await db.prepare('UPDATE sessions SET token_hash=?,expires_at=? WHERE id=? AND token_hash=? AND expires_at>? AND NOT EXISTS (SELECT 1 FROM sessions WHERE token_hash=?) RETURNING expires_at')
  .bind(nextHash,expires,u.session_id,hash,now,nextHash).first();
 return row?out(row):out({error:'Unauthorized'},401);
}
if(path==='/passkeys'&&req.method==='GET'){
return out((await db.prepare('SELECT credential_id,label,created_at,last_used_at FROM passkeys WHERE user_id=? ORDER BY created_at DESC').bind(u.id).all()).results);
}
if(path==='/passkeys/remove'&&req.method==='POST'){
const raw=await readText(req,8192);
const b=JSON.parse(raw);if(typeof b.password!=='string'||b.password.length>256||typeof b.id!=='string'||b.id.length>2048)return out({error:'Invalid request'},400);
const now=Date.now(),key=await digest('passkey-remove:'+u.id);
const attempt=await db.prepare("INSERT INTO auth_attempts(identifier,attempts,window_start,blocked_until) VALUES(?,1,?,0) ON CONFLICT(identifier) DO UPDATE SET attempts=CASE WHEN window_start<? THEN 1 ELSE attempts+1 END,window_start=CASE WHEN window_start<? THEN excluded.window_start ELSE window_start END RETURNING attempts").bind(key,now,now-900000,now-900000).first();
if(attempt.attempts>5)return out({error:'Try later'},429);
const account=await db.prepare('SELECT password_hash,password_salt FROM users WHERE id=?').bind(u.id).first();
if(!account||!equal(await password(b.password,account.password_salt),account.password_hash))return out({error:'Invalid credentials'},401);
const result=await db.batch([db.prepare('DELETE FROM passkeys WHERE credential_id=? AND user_id=?').bind(b.id,u.id),db.prepare('DELETE FROM passkey_challenges WHERE user_id=?').bind(u.id),db.prepare('DELETE FROM sessions WHERE user_id=? AND token_hash<>?').bind(u.id,hash)]);
await db.prepare('DELETE FROM auth_attempts WHERE identifier=?').bind(key).run();
return out({removed:!!result[0].meta.changes});
}

if(path==='/passkeys/register/options'&&req.method==='POST'){
const raw=await readText(req,2048);
const b=JSON.parse(raw);if(typeof b.password!=='string'||b.password.length>256)return out({error:'Invalid request'},400);
const now=Date.now(),key=await digest('passkey-register:'+u.id);
const attempt=await db.prepare("INSERT INTO auth_attempts(identifier,attempts,window_start,blocked_until) VALUES(?,1,?,0) ON CONFLICT(identifier) DO UPDATE SET attempts=CASE WHEN window_start<? THEN 1 ELSE attempts+1 END,window_start=CASE WHEN window_start<? THEN excluded.window_start ELSE window_start END RETURNING attempts").bind(key,now,now-900000,now-900000).first();
if(attempt.attempts>5)return out({error:'Try later'},429);
const account=await db.prepare('SELECT password_hash,password_salt FROM users WHERE id=?').bind(u.id).first();
if(!account||!equal(await password(b.password,account.password_salt),account.password_hash))return out({error:'Invalid credentials'},401);
const rows=(await db.prepare('SELECT credential_id FROM passkeys WHERE user_id=?').bind(u.id).all()).results;
if(rows.length>=10)return out({error:'Key limit'},409);
const options=await generateRegistrationOptions({rpName:'Rodinné finance',rpID:new URL(origin).hostname,userName:privateEmail(u.email)?u.name:u.email,userID:enc.encode(u.id),attestationType:'none',excludeCredentials:rows.map(r=>({id:r.credential_id})),authenticatorSelection:{residentKey:'required',userVerification:'required'}});
const id=crypto.randomUUID();
await db.batch([db.prepare('DELETE FROM passkey_challenges WHERE expires_at<=? OR (user_id=? AND purpose=? AND session_hash=?)').bind(now,u.id,'registration',hash),db.prepare('INSERT INTO passkey_challenges(id,challenge,purpose,user_id,session_hash,expires_at) VALUES(?,?,?,?,?,?)').bind(id,options.challenge,'registration',u.id,hash,now+300000)]);
return out({id,options});
}
if(path==='/passkeys/register/verify'&&req.method==='POST'){
const raw=await readText(req,65536);
const b=JSON.parse(raw);if(typeof b.id!=='string'||!b.response)return out({error:'Invalid request'},400);
const ch=await db.prepare("DELETE FROM passkey_challenges WHERE id=? AND user_id=? AND session_hash=? AND purpose='registration' AND expires_at>? RETURNING challenge").bind(b.id,u.id,hash,Date.now()).first();
if(!ch)return out({error:'Expired challenge'},400);
const result=await verifyRegistrationResponse({response:b.response,expectedChallenge:ch.challenge,expectedOrigin:origin,expectedRPID:new URL(origin).hostname,requireUserVerification:true});
if(!result.verified||!result.registrationInfo)return out({error:'Verification failed'},401);
const c=result.registrationInfo.credential;
const pub=btoa(String.fromCharCode(...c.publicKey));
const label=typeof b.label==='string'?b.label.trim().slice(0,80):'';
const insert=await db.prepare("INSERT INTO passkeys(credential_id,user_id,public_key,counter,transports,label,created_at) SELECT ?,?,?,?,?,?,? WHERE (SELECT COUNT(*) FROM passkeys WHERE user_id=?)<10").bind(c.id,u.id,pub,c.counter,JSON.stringify(c.transports||[]),label,Date.now(),u.id).run();
if(!insert.meta.changes)return out({error:'Key limit'},409);
return out({registered:true});
}

if(path==='/recovery/generate'&&req.method==='POST'){
if(u.role!=='admin')return out({error:'Forbidden'},403);
const raw=await readText(req,2048);
const b=JSON.parse(raw);if(typeof b.password!=='string'||b.password.length>256)return out({error:'Invalid request'},400);
const now=Date.now(),key=await digest('recovery-generate:'+u.id);
const attempt=await db.prepare("INSERT INTO auth_attempts(identifier,attempts,window_start,blocked_until) VALUES(?,1,?,0) ON CONFLICT(identifier) DO UPDATE SET attempts=CASE WHEN window_start<? THEN 1 ELSE attempts+1 END,window_start=CASE WHEN window_start<? THEN excluded.window_start ELSE window_start END RETURNING attempts").bind(key,now,now-900000,now-900000).first();
if(attempt.attempts>5)return out({error:'Try later'},429);
const admin=await db.prepare('SELECT password_hash,password_salt FROM users WHERE id=?').bind(u.id).first();
if(!admin||!equal(await password(b.password,admin.password_salt),admin.password_hash))return out({error:'Invalid credentials'},401);
await db.prepare('CREATE TABLE IF NOT EXISTS recovery_codes(user_id TEXT NOT NULL,code_hash TEXT NOT NULL,PRIMARY KEY(user_id,code_hash))').run();
const codes=Array.from({length:8},()=>random()),statements=[db.prepare('DELETE FROM recovery_codes WHERE user_id=?').bind(u.id)];
for(const code of codes)statements.push(db.prepare('INSERT INTO recovery_codes(user_id,code_hash) VALUES(?,?)').bind(u.id,await digest(env.AUTH_SECRET+':recovery:'+code)));
await db.batch(statements);await db.prepare('DELETE FROM auth_attempts WHERE identifier=?').bind(key).run();return out({codes});
}

if(path==='/sessions'&&req.method==='GET'){
const rows=await db.prepare("SELECT id,device_name,created_at,expires_at,CASE WHEN token_hash=? THEN 1 ELSE 0 END AS current FROM sessions WHERE user_id=? AND expires_at>? ORDER BY created_at DESC").bind(hash,u.id,Date.now()).all();return out(rows.results);
}
if(path==='/sessions/revoke'&&req.method==='POST'){
const raw=await readText(req,1024);
const b=JSON.parse(raw);if(typeof b.id!=='string'||!/^[a-f0-9-]{36}$/i.test(b.id))return out({error:'Invalid session'},400);
const result=await db.prepare("DELETE FROM sessions WHERE id=? AND user_id=?").bind(b.id,u.id).run();return out({revoked:!!result.meta.changes});
}

if(path==='/password/reset-member'&&req.method==='POST'){
if(u.role!=='admin')return out({error:'Forbidden'},403);
const raw=await readText(req,8192);
const b=JSON.parse(raw),p=b.newPassword;
if(typeof b.adminPassword!=='string'||b.adminPassword.length>256||typeof p!=='string'||p.length<12||p.length>256||typeof b.id!=='string'||b.id===u.id)return out({error:'Invalid request'},400);
const now=Date.now(),key=await digest('reset-member:'+u.id);
const attempt=await db.prepare("INSERT INTO auth_attempts(identifier,attempts,window_start,blocked_until) VALUES(?,1,?,0) ON CONFLICT(identifier) DO UPDATE SET attempts=CASE WHEN window_start<? THEN 1 ELSE attempts+1 END,window_start=CASE WHEN window_start<? THEN excluded.window_start ELSE window_start END RETURNING attempts").bind(key,now,now-900000,now-900000).first();
if(attempt.attempts>5)return out({error:'Try later'},429);
const admin=await db.prepare('SELECT password_hash,password_salt FROM users WHERE id=?').bind(u.id).first();
if(!admin||!equal(await password(b.adminPassword,admin.password_salt),admin.password_hash))return out({error:'Invalid credentials'},401);
const target=await db.prepare("SELECT users.id FROM users JOIN members ON members.user_id=users.id WHERE users.id=? AND users.active=1 AND members.household_id=? AND members.role='member'").bind(b.id,u.household_id).first();
if(!target)return out({error:'Member not found'},404);
const salt=random(),next=await password(p,salt);
await db.batch([db.prepare('UPDATE users SET password_hash=?,password_salt=? WHERE id=?').bind(next,salt,target.id),db.prepare('DELETE FROM sessions WHERE user_id=?').bind(target.id)]);
await db.prepare('DELETE FROM auth_attempts WHERE identifier=?').bind(key).run();
return out({reset:true});
}
if(path==='/password/change'&&req.method==='POST'){
const raw=await readText(req,8192);
const b=JSON.parse(raw),old=b.oldPassword,p=b.newPassword;
if(typeof old!=='string'||old.length>256||typeof p!=='string'||p.length<12||p.length>256)return out({error:'Invalid password'},400);
const now=Date.now(),key=await digest('change:'+u.id);
const attempt=await db.prepare("INSERT INTO auth_attempts(identifier,attempts,window_start,blocked_until) VALUES(?,1,?,0) ON CONFLICT(identifier) DO UPDATE SET attempts=CASE WHEN window_start<? THEN 1 ELSE attempts+1 END,window_start=CASE WHEN window_start<? THEN excluded.window_start ELSE window_start END RETURNING attempts").bind(key,now,now-900000,now-900000).first();
if(attempt.attempts>5)return out({error:'Try later'},429);
const current=await db.prepare('SELECT password_hash,password_salt FROM users WHERE id=?').bind(u.id).first();
if(!current||!equal(await password(old,current.password_salt),current.password_hash))return out({error:'Invalid credentials'},401);
const salt=random(),next=await password(p,salt);
const result=await db.batch([db.prepare('UPDATE users SET password_hash=?,password_salt=? WHERE id=? AND password_hash=?').bind(next,salt,u.id,current.password_hash),db.prepare('DELETE FROM sessions WHERE user_id=? AND EXISTS(SELECT 1 FROM users WHERE id=? AND password_hash=?)').bind(u.id,u.id,next)]);
if(!result[0].meta.changes)return out({error:'Conflict'},409);
await db.prepare('DELETE FROM auth_attempts WHERE identifier=?').bind(key).run();
return out({changed:true});
}

if(path==='/sync/receipts'&&req.method==='GET'){
const rows=await db.prepare("SELECT id,data,version,deleted,file_hash,storage_key FROM receipts WHERE household_id=? AND id>? ORDER BY id LIMIT 100").bind(u.household_id,new URL(req.url).searchParams.get('after')||'').all();return out(rows.results.map(r=>({...r,data:JSON.parse(r.data)})));
}
if(path==='/sync/receipts'&&req.method==='POST'){
const raw=await readText(req,150000);
const b=JSON.parse(raw),id=b.id,v=b.version,d=b.data;
if(!/^[a-f0-9-]{36}$/i.test(id)||!Number.isSafeInteger(v)||v<0||typeof b.deleted!=='boolean'||!d||d.id!==id)return out({error:'Invalid receipt'},400);
if(!b.deleted&&(!Array.isArray(d.items)||d.items.length>1000||typeof d.shop!=='string'||typeof d.date!=='string'||!Number.isFinite(d.total)||d.total<=0||!/^([a-f0-9]{64})?$/.test(d.hash||'')))return out({error:'Invalid receipt data'},400);
if(!b.deleted&&d.items.some(item=>!item||typeof item.name!=='string'||typeof item.cat!=='string'||
 !Number.isFinite(item.amount)||!Number.isFinite(item.qty)||item.qty<=0||!validVehicleFields(item)))return out({error:'Invalid receipt item'},400);
const data=JSON.stringify(d),hash=d.hash||null;let row;
if(v===0&&!b.deleted){if(hash&&await db.prepare("SELECT id FROM receipts WHERE household_id=? AND file_hash=? AND deleted=0").bind(u.household_id,hash).first())return out({error:'Duplicate receipt'},409);
row=await db.prepare("INSERT INTO receipts(household_id,id,data,file_hash,version,updated_by,deleted) VALUES(?,?,?,?,1,?,0) ON CONFLICT(household_id,id) DO NOTHING RETURNING version").bind(u.household_id,id,data,hash,u.id).first();}
else if(v>0)row=await db.prepare("UPDATE receipts SET data=?,version=version+1,deleted=?,updated_by=?,updated_at=CURRENT_TIMESTAMP WHERE household_id=? AND id=? AND version=? AND deleted=0 RETURNING version").bind(data,b.deleted?1:0,u.id,u.household_id,id,v).first();
if(!row)return out({error:'Version conflict'},409);if(b.deleted)await env.RECEIPTS.delete(u.household_id+'/'+id);return out(row);
}
if(path==='/storage/usage'&&req.method==='GET'){
let bytes=0,files=0,cursor;do{const page=await env.RECEIPTS.list({prefix:u.household_id+'/',cursor});for(const obj of page.objects){bytes+=obj.size;files++}cursor=page.truncated?page.cursor:undefined;}while(cursor);return out({bytes,files,limit:5000000000});
}
if(path.startsWith('/receipt-file/')&&['GET','POST'].includes(req.method)){
const id=path.slice(14);if(!/^[a-f0-9-]{36}$/i.test(id))return out({error:'Invalid id'},400);
const row=await db.prepare("SELECT file_hash,storage_key FROM receipts WHERE household_id=? AND id=? AND deleted=0").bind(u.household_id,id).first();if(!row)return out({error:'Not found'},404);
const key=u.household_id+'/'+id;
if(req.method==='GET'){if(row.storage_key!==key)return out({error:'Not found'},404);const obj=await env.RECEIPTS.get(key);if(!obj)return out({error:'Not found'},404);return new Response(obj.body,{headers:{...headers,'Content-Type':'application/octet-stream','Content-Disposition':'attachment'}});}
const type=req.headers.get('Content-Type');if(!['image/jpeg','image/png','image/webp','application/pdf'].includes(type))return out({error:'Unsupported format'},415);
const bytes=await readBody(req,10000000),size=bytes.byteLength;
if(!row.file_hash||hex(await crypto.subtle.digest('SHA-256',bytes))!==row.file_hash)return out({error:'Hash mismatch'},400);
const reservation=random();
const acquired=await db.prepare("INSERT INTO receipt_upload_reservations(household_id,id,bytes,created_at) SELECT ?,?,?,? WHERE NOT EXISTS (SELECT 1 FROM receipt_upload_reservations WHERE household_id=?) RETURNING id").bind(u.household_id,reservation,size,Date.now(),u.household_id).first();
if(!acquired)return out({error:'Upload busy; retry later'},409);
let uncertain=false;
try{
let used=0,cursor;do{const page=await env.RECEIPTS.list({prefix:u.household_id+'/',cursor});for(const obj of page.objects)if(obj.key!==key)used+=obj.size;cursor=page.truncated?page.cursor:undefined;}while(cursor);
if(used+size>5000000000)return out({error:'Storage limit'},413);
const current=await db.prepare("SELECT file_hash FROM receipts WHERE household_id=? AND id=? AND deleted=0").bind(u.household_id,id).first();
if(!current||current.file_hash!==row.file_hash)return out({error:'Receipt changed'},409);
uncertain=true;
await env.RECEIPTS.put(key,bytes,{httpMetadata:{contentType:type}});
const stored=await db.prepare("UPDATE receipts SET storage_key=? WHERE household_id=? AND id=? AND deleted=0 AND file_hash=?").bind(key,u.household_id,id,row.file_hash).run();
if(!stored.meta.changes){
 await env.RECEIPTS.delete(key);
 uncertain=false;
 return out({error:'Receipt changed'},409);
}
uncertain=false;
return out({stored:true});
}finally{if(!uncertain)await db.prepare("DELETE FROM receipt_upload_reservations WHERE household_id=? AND id=?").bind(u.household_id,reservation).run();}

}

if(path==='/sync/statement-months'&&['GET','POST'].includes(req.method)){
 if(req.method==='POST'){
  const months=JSON.parse(await readText(req,2048));
  if(!Array.isArray(months)||months.length>100||months.some(month=>!isStatementMonth(month)))return out({error:'Invalid statement month'},400);
  if(months.length)await db.batch([...new Set(months)].map(month=>db.prepare(
   "INSERT INTO import_rules(household_id,id,data,version,deleted) VALUES(?,?,?,1,0) ON CONFLICT(household_id,id) DO NOTHING"
  ).bind(u.household_id,'statement:'+month+':'+u.id,'{}')));
  return out({ok:true});
 }
 const [members,rows]=await Promise.all([
  db.prepare("SELECT u.id,u.name FROM users u JOIN members m ON m.user_id=u.id WHERE m.household_id=? AND u.active=1 ORDER BY m.role,u.id").bind(u.household_id).all(),
  db.prepare("SELECT substr(id,11,7) AS month, substr(id,19) AS member FROM import_rules WHERE household_id=? AND id LIKE 'statement:%' ORDER BY id").bind(u.household_id).all(),
 ]);
 const months={};
 const active=new Set(members.results.map(member=>member.id));
 for(const row of rows.results)if(isStatementMonth(row.month)&&active.has(row.member))(months[row.month]??=[]).push(row.member);
 return out({household:u.household_id,user:u.id,members:members.results,months});
}
if(path==='/sync/import-seen'&&['GET','POST'].includes(req.method)){
if(req.method==='GET'){const rows=await db.prepare("SELECT id FROM import_rules WHERE household_id=? AND id LIKE 'seen:%' AND id>? ORDER BY id LIMIT 1000").bind(u.household_id,new URL(req.url).searchParams.get('after')||'').all();return out(rows.results.map(r=>r.id));}
const raw=await readText(req,80000);
const hashes=JSON.parse(raw);if(!Array.isArray(hashes)||hashes.length>100||hashes.some(h=>typeof h!=='string'||!/^[a-f0-9]{64}$/.test(h)))return out({error:'Invalid fingerprints'},400);
if(hashes.length)await db.batch([...new Set(hashes)].map(h=>db.prepare("INSERT INTO import_rules(household_id,id,data,version,deleted) VALUES(?,?,'{}',1,0) ON CONFLICT(household_id,id) DO NOTHING").bind(u.household_id,'seen:'+h)));
return out({stored:true});
}
if(path==='/sync/import-rules'&&['GET','POST'].includes(req.method)){
if(req.method==='GET'){const rows=await db.prepare("SELECT id,data FROM import_rules WHERE household_id=? AND id LIKE 'rule:%' AND (?=1 OR id NOT LIKE 'rule:type:%') AND id>? ORDER BY id LIMIT 500").bind(u.household_id,Number(new URL(req.url).searchParams.get('types')==='1'),new URL(req.url).searchParams.get('after')||'').all();return out(rows.results.map(r=>({id:r.id,data:JSON.parse(r.data)})));}
const raw=await readText(req,50000);
const rules=JSON.parse(raw);if(!Array.isArray(rules)||rules.length>100||rules.some(r=>!r||!/^rule:(cat|split|type):[a-f0-9]{64}$/.test(r.id)||!(r.id.startsWith('rule:cat:')?typeof r.data==='string'&&r.data.length<=200:r.id.startsWith('rule:type:')?expenseCharacters.includes(migrateExpenseCharacter(r.data)):typeof r.data==='number'&&Number.isFinite(r.data)&&r.data>=0&&r.data<=1e9)))return out({error:'Invalid rules'},400);
if(rules.length)await db.batch(rules.map(r=>db.prepare("INSERT INTO import_rules(household_id,id,data,version,deleted) VALUES(?,?,?,1,0) ON CONFLICT(household_id,id) DO UPDATE SET data=excluded.data,version=import_rules.version+1").bind(u.household_id,r.id,JSON.stringify(r.data))));
return out({stored:true});
}
if(path==='/sync/product-inventory'&&['GET','POST'].includes(req.method)){
 const id='inventory-v21';
 if(req.method==='GET'){
  const row=await db.prepare('SELECT data,version FROM plans WHERE household_id=? AND id=?')
   .bind(u.household_id,id).first();
  return out({household:u.household_id,version:row?.version||0,
   data:row?JSON.parse(row.data):{productAliases:{},productDiscountAssignments:{}}});
 }
 const body=JSON.parse(await readText(req,500000));
 if(!body||!Number.isSafeInteger(body.version)||body.version<0||!validInventorySettings(body.data))
  return out({error:'Invalid inventory settings'},400);
 if(body.household!==u.household_id)return out({error:'Wrong household'},403);
 const {productAliases,productDiscountAssignments}=body.data;
 const data=JSON.stringify({productAliases,productDiscountAssignments});
 const row=body.version===0
  ?await db.prepare('INSERT INTO plans(household_id,id,data,version,deleted) VALUES(?,?,?,1,0) ON CONFLICT(household_id,id) DO NOTHING RETURNING version').bind(u.household_id,id,data).first()
  :await db.prepare('UPDATE plans SET data=?,version=version+1 WHERE household_id=? AND id=? AND version=? RETURNING version').bind(data,u.household_id,id,body.version).first();
 return row?out(row):out({error:'Version conflict'},409);
}

if(path==='/sync/recurring-payments'&&['GET','POST'].includes(req.method)){
 const id='recurring-v2';
 if(req.method==='GET'){
  const row=await db.prepare('SELECT data,version FROM plans WHERE household_id=? AND id=?').bind(u.household_id,id).first();
  const stored=row?JSON.parse(row.data):[];
  return out({household:u.household_id,version:row?.version||0,
   records:Array.isArray(stored)?stored:stored.records,decisions:stored.decisions||{}});
 }
 const body=JSON.parse(await readText(req,500000));
 if(!body||!Number.isSafeInteger(body.version)||body.version<0||!validRecurringSnapshot(body.records))
  return out({error:'Invalid recurring payments'},400);
 if(body.household!==u.household_id)return out({error:'Wrong household'},403);
 if(body.decisions!==undefined&&!validRecurringDecisions(body.decisions))
  return out({error:'Invalid recurring decisions'},400);
 const previous=await db.prepare('SELECT data FROM plans WHERE household_id=? AND id=? AND version=?')
  .bind(u.household_id,id,body.version).first();
 const saved=previous?JSON.parse(previous.data):null;
 const decisions=mergeRecurringDecisions(body.decisions,saved?.decisions);
 if(!validRecurringDecisions(decisions))return out({error:'Too many recurring decisions'},400);
 const data=JSON.stringify({records:body.records,decisions});
 const row=body.version===0
  ?await db.prepare('INSERT INTO plans(household_id,id,data,version,deleted) VALUES(?,?,?,1,0) ON CONFLICT(household_id,id) DO NOTHING RETURNING version').bind(u.household_id,id,data).first()
  :await db.prepare('UPDATE plans SET data=?,version=version+1 WHERE household_id=? AND id=? AND version=? RETURNING version').bind(data,u.household_id,id,body.version).first();
 return row?out(row):out({error:'Version conflict'},409);
}

if(path==='/sync/settings'&&['GET','POST'].includes(req.method)){
const tables=['categories','budgets','plans','shopping'];
if(req.method==='GET'){
const result={};for(const t of tables)result[t]=await db.prepare("SELECT data,version FROM "+t+" WHERE household_id=? AND id='shared-v1'").bind(u.household_id).first();
return out(result);
}
const raw=await readText(req,100000);
const b=JSON.parse(raw),t=b.entity,v=b.version,d=b.data;
if(!tables.includes(t)||!Number.isSafeInteger(v)||v<0)return out({error:'Invalid entity'},400);
if(t==='budgets'?(!d||typeof d!=='object'||Array.isArray(d)||Object.entries(d).some(([k,n])=>k.length>200||typeof n!=='number'||!Number.isFinite(n)||n<0)):(!Array.isArray(d)||d.length>2000))return out({error:'Invalid data'},400);
if(t==='categories'&&d.some(x=>typeof x!=='string'||x.length>200))return out({error:'Invalid category'},400);
if(['plans','shopping'].includes(t)&&d.some(x=>!x||typeof x!=='object'||typeof x.id!=='string'||!/^[a-f0-9-]{36}$/i.test(x.id)))return out({error:'Invalid item'},400);
if(t==='plans'&&d.some(x=>!Number.isFinite(x.amount)||x.amount<=0||typeof x.name!=='string'||typeof x.cat!=='string'||
 typeof x.date!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(x.date)||!['Měsíčně','Čtvrtletně','Pololetně','Ročně','Sezónně'].includes(x.interval)))return out({error:'Invalid plan'},400);
const data=JSON.stringify(d);let row;
if(v===0)row=await db.prepare("INSERT INTO "+t+"(household_id,id,data,version,deleted) VALUES(?,'shared-v1',?,1,0) ON CONFLICT(household_id,id) DO NOTHING RETURNING version").bind(u.household_id,data).first();
else row=await db.prepare("UPDATE "+t+" SET data=?,version=version+1 WHERE household_id=? AND id='shared-v1' AND version=? RETURNING version").bind(data,u.household_id,v).first();
if(!row)return out({error:'Version conflict'},409);return out(row);
}

if(path==='/sync/expenses'&&req.method==='GET'){
const rows=await db.prepare("SELECT id,data,version,deleted FROM expenses WHERE household_id=? AND id NOT LIKE 'test-sync-%' AND id>? ORDER BY id LIMIT 200").bind(u.household_id,new URL(req.url).searchParams.get('after')||'').all();
const includeVehicles=new URL(req.url).searchParams.get('vehicle')==='1';
return out(rows.results.map(r=>{
 const data=JSON.parse(r.data);
 if(!includeVehicles){delete data.subcategory;delete data.vehicle;}
 if(new URL(req.url).searchParams.get('necessity')!=='1')delete data.necessity;
 return {...r,data};
}));
}
if(path==='/sync/expenses'&&req.method==='POST'){
const raw=await readText(req,16000);
const b=JSON.parse(raw),id=String(b.id||''),v=b.version,d=b.data;
if(!/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(id)||!Number.isSafeInteger(v)||v<0||typeof b.deleted!=='boolean'||!d||typeof d!=='object')return out({error:'Invalid record'},400);
const clean={id};
if(!b.deleted){
if(typeof d.amount!=='number'||!Number.isFinite(d.amount)||d.amount<=0||d.amount>1e9||typeof d.date!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(d.date))return out({error:'Invalid expense'},400);
clean.amount=d.amount;clean.date=d.date;
for(const k of ['cat','note','type','person']){if(typeof (d[k]??'')!=='string'||(d[k]??'').length>2000)return out({error:'Invalid field'},400);clean[k]=d[k]??'';}
}
if(!b.deleted&&d.necessity!==undefined){
 if(!Object.hasOwn(necessityLabels,d.necessity))return out({error:'Invalid expense necessity'},400);
 clean.necessity=d.necessity;
}else if(!b.deleted&&v>0){
 const previous=await db.prepare('SELECT data FROM expenses WHERE household_id=? AND id=? AND version=?')
  .bind(u.household_id,id,v).first();
 const necessity=previous&&JSON.parse(previous.data).necessity;
 if(Object.hasOwn(necessityLabels,necessity))clean.necessity=necessity;
}
if(!b.deleted&&d.receiptId){if(typeof d.receiptId!=='string'||!/^[a-f0-9-]{36}$/i.test(d.receiptId))return out({error:'Invalid receipt link'},400);clean.receiptId=d.receiptId;}
if(!b.deleted&&d.bankCode){if(typeof d.bankCode!=='string'||!/^[a-f0-9]{64}$/.test(d.bankCode))return out({error:'Invalid transaction fingerprint'},400);clean.bankCode=d.bankCode;}
if(!b.deleted){
 if(!validVehicleFields(d))return out({error:'Invalid vehicle expense'},400);
 let vehicleData=d;
 if(v>0&&clean.cat===automobileCategory&&(!Object.hasOwn(d,'vehicle')||!Object.hasOwn(d,'subcategory'))){
  const previous=await db.prepare("SELECT data FROM expenses WHERE household_id=? AND id=? AND version=? AND deleted=0").bind(u.household_id,id,v).first();
  vehicleData={...vehicleFields(previous?JSON.parse(previous.data):{}),...d};
 }
 Object.assign(clean,vehicleFields(vehicleData));
}
await db.prepare("CREATE UNIQUE INDEX IF NOT EXISTS idx_expense_bank_hash ON expenses(household_id,json_extract(data,'$.bankCode')) WHERE deleted=0 AND json_extract(data,'$.bankCode') IS NOT NULL").run();
if(clean.bankCode&&await db.prepare("SELECT id FROM expenses WHERE household_id=? AND deleted=0 AND json_extract(data,'$.bankCode')=? AND id<>?").bind(u.household_id,clean.bankCode,id).first())return out({error:'Duplicate bank transaction'},409);
const data=JSON.stringify(clean);let row;
if(v===0&&!b.deleted)row=await db.prepare("INSERT INTO expenses(household_id,id,data,version,updated_by,deleted) VALUES(?,?,?,1,?,0) ON CONFLICT(household_id,id) DO NOTHING RETURNING version").bind(u.household_id,id,data,u.id).first();
else if(v>0)row=await db.prepare("UPDATE expenses SET data=?,version=version+1,updated_at=CURRENT_TIMESTAMP,updated_by=?,deleted=? WHERE household_id=? AND id=? AND version=? AND deleted=0 RETURNING version").bind(data,u.id,b.deleted?1:0,u.household_id,id,v).first();
if(!row)return out({error:'Version conflict'},409);
return out(row);
}

if(path==='/sync/test'&&req.method==='GET'){
const rows=await db.prepare("SELECT id,data,version,deleted FROM expenses WHERE household_id=? AND id LIKE 'test-sync-%' ORDER BY id LIMIT 200").bind(u.household_id).all();
return out(rows.results.map(r=>({...r,data:JSON.parse(r.data)})));
}
if(path==='/sync/test'&&req.method==='POST'){
const raw=await readText(req,4096);
const b=JSON.parse(raw),id=String(b.id||''),v=b.version;
if(!/^test-sync-[a-f0-9-]{36}$/.test(id)||!Number.isSafeInteger(v)||v<0||typeof b.deleted!=='boolean'||typeof b.label!=='string'||b.label.length>120||typeof b.amount!=='number'||!Number.isFinite(b.amount)||b.amount<0||b.amount>1000000)return out({error:'Invalid test record'},400);
const data=JSON.stringify({label:b.label,amount:b.amount});
let row;
if(v===0&&!b.deleted)row=await db.prepare("INSERT INTO expenses(household_id,id,data,version,updated_by,deleted) VALUES(?,?,?,1,?,0) ON CONFLICT(household_id,id) DO NOTHING RETURNING version").bind(u.household_id,id,data,u.id).first();
else if(v>0)row=await db.prepare("UPDATE expenses SET data=?,version=version+1,updated_at=CURRENT_TIMESTAMP,updated_by=?,deleted=? WHERE household_id=? AND id=? AND version=? AND deleted=0 RETURNING version").bind(data,u.id,b.deleted?1:0,u.household_id,id,v).first();
if(!row)return out({error:'Version conflict'},409);
return out(row);
}

if(path==='/members'&&req.method==='POST'){
if(u.role!=='admin')return out({error:'Forbidden'},403);
const raw=await readText(req,8192);
const b=JSON.parse(raw),email=loginName(b.email),username=loginName(b.username),p=String(b.password||''),name=String(b.name||'').trim();
if((email&&!validEmail(email))||(username&&!validNick(username))||(!email&&!username)||p.length<12||p.length>256||!name||name.length>100)return out({error:'Invalid input'},400);
const id=crypto.randomUUID(),salt=random(),ph=await password(p,salt);
if(username){
 await usernameTable(db);
 if(await db.prepare('SELECT user_id FROM account_usernames WHERE username=?').bind(username).first())return out({error:'Username already in use'},409);
}
await db.batch([db.prepare('INSERT INTO users(id,email,name,password_hash,password_salt) VALUES(?,?,?,?,?)').bind(id,email||id+'@accounts.invalid',name,ph,salt),db.prepare("INSERT INTO members(household_id,user_id,role) VALUES(?,?,'member')").bind(u.household_id,id),
 ...(username?[db.prepare('INSERT INTO account_usernames(user_id,username) VALUES(?,?)').bind(id,username)]:[])]);
return out({created:true},201);
}
if(path==='/members'&&req.method==='GET'){
if(u.role!=='admin')return out({error:'Forbidden'},403);
await usernameTable(db);
const {results}=await db.prepare('SELECT u.id,u.name,u.email,m.role,n.username FROM users u JOIN members m ON m.user_id=u.id LEFT JOIN account_usernames n ON n.user_id=u.id WHERE m.household_id=?').bind(u.household_id).all();
return out(results.map(person=>({...person,email:privateEmail(person.email)?null:person.email})));
}

if(path==='/logout'&&req.method==='POST'){await db.prepare('DELETE FROM sessions WHERE token_hash=?').bind(hash).run();return out({ok:true})}
return out({error:'Not found'},404);
}catch(error){return error instanceof BodyTooLarge ? out({error:'Too large'},413) : out({error:'Request failed'},400)}
}};