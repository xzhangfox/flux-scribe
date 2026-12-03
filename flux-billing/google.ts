import {GoogleGenAI as Base} from '@google/genai';
import {billingContext,billingId,reserve,settle,BillingError} from './ledger.js';
import {googleUsage,priceUsage,rateFor,PRICE_VERSION} from './pricing.js';
import {APP_CONFIG} from './app.js';
export * from '@google/genai';
/** Intercept each provider attempt, including retries, fallback, blocked output
 * and streams. Parsing happens afterwards, so malformed JSON is still measured. */
export class GoogleGenAI extends Base{
 constructor(options:ConstructorParameters<typeof Base>[0]){
  super(options);
  const generate=this.models.generateContent.bind(this.models),stream=this.models.generateContentStream.bind(this.models),count=this.models.countTokens.bind(this.models);
  const prepare=async(params:any)=>{
   const s=billingContext();if(!s)throw new BillingError(503,'AI request has no billing context.');
   if(!s.uid&&!APP_CONFIG.platform)throw new BillingError(401,'Sign in before using AI.');
   const model=String(params.model),id=billingId();rateFor(model);
   // countTokens is free and is never itself billed. Reserve a bounded output
   // budget; cached inputs conservatively reserve at the uncached rate.
   // Developer API countTokens rejects the SDK's systemInstruction/tools
   // config fields (they are Vertex-only). Count multimedia contents normally;
   // use a conservative UTF-8 byte bound for textual framing in the reservation.
   // The final debit always uses the actual GenerateContent usageMetadata.
   const counted=await count({model,contents:params.contents,config:{abortSignal:params.config?.abortSignal}} as any);
   if(params.config?.abortSignal?.aborted)throw Object.assign(new Error('Request stopped before generation.'),{name:'AbortError'});
   const framing=JSON.stringify({systemInstruction:params.config?.systemInstruction,tools:params.config?.tools,responseSchema:params.config?.responseSchema});
   const input=Math.max(0,counted.totalTokens||0)+Buffer.byteLength(framing,'utf8')+128,max=params.config?.maxOutputTokens??8192;
   if(!Number.isFinite(max)||max<1||max>65536)throw new BillingError(400,'Invalid AI output budget.');
   const high=rateFor(model,input),amount=Math.ceil((input*Math.max(high.input,high.audio??0)+max*high.output)*1000);
   await reserve(id,model,amount);
   // A browser-supplied config must never redirect a server API key, replace
   // authorization headers, or silently change retry behavior.
   const timeout=Number(params.config?.httpOptions?.timeout);
   return {id,params:{...params,config:{...params.config,maxOutputTokens:max,httpOptions:{...(Number.isFinite(timeout)?{timeout:Math.min(300000,Math.max(1000,timeout))}:{}),retryOptions:{attempts:1}}}},started:Date.now()};
  };
  const finish=async(call:any,response:any,outcome:string,error?:any)=>{
   const usage=googleUsage(response?.usageMetadata,response);let cost:ReturnType<typeof priceUsage>|null=null;
   const actualModel=response?.modelVersion||String(call.params.model);
   try{if(usage)cost=priceUsage(actualModel,usage);}catch{/* Unrecognized provider model: reconcile; never guess its price. */}
   return settle(call.id,{provider:'google',providerResponseId:response?.responseId||null,actualModel,usage,tokenNanos:cost?.tokenNanos??null,toolListNanos:cost?.toolListNanos??0,rate:cost?.rate,priceVersion:PRICE_VERSION,outcome,httpStatus:typeof error?.status==='number'?error.status:null,ms:Date.now()-call.started});
  };
  (this.models as any).generateContent=async(params:any)=>{
   const call=await prepare(params);let response:any;
   try{response=await generate(call.params);}catch(e){await finish(call,null,'failed',e);throw e;}
   await finish(call,response,'ok');return response;
  };
  (this.models as any).generateContentStream=async(params:any)=>{
   const call=await prepare(params);let source:AsyncGenerator<any>;
   try{source=await stream(call.params) as AsyncGenerator<any>;}catch(e){await finish(call,null,'failed',e);throw e;}
   return (async function*(){let last:any,outcome='stopped';try{for await(const chunk of source){if(chunk.usageMetadata)last=chunk;yield chunk;}outcome='ok';}catch(e){outcome='failed';throw e;}finally{try{await source.return?.(undefined);}finally{await finish(call,last,outcome);}}})();
  };
 }
}
