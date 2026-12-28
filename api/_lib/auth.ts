import {bindBillingUser} from '../../flux-billing/ledger.js';
import { createHash, createHmac, scryptSync, timingSafeEqual } from 'node:crypto'
import { HttpError } from './gemini.js'
import { allow, clientIp } from './rateLimit.js'

// Who may spend the Gemini quota. Every AI endpoint calls requireUser()
// first; there is no other way in.
//
// Accounts are the existing Flux accounts (same email and password), but
// checked here on the server, never in the browser. Because anyone can
// register a Flux account, an account must also be on SCRIBE_ALLOWED_EMAILS
// (comma-separated, or "*" for every Flux account). Unset means nobody:
// the server fails closed. Flux's shared guest account is never accepted —
// Scribe's guest mode is a client-side demo that makes no API calls.
//
// A signed-in user gets an HttpOnly, HMAC-signed session cookie. The
// signing secret is SCRIBE_SESSION_SECRET, or, if that isn't set, derived
// from GEMINI_API_KEY (server-only either way).

const COOKIE = 'scribe_session'
const DAY = 24 * 3600

const FLUX_SUPABASE_URL = process.env.FLUX_SUPABASE_URL || 'https://epcfxdvietzwyzccusyt.supabase.co'
// Flux's public (anon) key — the same one its web app ships to every browser.
const FLUX_SUPABASE_KEY =
  process.env.FLUX_SUPABASE_ANON_KEY ||
  'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImVwY2Z4ZHZpZXR6d3l6Y2N1c3l0Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3NjkxMzE3NTAsImV4cCI6MjA4NDcwNzc1MH0.dDGOuoDL7BKzzNxWFTfOwzMEwC_P8yt-lu9Meuwd-go'
const FLUX_GUEST_ID = 'flux_guest_demo_v1'

export interface Session {
  uid: string
  email: string
  name: string
  exp: number
}

function secret() {
  const s = process.env.SCRIBE_SESSION_SECRET || (process.env.GEMINI_API_KEY ? createHash('sha256').update(`flux-scribe-session:${process.env.GEMINI_API_KEY}`).digest('hex') : '')
  if (!s) throw new HttpError(500, 'Sign-in is not configured on the server.')
  return s
}

const b64 = (s: string) => Buffer.from(s).toString('base64url')
const sig = (body: string) => createHmac('sha256', secret()).update(body).digest('base64url')

function safeEqual(a: string, b: string) {
  const ha = createHash('sha256').update(a).digest()
  const hb = createHash('sha256').update(b).digest()
  return timingSafeEqual(ha, hb)
}

export function isAllowed(email: string) {
  const list = (process.env.SCRIBE_ALLOWED_EMAILS || '').split(',').map((e) => e.trim().toLowerCase()).filter(Boolean)
  return list.includes('*') || list.includes(email.trim().toLowerCase())
}

/** The session cookie for `user`; remembered for 30 days, or for the
 *  browser session (with a 12-hour token) otherwise. */
export function sessionCookie(user: { uid: string; email: string; name: string }, remember: boolean) {
  const ttl = remember ? 30 * DAY : DAY / 2
  const body = b64(JSON.stringify({ ...user, exp: Math.floor(Date.now() / 1000) + ttl } satisfies Session))
  return `${COOKIE}=${body}.${sig(body)}; Path=/; HttpOnly; Secure; SameSite=Lax${remember ? `; Max-Age=${ttl}` : ''}`
}

export const clearedCookie = () => `${COOKIE}=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0`

export function readSession(req: Request): Session | null {
  const raw = (req.headers.get('cookie') || '').split(/;\s*/).find((c) => c.startsWith(`${COOKIE}=`))?.slice(COOKIE.length + 1)
  if (!raw) return null
  const [body, mac] = raw.split('.')
  if (!body || !mac || !safeEqual(mac, sig(body))) return null
  try {
    const s = JSON.parse(Buffer.from(body, 'base64url').toString()) as Session
    // Revoking an email from the allowlist takes effect immediately.
    return s.exp > Date.now() / 1000 && isAllowed(s.email) ? s : null
  } catch {
    return null
  }
}

/** The signed-in user, for reads that cost nothing (the AI wallet, the
 *  usage policy): no AI allowance is used up. */
export function requireSession(req: Request): Session {
  const s = readSession(req)
  if (!s) throw new HttpError(401, 'Please sign in to use Flux Scribe.')
  // (taken off SCRIBE_ALLOWED_EMAILS since signing in: out now, not when the cookie runs out)
  if (!isAllowed(s.email)) throw new HttpError(403, 'This account can no longer use Flux Scribe.')
  bindBillingUser(s.uid)
  return s
}

/** The signed-in user, for an AI call: counts against their limits. */
export function requireUser(req: Request): Session {
  const s = requireSession(req)
  // Every AI endpoint comes through here: a burst and a daily limit per account
  // (in memory, per server instance). SCRIBE_AI_PER_MINUTE / SCRIBE_AI_PER_DAY.
  if (!allow(`ai-min:${s.uid}`, limit(process.env.SCRIBE_AI_PER_MINUTE, 20), 60_000) || !allow(`ai-day:${s.uid}`, limit(process.env.SCRIBE_AI_PER_DAY, 400), 86_400_000)) {
    console.warn(`[scribe] AI limit reached ${JSON.stringify({ uid: s.uid })}`)
    throw new HttpError(429, 'Too many AI requests — please wait a little and try again.')
  }
  return s
}

const limit = (v: string | undefined, fallback: number) => {
  const n = Math.floor(Number(v))
  return Number.isFinite(n) && n > 0 ? n : fallback
}

