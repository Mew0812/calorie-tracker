import { totals, type Entry, type Metric } from './model'

export function mealRanking(entries:Entry[], metric:Metric) {
  const positive=entries.filter(entry=>entry.count>0)
  const total=positive.reduce((sum,e)=>sum+e.nutrition[metric]*e.count,0)
  return positive
    .map((entry,index)=>({entry,value:totals([entry]),index,share:total>0?entry.nutrition[metric]*entry.count/total*100:0}))
    .sort((a,b)=>b.value[metric]-a.value[metric]||a.index-b.index)
}
