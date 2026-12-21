import {requireUser} from '../_lib/auth.js';
import {handleBilling} from '../../flux-billing/ledger.js';
export async function POST(req:Request){try{return (await handleBilling(req,requireUser(req).uid))!;}catch(e:any){return Response.json({error:e.message},{status:e.status||503});}}
