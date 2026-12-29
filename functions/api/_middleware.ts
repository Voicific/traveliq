// Preview deployments must never inherit live provider or Sheets credentials.
// Only the canonical production hostname and production branch (when available)
// can pass through. No forwarded headers or client query flags enable live access.
export async function onRequest(context:{request:Request;env:{CF_PAGES_BRANCH?:string;TRAVELIQ_STAGING?:string};next:()=>Promise<Response>}):Promise<Response>{
 const hostname=new URL(context.request.url).hostname;
 const production=(hostname==='traveliq.biz'||hostname==='www.traveliq.biz') && (!context.env.CF_PAGES_BRANCH||context.env.CF_PAGES_BRANCH==='main') && context.env.TRAVELIQ_STAGING!=='true';
 if(!production)return new Response(JSON.stringify({error:'review_external_services_disabled'}),{status:503,headers:{'Content-Type':'application/json','Cache-Control':'no-store'}});
 // Never enable broad paid-provider routes by setting an inherited key. A future
 // reviewed scoped authentication/quota gateway must replace these endpoints.
 const path=new URL(context.request.url).pathname.toLowerCase();
 const allowed=new Set(['/api/admin-blog','/api/admin-blog/','/api/admin-leads','/api/admin-leads/']);
 if(!allowed.has(path))return new Response(JSON.stringify({error:'live_provider_services_disabled'}),{status:503,headers:{'Content-Type':'application/json','Cache-Control':'no-store'}});
 return context.next();
}
