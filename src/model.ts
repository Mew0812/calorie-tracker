import Dexie, { type Table } from 'dexie'

export const nutrients = ['kcal', 'p', 'f', 'c'] as const
export type Metric = typeof nutrients[number]
export type Nutrition = Record<Metric, number>
export type Kind = 'training' | 'rest'
export type Goals = Record<Kind, Nutrition>
export type Food = {id:string; name:string; unit:string; weight:number; image:string; nutrition:Nutrition; favorite:boolean; archived:boolean; deleted?:boolean; order:number; mode:'unit'|'100g'; input:Nutrition}
export type FoodSet = {id:string; name:string; items:{id:string; count:number}[]; order?:number}
export type Entry = {date:string; foodId:string; count:number; name:string; unit:string; nutrition:Nutrition; source?:'manual'; missing?:Metric[]}
export type Day = {date:string; kind:Kind; goals:Goals; completed:boolean}
export type Revision = {id:string; date:string; goals:Goals}
export type Settings = {id:'app'; theme:'system'|'light'|'dark'}
export type ReportHistory = {
  id:'nutrition'
  exportedAt:string
  through?:string
  sinceStart?:string
  lastPeriod?:{mode:'recent'|'since'; start:string; end:string}
}
export const zero = {kcal:0,p:0,f:0,c:0}
export function calorieGoal(value:Pick<Nutrition,'p'|'f'|'c'>):Nutrition {
  if([value.p,value.f,value.c].some(amount=>!Number.isFinite(amount)||amount<0)) {
    throw new Error('栄養素の目標値には0以上の数値を入力してください。')
  }
  const kcal=Math.round((value.p*4+value.f*9+value.c*4)*1e6)/1e6
  if(!Number.isFinite(kcal))throw new Error('目標値が大きすぎます。')
  return {...value,kcal}
}
export const initialGoals: Goals = {training:calorieGoal({p:140,f:60,c:275}),rest:calorieGoal({p:130,f:55,c:220})}
export const labels = {kcal:'カロリー',p:'タンパク質',f:'脂質',c:'炭水化物'}
export const units = {kcal:'kcal',p:'g',f:'g',c:'g'}
export const round = (value:number) => Math.round((value + Number.EPSILON) * 1e6) / 1e6
export const fmt = (value:number) => new Intl.NumberFormat('ja-JP',{maximumFractionDigits:1}).format(value)
export const mapping = (fn:(key:Metric)=>number) => Object.fromEntries(nutrients.map(key=>[key,round(fn(key))])) as Nutrition
export const totals = (entries:Entry[]) => mapping(key=>entries.reduce((sum,entry)=>sum + entry.count * entry.nutrition[key],0))
export const localDate = (date = new Date()) => new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Tokyo',year:'numeric',month:'2-digit',day:'2-digit'}).format(date)
export const dateObject = (date:string) => new Date(date+'T12:00:00+09:00')
export function shift(date:string, offset:number) { const value=new Date(date+'T00:00:00Z'); value.setUTCDate(value.getUTCDate()+offset); return value.toISOString().slice(0,10) }
export function periodDates(date:string, month:boolean) {
  const value=new Date(date+'T00:00:00Z')
  const start=month ? date.slice(0,7)+'-01' : shift(date,-((value.getUTCDay()+6)%7))
  const count=month ? new Date(Date.UTC(value.getUTCFullYear(),value.getUTCMonth()+1,0)).getUTCDate() : 7
  return Array.from({length:count},(_,i)=>shift(start,i))
}
class Database extends Dexie {
  foods!:Table<Food,string>
  sets!:Table<FoodSet,string>
  days!:Table<Day,string>
  entries!:Table<Entry,[string,string]>
  goals!:Table<Revision,string>
  settings!:Table<Settings,string>
  reportHistory!:Table<ReportHistory,string>
  cloudLocal!:Table<{key:string; value:unknown},string>
  constructor(name='MyDiet') {
    super(name)
    this.version(1).stores({foods:'id',sets:'id',days:'date',entries:'[date+foodId],date',goals:'id,date',settings:'id'})
    this.version(2).stores({localBackups:'id'})
    this.version(3).stores({reportHistory:'id'})
    this.version(4).stores({cloudLocal:'key'})
  }
}
export const db = new Database()
export async function bumpAnalysisGeneration() {
  const row=await db.cloudLocal.get('analysis-generation')
  const generation=typeof row?.value==='number'?row.value:0
  if(!Number.isSafeInteger(generation+1))throw new Error('分析用の変更世代が上限を超えました。')
  await db.cloudLocal.put({key:'analysis-generation',value:generation+1})
  const states=await db.cloudLocal.where('key').startsWith('analysis:diet:').toArray()
  for(const row of states) {
    if(typeof row.value!=='object'||!row.value)continue
    await db.cloudLocal.put({key:row.key,value:{...row.value,
      confirmedAt:undefined,weekEnd:undefined,needsResync:true}})
  }
}
export const sortFoods = (foods:Food[]) => [...foods].sort((a,b)=>Number(b.favorite)-Number(a.favorite)||a.order-b.order)
export async function reorderFood(id:string, targetId:string, after:boolean) {
  await db.transaction('rw',db.foods,async()=>{
    const food=await db.foods.get(id)
    if(!food||food.deleted)return
    const all=sortFoods(await db.foods.toArray()).filter(item=>!item.deleted&&item.favorite===food.favorite)
    const group=all.filter(item=>item.archived===food.archived)
    const target=group.find(item=>item.id===targetId)
    if(!target||target.id===id)return
    const ordered=group.filter(item=>item.id!==id)
    ordered.splice(ordered.findIndex(item=>item.id===targetId)+(after?1:0),0,food)
    let index=0
    await db.foods.bulkPut(all.map((item,order)=>({
      ...(item.archived===food.archived?ordered[index++]:item),order
    })))
  })
}
export const sortSets=(sets:FoodSet[])=>sets.map((item,index)=>({item,index}))
  .sort((a,b)=>(a.item.order??a.index)-(b.item.order??b.index)||a.index-b.index).map(row=>row.item)
