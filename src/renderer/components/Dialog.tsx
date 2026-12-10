import { useEffect, useId, useRef, type ReactNode } from 'react'
import { useI18n } from '../i18n'
import { CloseIcon } from './Icons'

interface ModalProps {
  title: string
  onClose: () => void
  children: ReactNode
  /** Buttons shown at the bottom right. */
  footer?: ReactNode
  /** Extra content at the bottom left (e.g. a Delete button). */
  footerStart?: ReactNode
  width?: string
  testId?: string
}

/**
 * A native modal <dialog>: focus is trapped, the page behind is inert and Esc closes it.
 * It appears and disappears instantly, like everything else in the app.
 */
export function Modal({
  title,
  onClose,
  children,
  footer,
  footerStart,
  width = '32rem',
  testId
}: ModalProps): React.JSX.Element {
  const ref = useRef<HTMLDialogElement>(null)
  const titleId = useId()
  const { t } = useI18n()

  useEffect(() => {
    const d = ref.current
    if (d && !d.open) d.showModal()
    return () => {
      if (d?.open) d.close()
    }
  }, [])

  return (
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      data-testid={testId}
      className="modal"
      style={{ width: `min(${width}, calc(100vw - 2rem))` }}
      onCancel={(e) => {
        e.preventDefault()
        onClose()
      }}
    >
      <header className="flex items-center justify-between border-b-2 border-ink pb-2 ps-5 pe-2 pt-2">
        <h2 id={titleId} className="text-xl font-semibold">
          {title}
        </h2>
        <button type="button" className="icon-btn" aria-label={t('common.close')} onClick={onClose}>
          <CloseIcon size={20} />
        </button>
      </header>
      <div className="max-h-[calc(100vh-12rem)] overflow-y-auto px-5 py-4">{children}</div>
      {(footer || footerStart) && (
        <footer className="flex items-center gap-2 border-t-2 border-ink px-5 py-3">
          <div className="me-auto flex gap-2">{footerStart}</div>
          {footer}
        </footer>
      )}
    </dialog>
  )
}

/** A labelled form row used inside dialogs. */
export function Field({
  label,
  htmlFor,
  children
}: {
  label: string
  htmlFor?: string
  children: ReactNode
}): React.JSX.Element {
  return (
    <div className="flex flex-col gap-1">
      <label htmlFor={htmlFor} className="label-caps">
        {label}
      </label>
      {children}
    </div>
  )
}
