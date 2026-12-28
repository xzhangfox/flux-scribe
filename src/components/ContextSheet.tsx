import { useState } from 'react'
import { durationLabel } from '../lib/format'
import { useT } from '../lib/i18n'
import { IconSparkle } from './icons'
import { Sheet, btn, eyebrow } from './Sheet'

// Optional, but the cheapest accuracy boost there is: participant names
// and jargon let the model spell them right and name the speakers.
export function ContextSheet({ durationSec, parts, defaultTitle, onSubmit, onDiscard, onLater }: { durationSec: number; parts: number; defaultTitle: string; onSubmit: (title: string, context: string) => void; onDiscard: () => void; onLater?: () => void }) {
  const t = useT()
  const [title, setTitle] = useState(defaultTitle)
  const [context, setContext] = useState('')
  const [busy, setBusy] = useState(false)
  // (each part takes about half a minute to a minute and a half)
  const low = Math.max(1, Math.round(parts * 0.6))
  const high = Math.max(low + 1, Math.round(parts * 1.4))
  const field = 'w-full rounded-2xl border border-white/10 bg-black/25 px-4 py-3 text-sm outline-none transition placeholder:text-muted/60 focus:border-primary/60'
  const submit = () => {
    if (busy) return
    setBusy(true)
    onSubmit(title.trim() || defaultTitle, context.trim())
  }
  return (
    <Sheet
      wide
      label={t('Before transcribing', '转录前')}
      onClose={onLater}
      title={
        <div>
          <h2 className="text-lg font-bold">{t('Ready to transcribe', '准备转录')}</h2>
          <p className="mt-1 text-sm text-muted">
            {t(`${durationLabel(durationSec, false)} of audio.`, `${durationLabel(durationSec, true)}的录音。`)}
            {parts > 1 &&
              t(
                ` A long one: it's transcribed in ${parts} parts, roughly ${low}–${high} min in all. Each part is saved as it finishes.`,
                `录音较长，会分 ${parts} 段转录，总共大约 ${low}–${high} 分钟。每段转完就会保存。`,
              )}
          </p>
        </div>
      }
      footer={
        <div className="flex gap-3">
          <button type="button" onClick={onDiscard} className={`${btn.quiet} flex-1 hover:text-danger`}>{t('Discard', '丢弃')}</button>
          <button type="button" onClick={submit} disabled={busy} className={`${btn.primary} flex-[2]`}>
            <IconSparkle className="h-4 w-4" /> {t('Transcribe', '开始转录')}
          </button>
        </div>
      }
    >
      <form
        className="space-y-5 pt-2"
        onSubmit={(e) => {
          e.preventDefault()
          submit()
        }}
      >
        <label className="block">
          <span className={eyebrow}>{t('Title', '标题')}</span>
          <input value={title} onChange={(e) => setTitle(e.target.value)} enterKeyHint="go" className={`${field} mt-2`} />
        </label>
        <label className="block">
          <span className={eyebrow}>
            {t("Who's speaking, and about what?", '谁在说话，聊什么？')} <span className="normal-case tracking-normal">{t('(optional)', '（可选）')}</span>
          </span>
          <textarea
            value={context}
            onChange={(e) => setContext(e.target.value)}
            rows={3}
            placeholder={t('e.g. Maya (PM), Leo (engineering), Priya (design) — Q4 launch, Flux Scribe beta', '例如：小林（产品）、阿杰（工程）、Priya（设计）——Q4 发布、Flux Scribe 内测')}
            className={`${field} mt-2 resize-none`}
          />
          <span className="mt-1.5 block text-xs text-muted">{t('Names and terms here help get spellings and speakers right.', '写上人名和术语，能让拼写和说话人识别更准。')}</span>
        </label>
      </form>
    </Sheet>
  )
}
