export const isStatementMonth = value =>
 typeof value === 'string' && /^20\d{2}-(0[1-9]|1[0-2])$/.test(value);

export function statementMonth(lines){
 // Use the statement header. Transaction dates may cross month boundaries.
 const header=lines.slice(0,40).join(' ');
 const range=header.match(/(?:období|měsíc|od)\s*:?\s*(?:od\s+)?(\d{1,2})\.\s*(\d{1,2})\.\s*(20\d{2})\s*(?:[-–—]|až|do)\s*(\d{1,2})\.\s*(\d{1,2})\.\s*(20\d{2})/i);
 if(!range)return '';
 const [,day,month,year,last,endMonth,endYear]=range;
 const value=year+'-'+month.padStart(2,'0');
 return isStatementMonth(value)&&Number(day)===1&&Number(month)===Number(endMonth)&&year===endYear
  &&Number(last)===new Date(Date.UTC(Number(year),Number(month),0)).getUTCDate()?value:'';
}

export function overviewMonth(members,months,latestExpenseMonth,currentMonth){
 const ids=new Set(members.map(member=>member.id));
 const known=Object.keys(months).filter(month=>isStatementMonth(month)&&months[month].some(id=>ids.has(id))).sort().reverse();
 const complete=ids.size>=2?known.find(month=>[...ids].every(id=>months[month].includes(id))):undefined;
 return complete||known[0]||latestExpenseMonth||currentMonth;
}
