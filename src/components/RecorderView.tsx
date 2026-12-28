import { useEffect, useRef, useState } from 'react'
import { Recorder } from '../lib/recorder'
import { deleteDraft } from '../lib/drafts'
import { clock } from '../lib/format'
import { onAwake, rearm, type AwakeState } from '../lib/awake'
import { IconPause, IconPlay, IconStop, IconTrash } from './icons'
import { useT } from '../lib/i18n'

// Live recording: a radial waveform ringing the timer, pause / resume,
// stop. Encoding to MP3 happens as you talk, so stopping is instant, and
// what's recorded is saved every few seconds: leaving this screen by
// accident (or the browser closing) keeps it as a recovered recording.
// The screen is kept on while it records, and it says so.
export function RecorderView({ onDone, onCancel }: { onDone: (blob: Blob, durationSec: number, draftId: string) => void; onCancel: () => void }) {
  const t = useT()
  const [stopping, setStopping] = useState(false)
  const rec = useRef<Recorder | null>(null)
  const canvas = useRef<HTMLCanvasElement>(null)
  const [state, setState] = useState<'starting' | 'live' | 'paused' | 'error'>('starting')
  const [interrupted, setInterrupted] = useState(false)
  const [error, setError] = useState('')
  const [secs, setSecs] = useState(0)
  const [awake, setAwake] = useState<AwakeState>('off')
  useEffect(() => onAwake(setAwake), [])

  useEffect(() => {
    let raf = 0
    let alive = true
    const r = new Recorder()
    rec.current = r
    r.onInterrupted = setInterrupted
    r.start()
      .then(() => {
        if (!alive) return void r.stop()
        setState('live')
        const c = canvas.current!
        const ctx = c.getContext('2d')!
        const data = new Uint8Array(r.analyser.frequencyBinCount)
        // (the clock re-renders the page once a second, not every frame;
        // the theme colour is read again only when the theme changes)
        let shown = -1
        let primary = ''
        let theme: string | undefined = '\u0000'
        let last = 0
        const draw = (now = 0) => {
          raf = requestAnimationFrame(draw)
          const whole = Math.floor(r.seconds)
          if (whole !== shown) setSecs((shown = whole))
          // 30 frames a second is plenty for a waveform, and leaves the
          // encoder room on a phone.
          if (now - last < 30) return
          last = now
          const dpr = Math.min(devicePixelRatio || 1, 2)
          const size = c.clientWidth
          if (c.width !== Math.round(size * dpr)) c.width = c.height = Math.round(size * dpr)
          ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
          ctx.clearRect(0, 0, size, size)
          r.analyser.getByteFrequencyData(data)
          if (theme !== document.documentElement.dataset.theme) {
            theme = document.documentElement.dataset.theme
            primary = getComputedStyle(document.documentElement).getPropertyValue('--primary').trim() || '#cba35c'
          }
          const bars = 72
          const cx = size / 2
          const inner = size * 0.33
          ctx.strokeStyle = primary
          ctx.lineCap = 'round'
          for (let i = 0; i < bars; i++) {
            const v = data[Math.floor((i < bars / 2 ? i : bars - i) * 3) + 2] / 255
            const len = size * 0.02 + v * size * 0.14
            const a = (i / bars) * Math.PI * 2 - Math.PI / 2
            ctx.globalAlpha = 0.35 + v * 0.65
            ctx.lineWidth = Math.max(2, size * 0.011)
            ctx.beginPath()
            ctx.moveTo(cx + Math.cos(a) * inner, cx + Math.sin(a) * inner)
            ctx.lineTo(cx + Math.cos(a) * (inner + len), cx + Math.sin(a) * (inner + len))
            ctx.stroke()
          }
          ctx.globalAlpha = 1
        }
        draw()
      })
      .catch((e: Error) => {
        rec.current = null
        setState('error')
        setError(e.name === 'NotAllowedError' ? 'blocked' : 'none')
        void r.cancel().then(() => deleteDraft(r.draftId))
      })
    const warn = (e: BeforeUnloadEvent) => e.preventDefault()
    window.addEventListener('beforeunload', warn)
    return () => {
      alive = false
      cancelAnimationFrame(raf)
      window.removeEventListener('beforeunload', warn)
      // Left without stopping or discarding (back button, a link): keep
      // what was recorded as a draft to recover from the library — unless
      // nothing was (left straight away), which would only leave an empty
      // "recovered recording" behind.
      const r = rec.current
      if (r && r.seconds < 1) void r.cancel().then(() => deleteDraft(r.draftId))
      else if (r) void r.stop()
    }
  }, [])

  const stop = async () => {
    const r = rec.current
    if (!r) return
    rec.current = null
    setStopping(true)
    const { blob, durationSec, draftId } = await r.stop()
    onDone(blob, durationSec, draftId)
  }

  const discard = async () => {
    const r = rec.current
    rec.current = null
    if (r) {
      await r.cancel()
      await deleteDraft(r.draftId)
    }
    onCancel()
  }

  return (
    <div className="fade-up flex min-h-[70vh] flex-col items-center justify-center text-center">
      <div className="relative aspect-square w-[min(80vw,380px)]">
        <canvas ref={canvas} className="absolute inset-0 h-full w-full" />
        <div className="absolute inset-0 grid place-items-center">
          <div>
            <p className={`font-mono text-4xl font-semibold tabular-nums sm:text-5xl ${state === 'paused' || interrupted ? 'text-muted' : ''}`}>{clock(secs)}</p>
            <p className="mt-2 flex items-center justify-center gap-2 text-[11px] font-bold uppercase tracking-[0.25em] text-muted">
              {state === 'live' && !interrupted && <span className="h-2 w-2 animate-pulse rounded-full bg-danger" />}
              {state === 'starting' ? t('Starting…', '正在启动…') : stopping ? t('Saving…', '正在保存…') : state === 'paused' ? t('Paused', '已暂停') : state === 'error' ? t('No microphone', '没有麦克风') : interrupted ? t('Mic interrupted', '麦克风中断') : t('Recording', '录音中')}
            </p>
          </div>
        </div>
      </div>

      {state !== 'error' && state !== 'starting' && awake === 'on' && (
        <p className="mt-4 flex items-center gap-1.5 text-xs text-muted" role="status">
          <svg viewBox="0 0 24 24" className="h-3.5 w-3.5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
            <circle cx="12" cy="12" r="4" />
            <path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" />
          </svg>
          {t('Screen stays on while recording', '录音时屏幕保持常亮')}
        </p>
      )}
      {state !== 'error' && state !== 'starting' && awake === 'unavailable' && (
        <div role="status" className="mt-4 max-w-sm">
          <button type="button" onClick={rearm} className="glass rounded-2xl px-4 py-3 text-left text-xs leading-relaxed text-muted">
            <span className="font-semibold text-white">{t('This browser won’t keep the screen on by itself.', '这个浏览器不会自动保持屏幕常亮。')}</span>{' '}
            {t('Tap here to try again — or set Auto-Lock to Never while you record (Settings → Display & Brightness on iPhone and iPad), so the phone doesn’t lock and pause the microphone.', '点这里再试一次；或者录音时把“自动锁定”设为“永不”（iPhone、iPad：设置 → 显示与亮度），免得锁屏后麦克风暂停。')}
          </button>
        </div>
      )}

      {interrupted && state !== 'error' && (
        <div className="glass mt-6 max-w-sm space-y-3 rounded-3xl border-primary/40 p-4">
          <p className="text-sm">{t('The microphone was interrupted — by a call, another app, or Scribe leaving the screen. Everything up to now is saved.', '麦克风被打断了（来电、其他应用，或 Scribe 离开了屏幕）。到目前为止的录音都已保存。')}</p>
          <button onClick={() => void rec.current?.recover()} className="rounded-full bg-primary px-5 py-2.5 text-sm font-bold text-black active:scale-95">
            {t('Continue recording', '继续录音')}
          </button>
        </div>
      )}

      {state === 'error' ? (
        <div className="mt-6 max-w-sm space-y-4">
          <p role="alert" className="text-sm text-danger">
            {error === 'blocked'
              ? t('Microphone access was blocked. Allow it in your browser settings and try again.', '麦克风权限被拒绝了。请在浏览器设置里允许后再试。')
              : t('No microphone could be opened on this device.', '这台设备上打不开麦克风。')}
          </p>
          <button onClick={onCancel} className="glass rounded-full px-5 py-2.5 text-sm font-semibold active:scale-95">{t('Back', '返回')}</button>
        </div>
      ) : (
        <div className="mt-8 flex items-center gap-5">
          <button onClick={discard} disabled={stopping} aria-label={t('Discard recording', '丢弃录音')} className="glass grid h-14 w-14 place-items-center rounded-full text-muted transition hover:text-danger active:scale-95">
            <IconTrash className="h-5 w-5" />
          </button>
          <button
            onClick={stop}
            disabled={state === 'starting' || stopping}
            aria-label={t('Stop and transcribe', '停止并转录')}
            className="grid h-20 w-20 place-items-center rounded-full bg-primary text-black shadow-[0_0_40px_rgba(var(--primary-rgb),0.5)] transition active:scale-95 disabled:opacity-50"
          >
            <IconStop className="h-8 w-8" />
          </button>
          <button
            onClick={() => {
              if (state === 'live') { rec.current?.pause(); setState('paused') } else if (state === 'paused') { rec.current?.resume(); setState('live') }
            }}
            disabled={state === 'starting'}
            aria-label={state === 'paused' ? t('Resume', '继续') : t('Pause', '暂停')}
            className="glass grid h-14 w-14 place-items-center rounded-full transition active:scale-95 disabled:opacity-50"
          >
            {state === 'paused' ? <IconPlay className="h-5 w-5" /> : <IconPause className="h-5 w-5" />}
          </button>
        </div>
      )}
      <p className="mt-6 max-w-sm text-xs leading-relaxed text-muted">
        {t(
          'Saved on this device as you go — three hours is about 43 MB. On a computer you can switch to other tabs and apps. On a phone or iPad, keep Scribe on screen — it keeps the screen on while recording: phones pause the microphone for web pages in the background or when they lock.',
          '边录边保存在本机，三小时约 43 MB。电脑上可以切到别的标签页和应用。手机或 iPad 上请让 Scribe 留在屏幕上（录音时会保持常亮）：网页进入后台或锁屏时，手机会暂停麦克风。',
        )}
      </p>
    </div>
  )
}