export async function reorderSet(id:string,targetId:string,after:boolean) {
  await db.transaction('rw',db.sets,async()=>{
    const all=sortSets(await db.sets.toArray())
    const item=all.find(row=>row.id===id)
    if(!item||id===targetId||!all.some(row=>row.id===targetId))return
    const ordered=all.filter(row=>row.id!==id)
    ordered.splice(ordered.findIndex(row=>row.id===targetId)+(after?1:0),0,item)
    await db.sets.bulkPut(ordered.map((row,order)=>({...row,order})))
  })
}
export async function goalAt(date:string) {
  const revisions=await db.goals.where('date').belowOrEqual(date).sortBy('date')
  const saved=revisions.at(-1)?.goals ?? initialGoals
  return {training:calorieGoal(saved.training),rest:calorieGoal(saved.rest)}
}
export async function saveGoals(goals:Goals) {
  const calculated={training:calorieGoal(goals.training),rest:calorieGoal(goals.rest)}
  const date=localDate()
  await db.transaction('rw',db.goals,async()=>{
    const latest=await db.goals.where('date').equals(date).last()
    const order=latest ? Number(latest.id.split('-')[0])+1 : Date.now()
    await db.goals.add({id:String(order).padStart(16,'0')+'-'+newId(),date,goals:calculated})
  })
}
export const newId = () => Date.now().toString(36)+'-'+Array.from(crypto.getRandomValues(new Uint32Array(2)),n=>n.toString(36)).join('-')
async function getDay(date:string):Promise<Day> {
  return await db.days.get(date) ?? {date,kind:'rest',goals:await goalAt(date),completed:false}
}
export const recordState=(day:Day,today=localDate()):Day=>({...day,completed:day.date<today})
function assertEditableDate(date:string) {
  if(!/^\d{4}-\d{2}-\d{2}$/.test(date)||!Number.isFinite(dateObject(date).getTime())||localDate(dateObject(date))!==date)throw new Error('日付が正しくありません。')
  if(date>localDate())throw new Error('未来日の記録は編集できません。')
}
export async function refreshDayStates(today=localDate()) {
  await db.transaction('rw',db.days,db.cloudLocal,async()=>{
    const changed=(await db.days.toArray()).filter(day=>day.completed!==(day.date<today))
    if(!changed.length)return
    await db.days.bulkPut(changed.map(day=>recordState(day,today)))
    await bumpAnalysisGeneration()
  })
}
export async function updateDay(date:string, patch:Partial<Pick<Day,'kind'|'completed'>>) {
  assertEditableDate(date)
  await db.transaction('rw',db.days,db.goals,db.cloudLocal,async()=>{
    await db.days.put(recordState({...await getDay(date),...patch}))
    await bumpAnalysisGeneration()
  })
}
export async function deleteFood(id:string) {
  await db.transaction('rw',db.foods,db.sets,async()=>{
    const food=await db.foods.get(id)
    if(!food||food.deleted)return
    await db.foods.update(id,{deleted:true})
    const sets=await db.sets.toArray()
    await db.sets.bulkPut(sets.filter(set=>set.items.some(item=>item.id===id))
      .map(set=>({...set,items:set.items.filter(item=>item.id!==id)})))
  })
}
export async function saveSet(set:FoodSet) {
  await db.transaction('rw',db.foods,db.sets,async()=>{
    const foods=await db.foods.bulkGet(set.items.map(item=>item.id))
    if(foods.some(food=>!food||food.deleted)) throw new Error('セットに削除済みの食品が含まれています。')
    const all=await db.sets.toArray()
    const existing=all.find(item=>item.id===set.id)
    const order=existing?.order??(existing?all.indexOf(existing):set.order??Math.max(-1,...all.map((item,index)=>item.order??index))+1)
    await db.sets.put({...set,order})
  })
}

