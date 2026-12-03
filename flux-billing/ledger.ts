import {AsyncLocalStorage} from 'node:async_hooks';
import {createHmac,randomUUID} from 'node:crypto';
import {CREDITS_PER_USD,creditsOf} from './pricing.js';
export class BillingError extends Error{status:number;code='FLUX_BILLING';constructor(status:number,message:string){super(message);this.status=status;}}
type Scope={app:string;feature:string;uid?:string;balance?:number;platform?:boolean;failure?:unknown;};
export const billingScope=new AsyncLocalStorage<Scope>();
type Rest=(path:string,init?:RequestInit)=>Promise<Response>;
let restOverride:Rest|undefined;
export function configureBilling(rest:Rest){restOverride=rest;}
export function billingContext(){return billingScope.getStore();}
export function bindBillingUser(uid:string){const s=billingContext();if(s)s.uid=uid;}
export const billingId=()=>randomUUID();
export function inBilling<T>(app:string,feature:string,fn:()=>T,uid?:string){return billingScope.run({app,feature,uid},fn);}
export function billingMiddleware(app:string,session?:(cookie:string)=>any){return(req:any,res:any,next:any)=>inBilling(app,String(req.path||req.url).split('?')[0],()=>{
 const s=session?.(req.headers.cookie||'');if(s&&!s.guest)bindBillingUser(s.uid);
 const json=res.json.bind(res);res.json=(body:any)=>{const ctx=billingContext();if(ctx?.failure instanceof BillingError&&res.statusCode>=400)res.status(ctx.failure.status);return json(body&&typeof body==='object'&&!Array.isArray(body)?{...body,...publicBilling()}:body);};
 next();
});}
function bearer(){
 if(process.env.SUPABASE_SERVICE_ROLE_KEY)return process.env.SUPABASE_SERVICE_ROLE_KEY;
 const secret=process.env.SUPABASE_JWT_SECRET;
 if(!secret)throw new BillingError(503,'AI billing is not configured. No model request was sent.');
 const enc=(o:any)=>Buffer.from(JSON.stringify(o)).toString('base64url'),now=Math.floor(Date.now()/1000),body=enc({alg:'HS256',typ:'JWT'})+'.'+enc({role:'service_role',iat:now,exp:now+300});
 return body+'.'+createHmac('sha256',secret.trim().replace(/^["']|["']$/g,'')).update(body).digest('base64url');
}
async function rest(path:string,init:RequestInit={}){
 if(restOverride)return restOverride(path,init);
 const key=bearer();return fetch((process.env.SUPABASE_URL||process.env.FLUX_SUPABASE_URL||'https://epcfxdvietzwyzccusyt.supabase.co')+'/rest/v1/'+path,{...init,headers:{apikey:process.env.SUPABASE_ANON_KEY||process.env.FLUX_SUPABASE_ANON_KEY||key,Authorization:`Bearer ${key}`,'Content-Type':'application/json',...init.headers}});
}
export async function rpc(name:string,body:Record<string,unknown>){
 let last:unknown;
 for(let i=0;i<3;i++)try{
  const r=await rest('rpc/flux_billing_'+name,{method:'POST',body:JSON.stringify(body)});
  if(!r.ok){const text=await r.text();throw new BillingError(/insufficient/i.test(text)?402:503,/insufficient/i.test(text)?'Insufficient Flux Tokens for this AI request.':'The AI cost ledger could not be confirmed. Please retry later.');}
  return await r.json();
 }catch(e){last=e;if(e instanceof BillingError&&e.status===402){const s=billingContext();if(s)s.failure=e;throw e;}}
 const failure=last instanceof BillingError?last:new BillingError(503,'The AI cost ledger could not be confirmed. Please retry later.');
 const s=billingContext();if(s)s.failure=failure;throw failure;
}
export async function reserve(id:string,model:string,amount:number){
 const s=billingContext();if(!s)throw new BillingError(503,'Missing server billing context. No model request was sent.');
 const result=await rpc('reserve',{p_id:id,p_uid:s.uid||null,p_app:s.app,p_feature:s.feature,p_model:model,p_reserved:amount});
 if(Number.isFinite(Number(result.tokens)))s.balance=Number(result.tokens);return result;
}
export async function settle(id:string,details:Record<string,unknown>){
 const result=await rpc('settle',{p_id:id,p_details:details});
 const s=billingContext();if(s&&result.tokens!=null)s.balance=Number(result.tokens);
 return result;
}
export async function wallet(uid:string){return rpc('wallet',{p_uid:uid});}
export async function history(uid:string){const response=await rest(`flux_ai_calls?select=id,app,feature,model,state,charged_nanos,created_at,details&uid=eq.${encodeURIComponent(uid)}&order=created_at.desc&limit=20`);if(!response.ok)throw new BillingError(503,'Usage receipts are unavailable.');return response.json();}
export const publicBilling=()=>{const s=billingContext();return s?.balance==null?{}:{tokens:s.balance,billing:{creditsPerUsd:CREDITS_PER_USD,basis:'provider-usage',pendingInvoiceAdjustments:true}};};
/** Legacy callers only refresh balance. Client-provided costs never debit money. */
export async function legacyBalance(uid:string){bindBillingUser(uid);const result=await wallet(uid);return Number(result.tokens);}
export {creditsOf};
