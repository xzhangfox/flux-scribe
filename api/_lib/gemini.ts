import {withBillingRequest,publicBilling,BillingError} from '../../flux-billing/ledger.js';
import { GoogleGenAI } from '../../flux-billing/google.js'

// One model for every call, overridable per deployment. Flash handles
// audio natively (transcription and speaker separation in one pass) at a
// fraction of a cent per minute; minutes and Q&A run on the text
// transcript afterwards, which costs next to nothing.
export const MODEL = process.env.SCRIBE_MODEL || 'gemini-3.6-flash'

export class HttpError extends Error {
  status: number
  constructor(status: number, message: string) {
    super(message)
    this.status = status
  }
}

export function client() {
  const apiKey = process.env.GEMINI_API_KEY
  if (!apiKey) throw new HttpError(500, 'GEMINI_API_KEY is not configured on the server.')
  return new GoogleGenAI({ apiKey })
}

export const isMock = () => process.env.SCRIBE_MOCK === '1'

/** Parses a JSON request body, turning malformed input into a 400. */
export async function readJson<T>(req: Request): Promise<T> {
  try {
    return (await req.json()) as T
  } catch {
    throw new HttpError(400, 'Request body must be JSON.')
  }
}

/** Wraps a handler: HttpErrors become their status, anything else a 502
 *  (the model call failed) — always as `{ error }` JSON. */
export function handle(fn: (req: Request) => Promise<unknown>) {
  return async (req: Request): Promise<Response> => withBillingRequest('scribe',new URL(req.url).pathname,req,async()=>{
    try {
      return Response.json({...await fn(req) as object,...publicBilling()})
    } catch (err) {
      const known = err instanceof HttpError || err instanceof BillingError
      const status = known ? err.status : providerStatus(err)
      const detail = err instanceof Error ? err.message : String(err)
      console.error('[scribe]', status, detail)
      // (the model service's own errors can carry request details: the
      // browser gets a plain sentence, the log keeps the rest)
      const message = known ? detail : status === 429 ? 'The AI service is busy right now — trying again in a moment usually works.' : 'The AI service failed to answer — please try again.'
      return Response.json({ error: message }, { status })
    }
  });
}

/** A provider error's own HTTP status when it says one (a busy model is
 *  429 or 503, worth retrying), else 502. */
function providerStatus(err: unknown) {
  const n = Number((err as { status?: unknown })?.status)
  return n === 429 || n === 503 || n === 504 ? n : 502
}

/** Model text → JSON, tolerating a stray code fence. */
export function parseModelJson<T>(text: string | undefined): T {
  if (!text) throw new HttpError(502, 'The model returned an empty response.')
  const cleaned = text.trim().replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/, '')
  try {
    return JSON.parse(cleaned) as T
  } catch {
    throw new HttpError(502, 'The model returned malformed JSON — please try again.')
  }
}

/** Tokens a call used, for the meeting's running total. Thinking counts as
 *  output (it's billed as such). */
export function usageOf(r: { usageMetadata?: { promptTokenCount?: number; candidatesTokenCount?: number; thoughtsTokenCount?: number } }) {
  const u = r.usageMetadata || {}
  return { input: u.promptTokenCount || 0, output: (u.candidatesTokenCount || 0) + (u.thoughtsTokenCount || 0) }
}

export function clock(sec: number) {
  const s = Math.max(0, Math.round(sec))
  const h = Math.floor(s / 3600)
  const m = Math.floor((s % 3600) / 60)
  const ss = String(s % 60).padStart(2, '0')
  return h ? `${h}:${String(m).padStart(2, '0')}:${ss}` : `${m}:${ss}`
}
