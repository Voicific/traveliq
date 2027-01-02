// Admin-triggered staging worker. No client recipient/template/lead data.
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.49.4';
const project = Deno.env.get('SUPABASE_URL') ?? '';
const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
const anonKey = Deno.env.get('SUPABASE_ANON_KEY') ?? '';
const origin = Deno.env.get('LEAD_NOTIFY_ALLOWED_ORIGIN') ?? '';
const sender = Deno.env.get('LEAD_NOTIFY_FROM') ?? '';
const recipient = Deno.env.get('LEAD_NOTIFY_TO') ?? '';
const apiKey = Deno.env.get('LEAD_NOTIFY_RESEND_KEY') ?? '';
const staging = project === 'https://jypnckfhkumvxitnoxjd.supabase.co' && origin === 'https://traveliq-fixes-preview.flowybun138.chatgpt.site' && /@staging-mail\.traveliq\.biz$/.test(sender);
Deno.serve(async req => {
 const headers = {'Access-Control-Allow-Origin':origin,'Access-Control-Allow-Headers':'authorization, apikey, content-type, x-client-info','Access-Control-Allow-Methods':'POST, OPTIONS','Cache-Control':'no-store','Content-Type':'application/json'};
 const reply=(status:number,body:unknown)=>new Response(JSON.stringify(body),{status,headers});
 if (!staging || req.headers.get('origin')!==origin) return reply(403,{ok:false});
 if(req.method==='OPTIONS')return new Response(null,{status:204,headers});
 if(req.method!=='POST'||!serviceKey||!anonKey||!apiKey||!sender||!recipient)return reply(503,{ok:false});
 const token=req.headers.get('Authorization');
 if (!token?.startsWith('Bearer ')) return reply(401,{ok:false});
 const caller=createClient(project,anonKey,{global:{headers:{Authorization:token}},auth:{persistSession:false,autoRefreshToken:false}});
 const {data:user,error:ue}=await caller.auth.getUser(token.slice(7));
 if(ue||!user.user?.email_confirmed_at)return reply(401,{ok:false});
 const {data:isAdmin,error:ae}=await caller.rpc('is_admin');
 if(ae||isAdmin!==true)return reply(403,{ok:false});
 const db=createClient(project,serviceKey,{auth:{persistSession:false,autoRefreshToken:false}});
 const {data:rows,error}=await db.rpc('claim_lead_notification');
 if(error)return reply(500,{ok:false});
 if(!rows?.length)return reply(200,{ok:true,processed:0});
 const row=rows[0];
 let state='retry',providerId:null|string=null,errorCode:null|string='network';
 try{
   const res=await fetch('https://api.resend.com/emails',{method:'POST',headers:{Authorization:'Bearer '+apiKey,'Content-Type':'application/json','Idempotency-Key':'traveliq-staging-lead/'+row.lead_id},body:JSON.stringify({from:sender,to:[recipient],subject:'[TravelIQ STAGING] '+row.lead_type+' '+row.lead_id,text:'A synthetic staging enquiry was recorded. Reference: '+row.lead_id+'. Sign into the private TravelIQ admin dashboard to review. No contact details are included in this email.'}),signal:AbortSignal.timeout(20000)});
   const data=await res.json();
   if(res.ok&&typeof data.id==='string'){state='sent';providerId=data.id;errorCode=null;}
   else if(res.status!==429&&res.status!==409&&res.status<500){state='needs_review';errorCode='provider_'+res.status;}
   else errorCode='provider_'+res.status;
 }catch{/* Ambiguous provider outcome; retry with same stable key before expiry. */}
 const result=await db.rpc('finish_lead_notification',{p_id:row.lead_id,p_lease:row.lease_token,p_status:state,p_provider_id:providerId,p_error:errorCode});
 if(result.error||result.data!==true)return reply(500,{ok:false});
 return reply(200,{ok:true,processed:1,state});
});
