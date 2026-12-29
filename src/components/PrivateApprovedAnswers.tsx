import React,{useEffect,useState} from 'react';
import {supabase} from '../lib/supabase';
type Answer={id:string;question:string;answer:string;source_label:string;approved:boolean};
export default function PrivateApprovedAnswers({supplierId}:{supplierId:string}){
 const [rows,setRows]=useState<Answer[]>([]),[note,setNote]=useState(''),[result,setResult]=useState(''),[busy,setBusy]=useState(false);
 const load=async()=>{const {data,error}=await supabase.from('supplier_approved_answers').select('id,question,answer,source_label,approved').eq('supplier_id',supplierId);setRows((data??[]) as Answer[]);if(error)setNote(error.message);};
 useEffect(()=>{setRows([]);setResult('');void load();},[supplierId]);
 const add=async(e:React.FormEvent<HTMLFormElement>)=>{e.preventDefault();const form=e.currentTarget,d=new FormData(form);setBusy(true);const {error}=await supabase.from('supplier_approved_answers').insert({supplier_id:supplierId,question:d.get('question'),answer:d.get('answer'),source_label:d.get('source'),approved:false});setNote(error?.message||'Draft saved, not available to retrieval until approved.');if(!error){form.reset();await load();}setBusy(false);};
 const toggle=async(row:Answer)=>{setBusy(true);const {error}=await supabase.from('supplier_approved_answers').update({approved:!row.approved}).eq('supplier_id',supplierId).eq('id',row.id);setNote(error?.message||'Saved');await load();setBusy(false);};
 const test=async(e:React.FormEvent<HTMLFormElement>)=>{e.preventDefault();setResult('');const d=new FormData(e.currentTarget);const {data,error}=await supabase.rpc('preview_approved_supplier_answer',{p_supplier:supplierId,p_question:d.get('question')});setResult(error?.message|| (data?.handoff?'No approved exact answer. Refer to a human.':String(data?.answer||'')+' · Source: '+String(data?.source||'')));};
 const field='block w-full p-3 rounded bg-slate-900 border border-cyan-400/20 text-white';
 return <section className="mt-6 bg-[#0f1c2e] border border-cyan-400/20 rounded-xl p-6 space-y-4">
 <h2 className="font-bold text-xl">Private approved-answer test</h2><p className="text-sm text-gray-300">Internal owner-only exact-match lookup, not a live AI or voice integration. Use fictional or public information during beta. Other suppliers and ordinary travel agents cannot access the test. Answers have no effect on a live assistant.</p>
 <form onSubmit={add} className="space-y-2"><label className="block">Question<input className={field} name="question" required maxLength={500}/></label><label className="block">Draft answer<textarea className={field} name="answer" required maxLength={3000}/></label><label className="block">Source and effective date<input className={field} name="source" required maxLength={200}/></label><button className="bg-cyan-500 rounded p-2" disabled={busy}>Save draft</button></form>
 <p role="status">{note}</p>{rows.map(row=><div key={row.id} className="border border-slate-600 p-3 rounded"><p className="font-bold">{row.question}</p><p>{row.answer}</p><p className="text-xs">{row.source_label} · {row.approved?'Approved':'Draft'}</p><button onClick={()=>void toggle(row)} disabled={busy} className="underline text-cyan-300">{row.approved?'Revoke approval':'Approve for internal test'}</button></div>)}
 <form onSubmit={test} className="space-y-2"><label className="block">Test exact question<input className={field} name="question" maxLength={500} required/></label><button className="bg-slate-700 rounded p-2">Test retrieval</button></form>
 <p role="status" className="whitespace-pre-wrap">{result}</p></section>;
}
