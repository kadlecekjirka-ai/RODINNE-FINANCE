export const automobileCategory = 'Automobily';
export const vehicleTypes = Object.freeze({
 'Pohonné hmoty':'Pravidelné variabilní',
 'Nabíjení elektromobilu':'Pravidelné variabilní',
 'Povinné ručení':'Pravidelné fixní',
 'Havarijní pojištění':'Pravidelné fixní',
 'Servis a údržba':'Nepravidelné plánované',
 'Pneumatiky':'Nepravidelné plánované',
 'Dálniční známka':'Pravidelné fixní',
 'STK a emise':'Nepravidelné plánované',
 'Neočekávané opravy':'Mimořádné',
 'Nákup automobilu':'Nepravidelné plánované',
});
export const vehicleNames = ['Ford Transit Custom','Volkswagen ID.3','Ostatní'];
export const vehicleSubcategories = Object.keys(vehicleTypes);

export function vehicleFields(expense){
 if(expense.cat!==automobileCategory)return {};
 return {
  ...(typeof expense.subcategory==='string'&&Object.hasOwn(vehicleTypes,expense.subcategory)?{subcategory:expense.subcategory}:{}),
  ...(vehicleNames.includes(expense.vehicle)?{vehicle:expense.vehicle}:{}),
 };
}

export function validVehicleFields(expense){
 const fields=vehicleFields(expense);
 return ['subcategory','vehicle'].every(key=>!Object.hasOwn(expense,key)||expense[key]===''||fields[key]===expense[key]&&fields[key]!==undefined);
}

const rules = [
 [/\b(povinne ruceni|povinne pojisteni vozidla)\b/,'Povinné ručení'],
 [/\bhavarijni pojisteni\b/,'Havarijní pojištění'],
 [/\b(edalnice|dalnicni znamka|vignette)\b/,'Dálniční známka'],
 [/\b(stk|mereni emisi|technicka kontrola vozidla)\b/,'STK a emise'],
 [/\b(pneumatik\w*|pneuservis|prezuti)\b/,'Pneumatiky'],
 [/\b(nabijeni elektromobilu|ionity|tesla supercharger|prepoint|cez futurego|e[ .-]on drive)\b/,'Nabíjení elektromobilu'],
 [/\b(pohonne hmoty|cerpaci stanice|nafta|diesel|natural 95|orlen|benzina|eurooil|mol cz|shell)\b/,'Pohonné hmoty'],
 [/\b(servis a udrzba|servis automobilu|autoservis|vymena motoroveho oleje)\b/,'Servis a údržba'],
 [/\b(necekana oprava|neocekavane opravy|odtah vozidla)\b/,'Neočekávané opravy'],
 [/\b(nakup automobilu|koupe vozidla)\b/,'Nákup automobilu'],
];
export function suggestVehicleSubcategory(text){
 const normalized=String(text??'').toLowerCase().normalize('NFD').replace(/\p{M}/gu,'');
 return rules.find(([pattern])=>pattern.test(normalized))?.[1]||'';
}

export function vehicleStatistics(expenses,period){
 const groups=new Map(['',...vehicleNames].map(vehicle=>[vehicle,{vehicle,operating:0,purchases:0,categories:new Map()}]));
 for(const expense of expenses){
  if(expense.cat!==automobileCategory||!expense.date?.startsWith(period)||!Number.isFinite(expense.amount))continue;
  const {vehicle='',subcategory=''}=vehicleFields(expense);
  const group=groups.get(vehicle);
  const amount=Math.round(expense.amount*100);
  if(subcategory==='Nákup automobilu')group.purchases+=amount;
  else group.operating+=amount;
  group.categories.set(subcategory,(group.categories.get(subcategory)||0)+amount);
 }
 return [...groups.values()];
}
