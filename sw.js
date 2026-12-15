const CACHE = 'rf-shell-__BUILD_ID__';
const ASSETS = /* PRECACHE */ [];
const STAGED = 'rf-receipt-inbox-v1';
const MAX_RECEIPT = 10_000_000;
const SHARE_TTL = 15 * 60 * 1000;
const scope = new URL(self.registration.scope);
const sharePath = new URL('share-receipt', scope).href;

self.addEventListener('install', event => {
 event.waitUntil(caches.open(CACHE).then(async cache => {
  for (let offset = 0; offset < ASSETS.length; offset += 12) {
   await cache.addAll(ASSETS.slice(offset, offset + 12).map(path => new Request(new URL(path, scope), {cache: 'reload'})));
  }
 }));
});

self.addEventListener('activate', event => {
 event.waitUntil((async () => {
  const keys = await caches.keys();
  await Promise.all(keys.filter(key => key.startsWith('rf-') && key !== CACHE && key !== STAGED).map(key => caches.delete(key)));
  await self.clients.claim();
 })());
});

self.addEventListener('message', event => {
 if (event.data?.type !== 'RF_ACTIVATE_UPDATE' || !event.source ||
     !['update','update.html'].some(path => new URL(event.source.url).pathname === new URL(path, scope).pathname)) return;
 event.waitUntil((async () => {
  const clients = await self.clients.matchAll({type:'window', includeUncontrolled:true});
  if (clients.some(client => client.id !== event.source.id)) {
   event.source.postMessage({type:'RF_OTHER_TABS_OPEN'});
   return;
  }
  await self.skipWaiting();
 })());
});

self.addEventListener('fetch', event => {
 const {request} = event;
 const url = new URL(request.url);
 if (request.method === 'POST' && url.href === sharePath) {
  event.respondWith(stageReceipt(request));
  return;
 }
 if (request.method !== 'GET' || url.origin !== scope.origin) return;
 const shell = request.mode === 'navigate' &&
  [scope.pathname, new URL('index.html', scope).pathname].includes(url.pathname);
 if (!shell && !ASSETS.some(path => new URL(path, scope).href === url.href)) return;
 event.respondWith((async () => {
  const cache = await caches.open(CACHE);
  return await cache.match(shell ? scope.href : request) || fetch(request);
 })());
});

function shareResult(fragment) {
 return Response.redirect(new URL('#' + fragment, scope), 303);
}

async function stageReceipt(request) {
 if (request.headers.get('Sec-Fetch-Site') === 'cross-site' ||
     Number(request.headers.get('Content-Length')) > MAX_RECEIPT + 64_000 ||
     !request.headers.get('Content-Type')?.startsWith('multipart/form-data;')) return shareResult('receipt-invalid');
 try {
  if (!request.body) return shareResult('receipt-invalid');
  const chunks = [];
  let size = 0;
  const reader = request.body.getReader();
  try {
   for (;;) {
    const {done, value} = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > MAX_RECEIPT + 64_000) {
     await reader.cancel();
     return shareResult('receipt-invalid');
    }
    chunks.push(value);
   }
  } finally { reader.releaseLock(); }
  const body = new Blob(chunks);
  const files = (await new Response(body, {headers: {'Content-Type': request.headers.get('Content-Type')}}).formData()).getAll('receipt');
  const file = files[0];
  if (files.length !== 1 || !(file instanceof File) || !file.size || file.size > MAX_RECEIPT) return shareResult('receipt-invalid');
  const data = await file.arrayBuffer();
  const head = new Uint8Array(data, 0, Math.min(12, data.byteLength));
  const starts = (...signature) => signature.every((byte, index) => byte === head[index]);
  const type = starts(37,80,68,70,45) ? 'application/pdf' :
   starts(255,216,255) ? 'image/jpeg' :
   starts(137,80,78,71,13,10,26,10) ? 'image/png' :
   starts(82,73,70,70) && String.fromCharCode(...head.slice(8,12)) === 'WEBP' ? 'image/webp' : '';
  if (!type) return shareResult('receipt-invalid');
  const inbox = await caches.open(STAGED);
  for (const entry of await inbox.keys()) {
   const stored = await inbox.match(entry);
   if (!stored || Number(stored.headers.get('X-Expires')) <= Date.now()) await inbox.delete(entry);
  }
  if ((await inbox.keys()).length >= 5) return shareResult('receipt-invalid');
  const nonce = crypto.randomUUID();
  const secret = crypto.getRandomValues(new Uint8Array(32));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await crypto.subtle.importKey('raw', secret, 'AES-GCM', false, ['encrypt']);
  const extension = {'application/pdf':'pdf','image/jpeg':'jpg','image/png':'png','image/webp':'webp'}[type];
  const ciphertext = await crypto.subtle.encrypt({name:'AES-GCM', iv, additionalData:new TextEncoder().encode(nonce+':'+type)}, key, data);
  await inbox.put(new URL('receipt-inbox/'+nonce, scope), new Response(new Blob([iv,ciphertext]), {
   headers: {'Content-Type':type, 'X-Expires':String(Date.now()+SHARE_TTL), 'X-Filename':'sdilena-uctenka.'+extension}
  }));
  const encoded = Array.from(secret, byte => byte.toString(16).padStart(2,'0')).join('');
  secret.fill(0);
  return shareResult('receipt='+nonce+'.'+encoded);
 } catch {
  return shareResult('receipt-invalid');
 }
}
