import test from 'node:test';
import assert from 'node:assert/strict';
import {sessionToken,verifyAccountSession} from '../account-session.js';

test('recovers the rotated session after the response is lost, and adopts remote revocation',async()=>{
 let saved='old',valid='old',expires=Date.now()+1000,fail=true;
 const state={read:async()=>saved,write:async(_key,value)=>{saved=value;},remove:async()=>{saved=null;}};
 const request=async(path,body,token)=>{
  if(token!==valid)throw Object.assign(Error('Unauthorized'),{status:401});
  if(path==='/me')return {id:'same-user',expires_at:expires};
  assert.equal(path,'/sessions/rotate');
  assert.equal(saved.pending,body.nextToken);
  valid=body.nextToken;expires=Date.now()+30*86400000;
  if(fail){fail=false;throw Error('Response lost');}
  return {expires_at:expires};
 };
 const options={state,key:'auth',request,canRotate:true,active:true};
 await assert.rejects(verifyAccountSession(options),/Response lost/);
 assert.equal(sessionToken(saved),'old');
 const recovered=await verifyAccountSession({...options,active:false});
 assert.equal(recovered.profile.id,'same-user');
 assert.equal(saved,valid);
 valid=null;
 assert.deepEqual(await verifyAccountSession(options),{token:'',profile:null});
 assert.equal(saved,null);
});
