import type { Meeting, Speaker } from './types'
import { isZh, locale } from './i18n'

export function clock(sec: number) {
  const s = Math.max(0, Math.round(sec))
  const h = Math.floor(s / 3600)
  const m = Math.floor((s % 3600) / 60)
  const ss = String(s % 60).padStart(2, '0')
  return h ? `${h}:${String(m).padStart(2, '0')}:${ss}` : `${m}:${ss}`
}

/** "1:02:03" / "2:03" → seconds. */
export function parseClock(text: string): number | null {
  const parts = text.split(':').map(Number)
  if (parts.some((n) => !Number.isFinite(n))) return null
  return parts.reduce((acc, n) => acc * 60 + n, 0)
}

export function durationLabel(sec: number, zh = isZh()) {
  if (sec < 60) return zh ? `${Math.round(sec)} 秒` : `${Math.round(sec)}s`
  const m = Math.round(sec / 60)
  if (zh) return m < 60 ? `${m} 分钟` : `${Math.floor(m / 60)} 小时 ${m % 60} 分钟`
  return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${m % 60} min`
}

/** "Dec 28, 3:40 PM" / "12月28日 15:40". */
export const shortDateTime = (at: number) => new Date(at).toLocaleString(locale(), { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })

export function bytesLabel(n: number) {
  if (n < 1024 * 1024) return `${Math.max(1, Math.round(n / 1024))} KB`
  if (n < 1024 ** 3) return `${(n / 1024 ** 2).toFixed(n < 10 * 1024 ** 2 ? 1 : 0)} MB`
  return `${(n / 1024 ** 3).toFixed(1)} GB`
}

export const tokensLabel = (n: number) => (n >= 1e6 ? `${(n / 1e6).toFixed(2)}M` : n >= 1000 ? `${Math.round(n / 1000)}k` : String(n))

// Identity colours for speakers, in a fixed order (never cycled by rank):
// distinct hues that read on all four dark themes. Names are always shown
// beside them, so identity is never colour alone.
export const SPEAKER_COLORS = ['#e6b85c', '#5cc8e6', '#ef8fc9', '#7fd6a6', '#a99bf0', '#f29a5c', '#8fb4ff', '#c9d66b']

export function speakerColor(speakers: Speaker[], id: string) {
  const i = speakers.findIndex((s) => s.id === id)
  return SPEAKER_COLORS[(i < 0 ? 0 : i) % SPEAKER_COLORS.length]
}

/** A speaker's name, or "Speaker 2" ("说话人 2" in Chinese) until named.
 *  The model always reads the English form (see transcriptText), so the
 *  transcript it's given doesn't change with the language. */
export function speakerName(speakers: Speaker[], id: string, zh = isZh()) {
  const s = speakers.find((x) => x.id === id)
  if (s?.name) return s.name
  const n = id.replace(/^S/, '')
  return zh ? `说话人 ${n}` : `Speaker ${n}`
}

/** The transcript as the model sees it for minutes and Q&A. */
export function transcriptText(m: Pick<Meeting, 'segments' | 'speakers'>) {
  return m.segments.map((s) => `[${clock(s.start)}] ${speakerName(m.speakers, s.speaker, false)}: ${s.text}`).join('\n')
}

export function toMarkdown(m: Meeting, zh = isZh()) {
  const h = (en: string, cn: string) => (zh ? cn : en)
  const lines = [`# ${m.title}`, '', `${new Date(m.createdAt).toLocaleString(locale())} · ${durationLabel(m.durationSec, zh)} · ${m.speakers.map((s) => speakerName(m.speakers, s.id, zh)).join(zh ? '、' : ', ')}`, '']
  if (m.minutes) {
    const mm = m.minutes
    lines.push(`## ${h('Summary', '摘要')}`, '', mm.summary, '')
    if (mm.decisions.length) lines.push(`## ${h('Decisions', '决定')}`, '', ...mm.decisions.map((d) => `- ${d}`), '')
    if (mm.actionItems.length) lines.push(`## ${h('Action items', '待办事项')}`, '', ...mm.actionItems.map((a) => `- [${a.done ? 'x' : ' '}] ${a.task}${a.owner ? ` — ${a.owner}` : ''}${a.due ? ` (${a.due})` : ''}`), '')
    if (mm.keyPoints.length) lines.push(`## ${h('Key points', '要点')}`, '', ...mm.keyPoints.map((k) => `- ${k}`), '')
  }
  lines.push(`## ${h('Transcript', '逐字稿')}`, '')
  for (const s of m.segments) lines.push(`**${speakerName(m.speakers, s.speaker, zh)}** [${clock(s.start)}]: ${s.text}`, '')
  return lines.join('\n')
}
