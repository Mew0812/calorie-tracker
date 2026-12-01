import 'fake-indexeddb/auto'
import { beforeEach, expect, it, vi, afterEach } from 'vitest'
import { changeQuantities, db, deleteManualEntry, initialGoals, refreshDayStates, restore, saveManualEntry, snapshot, summarize, totals, validateBackup, type Food } from './model'
import { nutritionDraft, parseOptionalNutrition } from './nutritionInput'
import { analysisEntry, entryAmount, missingNutrition } from './entryDisplay'
import { createReport, reportRows } from './report'
import { mealRanking } from './mealRanking'
import { restoreCloudBackup } from './cloudStorage'

const date='2026-11-23'
beforeEach(async()=>{
  vi.useFakeTimers({toFake:['Date']});vi.setSystemTime(new Date(date+'T12:00:00+09:00'))
  await db.transaction('rw',db.tables,async()=>{for(const table of db.tables)await table.clear()})
})
afterEach(()=>vi.useRealTimers())
it('任意の栄養成分を空欄と明示的な0に分け、不正値を拒否する',()=>{
  expect(nutritionDraft()).toEqual({kcal:'',p:'',f:'',c:''})
  expect(parseOptionalNutrition({...nutritionDraft(),kcal:'102.5',p:'0'})).toEqual({kcal:102.5,p:0})
  for(const value of ['-1','NaN','Infinity','abc','1000001'])expect(parseOptionalNutrition({...nutritionDraft(),f:value})).toBeUndefined()
})
it('食品名だけ・カロリーだけ・小数の全成分を登録し、マスターに追加しない',async()=>{
  const nameOnly=await saveManualEntry(date,'外食',{})
  expect(nameOnly.nutrition).toEqual({kcal:0,p:0,f:0,c:0})
  expect(nameOnly.missing).toEqual(['kcal','p','f','c'])
  const calories=await saveManualEntry(date,'外食',{kcal:220.5})
  expect(calories.missing).toEqual(['p','f','c'])
  const full=await saveManualEntry(date,'外食',{kcal:300.25,p:20.5,f:0,c:32.7})
  expect(full.missing).toEqual([])
  expect(new Set([full.foodId,calories.foodId,nameOnly.foodId]).size).toBe(3)
  expect(await db.foods.count()).toBe(0)
  expect(await db.sets.count()).toBe(0)
  expect(totals(await db.entries.toArray())).toEqual({kcal:520.75,p:20.5,f:0,c:32.7})
})
it('名前・負数・非数・上限・未来日を保存前に拒否する',async()=>{
  for(const name of ['', ' ', 'あ'.repeat(201)])await expect(saveManualEntry(date,name,{})).rejects.toThrow()
  for(const p of [-1,Infinity,NaN,1000001])await expect(saveManualEntry(date,'料理',{p})).rejects.toThrow()
  await expect(saveManualEntry('2026-11-24','料理',{})).rejects.toThrow('未来')
  expect(await db.entries.count()).toBe(0)
  expect(await db.days.count()).toBe(0)
})
it('編集は同じ記録だけを更新し、削除は他の記録や目標スナップショットを変更しない',async()=>{
  const first=await saveManualEntry(date,'料理',{kcal:100})
  const second=await saveManualEntry(date,'料理',{kcal:200})
  const day=await db.days.get(date)
  await saveManualEntry(date,'編集した料理',{kcal:150,p:0},first.foodId)
  expect(await db.entries.count()).toBe(2)
  expect((await db.entries.get([date,first.foodId]))?.missing).toEqual(['f','c'])
  await deleteManualEntry(date,first.foodId)
  await deleteManualEntry(date,first.foodId)
  expect(await db.entries.toArray()).toEqual([second])
  expect(await db.days.get(date)).toEqual(day)
  await expect(saveManualEntry(date,'料理',{},first.foodId)).rejects.toThrow('見つかりません')
})
it('通常食品・セットと共存し、専用記録に数量操作を適用できない',async()=>{
  const food:Food={id:'egg',name:'卵',unit:'1個',weight:0,image:'',nutrition:{kcal:75,p:6,f:5,c:1},input:{kcal:75,p:6,f:5,c:1},favorite:false,archived:false,order:0,mode:'unit'}
  await db.foods.add(food)
  await changeQuantities(date,[{id:food.id,count:2}],'set')
  const manual=await saveManualEntry(date,'丼',{kcal:600,p:20,f:15,c:90})
  await expect(changeQuantities(date,[{id:manual.foodId,count:-1}])).rejects.toThrow('自由入力')
  expect(totals(await db.entries.toArray())).toEqual({kcal:750,p:32,f:25,c:92})
  expect(mealRanking(await db.entries.toArray(),'kcal')[0].entry.foodId).toBe(manual.foodId)
  await deleteManualEntry(date,manual.foodId)
  expect(await db.foods.get(food.id)).toEqual(food)
  expect(totals(await db.entries.toArray()).kcal).toBe(150)
})
it('日付変更・再起動・過去編集後も完了状態と日別の記録を維持する',async()=>{
  const entry=await saveManualEntry(date,'夕食',{kcal:500})
  vi.setSystemTime(new Date('2026-11-24T00:00:01+09:00'))
  await refreshDayStates();await refreshDayStates()
  expect((await db.days.get(date))?.completed).toBe(true)
  expect(await db.entries.where('date').equals('2026-11-24').count()).toBe(0)
  await saveManualEntry(date,'夕食修正',{kcal:510},entry.foodId)
  expect((await db.days.get(date))?.completed).toBe(true)
  db.close();await db.open()
  expect((await db.entries.get([date,entry.foodId]))?.nutrition.kcal).toBe(510)
  expect(await db.days.count()).toBe(1)
})
it('週間・月間集計は未記録日を作らず、過去の目標値を維持する',async()=>{
  await db.days.put({date:'2026-11-22',kind:'training',completed:true,goals:initialGoals})
  await saveManualEntry('2026-11-22','料理',{kcal:99.5,p:4.5})
  const rows=summarize(await db.days.toArray(),await db.entries.toArray(),['2026-11-21','2026-11-22',date])
  expect(rows).toHaveLength(1)
  expect(rows[0]).toMatchObject({total:{kcal:99.5,p:4.5,f:0,c:0},completed:true,goals:initialGoals})
})
it('JSONとクラウド復元は自由入力・未入力情報を損なわず再保存できる',async()=>{
  const entry=await saveManualEntry(date,'鍋',{kcal:250,p:0})
  const original=await snapshot()
  const json=JSON.parse(JSON.stringify(original))
  expect(validateBackup(json).entries).toEqual([entry])
  await deleteManualEntry(date,entry.foodId)
  await restore(json)
  expect((await snapshot()).entries).toEqual([entry])
  await restoreCloudBackup(json,'manual-test-recovery')
  expect((await snapshot()).entries).toEqual([entry])
})
it('従来の参照検証を維持し、不正な自由入力メタデータを復元しない',async()=>{
  await saveManualEntry(date,'料理',{})
  const data=JSON.parse(JSON.stringify(await snapshot()))
  for(const patch of [{source:undefined},{count:2},{unit:'1個'},{missing:['p','p']},{missing:['x']},{source:'other'},{nutrition:{kcal:0,p:1,f:0,c:0}}]) {
    const invalid=structuredClone(data);Object.assign(invalid.entries[0],patch)
    expect(()=>validateBackup(invalid)).toThrow()
  }
  expect(await db.entries.count()).toBe(1)
})
it('MarkdownとRPC既存6フィールドで未入力を明示し、栄養成分0と区別する',async()=>{
  const entry=await saveManualEntry(date,'手作り料理',{kcal:120,p:0})
  const projected=analysisEntry(entry)
  expect(Object.keys(projected).sort()).toEqual(['date','foodId','name','unit','count','nutrition'].sort())
  expect(projected.unit).toContain('未入力：脂質・炭水化物')
  expect(projected.unit.length).toBeLessThanOrEqual(80)
  const allBlank=analysisEntry(await saveManualEntry(date,'料理',{}))
  expect(allBlank.unit.length).toBeLessThanOrEqual(80)
  expect(missingNutrition(entry)).not.toContain('タンパク質')
  expect(entryAmount(entry)).toBe('自由入力（食べた分）')
  const report=createReport(reportRows([date],await db.days.toArray(),await db.entries.toArray()),new Date()).text
  expect(report).toContain('未入力：脂質・炭水化物（集計上0）')
  expect(report).not.toContain(entry.foodId)
})
it('追加・編集・削除・復元で同期世代を進め確認済み状態を無効化する',async()=>{
  await db.cloudLocal.put({key:'analysis:diet:user',value:{confirmedAt:'saved',weekEnd:'2026-11-22',enabled:true}})
  const generation=async()=>(await db.cloudLocal.get('analysis-generation'))?.value
  const entry=await saveManualEntry(date,'料理',{})
  expect(await generation()).toBe(1)
  expect((await db.cloudLocal.get('analysis:diet:user'))?.value).toMatchObject({confirmedAt:undefined,weekEnd:undefined,needsResync:true,enabled:true})
  await saveManualEntry(date,'料理修正',{},entry.foodId);expect(await generation()).toBe(2)
  const backup=await snapshot()
  await deleteManualEntry(date,entry.foodId);expect(await generation()).toBe(3)
  await restore(backup);expect(await generation()).toBe(4)
})
