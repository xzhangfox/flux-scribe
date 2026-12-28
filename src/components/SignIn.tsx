import { useState } from 'react'
import { Logo } from './Logo'
import { Launcher } from '../../flux-ui/Launcher'
import { IconCheck } from './icons'
import { enterGuest, signIn, type Auth } from '../lib/session'
import { localError, useT } from '../lib/i18n'
import { Sheet, btn } from './Sheet'

// Flux's sign-in, in Scribe's skin: a Flux account, or the guest demo.
export function SignIn({ onAuth }: { onAuth: (a: Auth) => void }) {
  const t = useT()
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [remember, setRemember] = useState(true)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    setError('')
    setBusy(true)
    try {
      onAuth(await signIn(email, password, remember))
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      setBusy(false)
    }
  }

  const label = 'mb-3 block text-[10px] font-bold uppercase tracking-[0.3em] text-muted transition-colors group-focus-within:text-primary'
  const input = 'w-full border-b border-white/10 bg-transparent py-3 text-xl font-light outline-none transition placeholder:text-white/10 focus:border-primary'

  return (
    <div className="relative grid min-h-dvh place-items-center overflow-hidden px-6 py-10">
      <Launcher app="scribe" />
      <div className="breathe pointer-events-none absolute left-1/2 top-[18%] h-80 w-80 -translate-x-1/2 rounded-full bg-primary/15 blur-3xl" />
      <div className="fade-up relative w-full max-w-md">
        <div className="mb-10 flex flex-col items-center text-center">
          <Logo className="h-14 w-14" />
          <h1 className="mt-6 text-4xl font-light tracking-tighter sm:text-5xl">{t('Sign In', '登录')}</h1>
          <p className="mt-3 text-[10px] font-bold uppercase tracking-[0.3em] text-muted">{t('Flux Scribe · Use your Flux account', 'Flux Scribe · 使用你的 Flux 账号')}</p>
        </div>

        <form onSubmit={submit} className="space-y-7">
          <div className="group">
            <label htmlFor="email" className={label}>{t('Email address', '邮箱')}</label>
            <input id="email" type="email" required autoComplete="email" autoCapitalize="none" spellCheck={false} value={email} onChange={(e) => setEmail(e.target.value)} className={input} placeholder="name@domain.com" />
          </div>
          <div className="group">
            <label htmlFor="password" className={label}>{t('Password', '密码')}</label>
            <input id="password" type="password" required autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} className={input} placeholder="••••••••" />
          </div>
          <button type="button" onClick={() => setRemember(!remember)} className="group flex items-center gap-3" aria-pressed={remember}>
            <span className={`grid h-6 w-6 place-items-center rounded-lg border transition ${remember ? 'border-primary bg-primary text-black' : 'border-white/15 group-hover:border-primary/50'}`}>
              {remember && <IconCheck className="h-4 w-4" />}
            </span>
            <span className="text-[11px] font-bold uppercase tracking-widest text-muted group-hover:text-white">{t('Keep me signed in', '保持登录')}</span>
          </button>

          {error && <p role="alert" className="rounded-2xl border border-danger/25 bg-danger/10 p-4 text-xs font-semibold text-danger">{localError(error)}</p>}

          <button
            type="submit"
            disabled={busy}
            className={`flex h-16 w-full items-center justify-center gap-3 rounded-full text-xs font-bold uppercase tracking-[0.3em] transition ${busy ? 'cursor-wait bg-white/5 text-muted' : 'bg-primary text-black shadow-[0_15px_40px_rgba(var(--primary-rgb),0.3)] hover:scale-[1.02] active:scale-95'}`}
          >
            {busy && <span className="h-4 w-4 animate-spin rounded-full border-2 border-white/20 border-t-white" />}
            {busy ? t('Verifying', '验证中') : t('Sign in', '登录')}
          </button>
        </form>

        <div className="my-9 flex items-center">
          <div className="h-px flex-1 bg-white/10" />
          <span className="px-5 text-[9px] font-bold uppercase tracking-[0.4em] text-muted">{t('or', '或')}</span>
          <div className="h-px flex-1 bg-white/10" />
        </div>

        <button
          onClick={() => onAuth(enterGuest())}
          disabled={busy}
          className="glass h-14 w-full rounded-full text-[11px] font-bold uppercase tracking-[0.3em] text-muted transition hover:border-primary/40 hover:text-white active:scale-95"
        >
          {t('Explore the demo as a guest', '以访客身份体验演示')}
        </button>
        <p className="mt-4 text-center text-xs leading-relaxed text-muted">{t('The demo opens a sample meeting with its transcript, minutes and Q&A. Recording and transcription need a Flux account.', '演示里有一场示例会议，可以看逐字稿、纪要和问答。录音和转录需要 Flux 账号。')}</p>
      </div>
    </div>
  )
}

/** Shown when a guest tries something that needs an account. */
export function NeedsAccount({ onSignIn, onClose }: { onSignIn: () => void; onClose: () => void }) {
  const t = useT()
  return (
    <Sheet
      label={t('Sign in required', '需要登录')}
      onClose={onClose}
      footer={
        <div className="space-y-2">
          <button onClick={onSignIn} className={`${btn.primary} w-full`}>{t('Sign in', '登录')}</button>
          <button onClick={onClose} className={`${btn.quiet} w-full border-transparent bg-transparent`}>{t('Keep exploring', '继续看看')}</button>
        </div>
      }
    >
      <div className="pt-2 text-center">
        <Logo className="mx-auto h-10 w-10" />
        <h2 className="mt-4 text-lg font-bold">{t('Sign in to record', '登录后才能录音')}</h2>
        <p className="mt-2 text-sm text-muted">{t('Recording, uploads and transcription use your Flux account. The guest demo is read-only.', '录音、上传和转录都需要用你的 Flux 账号。访客演示只能查看。')}</p>
      </div>
    </Sheet>
  )
}
