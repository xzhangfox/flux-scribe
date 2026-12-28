import { requireSession } from '../_lib/auth.js'
import { history, wallet } from '../../flux-billing/ledger.js'

// The signed-in user's AI wallet and recent receipts (a read: no AI allowance is used).
export async function GET(req: Request) {
  try {
    const uid = requireSession(req).uid
    return Response.json({ ...(await wallet(uid)), calls: await history(uid) }, { headers: { 'Cache-Control': 'private, no-store' } })
  } catch (e: any) {
    return Response.json({ error: e.message }, { status: e.status || 503 })
  }
}
