import {vault} from './local-vault.js';

export const backupLimit = 128 * 1024 * 1024;
const format = 'rodinne-finance-vault-backup';
const manifestId = 'backup-manifest-v1';
const stateIds = new Set([
 'rf1', 'rf-sync-v1', 'rf-settings-v1', 'rf-receipt-sync-v1', 'rf-conflict-backup-v1',
]);

export function isBackupRecord(id) {
 return stateIds.has(id) || (typeof id === 'string' && /^file:[a-f0-9-]{36}$/i.test(id));
}

function passwordConfig(config) {
 const {v, salt, check, wrapped} = config;
 return {v, salt, check, wrapped};
}

async function signature([id, record]) {
 const bytes = new TextEncoder().encode(JSON.stringify(record));
 const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
 return [id, Array.from(digest, b => b.toString(16).padStart(2, '0')).join('')];
}

export async function encodeBackup(key, config, records) {
 const checks = [];
 for (const entry of records) checks.push(await signature(entry));
 const manifest = await vault.sealJSON(key, manifestId, checks);
 const blob = new Blob([JSON.stringify({format, version: 1, config: passwordConfig(config), manifest, records})],
  {type: 'application/json'});
 if (blob.size > backupLimit) throw Error('Záloha přesahuje 128 MiB. Uvolněte ověřené cloudové kopie nebo vyexportujte originály zvlášť.');
 return blob;
}

export async function decodeBackup(file, password) {
 if (!(file instanceof Blob) || file.size > backupLimit) throw Error('Neplatná nebo příliš velká záloha.');
 const {format: name, version, config, manifest, records} = JSON.parse(await file.text());
 if (name !== format || version !== 1 || !Array.isArray(records)) throw Error('Nepodporovaný formát zálohy.');
 const safeConfig = passwordConfig(config);
 const key = await vault.unlock(password, safeConfig);
 const checks = await vault.openJSON(key, manifestId, manifest);
 if (!Array.isArray(checks) || checks.length !== records.length) throw Error('Záloha je poškozená.');
 const ids = new Set();
 for (const [index, entry] of records.entries()) {
  if (!Array.isArray(entry) || entry.length !== 2 || !isBackupRecord(entry[0]) ||
      ids.has(entry[0]) || JSON.stringify(await signature(entry)) !== JSON.stringify(checks[index])) {
   throw Error('Záloha je poškozená.');
  }
  ids.add(entry[0]);
 }
 return {key, config: safeConfig, records};
}
