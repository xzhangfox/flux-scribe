import { useEffect, type ReactNode } from 'react'
import { IconX } from './icons'
import { useT } from '../lib/i18n'

// The Flux bottom sheet (as in Flux Nutrition's training sheets): rises
// from the bottom on a phone, a centred card on a computer; the backdrop,
// Escape or the close button dismiss it. Actions sit in a footer that
// never covers the scrolling part.
export function Sheet({
  title,
  label,
  onClose,
  children,
  footer,
  wide,
  alert,
  top,
}: {
  title?: ReactNode
  label?: string
  /** Leave out for a sheet that can't be dismissed (work in progress). */
  onClose?: () => void
  children?: ReactNode
  footer?: ReactNode
  wide?: boolean
  alert?: boolean
  /** Above another sheet. */
  top?: boolean
}) {
  const t = useT()
  useEffect(() => {
    if (!onClose) return
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])
  return (
    <div
      className={`sheet-root fixed inset-0 ${top ? 'z-[80]' : 'z-[70]'} flex items-end justify-center sm:items-center sm:p-6`}
      role={alert ? 'alertdialog' : 'dialog'}
      aria-modal="true"
      aria-label={label || (typeof title === 'string' ? title : undefined)}
    >
      <button type="button" tabIndex={-1} aria-label={t('Close', '关闭')} className="sheet-scrim absolute inset-0 cursor-default bg-black/60 backdrop-blur-sm" onClick={onClose} disabled={!onClose} />
      <div className={`sheet-panel glass-panel fade-up relative flex max-h-[88dvh] w-full flex-col rounded-t-[2rem] border-b-0 shadow-2xl sm:rounded-[2rem] sm:border-b ${wide ? 'max-w-lg' : 'max-w-sm'}`}>
        {(title || onClose) && (
          <div className="flex shrink-0 items-start justify-between gap-3 px-6 pb-2 pt-5">
            <div className="min-w-0 flex-1">{typeof title === 'string' ? <h2 className="text-lg font-bold leading-snug">{title}</h2> : title}</div>
            {onClose && (
              <button type="button" onClick={onClose} aria-label={t('Close', '关闭')} className="grid size-9 shrink-0 place-items-center rounded-full border border-white/10 bg-white/5 text-muted transition hover:text-white active:scale-90">
                <IconX className="h-[18px] w-[18px]" />
              </button>
            )}
          </div>
        )}
        <div className={`no-scrollbar flex-1 overflow-y-auto px-6 ${footer ? 'pb-4' : 'pb-[max(1.5rem,env(safe-area-inset-bottom))]'}`}>{children}</div>
        {footer && <div className="shrink-0 border-t border-white/10 px-6 pb-[max(1.25rem,env(safe-area-inset-bottom))] pt-4">{footer}</div>}
      </div>
    </div>
  )
}

/** The family's two button looks, for sheets and cards. */
export const btn = {
  primary: 'flex items-center justify-center gap-2 rounded-full bg-primary px-5 py-3 text-sm font-bold text-black shadow-[0_0_24px_rgba(var(--primary-rgb),0.3)] transition active:scale-95 disabled:opacity-40',
  quiet: 'flex items-center justify-center gap-2 rounded-full border border-white/10 bg-white/5 px-5 py-3 text-sm font-semibold text-muted transition hover:text-white active:scale-95',
  danger: 'flex items-center justify-center gap-2 rounded-full bg-danger px-5 py-3 text-sm font-bold text-white transition active:scale-95 disabled:opacity-40',
}

/** Small caps label above a field or a card's content. */
export const eyebrow = 'text-[10px] font-bold uppercase tracking-[0.2em] text-muted'
