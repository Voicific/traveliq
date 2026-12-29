import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { supabase } from '../lib/supabase.ts';
import { useSupabaseAuth } from '../context/SupabaseAuthContext.tsx';
import { useUI } from '../context/UIContext.tsx';

const field = 'block w-full mt-1 rounded-lg bg-[#0a1628] border border-cyan-400/20 p-3 text-white';
const button = 'rounded-lg bg-gradient-to-r from-cyan-500 to-blue-600 px-5 py-3 text-white font-semibold disabled:opacity-50';
type Beta = { id:string; status:string; full_name:string; email:string; company:string; role:string; country:string; voucher_choice:string; reward_slot:number|null; affiliate_interest:boolean; feedback:Record<string,string>|null };
export const EmailAccess: React.FC<{ path:string }> = ({path}) => {
 const [email,setEmail]=useState(''), [message,setMessage]=useState(''), [busy,setBusy]=useState(false);
 const submit=async(e:React.FormEvent)=>{e.preventDefault();setBusy(true);setMessage('');
 const {error}=await supabase.auth.signInWithOtp({email,options:{emailRedirectTo:window.location.origin+path}});
 setMessage(error?error.message:'Check your email for your secure sign-in link.');setBusy(false);};
 return <form onSubmit={submit} className="space-y-4"><label>Work email<input className={field} type="email" required value={email} onChange={e=>setEmail(e.target.value)}/></label><button className={button} disabled={busy}>Send sign-in link</button><p role="status">{message}</p></form>;
};
const FoundingBetaPage: React.FC=()=>{
 const {user,isLoading}=useSupabaseAuth(); const {openVeeChat}=useUI();
 const [row,setRow]=useState<Beta|null>(null),[loading,setLoading]=useState(true),[message,setMessage]=useState(''),[busy,setBusy]=useState(false);
 const load=async()=>{if(!user){setLoading(false);return;}setLoading(true);const {data,error}=await supabase.from('beta_applications').select('*').eq('user_id',user.id).maybeSingle();setRow(data as Beta|null);setMessage(error?error.message:'');setLoading(false);};
 useEffect(()=>{setRow(null);void load();},[user?.id]);
 const apply=async(e:React.FormEvent<HTMLFormElement>)=>{e.preventDefault();const d=new FormData(e.currentTarget);setBusy(true);const {error}=await supabase.rpc('apply_founding_beta',{p_name:d.get('name'),p_company:d.get('company'),p_role:d.get('role'),p_country:d.get('country'),p_voucher:d.get('voucher'),p_affiliate:d.has('affiliate'),p_terms:d.has('terms')});setBusy(false);if(error)setMessage(error.message);else await load();};
 const feedback=async(e:React.FormEvent<HTMLFormElement>)=>{e.preventDefault();const d=new FormData(e.currentTarget);setBusy(true);const {error}=await supabase.rpc('submit_beta_feedback',{p_feedback:Object.fromEntries(d.entries())});setBusy(false);if(error)setMessage(error.message);else await load();};
 return <div className="min-h-screen bg-[#0a1628] px-5 py-16 text-gray-200"><div className="max-w-5xl mx-auto">
 <section className="grid md:grid-cols-2 gap-12 items-center mb-12">
 <div><p className="text-cyan-400 uppercase tracking-widest text-xs">TravelIQ Founding Five</p><h1 className="text-4xl md:text-5xl font-bold font-heading text-white my-4">Test the AI. Shape the future.</h1><p className="text-xl text-gray-300">Five selected travel professionals receive a £50 Amazon or One4all voucher after completing the beta and submitting honest feedback.</p><p className="mt-4">Allow approximately 40 minutes. No purchase, positive review or supplier referral required.</p><Link className="inline-block text-cyan-300 mt-4 underline" to="/affiliate-program">Optional, separate affiliate programme: 20% on eligible supplier payments after launch approval.</Link></div>
 <div className="rounded-2xl border border-cyan-400/20 bg-[#0f1c2e] p-6 flex gap-5 items-center"><img src="/imgs/vee-avatar.jpg" alt="Vee, TravelIQ AI assistant" className="w-28 h-28 rounded-full object-cover"/><div><h2 className="text-xl font-bold text-white">Meet Vee</h2><p className="text-sm text-gray-300 mt-2">Our AI Sales & Partnership Assistant. Explore the technology before applying.</p><button onClick={openVeeChat} className={button+' mt-4'}>Speak to Vee</button></div></div>
 </section>
 <section className="max-w-2xl rounded-2xl border border-cyan-400/20 p-6 md:p-8 bg-[#0f1c2e]"><h2 className="text-2xl font-bold text-white mb-5">{row?'Your beta application':'Apply for a beta place'}</h2>
 {isLoading||loading?<p>Loading…</p>:!user?<EmailAccess path="/beta"/>:row?<><p className="font-semibold text-cyan-300">Status: {row.status.replace(/_/g,' ')}</p>{row.reward_slot&&<p>Reward place {row.reward_slot} of 5 • £50 {row.voucher_choice}</p>}
 {row.status==='selected'&&<form onSubmit={feedback} className="space-y-4 mt-5"><h3 className="font-semibold">Your testing checklist</h3><ol className="list-decimal pl-5 space-y-2"><li>Explore TravelIQ and speak to Vee.</li><li>Open the <Link className="text-cyan-300 underline" to="/suppliers">supplier directory</Link> and ask at least three non-confidential industry questions.</li><li>Check answers against official supplier information where possible.</li></ol><label className="block"><input type="checkbox" name="tasks" value="complete" required/> I completed these tasks.</label><label className="block">Overall experience<select name="rating" className={field} required>{[1,2,3,4,5].map(n=><option key={n} value={n}>{n} / 5</option>)}</select></label><label className="block">What worked and what should change?<textarea className={field} name="experience" required minLength={20} maxLength={3000}/></label><label className="block">Issues or inaccurate answers (or none)<textarea name="issues" className={field} required minLength={3} maxLength={3000}/></label><label className="block">Suppliers you would like added<input name="suppliers" className={field} maxLength={300}/></label><p className="text-sm">Do not include passenger details, booking references or confidential supplier information.</p><button className={button} disabled={busy}>Submit feedback</button></form>}
 {row.status==='pending'&&<p className="mt-3">We review applications before allocating rewards. Registration alone does not reserve a voucher.</p>}
 {row.status==='feedback_received'&&<p className="mt-3">Thank you. Your feedback is awaiting completion review.</p>}
 {row.status==='completed'&&<p className="mt-3">Your reward is approved for manual fulfilment.</p>}
 {row.status==='voucher_sent'&&<p className="mt-3">Your voucher has been marked as sent. Check your work email.</p>}
 <Link className="inline-block mt-6 text-cyan-300 underline" to="/affiliate-program">Explore affiliate membership</Link></>:<form onSubmit={apply} className="space-y-4">
 <p className="text-sm">Signed in as {user.email}. Five paid places are confirmed individually; other applicants may be waitlisted.</p>
 {([['name','Full name',120],['company','Company / agency',160],['role','Travel industry role',120],['country','Country',80]] as const).map(([name,label,max])=><label className="block" key={name}>{label}<input className={field} name={name} required minLength={2} maxLength={max}/></label>)}
 <label className="block">Preferred voucher<select name="voucher" className={field}><option>Amazon</option><option>One4all</option></select></label>
 <label className="block"><input type="checkbox" name="affiliate"/> I'm interested in the optional affiliate programme.</label><label className="block"><input type="checkbox" name="terms" required/> I'm aged 18+, a UK travel professional, have permission where required and accept the <Link to="/programme-terms" className="text-cyan-300 underline">programme terms</Link> and <Link to="/privacy" className="text-cyan-300 underline">privacy policy</Link>.</label>
 <button disabled={busy} className={button}>Submit application</button></form>}
 <p role="status" className="mt-4 text-amber-200">{message}</p></section></div></div>;
};
export default FoundingBetaPage;
export const BetaAdmin:React.FC=()=>{
 const [rows,setRows]=useState<Beta[]>([]),[allocated,setAllocated]=useState<number|null>(null),[message,setMessage]=useState(''),[busy,setBusy]=useState(false);
 const reload=async()=>{const {data,error}=await supabase.from('beta_applications').select('*').order('created_at');setRows((data??[]) as Beta[]);const {count,error:slotError}=await supabase.from('beta_reward_allocations').select('reward_slot',{count:'exact',head:true});setAllocated(slotError?null:count);if(error||slotError)setMessage((error||slotError)!.message);};
 useEffect(()=>{void reload();},[]);
 const act=async(id:string,action:string)=>{setBusy(true);const {error}=await supabase.rpc('manage_beta',{p_id:id,p_action:action});setMessage(error?error.message:'Saved.');await reload();setBusy(false);};
 return <div className="space-y-4 text-gray-200"><h2 className="text-xl font-bold">Founding Five: {allocated===null?'Unknown':allocated+'/5 allocated (£'+allocated*50+')'}</h2><p>Confirm identity and eligibility before selecting. Complete only after verifying the approximately 40-minute testing tasks and honest feedback. Supplier referrals are not required; mark sent only after delivering the voucher manually.</p><p role="status">{message}</p>{rows.length===0&&<p>No applications.</p>}{rows.map(r=><article key={r.id} className="rounded-xl bg-[#0f1c2e] border border-cyan-400/20 p-4"><h3 className="font-bold">{r.full_name} • {r.company}</h3><p>{r.email} • {r.role} • {r.country}</p><p>{r.status} • {r.voucher_choice} • {r.affiliate_interest?'Interested in affiliate membership':'No affiliate request'}</p>{r.feedback&&<dl className="my-3">{Object.entries(r.feedback).map(([k,v])=><div key={k}><dt className="font-semibold">{k}</dt><dd className="whitespace-pre-wrap">{String(v)}</dd></div>)}</dl>}<div className="flex flex-wrap gap-2 mt-3">{(r.status==='pending'?['select','waitlist','decline']:r.status==='waitlisted'?['select','decline']:r.status==='feedback_received'?['complete']:r.status==='completed'?['voucher_sent']:[]).map(a=><button key={a} className={button} disabled={busy} onClick={()=>void act(r.id,a)}>{a.replace(/_/g,' ')}</button>)}</div></article>)}</div>;
};
