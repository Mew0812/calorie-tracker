import { calorieGoal, nutrients, type Metric, type Nutrition } from './model'

export const maxNutrientInput = 1000000
export type NutritionDraft = Record<Metric,string>

export function nutritionDraft(value?:Nutrition):NutritionDraft {
  return Object.fromEntries(nutrients.map(key=>[key,value?String(value[key]):''])) as NutritionDraft
}

export function parseNutrientInput(raw:string):number|undefined {
  const value=Number(raw)
  if(raw.trim()&&Number.isFinite(value)&&value>=0&&value<=maxNutrientInput) return value
}

export function parseNutrition(draft:NutritionDraft):Nutrition|undefined {
  const parsed=nutrients.map(key=>parseNutrientInput(draft[key]))
  if(parsed.some(value=>value===undefined))return
  return Object.fromEntries(nutrients.map((key,index)=>[key,parsed[index]])) as Nutrition
}

export function parseGoal(draft:NutritionDraft):Nutrition|undefined {
  const p=parseNutrientInput(draft.p)
  const f=parseNutrientInput(draft.f)
  const c=parseNutrientInput(draft.c)
  if(p===undefined||f===undefined||c===undefined)return
  return calorieGoal({p,f,c})
}

export function parseOptionalNutrition(draft:NutritionDraft):Partial<Nutrition>|undefined {
  const result:Partial<Nutrition>={}
  for(const key of nutrients) {
    if(!draft[key].trim())continue
    const value=parseNutrientInput(draft[key])
    if(value===undefined)return
    result[key]=value
  }
  return result
}
