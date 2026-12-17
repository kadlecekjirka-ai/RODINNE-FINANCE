import {createHash} from 'node:crypto';
import {copyFileSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync} from 'node:fs';
import {dirname} from 'node:path';

const api = process.env.RF_API_ORIGIN ? new URL(process.env.RF_API_ORIGIN) : null;
if (api && (api.protocol !== 'https:' || api.href !== api.origin + '/')) {
 throw Error('RF_API_ORIGIN musí být HTTPS origin bez cesty.');
}
const apiOrigin = api?.origin || '';
rmSync('dist', {recursive:true, force:true});
mkdirSync('dist');
const assets = [];
function copy(source, target=source) {
 mkdirSync(dirname('dist/'+target), {recursive:true});
 copyFileSync(source, 'dist/'+target);
 assets.push(target);
}
for (const file of [
 'index.html', 'expense-characters.js', 'inventory-ui.js', 'product-inventory.js', 'recurring-ui.js', 'recurring-payments.js', 'appearance.js', 'appearance.css', 'manifest.json', 'icon.svg', 'icons/icon-192.png', 'icons/icon-512.png', 'pdf-import.js', 'receipts.js', 'account.js', 'account-session.js',
 'expense-sync.js', 'settings-sync.js', 'receipt-sync.js', 'local-vault.js', 'vault-store.js',
 'vault-state.js', 'vault-screen.js', 'vault-bootstrap.js', 'vault-backup.js', 'shared-receipt.js', 'legacy-vault.js', 'household-sync.js', 'expense-drilldown.js', 'vehicle-expenses.js', 'statement-months.js', 'statement-sync.js', 'receipt-parser.js', 'receipt-images.js',
]) copy(file);
for (const file of ['pdf.min.mjs', 'pdf.worker.min.mjs']) {
 copy('node_modules/pdfjs-dist/build/'+file, 'vendor/pdf/'+file);
}
for (const folder of ['standard_fonts', 'wasm', 'cmaps']) {
 for (const file of readdirSync('node_modules/pdfjs-dist/'+folder)) {
  copy('node_modules/pdfjs-dist/'+folder+'/'+file, 'vendor/pdf/'+folder+'/'+file);
 }
}
for (const file of ['tesseract.min.js', 'worker.min.js']) copy('node_modules/tesseract.js/dist/'+file,'vendor/ocr/'+file);
copy('node_modules/tesseract.js-core/tesseract-core-lstm.wasm.js', 'vendor/ocr/tesseract-core-lstm.wasm.js');
for (const language of ['ces','eng']) {
 copy('node_modules/@tesseract.js-data/'+language+'/4.0.0_best_int/'+language+'.traineddata.gz',
  'vendor/ocr/'+language+'.traineddata.gz');
}
for (const [source, target] of [
 ['pdfjs-dist/LICENSE','pdf/LICENSE'], ['tesseract.js/LICENSE.md','ocr/TESSERACT-LICENSE.md'],
 ['tesseract.js-core/LICENSE','ocr/CORE-LICENSE'],
]) copy('node_modules/'+source,'vendor/'+target);
writeFileSync('dist/api-config.js', "Object.defineProperty(window, 'rfApiOrigin', {value: "+JSON.stringify(apiOrigin)+"});\n");
assets.push('api-config.js');

const {version}=JSON.parse(readFileSync('package.json','utf8'));
if(!/^\d+\.\d+\.\d+(?:[-+][a-z0-9.-]+)?$/i.test(version))throw Error('Neplatná verze aplikace.');
const index = readFileSync('dist/index.html','utf8').replace('__APP_VERSION__',version);
writeFileSync('dist/index.html',index);
copyFileSync('update.html','dist/update.html');
for (const match of index.matchAll(/\bsrc="([\w./-]+\?[^"]+)"/g)) {
 if (!assets.includes(match[1].split('?')[0])) throw Error('Chybí skript: '+match[1]);
 assets.push(match[1]);
}

const serviceWorker = readFileSync('sw.js','utf8');
const digest = createHash('sha256').update(serviceWorker);
for (const asset of assets) digest.update(asset).update(readFileSync('dist/'+asset.split('?')[0]));
writeFileSync('dist/sw.js',serviceWorker
 .replace('__BUILD_ID__',digest.digest('hex').slice(0,20))
 .replace('/* PRECACHE */ []',JSON.stringify(['./', ...assets.filter(asset => asset !== 'index.html')])));
writeFileSync('dist/_headers',`/*
  X-Content-Type-Options: nosniff
  X-Frame-Options: DENY
  Referrer-Policy: no-referrer
  Content-Security-Policy: default-src 'self'; script-src 'self' 'unsafe-inline' 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; worker-src 'self'; connect-src 'self'${apiOrigin?' '+apiOrigin:''}; frame-ancestors 'none'; base-uri 'none'; object-src 'none'; form-action 'self'
/sw.js
  Cache-Control: no-cache
`);
