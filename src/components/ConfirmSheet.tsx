import { Sheet, btn } from './Sheet'
import { useT } from '../lib/i18n'

// A confirmation for actions that can't be undone, in the app's own sheet
// style (the browser's confirm() can't be themed, and some in-app browsers
// block it).
export function ConfirmSheet({ title, body, action, danger = true, onConfirm, onCancel }: { title: string; body: string; action: string; danger?: boolean; onConfirm: () => void; onCancel: () => void }) {
  const t = useT()
  return (
    <Sheet
      title={title}
      alert
      top
      onClose={onCancel}
      footer={
        <div className="flex gap-3">
          <button type="button" onClick={onCancel} className={`${btn.quiet} flex-1`}>
            {t('Cancel', '取消')}
          </button>
          <button type="button" autoFocus onClick={onConfirm} className={`${danger ? btn.danger : btn.primary} flex-1`}>
            {action}
          </button>
        </div>
      }
    >
      <p className="text-sm leading-relaxed text-muted">{body}</p>
    </Sheet>
  )
}
