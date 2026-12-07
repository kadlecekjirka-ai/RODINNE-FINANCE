export async function takeSharedReceipt() {
 const fragment = location.hash;
 if (!fragment.startsWith('#receipt')) return null;
 history.replaceState(history.state, '', location.pathname + location.search);
 const match = /^#receipt=([a-f0-9-]{36})\.([a-f0-9]{64})$/.exec(fragment);
 if (!match) throw Error('Sdílejte jeden soubor PDF, JPG, PNG nebo WebP do 10 MB.');
 const [,nonce,encoded] = match;
 return async () => {
  const inbox = await caches.open('rf-receipt-inbox-v1');
  const entry = new URL('receipt-inbox/'+nonce, location.href);
  const response = await inbox.match(entry);
  if (!response) throw Error('Sdílená účtenka už není dostupná. Sdílejte ji znovu.');
  await inbox.delete(entry);
  if (Number(response.headers.get('X-Expires')) <= Date.now()) throw Error('Platnost sdílení vypršela.');
  const type = response.headers.get('Content-Type');
  const raw = Uint8Array.from(encoded.match(/../g), hex => parseInt(hex,16));
  const key = await crypto.subtle.importKey('raw', raw, 'AES-GCM', false, ['decrypt']);
  raw.fill(0);
  const bytes = new Uint8Array(await response.arrayBuffer());
  const data = await crypto.subtle.decrypt({
   name:'AES-GCM', iv:bytes.subarray(0,12), additionalData:new TextEncoder().encode(nonce+':'+type)
  }, key, bytes.subarray(12));
  return new File([data],response.headers.get('X-Filename'),{type});
 };
}
