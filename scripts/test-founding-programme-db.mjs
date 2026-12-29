// Isolated database regression. Install @electric-sql/pglite@0.3.15 outside
// the checkout, set PGLITE_MODULE to its dist/index.js file, then run this script.
// No Supabase connection, emails, vouchers or payment services are used.
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';
const { PGlite } = await import(process.env.PGLITE_MODULE ? pathToFileURL(resolve(process.env.PGLITE_MODULE)).href : '@electric-sql/pglite');
import {readFile,readdir} from 'node:fs/promises';
const db=new PGlite();
await db.exec(`create role anon; create role authenticated; create schema auth;
create table auth.users(id uuid primary key,email text,email_confirmed_at timestamptz,raw_user_meta_data jsonb default '{}');
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
grant usage on schema auth,public to anon,authenticated;
grant execute on function auth.uid() to anon,authenticated;
alter default privileges in schema public grant all on tables to anon,authenticated;
`);
const base=new URL('../supabase/migrations/',import.meta.url).pathname;
for (const f of (await readdir(base)).filter(x=>x.endsWith('.sql')).sort()) {
 try {await db.exec(await readFile(base+f,'utf8'));console.log('PASS migration',f)}catch(e){console.log('FAIL',f,e.message);throw e}
}
const a='00000000-0000-4000-8000-000000000001';
const users=Array.from({length:6},(_,i)=>'00000000-0000-4000-8000-00000000000'+(i+2));
for (const [id,email] of [[a,'admin@example.invalid'],...users.map((u,i)=>[u,'beta'+i+'@example.invalid'])]){
 await db.query("insert into auth.users(id,email,email_confirmed_at) values($1,$2,now())",[id,email]);
}
await db.query("update profiles set role='admin' where id=$1",[a]);
const asUser=async (id,sql,args=[])=>{await db.exec("set role authenticated");try{await db.query("select set_config('request.jwt.claim.sub',$1,false)",[id]);return await db.query(sql,args)}finally{await db.exec("reset role")}};
const bad=async (fn,tag)=>{try{await fn();throw new Error("Not blocked: "+tag)}catch(e){if(e.message.startsWith('Not blocked'))throw e; console.log('PASS blocked',tag)}};
for(const u of users)await asUser(u,"select apply_founding_beta('Tester','Agency','Agent','UK','Amazon',false,true)");
const rows=(await db.query('select id,user_id from beta_applications order by created_at')).rows;
await bad(()=>asUser(users[0],"select manage_beta($1,'select')",[rows[0].id]),'nonadmin select');
for(const row of rows.slice(0,5))await asUser(a,"select manage_beta($1,'select')",[row.id]);
await bad(()=>asUser(a,"select manage_beta($1,'select')",[rows[5].id]),'sixth slot');
let own=(await asUser(rows[0].user_id,"select id from beta_applications")).rows;
if(own.length!==1)throw Error('Cross-tenant read');
await asUser(rows[0].user_id,"select submit_beta_feedback($1)",[JSON.stringify({tasks:'complete',experience:'synthetic test experience completed',issues:'none',rating:'4'})]);
await asUser(a,"select manage_beta($1,'complete')",[rows[0].id]);
await asUser(a,"select manage_beta($1,'voucher_sent')",[rows[0].id]);
await db.query('delete from auth.users where id=$1',[rows[0].user_id]);
await bad(()=>asUser(a,"select manage_beta($1,'select')",[rows[5].id]),'sixth slot after user removal');
console.log('PASS beta workflow and RLS');
let perms=(await db.query("select has_function_privilege('anon','public.accept_affiliate_application(uuid,text,text)','execute') as anon_accept,has_function_privilege('anon','public.record_affiliate_commission(uuid,text,text,numeric,date)','execute') as anon_record,has_function_privilege('authenticated','public.record_affiliate_commission(uuid,text,text,numeric,date)','execute') as auth_record")).rows;
console.log(perms); if(Object.values(perms[0]).some(Boolean))throw Error('Legacy function still public');
const aff=users[1], supplier=users[2], other=users[3];
const em=(await db.query('select email from auth.users where id=$1',[aff])).rows[0].email;
const appl=(await db.query("insert into affiliate_applications(first_name,last_name,email,country,role,experience,terms_version) values('Test','Affiliate',$1,'UK','Agent','Synthetic','founding-v1') returning id",[em])).rows[0].id;
await bad(()=>asUser(other,"select accept_affiliate_application($1,'TEST-001',null)",[appl]),'nonadmin affiliate acceptance');
await asUser(a,"select accept_affiliate_application($1,'TEST-001',null)",[appl]);
await asUser(other,"select claim_affiliate_profile()");
const others=(await asUser(other,'select id from affiliate_profiles')).rows;
if(others.length)throw Error('Mismatched affiliate claimed');
await asUser(aff,"select claim_affiliate_profile()");
const profile=(await asUser(aff,'select id,commission_rate from affiliate_profiles')).rows[0];
if(!profile||Number(profile.commission_rate)!==20)throw Error('Wrong affiliate rate/claim');
await bad(()=>asUser(aff,"select submit_supplier_referral('TEST-001','Company','Name','hotel')"),'self-referral');
await asUser(supplier,"select submit_supplier_referral('TEST-001','Company','Name','hotel')");
await bad(()=>asUser(supplier,"select submit_supplier_referral('TEST-001','Company','Name','hotel')"),'duplicate referral');
const intro=(await asUser(a,'select id from affiliate_introductions')).rows[0].id;
await bad(()=>asUser(a,"select record_confirmed_affiliate_payment($1,'receipt1',299,now())",[intro]),'unsigned receipt');
await asUser(a,"update affiliate_introductions set status='signed',subscription_type='monthly' where id=$1",[intro]);
await bad(()=>asUser(other,"select record_confirmed_affiliate_payment($1,'receipt1',299,now())",[intro]),'nonadmin receipt');
const pay=(await asUser(a,"select record_confirmed_affiliate_payment($1,'receipt1',299,now()) as id",[intro])).rows[0].id;
await bad(()=>asUser(a,"select record_confirmed_affiliate_payment($1,'receipt1',299,now())",[intro]),'duplicate invoice');
await bad(()=>asUser(a,"update affiliate_commissions set status='approved' where id=$1",[pay]),'hold');
const c=(await asUser(aff,'select commission_amount from affiliate_commissions')).rows[0];
if(Number(c.commission_amount)!==59.8)throw Error('Wrong monthly commission');
await asUser(a,"update affiliate_introductions set subscription_type='annual' where id=$1",[intro]);
const yr=(await asUser(a,"select record_confirmed_affiliate_payment($1,'receipt2',3588,now()-interval '31 days') as id",[intro])).rows[0].id;
await asUser(a,"update affiliate_commissions set status='approved' where id=$1",[yr]);
await bad(()=>asUser(a,"update affiliate_commissions set status='paid' where id=$1",[yr]),'missing payout evidence');
await asUser(a,"update affiliate_commissions set status='paid',payment_reference='TEST-PAYOUT-ONLY',paid_at=now() where id=$1",[yr]);
const yearly=(await asUser(aff,"select commission_amount from affiliate_commissions where id=$1",[yr])).rows[0];
if(Number(yearly.commission_amount)!==717.6)throw Error('Wrong annual commission');
console.log('PASS affiliate verification, referral, 20% monthly and annual calculation, holds and manual payout controls');
await db.close();
