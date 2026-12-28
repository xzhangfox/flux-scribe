import { accountsVisible, allowListStatus, jwtSecretStatus, serviceRoleStatus } from '../_lib/auth.js'
import { allow, clientIp } from '../_lib/rateLimit.js'

// Configuration check, no secrets: can this server see Flux accounts, may
// anyone sign in, and are the AI and billing keys there? Open it as
// /api/auth/status after changing environment variables on Vercel.
export async function GET(req: Request): Promise<Response> {
  if (!allow(`status:${clientIp(req.headers)}`, 30, 15 * 60_000)) return Response.json({ error: 'Too many checks — try again later.' }, { status: 429 })
  const jwtSecret = jwtSecretStatus()
  const serviceRoleKey = serviceRoleStatus()
  const accounts = await accountsVisible()
  const billing = process.env.FLUX_BILLING_SERVICE_ROLE_KEY || serviceRoleKey === 'ok' || jwtSecret === 'ok' ? 'configured' : 'missing (AI calls are refused)'
  const diagnosis =
    accounts === 'visible'
      ? 'Sign-in is set up: this server can see Flux accounts.'
      : accounts === 'hidden'
        ? 'Every sign-in fails: the Flux database hides accounts from this server. Set SUPABASE_SERVICE_ROLE_KEY, or SUPABASE_JWT_SECRET to the legacy JWT secret of the Flux Supabase project (exactly, no quotes), then redeploy.'
        : `This server cannot read Flux accounts: ${accounts}.`
  return Response.json(
    {
      diagnosis,
      accounts,
      jwtSecret,
      serviceRoleKey,
      allowedAccounts: allowListStatus(),
      geminiKey: process.env.GEMINI_API_KEY ? 'set' : 'missing',
      sessionSecret: process.env.SCRIBE_SESSION_SECRET ? 'own secret' : process.env.GEMINI_API_KEY ? 'derived from GEMINI_API_KEY' : 'missing',
      billing,
    },
    { headers: { 'Cache-Control': 'no-store' } },
  )
}