export type Undo = {date:string; items:{id:string; count:number}[]}
export async function changeQuantities(date:string, changes:FoodSet['items'], mode:'normal'|'set'|'undo'='normal'):Promise<Undo> {
  assertEditableDate(date)
  return db.transaction('rw',db.days,db.entries,db.foods,db.goals,db.cloudLocal,async()=>{
    const day=await getDay(date)
    const items:Undo['items']=[]
    for(const {id,count} of changes) {
      const previous=await db.entries.get([date,id])
      if(previous?.source==='manual')throw new Error('自由入力は専用の編集画面から変更してください。')
      const next=Math.max(0,(previous?.count??0)+count)
      if(!Number.isSafeInteger(next)) throw new Error('数量の上限を超えています。')
      const food=mode==='set'||next>(previous?.count??0) ? await db.foods.get(id) : undefined
      const archivedAllowed=food?.archived&&(mode==='set'||!!previous)
      if((mode==='set'||next>(previous?.count??0))&&!(previous&&date<localDate())&&(!food||food.deleted||(food.archived&&!archivedAllowed))) {
        throw new Error('利用できない食品が含まれています。')
      }
      if(next===(previous?.count??0)) continue
      if(!next) await db.entries.delete([date,id])
      // All units in an existing daily line use the original food snapshot.
      else if(previous) await db.entries.put({...previous,count:next})
      else if(food) {
        await db.entries.put({date,foodId:id,count:next,name:food.name,unit:food.unit,nutrition:food.nutrition})
      }
      items.push({id,count:next-(previous?.count??0)})
    }
    if(items.length) {
      await db.days.put(recordState(day))
      await bumpAnalysisGeneration()
    }
    return {date,items}
  })
}
export async function saveManualEntry(date:string,name:string,values:Partial<Nutrition>,id?:string):Promise<Entry> {
  assertEditableDate(date)
  name=name.trim()
  if(!name||Array.from(name).length>200)throw new Error('食品名・料理名を200文字以内で入力してください。')
  if(nutrients.some(key=>{const value=values[key];return value!==undefined&&(!Number.isFinite(value)||value<0||value>1000000)}))throw new Error('栄養成分は0以上1,000,000以下の数値を入力してください。')
  return db.transaction('rw',db.days,db.entries,db.goals,db.cloudLocal,async()=>{
    if(id&&(await db.entries.get([date,id]))?.source!=='manual')throw new Error('編集対象の自由入力が見つかりません。')
    const entry:Entry={date,foodId:id??'manual:'+newId(),source:'manual',name,unit:'食べた分',count:1,
      nutrition:mapping(key=>values[key]??0),missing:nutrients.filter(key=>values[key]===undefined)}
    await db.entries.put(entry)
    await db.days.put(recordState(await getDay(date)))
    await bumpAnalysisGeneration()
    return entry
  })
}
export async function deleteManualEntry(date:string,id:string) {
  assertEditableDate(date)
  await db.transaction('rw',db.entries,db.cloudLocal,async()=>{
    if((await db.entries.get([date,id]))?.source!=='manual')return
    await db.entries.delete([date,id])
    await bumpAnalysisGeneration()
  })
}
export function summarize(days:Day[], entries:Entry[], dates:string[]) {
  const today=localDate()
  const byDate=new Map(days.map(day=>[day.date,day]))
  const groups=new Map<string,Entry[]>()
  const wanted=new Set(dates)
  for(const entry of entries){
    if(!wanted.has(entry.date))continue
    const group=groups.get(entry.date)??[]
    group.push(entry)
    groups.set(entry.date,group)
  }
  return dates.flatMap(date=>{
    const day=byDate.get(date)
    return day ? [{...recordState(day,today),total:totals(groups.get(date)??[])}] : []
  })
}
export const average = (rows:ReturnType<typeof summarize>) => {
  const completed=rows.filter(day=>day.completed)
  return completed.length ? mapping(key=>completed.reduce((sum,day)=>sum+day.total[key],0)/completed.length) : null
}
export async function snapshot() {
  return db.transaction('r',db.tables,async()=>({
    version:2, foods:await db.foods.toArray(),sets:await db.sets.toArray(),days:await db.days.toArray(),
    entries:await db.entries.toArray(),goals:await db.goals.toArray(),settings:await db.settings.get('app'),
    reportHistory:await db.reportHistory.get('nutrition')
  }))
}
export type Backup = Awaited<ReturnType<typeof snapshot>>
export function backupReminderDue(today:string) {
  return shift(today,1).slice(0,7)!==today.slice(0,7)
}
type ObjectValue = Record<string, unknown>
const obj = (v:unknown):v is ObjectValue => typeof v==='object' && v!==null && !Array.isArray(v)
const str = (v:unknown):v is string => typeof v==='string' && v.trim().length>0
const num = (v:unknown):v is number => typeof v==='number' && Number.isFinite(v) && v>=0
const integer = (v:unknown):v is number => num(v) && Number.isSafeInteger(v)
const dateValid = (v:unknown):v is string => str(v) && /^\d{4}-\d{2}-\d{2}$/.test(v) && localDate(dateObject(v))===v
const nutrition = (v:unknown) => obj(v) && nutrients.every(key=>num(v[key]))
const goalPair = (v:unknown) => obj(v) && nutrition(v.training) && nutrition(v.rest)
const list = (v:unknown, valid:(item:ObjectValue)=>boolean, key:(item:ObjectValue)=>unknown) =>
  Array.isArray(v) && v.every(item=>obj(item)&&valid(item)) && new Set(v.map(key)).size===v.length
