export const themes={
 forest:['Lesní zelená','#176b59'],ocean:['Oceánská modrá','#205ca1'],turquoise:['Tyrkysová','#087f84'],
 purple:['Fialová','#73469d'],graphite:['Grafitová','#586579'],wine:['Vínová','#903452'],
 orange:['Oranžová','#af5419'],olive:['Olivová','#65702b'],
};
export const options={
 mode:{light:'Světlý',dark:'Tmavý',system:'Podle systému'},
 theme:{...Object.fromEntries(Object.entries(themes).map(([key,[name]])=>[key,name])),custom:'Vlastní barva'},
 shape:{square:'Hranatá',rounded:'Zaoblená',round:'Kulatá'},
 style:{solid:'Plná',outline:'Obrysová',minimal:'Minimalistická'},
 density:{compact:'Kompaktní',standard:'Standardní',roomy:'Prostorná'},
 text:{small:'Malá',medium:'Střední',large:'Velká'},
};
export const defaults={mode:'light',theme:'forest',color:themes.forest[1],shape:'rounded',style:'solid',density:'compact',text:'medium'};
const hex=/^#[0-9a-f]{6}$/i;
export function normalizeAppearance(value){
 const normalized={...defaults};
 for(const [key,choices] of Object.entries(options))if(Object.hasOwn(choices,value?.[key]))normalized[key]=value[key];
 if(typeof value?.color==='string'&&hex.test(value.color))normalized.color=value.color;
 return normalized;
}
const rgb=color=>color.slice(1).match(/../g).map(value=>parseInt(value,16));
function mix(a,b,share){
 const left=rgb(a),right=rgb(b);
 return '#'+left.map((channel,index)=>Math.round(channel+(right[index]-channel)*share).toString(16).padStart(2,'0')).join('');
}
function luminance(color){
 return rgb(color).reduce((sum,channel,index)=>{
  const c=channel/255;
  return sum+[.2126,.7152,.0722][index]*(c<=.04045?c/12.92:((c+.055)/1.055)**2.4);
 },0);
}
export function contrast(a,b){
 const first=luminance(a),second=luminance(b);
 return (Math.max(first,second)+.05)/(Math.min(first,second)+.05);
}
function readable(color,backgrounds,toward,minimum){
 for(let step=0;step<20;step++){
  const candidate=mix(color,toward,step/20);
  if(backgrounds.every(background=>contrast(candidate,background)>=minimum))return candidate;
 }
 return toward;
}
export function colorsForAppearance(preferences,dark){
 const color=preferences.theme==='custom'?preferences.color:themes[preferences.theme][1];
 const page=mix(dark?'#101419':'#eef1f4',color,dark?.10:.06);
 const card=mix(dark?'#222931':'#ffffff',color,dark?.08:.025);
 const direction=dark?'#ffffff':'#000000';
 const neutral=dark?'#ecf2f5':'#202b32';
 const header=readable(mix(color,'#000000',.44),['#ffffff'],'#000000',8);
 const accent=readable(color,[page,card],direction,5);
 const fill=dark?accent:readable(color,['#ffffff'],'#000000',5);
 const onFill=contrast(fill,'#ffffff')>=4.5?'#ffffff':'#000000';
 const muted=readable(mix(neutral,card,.35),[page,card],direction,5);
 const focus=readable(color,[page,card],direction,4.5);
 const chart=[color,'#3567a4','#94701f','#8055ad','#b64d45','#287e79','#b15e36','#6975a0'];
 const values={'--bg':page,'--card':card,'--ink':neutral,'--muted':muted,'--edge':mix(card,neutral,.2),
  '--accent':accent,'--action-fill':fill,'--action-on':onFill,'--control-edge':readable(color,[page,card],direction,3),'--header':header,
  '--hero-end':readable(mix(color,'#000000',.19),['#ffffff'],'#000000',6),
  '--focus':focus};
 chart.forEach((value,index)=>{
  const tint=index?mix(value,color,.10):value;
  const tile=mix(card,tint,.15);
  values['--chart-'+index]=readable(tint,[card],direction,3);
  values['--tile-'+index]=tile;
  values['--tile-ink-'+index]=readable(tint,[tile],direction,4.5);
 });
 return values;
}
const key='rf-device-appearance-v1';
const scheme=typeof matchMedia==='function'?matchMedia('(prefers-color-scheme: dark)'):null;
let preferences={...defaults},hasSaved=false;
function apply(){
 const dark=preferences.mode==='dark'||preferences.mode==='system'&&!!scheme?.matches;
 const root=document.documentElement;
 root.dataset.themeMode=dark?'dark':'light';
 root.dataset.buttonShape=preferences.shape;
 root.dataset.buttonStyle=preferences.style;
 root.dataset.density=preferences.density;
 root.dataset.textSize=preferences.text;
 for(const [key,value] of Object.entries(colorsForAppearance(preferences,dark)))root.style.setProperty(key,value);
}
export function initializeAppearance(){
 try{
  const saved=localStorage.getItem(key);
  if(saved){preferences=normalizeAppearance(JSON.parse(saved));hasSaved=true;}
 }catch{}
 apply();
 scheme?.addEventListener('change',()=>{if(preferences.mode==='system')apply();});
}
export function getAppearance(legacyDark=false){
 if(!hasSaved&&legacyDark&&preferences.mode!=='dark'){preferences={...preferences,mode:'dark'};apply();}
 return {...preferences};
}
export function setAppearance(patch){
 preferences=normalizeAppearance({...preferences,...patch});
 apply();
 hasSaved=true;
 try{localStorage.setItem(key,JSON.stringify(preferences));return true;}
 catch{return false;}
}
