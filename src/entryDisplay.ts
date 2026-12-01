import { labels, type Entry } from './model'
import { formatQuantity } from './quantity'

export const entryAmount=(entry:Entry)=>entry.source==='manual'?'自由入力（食べた分）':formatQuantity(entry.unit,entry.count)
export const missingNutrition=(entry:Entry)=>entry.source==='manual'&&entry.missing?.length?
  '未入力：'+entry.missing.map(key=>labels[key]).join('・')+'（集計上0）':''

// Existing RPC accepts only six entry fields. Preserve uncertainty in its free-text unit.
export function analysisEntry(entry:Entry) {
  const {date,foodId,name,count,nutrition}=entry
  const unit=entry.source==='manual'?[entryAmount(entry),missingNutrition(entry)].filter(Boolean).join('／'):entry.unit
  return {date,foodId,name,unit,count,nutrition}
}
