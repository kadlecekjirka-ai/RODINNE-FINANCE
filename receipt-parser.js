const fold = value => value.normalize('NFD').replace(/\p{M}/gu,'').toLowerCase();
const amountPattern = '[−-]?\\d+(?:[ \\u00a0]\\d{3})*[,.]\\d{2}-?';
const amount = value => Number(value.replace(/[\s\u00a0]/g,'').replace('−','-').replace(/(.+)-$/,'-$1').replace(',','.'));
const priceAtEnd = new RegExp('(?:^|[\\s:])('+amountPattern+')(?:\\s*(?:Kč|CZK))?(?:\\s*[A-D*])?$','i');
const quantity = /(?:^|\s)(\d+(?:[,.]\d+)?)\s*(ks|kg|g|l|ml|bal|porce)?\s*[x×*]\s*(\d+[,.]\d{2})/i;
const chains = [['lidl','Lidl'],['kaufland','Kaufland'],['albert','Albert'],['penny','Penny'],['tesco','Tesco'],['billa','Billa'],['orlen','ORLEN'],['shell','Shell'],['mol','MOL'],['omv','OMV'],['eurooil','EuroOil']];

export function parseReceiptText(text){
 const lines=text.split(/\r?\n/).map(line=>line.trim()).filter(Boolean);
 const header=lines.slice(0,8);
 const chain=chains.find(([key])=>header.some(line=>new RegExp('\\b'+key+'\\b').test(fold(line))));
 const label=header.find(line=>/\p{L}{3}/u.test(line)&&!/^\W*(?:uctenka|danovy doklad|prodejka|pokladni doklad|paragon|vitame|doklad|datum|provozovna\s*:|dic|ico)\b/.test(fold(line))&&!/\d{2}[./]\d{2}[./]|^https?:/i.test(line));
 const shop=chain?.[1]||label||'';
 const d=text.match(/\b(\d{1,2})\s*[./-]\s*(\d{1,2})\s*[./-]\s*(20\d{2}|\d{2})\b/);
 const iso=text.match(/\b(20\d{2})-(\d{2})-(\d{2})\b/);
 let date=iso?.[0]||(d?[d[3].padStart(4,'20'),d[2].padStart(2,'0'),d[1].padStart(2,'0')].join('-'):'');
 if(date&&(!Number.isFinite(Date.parse(date))||new Date(date).toISOString().slice(0,10)!==date))date='';
 const payment=fold(text);
 const pay=/\b(kartou|karta|visa|mastercard|maestro|platebni karta|bezhotovostne)\b/.test(payment)?'Kartou':/\b(hotovost|hotove|cash)\b/.test(payment)?'Hotově':'Neznámá';
 const items=[],unread=[];
 let total=0,totalRank=0,stopped=false,pending=null;
 for(let index=0;index<lines.length;index++){
  const line=lines[index],normalized=fold(line);
  const match=line.match(priceAtEnd);
  const name=match?line.slice(0,match.index).trim():line;
  const rank=/\b(k uhrade|k platbe|zaplaceno|celkova (?:zaplacena )?castka|grand total|summa|celkem s dph)\b/.test(normalized)?3:
   /^(?:suma|celkem|total|celkova cena)(?:\s|:|$)/.test(normalized)&&!/(bez dph|sleva|uspor)/.test(normalized)?2:0;
  if(rank){
   const price=match||lines[index+1]?.match(priceAtEnd);
   if(price&&rank>=totalRank&&amount(price[1])>0){total=amount(price[1]);totalRank=rank;}
   stopped=true;continue;
  }
  if(stopped||/^(?:mezisoucet|zaklad|sazba|dph|dic|ico|visa|mastercard|hotovost|karta|vraceno|zaokrouhleni|datum|cas|pokladna|obsluha|transakce|cislo dokladu|n[a ]?kup celkem)\b/.test(normalized))continue;
  if(chain&&normalized.startsWith(chain[0])||label===line)continue;
  const q=line.match(quantity);
  if(q&&match&&/^(?:N\s+)?\d/i.test(line)){
   const info={qty:Number(q[1].replace(',','.')),unit:q[2]?.toLowerCase()||'ks',unitPrice:amount(q[3])};
   if(items.length&&Math.abs(items.at(-1).amount-info.qty*info.unitPrice)<.06)Object.assign(items.at(-1),info);
   else pending=info;
   continue;
  }
  if(!match||!/\p{L}/u.test(name)||!Number.isFinite(amount(match[1]))){
   if(items.length&&/\p{L}{3}/u.test(line)&&/\d/.test(line))unread.push(line);
   continue;
  }
  const discount=amount(match[1])<0||/\b(sleva|kupon|discount|rabat)\b/.test(fold(name));
  const value=amount(match[1]);
  const inline=name.match(quantity);
  const info=inline?{qty:Number(inline[1].replace(',','.')),unit:inline[2]?.toLowerCase()||'ks',unitPrice:amount(inline[3])}:pending;
  const itemName=(inline?name.replace(inline[0],'').trim():name).replace(/^[\d]{5,14}\s+/,'').replace(/[:=]\s*$/,'').trim();
  items.push({name:itemName,amount:discount?-Math.abs(value):value,qty:info?.qty||1,unit:info?.unit||'ks',
   ...(info?{unitPrice:info.unitPrice}:{}),discount,uncertain:!itemName||!!(info&&Math.abs(Math.abs(value)-info.qty*info.unitPrice)>.06)});
  pending=null;
 }
 return {shop,date,total,pay,items,unread};
}
