import { AWAKE_MP4, AWAKE_WEBM } from './awakeMedia'

// Keeping the screen on while Scribe records (and while it processes): a
// phone or iPad that dims and locks itself suspends the page, and with it
// the microphone.
//
//   - The Screen Wake Lock, asked for from the tap that starts recording
//     (Safari only grants it from a tap), asked for again whenever it's let
//     go — the page coming back on screen, the system releasing it — and on
//     any tap while it isn't held.
//   - Where that isn't there or doesn't work — iPhone and iPad before iOS
//     16.4, Scribe added to the Home Screen before iOS 18.4, a refusal — a
//     tiny silent video playing out of sight, which keeps the screen on the
//     way a playing video does.
//
// Held per reason ("recording", a meeting being processed): the screen may
// sleep again when none is left.

type Sentinel = EventTarget & { released?: boolean; release: () => Promise<void> }
type WakeLockApi = { request: (type: 'screen') => Promise<Sentinel> }

/** on: the screen is kept on. off: nothing asks for it. pending: being asked for. unavailable: this browser won't. */
export type AwakeState = 'off' | 'pending' | 'on' | 'unavailable'

const reasons = new Set<string>()
const listeners = new Set<(s: AwakeState) => void>()
let sentinel: Sentinel | null = null
let asking = false
let nativeFailed = false
let video: HTMLVideoElement | null = null
let videoOn = false
let videoFailed = false
let state: AwakeState = 'off'
let watchdog = 0

const api = () => (typeof navigator !== 'undefined' ? ((navigator as unknown as { wakeLock?: WakeLockApi }).wakeLock ?? null) : null)

/** iPhone, iPad (also when it says it's a Mac) or iPod. */
function apple() {
  const ua = navigator.userAgent
  return /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1)
}
/** iOS's version, from "OS 17_5" or Safari's "Version/17.5" (0 when unknown). */
function iosVersion() {
  const m = /OS (\d+)_(\d+)/.exec(navigator.userAgent) || /Version\/(\d+)\.(\d+)/.exec(navigator.userAgent)
  return m ? Number(m[1]) + Number(m[2]) / 100 : 0
}
/** Opened from the Home Screen: there the wake lock does nothing before iOS 18.4. */
function oldHomeScreenApp() {
  const standalone = (navigator as unknown as { standalone?: boolean }).standalone === true || !!window.matchMedia?.('(display-mode: standalone)')?.matches
  const v = iosVersion()
  return apple() && standalone && v > 0 && v < 18.04
}
const needsVideo = () => !api() || nativeFailed || oldHomeScreenApp()

function set(next: AwakeState) {
  if (next === state) return
  state = next
  for (const l of listeners) l(state)
}
function update() {
  if (!reasons.size) return set('off')
  if ((sentinel && !sentinel.released) || videoOn) return set('on')
  if (asking) return set('pending')
  // (neither has worked here — a tap may still get it)
  set(videoFailed ? 'unavailable' : 'pending')
}

function playVideo() {
  if (typeof document === 'undefined') return
  if (!video) {
    video = document.createElement('video')
    video.setAttribute('playsinline', '')
    video.setAttribute('webkit-playsinline', '')
    video.setAttribute('aria-hidden', 'true')
    video.setAttribute('title', 'Keeping the screen on')
    video.loop = true
    video.preload = 'auto'
    for (const [src, type] of [
      [AWAKE_MP4, 'video/mp4'],
      [AWAKE_WEBM, 'video/webm'],
    ]) {
      const s = document.createElement('source')
      s.src = src
      s.type = type
      video.appendChild(s)
    }
    // (in the page but out of sight: iOS needs it in the document)
    Object.assign(video.style, { position: 'fixed', left: '-100px', top: '-100px', width: '2px', height: '2px', opacity: '0', pointerEvents: 'none' })
    video.addEventListener('playing', () => ((videoOn = true), (videoFailed = false), update()))
    video.addEventListener('pause', () => ((videoOn = false), update()))
    video.addEventListener('ended', () => void video?.play().catch(() => {}))
    document.body.appendChild(video)
  }
  if (!video.paused) return
  const p = video.play()
  if (p)
    p.catch(() => {
      // (refused without a tap: the next tap tries again)
      videoFailed = true
      update()
    })
}
function stopVideo() {
  video?.pause()
  videoOn = false
}

/** Asks for the screen to stay on, if anything wants it and it isn't held. Call it from a tap when you can. */
export function rearm() {
  if (!reasons.size || typeof document === 'undefined' || document.hidden) return update()
  const wl = api()
  if (wl && !nativeFailed && !(sentinel && !sentinel.released) && !asking) {
    asking = true
    wl.request('screen')
      .then((s) => {
        asking = false
        if (!reasons.size) return void s.release().catch(() => {})
        sentinel = s
        s.addEventListener('release', () => {
          if (sentinel === s) sentinel = null
          update()
          // (let go while still wanted — the system, a tab switch: ask again)
          if (reasons.size && !document.hidden) setTimeout(rearm, 300)
        })
        update()
      })
      .catch(() => {
        asking = false
        // (refused — no tap, a battery saver, a policy: the video takes over)
        nativeFailed = true
        playVideo()
        update()
      })
  }
  if (needsVideo()) playVideo()
  update()
}

const onVisible = () => {
  if (!document.hidden) rearm()
}
// (a tap while it isn't held gets it back: Safari grants it only then)
const onTap = () => {
  if (reasons.size && !((sentinel && !sentinel.released) || videoOn)) {
    nativeFailed = false
    rearm()
  }
}

/** The screen stays on for `reason` until `letSleep(reason)`. */
export function keepAwake(reason: string) {
  const first = !reasons.size
  reasons.add(reason)
  if (first && typeof document !== 'undefined') {
    document.addEventListener('visibilitychange', onVisible)
    document.addEventListener('pointerdown', onTap, true)
    document.addEventListener('keydown', onTap, true)
    window.clearInterval(watchdog)
    watchdog = window.setInterval(() => {
      if (!((sentinel && !sentinel.released) || videoOn)) rearm()
    }, 15_000)
  }
  rearm()
}

export function letSleep(reason: string) {
  if (!reasons.delete(reason) || reasons.size) return
  document.removeEventListener('visibilitychange', onVisible)
  document.removeEventListener('pointerdown', onTap, true)
  document.removeEventListener('keydown', onTap, true)
  window.clearInterval(watchdog)
  sentinel?.release().catch(() => {})
  sentinel = null
  stopVideo()
  nativeFailed = false
  videoFailed = false
  update()
}

/** Follows whether the screen is being kept on. */
export function onAwake(listener: (s: AwakeState) => void) {
  listeners.add(listener)
  listener(state)
  return () => void listeners.delete(listener)
}
export const awakeState = () => state
