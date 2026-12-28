import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { ChatMessage, Meeting, Usage } from '../lib/types'
import { bytesLabel, clock, durationLabel, parseClock, speakerColor, speakerName, toMarkdown, tokensLabel, transcriptText } from '../lib/format'
import { getAudio, getMeeting, updateMeeting } from '../lib/store'
import { etaSeconds, isRunning, liveStage, onLiveStage, onMeetingChange, processMeeting, removeMeeting, removeRecording } from '../lib/pipeline'
import { ask } from '../lib/api'
import { ConfirmSheet } from './ConfirmSheet'
import { Segmented } from './Segmented'
import { locale, localError, stageLabel, useT, useZh, type T } from '../lib/i18n'
import { IconBack, IconCheck, IconCopy, IconDownload, IconEdit, IconMore, IconPause, IconPlay, IconRetry, IconSearch, IconSend, IconSparkle, IconTrash, IconWave } from './icons'

type Tab = 'minutes' | 'transcript' | 'ask'

export function MeetingView({ id, onBack }: { id: string; onBack: () => void }) {
  const t = useT()
  const [m, setM] = useState<Meeting | null | undefined>(undefined)
  const [tab, setTab] = useState<Tab>('minutes')
  const audio = useRef<HTMLAudioElement>(null)
  const [time, setTime] = useState(0)
  const [playing, setPlaying] = useState(false)
  const [url, setUrl] = useState('')
  const [live, setLive] = useState(() => liveStage(id))
  const [confirm, setConfirm] = useState<'delete' | 'audio' | null>(null)
  const hasAudio = !!m?.audioBytes

  // The recording, from its own store (only while it exists).
  useEffect(() => {
    if (!hasAudio) return setUrl('')
    let alive = true
    let made = ''
    void getAudio(id).then((blob) => {
      if (!alive || !blob) return
      made = URL.createObjectURL(blob)
      setUrl(made)
    })
    return () => {
      alive = false
      if (made) URL.revokeObjectURL(made)
    }
  }, [id, hasAudio])
  useEffect(() => onLiveStage((changed) => changed === id && setLive(liveStage(id))), [id])

  useEffect(() => {
    let alive = true
    const load = () => getMeeting(id).then((x) => alive && setM(x ?? null))
    load()
    const off = onMeetingChange((changed) => changed === id && load())
    return () => {
      alive = false
      off()
    }
  }, [id])

  // A meeting left mid-processing by a reload just needs a nudge.
  useEffect(() => {
    if (m?.status === 'processing' && !isRunning(m.id)) void processMeeting(m.id)
  }, [m?.status, m?.id])

  const save = async (patch: Partial<Meeting> | ((cur: Meeting) => Partial<Meeting>)) => {
    const next = await updateMeeting(id, patch)
    if (next) setM(next)
  }

  // (stable, so the transcript's lines don't all re-render with the clock)
  const seek = useCallback((at: number) => {
    const a = audio.current
    if (!a || !a.src) return
    a.currentTime = at
    void a.play().catch(() => {})
  }, [])

  if (m === undefined) return null
  if (m === null)
    return (
      <div className="py-24 text-center text-muted">
        {t("This meeting doesn't exist on this device.", '这台设备上没有这场会议。')} <button className="text-primary underline" onClick={onBack}>{t('Go back', '返回')}</button>
      </div>
    )

  const transcriptPanel = <Transcript m={m} time={time} playing={playing} onSeek={seek} />
  const sidePanel =
    tab === 'ask' ? (
      <Ask m={m} onSeek={seek} onChat={(chat, u) => save((cur) => ({ chat, ...(u && { usage: { input: (cur.usage?.input || 0) + u.input, output: (cur.usage?.output || 0) + u.output } }) }))} />
    ) : (
      <MinutesPanel m={m} onSeek={seek} onSave={save} />
    )
  // Retrying needs the recording, unless only the minutes are missing.
  const canRetry = hasAudio || (m.segments.length > 0 && !m.job)

  return (
    <div className="fade-up pb-32">
      <div className="mb-5 flex items-center gap-3">
        <button onClick={onBack} aria-label={t('All meetings', '全部会议')} className="glass grid h-10 w-10 shrink-0 place-items-center rounded-full transition hover:border-primary/50 active:scale-95">
          <IconBack className="h-5 w-5" />
        </button>
        <EditableTitle value={m.title} onChange={(title) => save({ title })} />
        <MeetingMenu m={m} onRemoveAudio={() => setConfirm('audio')} onDelete={() => setConfirm('delete')} />
      </div>
      <p className="-mt-2 mb-5 pl-[52px] font-mono text-[11px] text-muted">
        {new Date(m.createdAt).toLocaleString(locale(), { dateStyle: 'medium', timeStyle: 'short' })} · {durationLabel(m.durationSec)}
        {m.language ? ` · ${m.language.toUpperCase()}` : ''}
      </p>

      {m.status === 'processing' && <Processing m={m} live={live} />}
      {m.status === 'error' && (
        <div className="glass mb-6 rounded-3xl p-6 text-center">
          <p className="font-semibold text-danger">{t('Processing stopped', '处理中断了')}</p>
          <p className="mx-auto mt-1 max-w-md text-sm text-muted">{m.error && localError(m.error)}</p>
          {m.job && m.job.done > 0 && (
            <p className="mt-2 text-xs text-muted">
              {t(
                `${m.job.done} of ${m.job.cuts.length - 1} parts are done and kept — trying again continues from part ${m.job.done + 1}.`,
                `${m.job.cuts.length - 1} 段里已完成并保存 ${m.job.done} 段，重试会从第 ${m.job.done + 1} 段继续。`,
              )}
            </p>
          )}
          <div className="mt-4 flex justify-center gap-3">
            {canRetry && (
              <button onClick={() => processMeeting(m.id)} className="flex items-center gap-2 rounded-full bg-primary px-5 py-2.5 text-sm font-bold text-black active:scale-95">
                <IconRetry className="h-4 w-4" /> {t('Try again', '重试')}
              </button>
            )}
            <button onClick={() => setConfirm('delete')} className="glass rounded-full px-5 py-2.5 text-sm font-semibold text-muted hover:text-danger active:scale-95">{t('Delete', '删除')}</button>
          </div>
        </div>
      )}

      {m.segments.length > 0 && (
        <>
          <Speakers m={m} onRename={(speakerId, name) =>
            // (from the meeting as saved, not as last shown: processing may have added a part since)
            void save((cur) => {
              const before = [speakerName(cur.speakers, speakerId, false), speakerName(cur.speakers, speakerId, true)]
              const speakers = cur.speakers.map((s) => (s.id === speakerId ? { ...s, name } : s))
              // Keep action-item owners in step with a rename.
              const minutes = cur.minutes && { ...cur.minutes, actionItems: cur.minutes.actionItems.map((a) => (before.includes(a.owner) ? { ...a, owner: name || speakerName(speakers, speakerId, false) } : a)) }
              return { speakers, minutes }
            })
          } />
          {m.truncated && <p className="mb-4 rounded-2xl bg-primary/10 px-4 py-3 text-xs text-primary">{t('This recording was very long — the transcript may stop before the end.', '这段录音很长，逐字稿可能没有转到最后。')}</p>}

          {/* Phone: one panel at a time. Desktop: transcript beside minutes / ask. */}
          <Segmented
            label={t('Meeting view', '会议视图')}
            className="mb-4 lg:hidden"
            value={tab}
            onChange={setTab}
            options={[
              { key: 'minutes', label: t('Minutes', '纪要') },
              { key: 'transcript', label: t('Transcript', '逐字稿') },
              { key: 'ask', label: t('Ask AI', '问 AI') },
            ]}
          />
          <div className="grid gap-5 lg:grid-cols-[1.15fr_1fr]">
            <section className={tab === 'transcript' ? '' : 'hidden lg:block'}>{transcriptPanel}</section>
            <section className={tab === 'transcript' ? 'hidden lg:block' : ''}>
              <div className="mb-4 hidden lg:block">
                <Segmented
                  label={t('Minutes or questions', '纪要或提问')}
                  value={tab === 'transcript' ? 'minutes' : tab}
                  onChange={setTab}
                  options={[
                    { key: 'minutes', label: t('Minutes', '纪要') },
                    { key: 'ask', label: t('Ask AI', '问 AI') },
                  ]}
                />
              </div>
              <div className="lg:sticky lg:top-4">{sidePanel}</div>
            </section>
          </div>
        </>
      )}

      {m.audioRemoved && (
        <p className="mt-6 flex items-center justify-center gap-2 text-center text-xs text-muted">
          <IconWave className="h-4 w-4" /> {t('The recording was removed to save space — transcript and minutes are kept.', '为节省空间已删除录音，逐字稿和纪要都还在。')}
        </p>
      )}

      {confirm === 'delete' && (
        <ConfirmSheet
          title={t('Delete this meeting?', '删除这场会议？')}
          body={t(
            `Its ${hasAudio ? 'recording, ' : ''}transcript, minutes and chat will be removed from this device.${m.status === 'processing' ? ' Processing stops.' : ''} This can't be undone.`,
            `${hasAudio ? '录音、' : ''}逐字稿、纪要和问答都会从这台设备上删除${m.status === 'processing' ? '，处理也会停止' : ''}，无法恢复。`,
          )}
          action={t('Delete', '删除')}
          onCancel={() => setConfirm(null)}
          onConfirm={async () => {
            setConfirm(null)
            await removeMeeting(m.id)
            onBack()
          }}
        />
      )}
      {confirm === 'audio' && (
        <ConfirmSheet
          title={t('Remove the recording?', '删除录音？')}
          body={t(
            `Frees ${bytesLabel(m.audioBytes)}. The transcript, minutes and chat stay; you just can't play the audio or transcribe it again.`,
            `可释放 ${bytesLabel(m.audioBytes)}。逐字稿、纪要和问答会保留，只是不能再播放或重新转录。`,
          )}
          action={t('Remove', '删除')}
          onCancel={() => setConfirm(null)}
          onConfirm={async () => {
            setConfirm(null)
            audio.current?.pause()
            await removeRecording(m.id)
          }}
        />
      )}

      {/* Player, pinned to the bottom. */}
      {url && (
      <div className="fixed inset-x-0 bottom-0 z-30 px-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
        <div className="glass-strong mx-auto flex max-w-3xl items-center gap-3 rounded-[22px] px-3 py-2.5">
          <button
            onClick={() => (playing ? audio.current?.pause() : void audio.current?.play().catch(() => {}))}
            aria-label={playing ? t('Pause', '暂停') : t('Play', '播放')}
            className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-primary text-black active:scale-95"
          >
            {playing ? <IconPause className="h-5 w-5" /> : <IconPlay className="h-5 w-5" />}
          </button>
          <span className="w-12 shrink-0 text-right font-mono text-[11px] tabular-nums text-muted">{clock(time)}</span>
          <input
            type="range"
            min={0}
            max={Math.max(1, m.durationSec)}
            step={0.5}
            value={Math.min(time, m.durationSec)}
            onChange={(e) => {
              const t = Number(e.target.value)
              if (audio.current) audio.current.currentTime = t
              setTime(t)
            }}
            aria-label={t('Seek', '播放进度')}
            className="h-1 flex-1 cursor-pointer accent-[var(--primary)]"
          />
          <span className="w-12 shrink-0 font-mono text-[11px] tabular-nums text-muted">{clock(m.durationSec)}</span>
          <audio ref={audio} src={url} preload="metadata" onTimeUpdate={(e) => setTime(e.currentTarget.currentTime)} onPlay={() => setPlaying(true)} onPause={() => setPlaying(false)} />
        </div>
      </div>
      )}
    </div>
  )
}

