import {useEffect,useState} from 'react'
import {liveQuery} from 'dexie'
import {db,sortFoods,sortSets} from './model'

async function catalog(){
  const foods=sortFoods((await db.foods.toArray()).filter(food=>!food.deleted))
  return {foods,active:foods.filter(food=>!food.archived),sets:sortSets(await db.sets.toArray()),settings:await db.settings.get('app')}
}
export async function readMeals(scope:string){
  return db.transaction('r',db.days,db.entries,async()=>{
    const days=await db.days.toArray()
    const entries=scope==='all'?await db.entries.toArray():await db.entries.where('date').equals(scope).toArray()
    return {scope,days,entries}
  })
}
export function useScreenData(scope:string,fail:(error:unknown)=>void){
  const [master,setMaster]=useState<Awaited<ReturnType<typeof catalog>>>()
  const [meals,setMeals]=useState<Awaited<ReturnType<typeof readMeals>>>()
  useEffect(()=>{
    const sub=liveQuery(catalog).subscribe({next:setMaster,error:fail})
    return ()=>sub.unsubscribe()
  },[fail])
  useEffect(()=>{
    const sub=liveQuery(()=>readMeals(scope)).subscribe({next:setMeals,error:fail})
    return ()=>sub.unsubscribe()
  },[scope,fail])
  return master&&meals?{...master,...meals,entries:meals.scope===scope?meals.entries:[]}:undefined
}
