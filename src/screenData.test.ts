import 'fake-indexeddb/auto'
import {expect,it} from 'vitest'
import {readMeals} from './screenData'
import {db,initialGoals,shift,totals,snapshot,summarize,changeQuantities} from './model'
it.each([[100,365],[500,1095]])('食品%i件・%i日分で日別取得と従来の集計が一致する',async(size,length)=>{
  await db.transaction('rw',db.tables,async()=>{for(const t of db.tables)await t.clear()})
  const date='2026-01-01'
  const nutrition={kcal:71,p:6.1,f:5,c:1}
  const foods=Array.from({length:size},(_,i)=>({id:String(i),name:'食品'+i,unit:'個',nutrition,input:nutrition,weight:0,image:'data:image/png;base64,'+'A'.repeat(16000),order:i,mode:'unit' as const,favorite:false,archived:false}))
  await db.foods.bulkAdd(foods)
  await db.sets.bulkAdd(foods.map(f=>({id:f.id,name:f.name,items:[{id:f.id,count:1}]})))
  const dates=Array.from({length},(_,i)=>shift(date,-i))
  await db.days.bulkAdd(dates.map(date=>({date,kind:'rest' as const,completed:true,goals:initialGoals})))
  await db.entries.bulkAdd(dates.flatMap(date=>foods.slice(0,10).map(f=>({date,foodId:f.id,name:f.name,unit:f.unit,count:1,nutrition}))))
  const start=performance.now()
  const full=await snapshot()
  const mid=performance.now()
  const daily=await readMeals(date)
  console.log(size,length,'snapshot ms',mid-start,'daily ms',performance.now()-mid)
  expect(daily.entries).toEqual(full.entries.filter(e=>e.date===date))
  const month=dates.slice(0,31)
  expect(summarize(full.days,full.entries,month).map(row=>row.total)).toEqual(month.map(d=>totals(full.entries.filter(e=>e.date===d))))
  await Promise.all(Array.from({length:25},()=>changeQuantities(date,[{id:'0',count:1}])))
  expect((await db.entries.get([date,'0']))?.count).toBe(26)
},20000)