const imageValid = (v:unknown) => v==='' || (str(v) && /^data:image\/(png|jpeg|webp|gif|avif|heic|heif);base64,[A-Za-z0-9+/]+={0,2}$/i.test(v))
const validSettings = (v:unknown) => obj(v) && v.id==='app' &&
  (v.theme==='light'||v.theme==='dark'||v.theme==='system')
const validReportHistory = (v:unknown) => obj(v) && v.id==='nutrition' &&
  str(v.exportedAt) && Number.isFinite(Date.parse(v.exportedAt)) &&
  new Date(v.exportedAt).toISOString()===v.exportedAt &&
  (v.through===undefined||dateValid(v.through)) &&
  (v.sinceStart===undefined||(dateValid(v.sinceStart)&&dateValid(v.through)&&v.sinceStart<=v.through)) &&
  (v.lastPeriod===undefined||(obj(v.lastPeriod)&&
    (v.lastPeriod.mode==='recent'||v.lastPeriod.mode==='since')&&
    dateValid(v.lastPeriod.start)&&dateValid(v.lastPeriod.end)&&v.lastPeriod.start<=v.lastPeriod.end))
const validEntrySource=(r:ObjectValue)=>r.source===undefined?r.missing===undefined:
  r.source==='manual'&&str(r.foodId)&&r.foodId.startsWith('manual:')&&r.foodId.length<=200&&
  str(r.name)&&Array.from(r.name).length<=200&&r.count===1&&r.unit==='食べた分'&&Array.isArray(r.missing)&&
  new Set(r.missing).size===r.missing.length&&r.missing.every(key=>nutrients.includes(key as Metric)&&obj(r.nutrition)&&r.nutrition[key as string]===0)
