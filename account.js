(()=>{const api=window.rfApiOrigin,key='rf-auth-v1',el=document.getElementById('rfAccount');let token=window.rfAccountSession.sessionToken(window.rfInitialToken),user=null,busy=false,verifying=false,lastInteraction=0;const profileKey='rf-auth-profile-v1';
let nick=token&&window.rfInitialProfile?.token===token?window.rfInitialProfile.nick:'',cloud='unknown';
const cloudStatus=document.createElement('span');
cloudStatus.className='rf-cloud';cloudStatus.setAttribute('role','status');
cloudStatus.innerHTML='<span aria-hidden="true">☁︎</span><span class="rf-visually-hidden"></span>';
const cloudLabel=cloudStatus.lastElementChild;
const button=document.createElement('button');button.type='button';button.textContent='Přihlášení';button.id='rfAccountToggle';button.setAttribute('aria-controls','rfAccountPanel');button.setAttribute('aria-expanded','false');el.append(button,cloudStatus);const panel=document.createElement('section');panel.id='rfAccountPanel';panel.hidden=true;document.getElementById('rfAccessPanel').append(panel);panel.innerHTML='<form><h2>Přihlášení domácnosti</h2><label>Uživatel nebo e-mail<input name="email" type="text" autocomplete="username" autocapitalize="none" spellcheck="false" maxlength="254" required></label><label>Heslo<input name="password" type="password" autocomplete="current-password" required></label><button>Přihlásit</button></form><div class="rf-account-actions" hidden><button type="button" data-header-settings>Nastavení účtu</button><button type="button" data-header-lock>Zamknout trezor</button><button type="button" data-logout>Odhlásit</button></div><form data-username hidden><label>Uživatel<input name="username" minlength="3" maxlength="32" pattern="[A-Za-z0-9][A-Za-z0-9._\\-]{2,31}" autocapitalize="none" required></label><p>3 až 32 znaků. Použij písmena bez diakritiky, číslice, tečku, podtržítko nebo pomlčku.</p><label>Heslo účtu<input name="password" type="password" autocomplete="current-password" maxlength="256" required></label><button>Uložit uživatelské jméno</button></form><form data-change hidden><h3>Změna hesla</h3><label>Současné heslo<input name="oldPassword" type="password" autocomplete="current-password" required maxlength="256"></label><label>Nové heslo<input name="newPassword" type="password" autocomplete="new-password" required minlength="12" maxlength="256"></label><label>Nové heslo znovu<input name="repeat" type="password" autocomplete="new-password" required minlength="12" maxlength="256"></label><button>Změnit heslo</button></form><section data-sessions hidden><h3>Přihlášená zařízení</h3><button type="button" data-refresh>Načíst relace</button><div data-session-list></div></section><section data-member-reset hidden><h3>Obnova hesla uživatele</h3><button type="button" data-load-members>Načíst uživatele</button><form data-reset-form><label>Uživatel<select name="id" required></select></label><label>Heslo administrátora<input name="adminPassword" type="password" autocomplete="current-password" required maxlength="256"></label><label>Nové heslo uživatele<input name="newPassword" type="password" autocomplete="new-password" required minlength="12" maxlength="256"></label><label>Potvrzení nového hesla<input name="repeat" type="password" autocomplete="new-password" required minlength="12" maxlength="256"></label><button>Resetovat heslo</button></form></section><section data-recovery-admin hidden><h3>Obnovovací kódy</h3><form data-generate><label>Současné heslo<input name="password" type="password" autocomplete="current-password" required maxlength="256"></label><button>Vygenerovat obnovovací kódy</button></form><pre data-codes style="white-space:pre-wrap;overflow-wrap:anywhere"></pre><button type="button" data-hide-codes hidden>Skrýt kódy</button></section><section data-recovery-login><button type="button" data-forgot>Zapomenuté heslo</button><form data-recover hidden><label>Uživatel správce nebo e-mail<input name="email" type="text" autocapitalize="none" maxlength="254" required></label><label>Obnovovací kód<input name="code" required autocomplete="off" maxlength="64"></label><label>Nové heslo<input name="newPassword" type="password" autocomplete="new-password" minlength="12" maxlength="256" required></label><label>Potvrzení hesla<input name="repeat" type="password" autocomplete="new-password" minlength="12" maxlength="256" required></label><button>Obnovit heslo</button></form></section><section data-passkeys hidden><h3>Přístupové klíče</h3><form data-register-key><label>Současné heslo<input name="password" type="password" autocomplete="current-password" required></label><label>Název klíče<input name="label" maxlength="80"></label><button>Přidat přístupový klíč</button></form><button type="button" data-list-keys>Načíst klíče</button><div data-key-list></div></section><button type="button" data-key-login>Přihlásit pomocí přístupového klíče</button><p role="status" data-account-message></p><small>Synchronizované údaje jsou sdíleny v domácnosti. Odhlášení nemaže místní data.</small>';for(const control of panel.querySelectorAll('[data-change],[data-sessions],[data-member-reset],[data-recovery-admin],[data-recovery-login],[data-passkeys]'))control.setAttribute('data-account-management','');const form=panel.querySelector('form'),logout=panel.querySelector('[data-logout]'),msg=panel.querySelector('[data-account-message]'),change=panel.querySelector('[data-change]');const accountActions=panel.querySelector('.rf-account-actions');
panel.querySelector('[data-header-settings]').onclick=()=>{
 go('Nastavení');
 const first=panel.querySelector('[data-username]:not([hidden]) input');
 first?.focus();
};
panel.querySelector('[data-header-lock]').onclick=()=>void window.rfLock?.();
async function rememberNick(){
 const displayName=user?.name?.trim();
 nick=user?.username||(displayName&&!displayName.includes('@')?displayName:'');
 try{
  const saved=await window.rfVaultState.read(profileKey);
  if(token&&nick){
   if(saved?.token!==token||saved.nick!==nick)await window.rfVaultState.write(profileKey,{token,nick});
  }else if(saved)await window.rfVaultState.remove(profileKey);
 }catch{/* The cloud account can still be used if the local label cannot be saved. */}
}
const usernameForm=panel.querySelector('[data-username]');
usernameForm.dataset.accountManagement='';
usernameForm.onsubmit=async event=>{
 event.preventDefault();
 if(busy||verifying||!user)return;
 const data=Object.fromEntries(new FormData(usernameForm));
 busy=true;
 try{
  const result=await call('/profile/username',data);
  user.username=result.username;
  await rememberNick();
  msg.textContent='Uživatel uložen.';
 }catch(error){msg.textContent=error.status===409?'Toto označení uživatele je obsazené.':error.message;}
 finally{usernameForm.elements.password.value='';busy=false;draw();}
};
const accountSections=['[data-change]','[data-sessions]','[data-member-reset]','[data-recovery-admin]','[data-passkeys]'].map(selector=>{
 const content=panel.querySelector(selector);
 const heading=content.querySelector('h3');
 const disclosure=document.createElement('details'),summary=document.createElement('summary');
 disclosure.dataset.accountManagement='';
 disclosure.className='rf-settings-disclosure';
 summary.textContent=heading.textContent;
 heading.remove();
 content.removeAttribute('data-account-management');
 content.replaceWith(disclosure);
 disclosure.append(summary,content);
 return {disclosure,content};
});
function draw(){
 const remembered=Boolean(token);
 button.textContent=remembered?(nick||'Účet'):'Přihlášení';
 const unavailable=!api||!navigator.onLine||cloud==='unavailable';
 const label=unavailable?'Cloud nedostupný':cloud==='online'?'Cloud dostupný':'Cloud neověřen';
 cloudStatus.dataset.state=unavailable?'offline':cloud;
 cloudStatus.title=label;cloudLabel.textContent=label;
 form.hidden=remembered;accountActions.hidden=!remembered;
 button.disabled=busy;change.hidden=!user;usernameForm.hidden=!user;if(user&&document.activeElement!==usernameForm.elements.username)usernameForm.elements.username.value=user.username||'';panel.querySelector('[data-passkeys]').hidden=!user||!window.PublicKeyCredential;panel.querySelector('[data-key-login]').hidden=!!token||!window.PublicKeyCredential;panel.querySelector('[data-recovery-admin]').hidden=user?.role!=='admin';panel.querySelector('[data-recovery-login]').hidden=!!token;if(user?.role!=='admin'){panel.querySelector('[data-codes]').textContent='';panel.querySelector('[data-hide-codes]').hidden=true}panel.querySelector('[data-member-reset]').hidden=user?.role!=='admin';panel.querySelector('[data-sessions]').hidden=!user;for(const b of change.querySelectorAll('button'))b.disabled=busy;
 for(const {disclosure,content} of accountSections)disclosure.hidden=content.hidden;
}async function call(path,body,credential=token){if(!api)throw Error('Cloudová synchronizace v tomto sestavení není nastavena.');const r=await fetch(api+path,{cache:'no-store',signal:AbortSignal.timeout(20000),method:body===undefined?'GET':'POST',headers:{...(body===undefined?{}:{'Content-Type':'application/json'}),...(credential?{Authorization:'Bearer '+credential}:{})},...(body===undefined?{}:{body:JSON.stringify(body)})});if(!r.ok){const e=new Error('Server: '+r.status);e.status=r.status;throw e}return r.json()}window.rfAuthToken=()=>token;async function clear(){token='';user=null;nick='';try{await window.rfVaultState.remove(key);await window.rfVaultState.remove(profileKey)}finally{if(window.rfLock)await window.rfLock();else window.rfPendingLock=true}}async function verify(){
 if(!token||!api||!navigator.onLine||verifying||!window.rfVaultStore.isUnlocked())return;
 verifying=true;
 try{
  const active=()=>document.visibilityState==='visible'&&Date.now()-lastInteraction<120000&&
   !window.rfInitializingSync&&!window.rfWorkBusy?.()&&!window.rfReceiptSyncBusy?.()&&!window.rfSettingsSyncBusy?.();
  const verifySession=canRotate=>window.rfAccountSession.verifyAccountSession({
   state:window.rfVaultState,key,request:call,active:active(),canRotate,
  });
  const result=await (navigator.locks?navigator.locks.request('rf-cloud-session',()=>verifySession(true)):verifySession(false));
  token=result.token;user=result.profile;cloud='online';
  await rememberNick();
  if(!user)msg.textContent='Pro synchronizaci se znovu přihlaste.';
  else if(msg.textContent==='Relaci se nepodařilo ověřit. Místní data jsou dostupná.')msg.textContent='';
 }catch{cloud='unavailable';msg.textContent='Relaci se nepodařilo ověřit. Místní data jsou dostupná.';}
 finally{verifying=false;draw();}
}
button.onclick=()=>{
 panel.hidden=!panel.hidden;
 button.setAttribute('aria-expanded',String(!panel.hidden));
 if(!panel.hidden&&!form.hidden)form.elements.email.focus();
};form.onsubmit=async e=>{e.preventDefault();if(busy)return;busy=true;draw();const b=Object.fromEntries(new FormData(form));try{token=(await call('/login',{login:b.email,password:b.password})).token;await window.rfVaultState.write(key,token);await verify();if(token){panel.hidden=true;button.setAttribute('aria-expanded','false')}}catch(e){msg.textContent=e.message}finally{form.reset();busy=false;draw()}};logout.onclick=async()=>{if(busy||verifying)return;busy=true;try{await call('/logout',{});await clear();msg.textContent='Odhlášeno.'}catch(e){if(e.status===401){await clear();msg.textContent='Relace vypršela.'}else msg.textContent='Odhlášení vyžaduje připojení k serveru.'}finally{busy=false;draw()}};change.onsubmit=async e=>{e.preventDefault();if(busy||!user)return;const b=Object.fromEntries(new FormData(change));if(b.newPassword!==b.repeat){msg.textContent='Nová hesla se neshodují.';return}if(!confirm('Změnit heslo a odhlásit všechna zařízení?'))return;busy=true;draw();try{await call('/password/change',{oldPassword:b.oldPassword,newPassword:b.newPassword});await clear();msg.textContent='Heslo změněno. Přihlas se novým heslem.'}catch(e){msg.textContent=e.status===401?'Nesprávné současné heslo nebo neplatná relace.':e.status===429?'Příliš mnoho pokusů. Zkus později.':e.message}finally{change.reset();busy=false;draw()}};const list=panel.querySelector('[data-session-list]');async function sessions(){if(!user)return;list.replaceChildren();try{const rows=await call('/sessions');for(const r of rows){const line=document.createElement('div'),label=document.createElement('p'),b=document.createElement('button');label.textContent=(r.current?'Aktuální relace':r.device_name||'Neoznačené zařízení')+' · '+r.created_at+' · platnost do '+new Date(r.expires_at).toLocaleString('cs-CZ');b.type='button';b.textContent='Odhlásit';b.onclick=async()=>{if(!confirm('Ukončit tuto relaci?'))return;b.disabled=true;try{await call('/sessions/revoke',{id:r.id});if(r.current){await clear();list.replaceChildren();draw();msg.textContent='Odhlášeno.'}else await sessions()}catch(e){msg.textContent=e.message;b.disabled=false}};line.append(label,b);list.append(line)}}catch(e){msg.textContent=e.message}}panel.querySelector('[data-refresh]').onclick=sessions;const resetForm=panel.querySelector('[data-reset-form]'),memberSelect=resetForm.elements.id;panel.querySelector('[data-load-members]').onclick=async()=>{if(user?.role!=='admin'||busy)return;memberSelect.replaceChildren();try{const rows=await call('/members');for(const r of rows.filter(r=>r.role==='member')){const opt=document.createElement('option');opt.value=r.id;opt.textContent=r.username||r.name;memberSelect.append(opt)}}catch(e){msg.textContent=e.message}};resetForm.onsubmit=async e=>{e.preventDefault();if(busy||user?.role!=='admin')return;const b=Object.fromEntries(new FormData(resetForm));if(!b.id||b.newPassword!==b.repeat){msg.textContent='Vyber člena a ověř shodu hesel.';return}if(!confirm('Resetovat heslo vybraného člena a odhlásit jeho zařízení?'))return;busy=true;draw();try{await call('/password/reset-member',{id:b.id,adminPassword:b.adminPassword,newPassword:b.newPassword});msg.textContent='Heslo člena změněno.'}catch(e){msg.textContent=e.status===401?'Nesprávné heslo administrátora nebo neplatná relace.':e.status===429?'Příliš mnoho pokusů.':e.message}finally{resetForm.reset();busy=false;draw()}};const generate=panel.querySelector('[data-generate]'),recover=panel.querySelector('[data-recover]'),codes=panel.querySelector('[data-codes]'),hideCodes=panel.querySelector('[data-hide-codes]');function eraseCodes(){codes.textContent='';hideCodes.hidden=true}hideCodes.onclick=eraseCodes;button.addEventListener('click',()=>{if(panel.hidden)eraseCodes()});panel.querySelector('[data-forgot]').onclick=()=>{recover.hidden=!recover.hidden;if(recover.hidden)recover.reset()};generate.onsubmit=async e=>{e.preventDefault();if(busy||user?.role!=='admin')return;if(!confirm('Vytvořit nové kódy? Všechny předchozí přestanou platit.'))return;busy=true;eraseCodes();draw();try{const r=await call('/recovery/generate',{password:generate.elements.password.value});codes.textContent='Ulož bezpečně mimo aplikaci. Každý kód je jednorázový.\n\n'+r.codes.join('\n\n');hideCodes.hidden=false;msg.textContent='Kódy vytvořeny.'}catch(e){msg.textContent=e.message}finally{generate.reset();busy=false;draw()}};recover.onsubmit=async e=>{e.preventDefault();if(busy||token)return;const b=Object.fromEntries(new FormData(recover));if(b.newPassword!==b.repeat){msg.textContent='Hesla se neshodují.';return}busy=true;draw();try{await call('/recovery/use',{login:b.email,code:b.code,newPassword:b.newPassword});recover.hidden=true;msg.textContent='Heslo účtu obnoveno. Heslo místního trezoru zůstává stejné.'}catch(e){msg.textContent=e.status===401?'Neplatný nebo již použitý kód.':e.status===429?'Příliš mnoho pokusů.':e.message}finally{recover.reset();busy=false;draw()}};const keyForm=panel.querySelector('[data-register-key]'),keyList=panel.querySelector('[data-key-list]');const encode=b=>btoa(String.fromCharCode(...new Uint8Array(b))).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');const decode=s=>Uint8Array.from(atob(s.replace(/-/g,'+').replace(/_/g,'/').padEnd(Math.ceil(s.length/4)*4,'=')),c=>c.charCodeAt(0));function options(o,registration){return {...o,challenge:decode(o.challenge),...(registration?{user:{...o.user,id:decode(o.user.id)},excludeCredentials:(o.excludeCredentials||[]).map(c=>({...c,id:decode(c.id)}))}:{allowCredentials:(o.allowCredentials||[]).map(c=>({...c,id:decode(c.id)}))})}}function response(c,registration){const r=c.response;return {id:c.id,rawId:encode(c.rawId),type:c.type,authenticatorAttachment:c.authenticatorAttachment,clientExtensionResults:c.getClientExtensionResults(),response:{clientDataJSON:encode(r.clientDataJSON),...(registration?{attestationObject:encode(r.attestationObject),transports:r.getTransports?.()||[]}:{authenticatorData:encode(r.authenticatorData),signature:encode(r.signature),userHandle:r.userHandle?encode(r.userHandle):null})}}}async function listKeys(){keyList.replaceChildren();if(!user)return;try{for(const k of await call('/passkeys')){const row=document.createElement('div'),label=document.createElement('span'),remove=document.createElement('button');label.textContent=(k.label||'Přístupový klíč')+' · '+new Date(k.created_at).toLocaleDateString('cs-CZ');remove.type='button';remove.textContent='Odebrat';remove.onclick=async()=>{if(busy||!confirm('Odebrat klíč a ukončit ostatní relace?'))return;const password=keyForm.elements.password.value;if(!password){msg.textContent='Zadej současné heslo do pole výše.';return}busy=true;draw();try{await call('/passkeys/remove',{id:k.credential_id,password});await listKeys();msg.textContent='Klíč odebrán.'}catch(e){msg.textContent=e.message}finally{keyForm.reset();busy=false;draw()}};row.append(label,remove);keyList.append(row)}}catch(e){msg.textContent=e.message}}panel.querySelector('[data-list-keys]').onclick=listKeys;keyForm.onsubmit=async e=>{e.preventDefault();if(busy||!user)return;busy=true;draw();try{const b=Object.fromEntries(new FormData(keyForm)),r=await call('/passkeys/register/options',{password:b.password});const c=await navigator.credentials.create({publicKey:options(r.options,true)});await call('/passkeys/register/verify',{id:r.id,response:response(c,true),label:b.label});msg.textContent='Přístupový klíč vytvořen.';await listKeys()}catch(e){msg.textContent=e.message}finally{keyForm.reset();busy=false;draw()}};panel.querySelector('[data-key-login]').onclick=async()=>{if(busy||token)return;const email=form.elements.email.value;if(!email||!form.elements.email.checkValidity()){msg.textContent='Zadej uživatele nebo e-mail.';return}busy=true;draw();try{const r=await call('/passkeys/login/options',{login:email});const c=await navigator.credentials.get({publicKey:options(r.options,false)});token=(await call('/passkeys/login/verify',{id:r.id,response:response(c,false)})).token;await window.rfVaultState.write(key,token);await verify();if(token){panel.hidden=true;button.setAttribute('aria-expanded','false')}}catch(e){msg.textContent=e.message}finally{form.reset();busy=false;draw()}};async function refreshCloudStatus(){
 if(token){await verify();return;}
 if(!api||!navigator.onLine)return;
 try{await call('/',undefined,'');if(!token)cloud='online';}
 catch{if(!token)cloud='unavailable';}
 if(!token)draw();
}
window.addEventListener('online',()=>{cloud='unknown';draw();void refreshCloudStatus();});
window.addEventListener('offline',draw);
document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='visible'&&!busy)void verify();});
for(const event of ['pointerdown','keydown','touchstart'])document.addEventListener(event,event=>{
 if(event.isTrusted)lastInteraction=Date.now();
},{capture:true,passive:true});
setInterval(()=>{if(!busy&&document.visibilityState==='visible'&&Date.now()-lastInteraction<120000)void verify();},60000);
draw();
if(window.rfFirstVault&&api&&!token){
 const heading=form.querySelector('h2');
 heading.textContent='Krok 2 ze 2 – Přihlášení domácnosti';
 const instructions=document.createElement('p');
 instructions.textContent='Přihlaste se k domácnosti. Příště aplikaci otevřete otiskem nebo heslem trezoru.';
 heading.after(instructions);
 const skip=document.createElement('button');
 skip.type='button';skip.textContent='Pokračovat bez přihlášení';skip.onclick=()=>button.click();
 form.append(skip);button.click();
}
void refreshCloudStatus()})();