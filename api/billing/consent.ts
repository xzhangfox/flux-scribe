import { requireSession } from '../_lib/auth.js'
import { handleBilling } from '../../flux-billing/ledger.js'

// Accepting the AI usage policy (no AI call, so no AI allowance is used).
export async function POST(req: Request) {
  try {
    return (await handleBilling(req, requireSession(req).uid))!
  } catch (e: any) {
    return Response.json({ error: e.message }, { status: e.status || 503 })
  }
}
