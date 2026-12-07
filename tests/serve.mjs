import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import {dirname,extname,join,normalize} from 'node:path';

const rules=(await readFile('dist/_headers','utf8')).split('\n/sw.js')[0].split('\n').slice(1);
const headers=Object.fromEntries(rules.filter(Boolean).map(rule=>{
 const separator=rule.indexOf(':');
 return [rule.slice(0,separator).trim(),rule.slice(separator+1).trim()];
}));
const types={'.html':'text/html','.js':'text/javascript','.mjs':'text/javascript','.css':'text/css',
 '.json':'application/json','.svg':'image/svg+xml','.wasm':'application/wasm'};
createServer(async(request,response)=>{
 const pathname=new URL(request.url,'http://127.0.0.1').pathname;
 if(pathname==='/index.html'){response.writeHead(308,{Location:'/'}).end();return;}
 const relative=normalize(pathname==='/'?'/index.html':pathname).slice(1);
 const file=join('dist',relative);
 if(dirname(file)!=='dist'&&!dirname(file).startsWith('dist/')){
  response.writeHead(404).end();
  return;
 }
 try{
  if(request.method!=='GET')throw Error('Not found');
  const data=await readFile(file);
  response.writeHead(200,{...headers,'Content-Type':types[extname(file)]||'application/octet-stream'}).end(data);
 }catch{response.writeHead(404).end();}
}).listen(8415,'127.0.0.1');
