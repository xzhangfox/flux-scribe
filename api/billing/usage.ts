import {requireUser} from '../_lib/auth.js';
import {wallet,history} from '../../flux-billing/ledger.js';
export async function GET(req:Request){try{const uid=requireUser(req).uid;return Response.json({...await wallet(uid),calls:await history(uid)});}catch(e:any){return Response.json({error:e.message},{status:e.status||503});}}
