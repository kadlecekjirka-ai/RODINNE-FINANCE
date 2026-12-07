// Standalone unlock screen; application bootstrap must await this function.
export async function requestVaultUnlock(store){
 const exists=await store.exists(), biometric=exists&&await store.hasBiometric();
 return new Promise(resolve=>{
  const screen=document.createElement('section');
  screen.style.cssText='position:fixed;inset:0;z-index:2147483647;background:#eef4f1;color:#163c36;display:grid;place-items:center;padding:24px;overflow:auto';
  const form=document.createElement('form');
  form.style.cssText='width:100%;max-width:380px;display:grid;gap:14px;padding:24px;background:white;border-radius:16px;box-sizing:border-box';
  const title=document.createElement('h1');title.textContent='Rodinné finance';
  const info=document.createElement('p');info.textContent=exists?'Odemkněte místní šifrované úložiště.':'Vytvořte heslo místního trezoru. Bez něj nelze místní data obnovit.';
  const label=document.createElement('label');label.textContent='Heslo trezoru';
  const password=document.createElement('input');password.type='password';password.required=true;password.minLength=12;password.autocomplete=exists?'current-password':'new-password';label.append(password);
  const confirmLabel=document.createElement('label');confirmLabel.textContent='Zopakujte heslo';
  const repeat=document.createElement('input');repeat.type='password';repeat.autocomplete='new-password';repeat.required=!exists;confirmLabel.append(repeat);
  const status=document.createElement('p');status.setAttribute('role','alert');
  const button=document.createElement('button');button.type='submit';button.textContent=exists?'Odemknout':'Vytvořit trezor';
  form.append(title,info,label);if(!exists)form.append(confirmLabel);form.append(button,status);screen.append(form);document.body.append(screen);
  const backupLabel=document.createElement('label');
  backupLabel.textContent='Nebo obnovte soubor zálohy a zadejte jeho původní heslo';
  const backup=document.createElement('input');backup.type='file';backup.accept='.rfbackup,application/json';
  backupLabel.append(backup);
  if(!exists)form.insertBefore(backupLabel,confirmLabel);
  backup.onchange=()=>{repeat.required=!backup.files.length;confirmLabel.hidden=!!backup.files.length;};
  const bio=document.createElement('button');bio.type='button';bio.textContent='Odemknout biometrikou';
  if(biometric)form.insertBefore(bio,status);
  bio.onclick=async()=>{if(button.disabled)return;button.disabled=bio.disabled=true;try{await store.unlockBiometric();password.value='';repeat.value='';screen.remove();resolve()}catch{status.textContent='Biometrické odemknutí selhalo. Použijte heslo.';button.disabled=bio.disabled=false}};
  form.onsubmit=async e=>{
   e.preventDefault();if(button.disabled)return;
   if(!exists&&!backup.files.length&&password.value!==repeat.value){status.textContent='Hesla se neshodují.';return}
   button.disabled=bio.disabled=true;status.textContent='Probíhá ověření…';
   try{if(exists)await store.unlock(password.value);else if(backup.files.length)await store.restoreBackup(backup.files[0],password.value);else await store.setup(password.value);password.value='';repeat.value='';screen.remove();resolve();}
   catch{status.textContent='Trezor nelze otevřít. Zkontrolujte heslo, soubor zálohy a dostupné místo.';password.value='';repeat.value='';button.disabled=bio.disabled=false;password.focus();}
  };
  password.focus();
 });
}