/** Sign-in attempts: 20 per IP and 10 per email every 15 minutes. */
export function loginAllowed(req: Request, email: string) {
  return allow(`login-ip:${clientIp(req.headers)}`, 20, 15 * 60_000) && allow(`login:${email.trim().toLowerCase()}`, 10, 15 * 60_000)
}

interface FluxUser {
  id: string
  email: string
  password: string
  name?: string
}

/** Credentials for reading Flux's users table as a server: once the Flux
 *  database is locked down (Row Level Security), the anon key alone can't. */
function serverBearer() {
  if (process.env.SUPABASE_SERVICE_ROLE_KEY) return process.env.SUPABASE_SERVICE_ROLE_KEY
  const secret = (process.env.SUPABASE_JWT_SECRET || '').trim().replace(/^["']|["']$/g, '')
  // The anon key is signed with the project's JWT secret: only trust a
  // secret that reproduces its signature (a wrong one would get every
  // request rejected).
  const [h, b, sig] = FLUX_SUPABASE_KEY.split('.')
  if (!secret || createHmac('sha256', secret).update(`${h}.${b}`).digest('base64url') !== sig) return FLUX_SUPABASE_KEY
  const now = Math.floor(Date.now() / 1000)
  const enc = (o: object) => Buffer.from(JSON.stringify(o)).toString('base64url')
  const head = enc({ alg: 'HS256', typ: 'JWT' })
  const body = enc({ role: 'service_role', iss: 'supabase', iat: now, exp: now + 300 })
  return `${head}.${body}.${createHmac('sha256', secret).update(`${head}.${body}`).digest('base64url')}`
}

/** Flux stores scrypt hashes ("scrypt$salt$hash"); older accounts may still
 *  hold plain text until their next Flux sign-in upgrades it. */
function passwordMatches(stored: string | undefined, password: string) {
  if (!stored) return safeEqual(`\u0000no-user:${Math.random()}`, password)
  if (stored.startsWith('scrypt$')) {
    const [, salt, hash] = stored.split('$')
    const got = scryptSync(password, Buffer.from(salt, 'base64'), 32)
    const want = Buffer.from(hash, 'base64')
    return got.length === want.length && timingSafeEqual(got, want)
  }
  return safeEqual(stored, password)
}

/** Checks a Flux email + password on the server. */
export async function verifyFluxLogin(email: string, password: string) {
  const res = await fetch(`${FLUX_SUPABASE_URL}/rest/v1/users?select=id,data&data->>email=eq.${encodeURIComponent(email.trim())}`, {
    headers: { apikey: FLUX_SUPABASE_KEY, Authorization: `Bearer ${serverBearer()}` },
  })
  if (!res.ok) throw new HttpError(502, 'The account service is unavailable — please try again.')
  const rows = (await res.json()) as { id: string; data: FluxUser }[]
  const row = rows.find((r) => r.data?.email === email.trim())
  const user = row ? { ...row.data, id: row.id } : undefined
  // Same answer whether the email exists or not.
  const ok = passwordMatches(user?.password, password)
  if (!user || !ok || user.id === FLUX_GUEST_ID) throw new HttpError(401, 'Email or password is incorrect.')
  if (!isAllowed(user.email)) throw new HttpError(403, "This account doesn't have access to Flux Scribe yet. You can explore the demo as a guest.")
  return { uid: user.id, email: user.email, name: user.name || user.email.split('@')[0] }
}

/** Whether SUPABASE_JWT_SECRET is this project's (it reproduces the anon
 *  key's signature). */
export function jwtSecretStatus(): 'ok' | 'mismatch' | 'missing' {
  const secret = (process.env.SUPABASE_JWT_SECRET || '').trim().replace(/^["']|["']$/g, '')
  if (!secret) return 'missing'
  const [h, b, sig] = FLUX_SUPABASE_KEY.split('.')
  return createHmac('sha256', secret).update(`${h}.${b}`).digest('base64url') === sig ? 'ok' : 'mismatch'
}

/** What SUPABASE_SERVICE_ROLE_KEY looks like (never its value). */
export function serviceRoleStatus(): string {
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY
  if (!key) return 'missing'
  try {
    const claims = JSON.parse(Buffer.from(key.split('.')[1] || '', 'base64url').toString())
    if (claims.role !== 'service_role') return `wrong key (role ${String(claims.role).slice(0, 20)})`
    if (claims.ref && !FLUX_SUPABASE_URL.includes(claims.ref)) return 'wrong project'
    return 'ok'
  } catch {
    return key.startsWith('sb_secret_') ? 'ok' : 'not a Supabase key'
  }
}

/** Can this server see Flux accounts with the credentials it has? */
export async function accountsVisible(): Promise<'visible' | 'hidden' | string> {
  try {
    const res = await fetch(`${FLUX_SUPABASE_URL}/rest/v1/users?select=id&limit=1`, { headers: { apikey: FLUX_SUPABASE_KEY, Authorization: `Bearer ${serverBearer()}` } })
    if (!res.ok) return `rejected (${res.status})`
    return ((await res.json()) as unknown[]).length ? 'visible' : 'hidden'
  } catch {
    return 'unreachable'
  }
}

export function allowListStatus() {
  const list = (process.env.SCRIBE_ALLOWED_EMAILS || '').split(',').map((e) => e.trim()).filter(Boolean)
  return list.includes('*') ? 'every Flux account' : list.length ? `${list.length} account${list.length > 1 ? 's' : ''}` : 'unset (nobody can sign in)'
}
