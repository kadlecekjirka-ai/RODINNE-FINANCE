import {mkdirSync,copyFileSync,rmSync} from 'node:fs';
rmSync('dist',{recursive:true,force:true});
mkdirSync('dist');
for(const file of ["index.html","manifest.json","icon.svg","sw.js","pdf-import.js","receipts.js","account.js","expense-sync.js","settings-sync.js","receipt-sync.js"])copyFileSync(file,'dist/'+file);
