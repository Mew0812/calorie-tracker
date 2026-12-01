import { useEffect, useRef, useState, type FormEvent } from 'react'
import { Plus, Trash2, Pencil } from 'lucide-react'
import { deleteManualEntry, fmt, labels, nutrients, saveManualEntry, units, type Entry } from './model'
import { maxNutrientInput, nutritionDraft, parseOptionalNutrition } from './nutritionInput'
import { missingNutrition } from './entryDisplay'

export default function ManualEntries({date,entries,onDirty}:{date:string;entries:Entry[];onDirty:(dirty:boolean)=>void}) {
  const [open,setOpen]=useState(false)
  const [editing,setEditing]=useState<string>()
  const [name,setName]=useState('')
  const [draft,setDraft]=useState(nutritionDraft)
  const [error,setError]=useState('')
  const [busy,setBusy]=useState(false)
  const lock=useRef(false)
  useEffect(()=>{onDirty(open);return()=>onDirty(false)},[open,onDirty])
  const reset=()=>{setOpen(false);setEditing(undefined);setName('');setDraft(nutritionDraft());setError('')}
  const edit=(entry?:Entry)=>{
    if(lock.current)return
    setEditing(entry?.foodId);setName(entry?.name??'')
    const next=nutritionDraft(entry?.nutrition)
    entry?.missing?.forEach(key=>{next[key]=''})
    setDraft(next);setError('');setOpen(true)
  }
  const perform=async(action:()=>Promise<unknown>)=>{
    if(lock.current)return
    lock.current=true;setBusy(true);setError('')
    try{await action()}catch(e){setError(e instanceof Error?e.message:String(e))}
    finally{lock.current=false;setBusy(false)}
  }
  const submit=(event:FormEvent)=>{
    event.preventDefault()
    const values=parseOptionalNutrition(draft)
    if(values===undefined){setError('栄養成分は0以上1,000,000以下の数値を入力してください。');return}
    void perform(async()=>{await saveManualEntry(date,name,values,editing);reset()})
  }
  return <section className="block manual-entries" aria-label="自由入力">
    <div className="section-title"><h2><Pencil size={18}/> 自由入力</h2><button className="icon" aria-label="自由入力を追加" disabled={busy} onClick={()=>edit()}><Plus/></button></div>
    {entries.map(entry=><article className="card manual-entry" key={entry.foodId}>
      <button className="manual-info" disabled={busy} onClick={()=>edit(entry)} aria-label={entry.name+'の自由入力を編集'}>
        <strong>{entry.name}</strong><span className="meal-nutrients">{nutrients.map(key=><span key={key}>{labels[key]} {fmt(entry.nutrition[key])} {units[key]}</span>)}</span>
      </button>
      <button className="icon danger" disabled={busy} aria-label={entry.name+'の自由入力を削除'} onClick={()=>void perform(async()=>{await deleteManualEntry(date,entry.foodId);if(editing===entry.foodId)reset()})}><Trash2 size={19}/></button>
    </article>)}
    {open&&<form className="card detail manual-form" aria-label={editing?'自由入力を編集':'自由入力を登録'} onSubmit={submit}>
      <label>食品名・料理名<input required maxLength={200} value={name} onChange={e=>setName(e.target.value)} disabled={busy}/></label>
      <div className="manual-fields">{nutrients.map(key=><label key={key}>{labels[key]}（{units[key]}）<input type="number" inputMode="decimal" min="0" max={maxNutrientInput} step="any" value={draft[key]} disabled={busy} onChange={e=>setDraft({...draft,[key]:e.target.value})}/></label>)}</div>
      <p className="muted">食べた分の合計を入力してください。空欄は未入力として保存し、集計では0として扱います。</p>
      {editing&&entries.find(entry=>entry.foodId===editing)&&missingNutrition(entries.find(entry=>entry.foodId===editing)!)&&<p className="muted">空欄に戻すと未入力として保存します。</p>}
      <div className="row"><button type="submit" className="primary" disabled={busy||!name.trim()}>{editing?'変更を保存':'追加'}</button><button type="button" disabled={busy} onClick={reset}>キャンセル</button></div>
    </form>}
    {error&&<p role="alert" className="danger">{error}</p>}
  </section>
}