function EditableTitle({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const t = useT()
  const [edit, setEdit] = useState(false)
  const [v, setV] = useState(value)
  useEffect(() => setV(value), [value])
  if (edit)
    return (
      <input
        autoFocus
        value={v}
        onChange={(e) => setV(e.target.value)}
        onBlur={() => { setEdit(false); if (v.trim() && v !== value) onChange(v.trim()) }}
        onKeyDown={(e) => {
          if (e.key === 'Enter') (e.target as HTMLInputElement).blur()
          if (e.key === 'Escape') {
            setV(value)
            setEdit(false)
          }
        }}
        aria-label={t('Meeting title', '会议标题')}
        className="min-w-0 flex-1 rounded-xl border border-primary/40 bg-transparent px-3 py-1.5 text-lg font-bold outline-none sm:text-2xl"
      />
    )
  return (
    <button onClick={() => setEdit(true)} className="group flex min-w-0 flex-1 items-center gap-2 text-left" title={t('Rename', '重命名')}>
      <h1 className="truncate text-lg font-bold tracking-tight sm:text-2xl">{value}</h1>
      <IconEdit className="h-4 w-4 shrink-0 text-muted opacity-0 transition group-hover:opacity-100" />
    </button>
  )
}

function Processing({ m, live }: { m: Meeting; live?: string }) {
  const t = useT()
  const stage = live || m.stage || 'Preparing audio'
  const parts = m.job ? m.job.cuts.length - 1 : 1
  const done = m.job?.done ?? 0
  const writing = stage.startsWith('Writing')
  const at = writing ? 2 : stage.startsWith('Preparing') ? 0 : 1
  const eta = etaSeconds(m)
  const steps = [t('Preparing audio', '准备音频'), parts > 1 ? t(`Transcribing · ${parts} parts`, `转录 · 共 ${parts} 段`) : t('Transcribing & speakers', '转录并区分说话人'), t('Writing the minutes', '写会议纪要')]
  return (
    <div className="glass mb-6 rounded-3xl p-6" role="status" aria-live="polite">
      <div className="flex items-center gap-4">
        <span className="relative grid h-12 w-12 shrink-0 place-items-center">
          <span className="absolute inset-0 animate-spin rounded-full border-2 border-primary/20 border-t-primary motion-reduce:animate-none" />
          <IconSparkle className="h-5 w-5 text-primary" />
        </span>
        <div className="min-w-0">
          <p className="font-semibold">{stageLabel(stage)}…</p>
          <p className="text-xs text-muted">
            {eta !== null && !writing
              ? t(`About ${Math.max(1, Math.round(eta / 60))} min left. `, `大约还要 ${Math.max(1, Math.round(eta / 60))} 分钟。`)
              : parts > 1
                ? t('A long recording goes part by part — each one is saved as it finishes. ', '长录音会一段一段地处理，每段完成就保存。')
                : t('Usually under a minute for a short meeting; longer recordings take a few. ', '短会议通常不到一分钟，长一些的要几分钟。')}
            {parts > 1 && !writing && t('You can leave this page; on a phone it continues when you come back.', '可以离开这个页面；手机上回来后会继续。')}
          </p>
        </div>
      </div>
      <ol className="mt-5 grid grid-cols-3 gap-2">
        {steps.map((label, i) => (
          <li key={i} className="space-y-1.5">
            {i === 1 && parts > 1 ? (
              <div className="flex h-1 gap-0.5">
                {Array.from({ length: parts }, (_, k) => (
                  <div key={k} className={`h-1 flex-1 rounded-full ${k < done || at > 1 ? 'bg-primary' : k === done && at === 1 ? 'animate-pulse bg-primary/70' : 'bg-white/10'}`} />
                ))}
              </div>
            ) : (
              <div className={`h-1 rounded-full ${i < at ? 'bg-primary' : i === at ? 'animate-pulse bg-primary/70' : 'bg-white/10'}`} />
            )}
            <p className={`text-[10px] leading-tight ${i <= at ? 'text-white' : 'text-muted'}`}>{label}</p>
          </li>
        ))}
      </ol>
    </div>
  )
}

function Speakers({ m, onRename }: { m: Meeting; onRename: (id: string, name: string) => void }) {
  const t = useT()
  const [editing, setEditing] = useState<string | null>(null)
  const [v, setV] = useState('')
  const talk = useMemo(() => {
    const out: Record<string, number> = {}
    for (const s of m.segments) out[s.speaker] = (out[s.speaker] || 0) + Math.max(0, s.end - s.start)
    return out
  }, [m.segments])
  const total = Object.values(talk).reduce((a, b) => a + b, 0) || 1
  return (
    <div className="mb-5">
      <div className="flex flex-wrap gap-2">
        {m.speakers.map((s) => {
          const color = speakerColor(m.speakers, s.id)
          const name = speakerName(m.speakers, s.id)
          return editing === s.id ? (
            <form key={s.id} onSubmit={(e) => { e.preventDefault(); onRename(s.id, v.trim()); setEditing(null) }} className="glass flex items-center gap-2 rounded-full py-1 pl-1 pr-1.5">
              <span className="grid h-7 w-7 place-items-center rounded-full text-xs font-bold text-black" style={{ background: color }}>{(v || name).charAt(0).toUpperCase()}</span>
              <input autoFocus value={v} onChange={(e) => setV(e.target.value)} onBlur={() => setEditing(null)} onKeyDown={(e) => e.key === 'Escape' && setEditing(null)} placeholder={t('Name', '名字')} aria-label={t('Speaker name', '说话人名字')} className="w-28 bg-transparent text-sm outline-none" />
              <button type="submit" onMouseDown={(e) => e.preventDefault()} aria-label={t('Save name', '保存名字')} className="grid h-6 w-6 place-items-center rounded-full bg-primary text-black"><IconCheck className="h-3.5 w-3.5" /></button>
            </form>
          ) : (
            <button key={s.id} onClick={() => { setEditing(s.id); setV(s.name) }} title={t('Rename speaker', '给说话人改名')} className="glass group flex items-center gap-2 rounded-full py-1 pl-1 pr-3 transition hover:border-primary/40 active:scale-95">
              <span className="grid h-7 w-7 place-items-center rounded-full text-xs font-bold text-black" style={{ background: color }}>{name.charAt(0).toUpperCase()}</span>
              <span className="text-sm font-semibold">{name}</span>
              <span className="font-mono text-[10px] text-muted">{Math.round(((talk[s.id] || 0) / total) * 100)}%</span>
              <IconEdit className="h-3.5 w-3.5 text-muted opacity-60 transition group-hover:opacity-100" />
            </button>
          )
        })}
      </div>
      {/* Share of talk time, one bar. */}
      <div className="mt-3 flex h-1.5 overflow-hidden rounded-full bg-white/5">
        {m.speakers.map((s) => (
          <div key={s.id} style={{ width: `${((talk[s.id] || 0) / total) * 100}%`, background: speakerColor(m.speakers, s.id) }} className="h-full first:rounded-l-full last:rounded-r-full" />
        ))}
      </div>
    </div>
  )
}

type Turn = { speaker: string; start: number; end: number; parts: { start: number; end: number; text: string }[] }

/** The last index whose start is at or before `time` (-1 if none). */
function lastStartedAt<X extends { start: number }>(list: X[], time: number) {
  let lo = 0
  let hi = list.length - 1
  let found = -1
  while (lo <= hi) {
    const mid = (lo + hi) >> 1
    if (list[mid].start <= time) {
      found = mid
      lo = mid + 1
    } else hi = mid - 1
  }
  return found
}

// A three-hour meeting has thousands of lines: each line only re-renders
// when it becomes, or stops being, the one playing.
function Transcript({ m, time, playing, onSeek }: { m: Meeting; time: number; playing: boolean; onSeek: (t: number) => void }) {
  const t = useT()
  const zh = useZh()
  const [q, setQ] = useState('')
  const list = useRef<HTMLOListElement>(null)
  const userScrolled = useRef(0)
  // Consecutive segments by the same speaker read as one turn.
  const turns = useMemo(() => {
    const out: Turn[] = []
    for (const s of m.segments) {
      const last = out[out.length - 1]
      if (last && last.speaker === s.speaker) {
        last.parts.push(s)
        last.end = Math.max(last.end, s.end)
      } else out.push({ speaker: s.speaker, start: s.start, end: s.end, parts: [s] })
    }
    return out
  }, [m.segments])
  const query = q.trim().toLowerCase()
  const shown = useMemo(
    () => (query ? turns.filter((x) => x.parts.some((p) => p.text.toLowerCase().includes(query)) || speakerName(m.speakers, x.speaker, zh).toLowerCase().includes(query)) : turns),
    [turns, query, m.speakers, zh],
  )
  const at = lastStartedAt(shown, time)
  const activeTurn = at >= 0 && time < Math.max(shown[at].end, shown[at].start + 0.5) ? at : -1
  const activePart = activeTurn >= 0 ? shown[activeTurn].parts.findIndex((p) => time >= p.start && time < p.end) : -1

  // While it plays, the line being spoken stays in view — unless they've
  // just scrolled away to read something else.
  useEffect(() => {
    const on = () => (userScrolled.current = Date.now())
    window.addEventListener('wheel', on, { passive: true })
    window.addEventListener('touchmove', on, { passive: true })
    return () => {
      window.removeEventListener('wheel', on)
      window.removeEventListener('touchmove', on)
    }
  }, [])
  useEffect(() => {
    if (!playing || activeTurn < 0 || Date.now() - userScrolled.current < 5000) return
    const el = list.current?.children[activeTurn] as HTMLElement | undefined
    if (!el || !el.offsetParent) return
    const r = el.getBoundingClientRect()
    if (r.top < 80 || r.bottom > innerHeight - 110) el.scrollIntoView({ block: 'center', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' })
  }, [activeTurn, playing])

  return (
    <div className="glass rounded-3xl p-4 sm:p-5">
      <label className="mb-4 flex items-center gap-2 rounded-2xl border border-white/10 bg-black/20 px-3 py-2">
        <IconSearch className="h-4 w-4 text-muted" />
        <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder={t('Search the transcript', '搜索逐字稿')} aria-label={t('Search the transcript', '搜索逐字稿')} className="w-full bg-transparent text-sm outline-none placeholder:text-muted/70" />
        {query && <span className="shrink-0 font-mono text-[10px] text-muted">{shown.length}</span>}
      </label>
      <ol ref={list} className="space-y-4">
        {shown.map((x, i) => (
          <TurnRow
            key={`${x.start}-${x.speaker}`}
            turn={x}
            name={speakerName(m.speakers, x.speaker, zh)}
            color={speakerColor(m.speakers, x.speaker)}
            active={i === activeTurn}
            activePart={i === activeTurn ? activePart : -1}
            query={query}
            onSeek={onSeek}
          />
        ))}
        {!shown.length && <li className="py-6 text-center text-sm text-muted">{t('No matches.', '没有找到。')}</li>}
      </ol>
    </div>
  )
}

const TurnRow = memo(function TurnRow({ turn, name, color, active, activePart, query, onSeek }: { turn: Turn; name: string; color: string; active: boolean; activePart: number; query: string; onSeek: (t: number) => void }) {
  return (
    <li className={`flex scroll-my-28 gap-3 rounded-2xl p-2 transition-colors ${active ? 'bg-primary/10' : ''}`}>
      <span className="mt-0.5 grid h-8 w-8 shrink-0 place-items-center rounded-full text-xs font-bold text-black" style={{ background: color }}>
        {name.charAt(0).toUpperCase()}
      </span>
      <div className="min-w-0">
        <div className="flex items-baseline gap-2">
          <span className="text-sm font-bold" style={{ color }}>{name}</span>
          <button onClick={() => onSeek(turn.start)} className="font-mono text-[11px] text-muted hover:text-primary">{clock(turn.start)}</button>
        </div>
        <p className="mt-1 text-[15px] leading-relaxed">
          {turn.parts.map((p, j) => (
            <span key={j} onClick={() => onSeek(p.start)} className={`cursor-pointer rounded transition-colors hover:bg-white/5 ${j === activePart ? 'text-primary' : ''}`}>
              <Highlight text={p.text} q={query} />{' '}
            </span>
          ))}
        </p>
      </div>
    </li>
  )
})

function Highlight({ text, q }: { text: string; q: string }) {
  if (!q) return <>{text}</>
  const out: React.ReactNode[] = []
  const lower = text.toLowerCase()
  let from = 0
  // (every match, not only the first)
  for (let i = lower.indexOf(q); i >= 0; i = lower.indexOf(q, i + q.length)) {
    out.push(text.slice(from, i), <mark key={i} className="rounded bg-primary/30 text-white">{text.slice(i, i + q.length)}</mark>)
    from = i + q.length
  }
  out.push(text.slice(from))
  return <>{out}</>
}

function Card({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="glass rounded-3xl p-5">
      <h3 className="mb-3 text-[11px] font-bold uppercase tracking-[0.2em] text-primary">{title}</h3>
      {children}
    </div>
  )
}

function MinutesPanel({ m, onSeek, onSave }: { m: Meeting; onSeek: (t: number) => void; onSave: (p: Partial<Meeting> | ((cur: Meeting) => Partial<Meeting>)) => void }) {
  const t = useT()
  const mm = m.minutes
  if (!mm)
    return (
      <div className="glass rounded-3xl p-6 text-center text-sm text-muted">
        {m.status === 'processing'
          ? m.job
            ? t('The minutes are written once the whole recording is transcribed.', '整段录音转录完后才会写纪要。')
            : t('Writing the minutes…', '正在写会议纪要…')
          : t('No minutes yet.', '还没有纪要。')}
      </div>
    )
  return (
    <div className="space-y-4">
      <Card title={t('Summary', '摘要')}>
        <p className="text-[15px] leading-relaxed">{mm.summary}</p>
      </Card>
      {mm.actionItems.length > 0 && (
        <Card title={t('Action items', '待办事项')}>
          <ul className="space-y-2.5">
            {mm.actionItems.map((a, i) => (
              <li key={i} className="flex gap-3">
                <button
                  onClick={() => onSave((cur) => (cur.minutes ? { minutes: { ...cur.minutes, actionItems: cur.minutes.actionItems.map((x, j) => (j === i ? { ...x, done: !x.done } : x)) } } : {}))}
                  aria-label={a.done ? t('Mark not done', '标为未完成') : t('Mark done', '标为完成')}
                  aria-pressed={!!a.done}
                  className={`mt-0.5 grid h-5 w-5 shrink-0 place-items-center rounded-md border transition active:scale-90 ${a.done ? 'border-primary bg-primary text-black' : 'border-white/25'}`}
                >
                  {a.done && <IconCheck className="h-3.5 w-3.5" />}
                </button>
                <div className="min-w-0">
                  <p className={`text-sm ${a.done ? 'text-muted line-through' : ''}`}>{a.task}</p>
                  {(a.owner || a.due) && (
                    <p className="mt-1 flex flex-wrap gap-1.5 text-[11px]">
                      {a.owner && <span className="rounded-full bg-white/[0.06] px-2 py-0.5 font-semibold">{a.owner}</span>}
                      {a.due && <span className="rounded-full bg-primary/10 px-2 py-0.5 text-primary">{a.due}</span>}
                    </p>
                  )}
                </div>
              </li>
            ))}
          </ul>
        </Card>
      )}
      {mm.decisions.length > 0 && (
        <Card title={t('Decisions', '决定')}>
          <ul className="space-y-2">
            {mm.decisions.map((d, i) => (
              <li key={i} className="flex gap-2.5 text-sm"><IconCheck className="mt-0.5 h-4 w-4 shrink-0 text-primary" />{d}</li>
            ))}
          </ul>
        </Card>
      )}
      {mm.topics.length > 0 && (
        <Card title={t('Topics', '议题')}>
          <ol className="space-y-1">
            {mm.topics.map((x, i) => (
              <li key={i}>
                <button onClick={() => onSeek(x.start)} className="flex w-full items-baseline gap-3 rounded-xl px-2 py-1.5 text-left text-sm transition hover:bg-white/5 active:scale-[0.99]">
                  <span className="w-12 shrink-0 font-mono text-[11px] text-primary">{clock(x.start)}</span>
                  {x.title}
                </button>
              </li>
            ))}
          </ol>
        </Card>
      )}
      {mm.keyPoints.length > 0 && (
        <Card title={t('Key points', '要点')}>
          <ul className="list-disc space-y-1.5 pl-5 text-sm marker:text-primary">
            {mm.keyPoints.map((k, i) => <li key={i}>{k}</li>)}
          </ul>
        </Card>
      )}
    </div>
  )
}

// Renders an answer with [m:ss] citations as buttons that jump the audio
// (also [m:ss–m:ss] ranges and several in one bracket, "[1:02, 4:30]").
function Cited({ text, onSeek, t }: { text: string; onSeek: (t: number) => void; t: T }) {
  const parts = text.split(/(\[\d{1,2}:\d{2}(?::\d{2})?(?:\s*[-–,，、]\s*\d{1,2}:\d{2}(?::\d{2})?)*\])/g)
  return (
    <>
      {parts.map((p, i) => {
        if (!/^\[\d/.test(p)) return <span key={i}>{p.replace(/\*\*(.+?)\*\*/g, '$1')}</span>
        const times = p.slice(1, -1).split(/\s*[-–,，、]\s*/)
        return (
          <span key={i} className="whitespace-nowrap">
            {times.map((c, j) => {
              const at = parseClock(c)
              return at === null ? null : (
                <button key={j} onClick={() => onSeek(at)} title={t('Play from here', '从这里播放')} className="mx-0.5 rounded-md bg-primary/15 px-1.5 py-0.5 font-mono text-[11px] text-primary hover:bg-primary/25">
                  {c}
                </button>
              )
            })}
          </span>
        )
      })}
    </>
  )
}

function Ask({ m, onSeek, onChat }: { m: Meeting; onSeek: (t: number) => void; onChat: (c: ChatMessage[], usage?: Usage) => void }) {
  const t = useT()
  const [input, setInput] = useState('')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const box = useRef<HTMLDivElement>(null)
  const chat = m.chat
  // Keep the newest message in view — inside the chat's own box, so the
  // page itself doesn't jump.
  useEffect(() => {
    const el = box.current
    if (el) el.scrollTop = el.scrollHeight
  }, [chat.length, busy])
  const names = m.speakers.map((s) => speakerName(m.speakers, s.id))
  const who = names[1] || names[0]
  const suggestions = [
    t('What did we decide?', '我们做了哪些决定？'),
    who ? t(`What is ${who} responsible for?`, `${who}负责什么？`) : t('Who is responsible for what?', '谁负责什么？'),
    t('Were there any disagreements?', '有没有分歧？'),
    t('What questions were left open?', '还有哪些问题没解决？'),
  ]

  const send = async (q: string) => {
    const question = q.trim()
    if (!question || busy) return
    const next: ChatMessage[] = [...chat, { role: 'user', content: question }]
    onChat(next)
    setInput('')
    setBusy(true)
    setErr('')
    try {
      const { reply, usage } = await ask(transcriptText(m), next)
      onChat([...next, { role: 'assistant', content: reply }], usage)
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e))
      // (the question goes back in the box, so trying again is one tap)
      onChat(chat)
      setInput(question)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="glass flex h-[min(70vh,640px)] flex-col rounded-3xl">
      <div ref={box} className="flex-1 space-y-3 overflow-y-auto overscroll-contain p-4 sm:p-5" aria-live="polite">
        {!chat.length && (
          <div className="py-4 text-center">
            <IconSparkle className="mx-auto h-7 w-7 text-primary" />
            <p className="mt-2 font-semibold">{t('Ask about this meeting', '问问这场会议')}</p>
            <p className="mt-1 text-xs text-muted">{t('Answers come only from the transcript, with links to the moments they cite.', '回答只依据逐字稿，并附上可以跳转的时间点。')}</p>
            <div className="mt-4 flex flex-wrap justify-center gap-2">
              {suggestions.map((x) => (
                <button key={x} onClick={() => send(x)} className="rounded-full border border-white/10 bg-white/[0.04] px-3 py-1.5 text-xs transition hover:border-primary/50 hover:text-primary active:scale-95">{x}</button>
              ))}
            </div>
          </div>
        )}
        {chat.map((c, i) => (
          <div key={i} className={`flex ${c.role === 'user' ? 'justify-end' : ''}`}>
            <div className={`max-w-[88%] whitespace-pre-wrap rounded-2xl px-4 py-2.5 text-sm leading-relaxed ${c.role === 'user' ? 'bg-primary text-black' : 'bg-white/[0.06]'}`}>
              {c.role === 'user' ? c.content : <Cited text={c.content} onSeek={onSeek} t={t} />}
            </div>
          </div>
        ))}
        {busy && (
          <div className="flex gap-1.5 px-2 py-2" role="status" aria-label={t('Thinking', '思考中')}>
            {[0, 1, 2].map((i) => <span key={i} className="h-2 w-2 animate-bounce rounded-full bg-primary" style={{ animationDelay: `${i * 120}ms` }} />)}
          </div>
        )}
        {err && <p role="alert" className="rounded-2xl border border-danger/25 bg-danger/10 px-3 py-2 text-xs text-danger">{localError(err)}</p>}
      </div>
      <form onSubmit={(e) => { e.preventDefault(); void send(input) }} className="flex items-center gap-2 border-t border-white/10 p-3">
        <input value={input} onChange={(e) => setInput(e.target.value)} enterKeyHint="send" placeholder={t('Ask anything about the meeting…', '关于这场会议，想问什么都可以…')} aria-label={t('Your question', '你的问题')} className="min-w-0 flex-1 rounded-2xl border border-white/10 bg-black/20 px-4 py-2.5 text-sm outline-none placeholder:text-muted/70 focus:border-primary/50" />
        <button type="submit" disabled={!input.trim() || busy} aria-label={t('Send', '发送')} className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-primary text-black transition active:scale-95 disabled:opacity-40">
          <IconSend className="h-4 w-4" />
        </button>
      </form>
    </div>
  )
}

function MeetingMenu({ m, onRemoveAudio, onDelete }: { m: Meeting; onRemoveAudio: () => void; onDelete: () => void }) {
  const t = useT()
  const zh = useZh()
  const [open, setOpen] = useState(false)
  const [note, setNote] = useState('')
  const box = useRef<HTMLDivElement>(null)
  const md = () => toMarkdown(m, zh)
  const item = 'flex w-full items-center gap-2.5 rounded-xl px-3 py-2.5 text-left hover:bg-white/5'
  useEffect(() => {
    if (!open) return
    const close = (e: PointerEvent) => !box.current?.contains(e.target as Node) && setOpen(false)
    const key = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false)
    window.addEventListener('pointerdown', close)
    window.addEventListener('keydown', key)
    return () => {
      window.removeEventListener('pointerdown', close)
      window.removeEventListener('keydown', key)
    }
  }, [open])
  const flash = (text: string) => {
    setNote(text)
    setTimeout(() => setNote(''), 1800)
  }
  const used = (m.usage?.input || 0) + (m.usage?.output || 0)
  // The list's background is near-opaque inline: it opens over the transcript
  // and progress card (and .glass-strong would win over a utility class).
  return (
    <div className="relative" ref={box}>
      <button onClick={() => setOpen((o) => !o)} aria-label={t('Meeting options', '会议选项')} aria-haspopup="menu" aria-expanded={open} className="glass grid h-10 w-10 place-items-center rounded-full transition hover:border-primary/50 active:scale-95">
        <IconMore className="h-5 w-5" />
      </button>
      {open && (
        <div role="menu" aria-label={t('Meeting options', '会议选项')} className="meeting-menu glass-strong fade-up absolute right-0 top-12 z-40 w-64 overflow-hidden rounded-2xl p-1.5 text-sm shadow-2xl">
          {m.segments.length > 0 && (
            <>
              <button
                role="menuitem"
                className={item}
                onClick={async () => {
                  try {
                    await navigator.clipboard.writeText(md())
                    flash(t('Copied!', '已复制！'))
                  } catch {
                    flash(t("Couldn't copy — try Download", '复制失败，试试下载'))
                  }
                }}
              >
                <IconCopy className="h-4 w-4 text-primary" /> {note || t('Copy as Markdown', '复制为 Markdown')}
              </button>
              <button
                role="menuitem"
                className={item}
                onClick={() => {
                  const a = document.createElement('a')
                  a.href = URL.createObjectURL(new Blob([md()], { type: 'text/markdown' }))
                  a.download = `${m.title.replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-+|-+$/g, '') || 'meeting'}.md`
                  document.body.appendChild(a)
                  a.click()
                  a.remove()
                  // (Safari starts the download after the click returns)
                  setTimeout(() => URL.revokeObjectURL(a.href), 10_000)
                  setOpen(false)
                }}
              >
                <IconDownload className="h-4 w-4 text-primary" /> {t('Download .md', '下载 .md')}
              </button>
            </>
          )}
          {m.audioBytes > 0 && m.status === 'ready' && (
            <button role="menuitem" className={item} onClick={() => { setOpen(false); onRemoveAudio() }}>
              <IconWave className="h-4 w-4 text-primary" />
              <span className="flex-1">{t('Remove recording', '删除录音')}</span>
              <span className="font-mono text-[10px] text-muted">{bytesLabel(m.audioBytes)}</span>
            </button>
          )}
          <button role="menuitem" className={`${item} text-danger hover:bg-danger/10`} onClick={() => { setOpen(false); onDelete() }}>
            <IconTrash className="h-4 w-4" /> {t('Delete meeting', '删除会议')}
          </button>
          {used > 0 && (
            <p className="mt-1 border-t border-white/10 px-3 pb-1.5 pt-2.5 font-mono text-[10px] leading-relaxed text-muted">
              {t('AI usage', 'AI 用量')} · {tokensLabel(used)} tokens
              <br />
              {tokensLabel(m.usage!.input)} {t('in', '输入')} · {tokensLabel(m.usage!.output)} {t('out', '输出')}
            </p>
          )}
        </div>
      )}
    </div>
  )
}