export function validateBackup(value:unknown):Backup {
  if(!obj(value) || (value.version!==1 && value.version!==2) ||
    !list(value.foods,r=>str(r.id)&&str(r.name)&&str(r.unit)&&num(r.weight)&&imageValid(r.image)&&nutrition(r.nutrition)&&nutrition(r.input)&&typeof r.favorite==='boolean'&&typeof r.archived==='boolean'&&(r.deleted===undefined||typeof r.deleted==='boolean')&&integer(r.order)&&(r.mode==='unit'||(r.mode==='100g'&&r.weight>0)),r=>r.id) ||
    !list(value.days,r=>dateValid(r.date)&&(r.kind==='rest'||r.kind==='training')&&goalPair(r.goals)&&typeof r.completed==='boolean',r=>r.date) ||
    !list(value.entries,r=>dateValid(r.date)&&str(r.foodId)&&str(r.name)&&str(r.unit)&&integer(r.count)&&r.count>0&&nutrition(r.nutrition)&&validEntrySource(r),r=>JSON.stringify([r.date,r.foodId])) ||
    !list(value.sets,r=>str(r.id)&&str(r.name)&&(r.order===undefined||integer(r.order))&&list(r.items,x=>str(x.id)&&integer(x.count)&&x.count>0,x=>x.id),r=>r.id) ||
    !list(value.goals,r=>str(r.id)&&dateValid(r.date)&&goalPair(r.goals),r=>r.id) ||
    !(value.settings===undefined || validSettings(value.settings)) ||
    (value.version===2 && value.reportHistory!==undefined && !validReportHistory(value.reportHistory))) throw new Error('バックアップの形式またはバージョンが無効です。')
  const data={...value,reportHistory:value.version===2?value.reportHistory:undefined} as Backup
  const foods=new Set(data.foods.map(food=>food.id))
  const dates=new Set(data.days.map(day=>day.date))
  if(data.entries.some(entry=>!dates.has(entry.date)||(entry.source!=='manual'&&!foods.has(entry.foodId)))||data.sets.some(set=>set.items.some(item=>!foods.has(item.id)))) throw new Error('バックアップ内の参照先が見つかりません。')
  return data
}
export async function restore(value:unknown) {
  const data=validateBackup(value)
  await db.transaction('rw',db.tables,async()=>{
    // Keep deletion markers when restoring a backup made before the deletion.
    const deleted=new Map((await db.foods.toArray()).filter(food=>food.deleted).map(food=>[food.id,food]))
    for(const food of data.foods) if(food.deleted) deleted.set(food.id,food)
    const foods=[...data.foods.filter(food=>!deleted.has(food.id)),...deleted.values()]
    const sets=data.sets.map(set=>({...set,items:set.items.filter(item=>!deleted.has(item.id))}))
    for(const table of [db.foods,db.sets,db.days,db.entries,db.goals,db.settings]) await table.clear()
    await db.foods.bulkAdd(foods)
    await db.sets.bulkAdd(sets)
    await db.days.bulkAdd(data.days.map(day=>recordState(day)))
    await db.entries.bulkAdd(data.entries)
    await db.goals.bulkAdd(data.goals)
    if(data.settings) await db.settings.add(data.settings)
    if(data.version===2) {
      await db.reportHistory.clear()
      if(data.reportHistory) await db.reportHistory.add(data.reportHistory)
    }
    await bumpAnalysisGeneration()
  })
}

