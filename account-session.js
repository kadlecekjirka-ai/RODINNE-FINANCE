export const RENEW_WINDOW = 7 * 86400000;
export const sessionToken = value => typeof value==='string'?value:value?.token||'';

function newToken(){
 return Array.from(crypto.getRandomValues(new Uint8Array(32)),byte=>byte.toString(16).padStart(2,'0')).join('');
}

async function validProfile(request,token){
 try{return await request('/me',undefined,token);}
 catch(error){if(error.status===401)return null;throw error;}
}

export async function verifyAccountSession({state,key,request,active,canRotate,now=Date.now()}){
 const record=await state.read(key);
 const token=sessionToken(record);
 if(!token)return {token:'',profile:null};
 const pending=record?.pending;
 if(pending){
  const profile=await validProfile(request,pending);
  if(profile){
   await state.write(key,pending);
   return {token:pending,profile};
  }
 }
 const profile=await validProfile(request,token);
 if(!profile){
  await state.remove(key);
  return {token:'',profile:null};
 }
 if(!active||!canRotate||!Number.isFinite(profile.expires_at)||
    profile.expires_at<=now||profile.expires_at>now+RENEW_WINDOW)return {token,profile};
 const next=pending||newToken();
 // Persist the replacement before asking the server to invalidate the old token.
 // A lost response can be recovered by verifying the replacement on the next unlock.
 if(!pending)await state.write(key,{token,pending:next});
 let rotated;
 try{rotated=await request('/sessions/rotate',{nextToken:next},token);}
 catch(error){
  if(error.status===409){
   await state.write(key,token);
   return {token,profile};
  }
  throw error;
 }
 await state.write(key,next);
 return {token:next,profile:{...profile,expires_at:rotated.expires_at}};
}
