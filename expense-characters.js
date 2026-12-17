export const expenseCharacters=['Pravidelné fixní','Pravidelné variabilní','Nepravidelné plánované','Jednorázové','Mimořádné','Spoření'];

export function migrateExpenseCharacter(type){
 return ['Majetkové investice','Investiční'].includes(type)?'Nepravidelné plánované':type;
}

export function savingsBreakdown(expenses,plans){
 const linked=new Map();
 for(const plan of plans)for(const link of plan.links||[])linked.set(link.expense,plan.id);
 const savingsPlans=new Set(plans.filter(plan=>plan.cat==='Spoření').map(plan=>plan.id));
 for(const expense of expenses){
  if(expense.type==='Spoření'&&linked.has(expense.id))savingsPlans.add(linked.get(expense.id));
 }
 const isSavings=expense=>expense.type==='Spoření'||savingsPlans.has(linked.get(expense.id));
 return {isSavings,savingsPlans};
}
