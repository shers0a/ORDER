import { useEffect, useRef, useState, type ReactNode } from 'react'

/** A modal. `children` gets `close`; however it closes (Escape too), focus goes back to what opened it. */
export function Dialog({ label, onClose, children }: { label: string; onClose: () => void; children: (close: () => void) => ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null)
  const [opener] = useState(() => document.activeElement as HTMLElement | null)
  useEffect(() => {
    ref.current?.showModal()
    ref.current?.querySelector<HTMLElement>('[data-autofocus]')?.focus()
  }, [])
  const onDialogClose = () => {
    onClose()
    if (opener?.isConnected) opener.focus()
  }
  return (
    <dialog ref={ref} className="dialog" aria-label={label} onClose={onDialogClose}>
      {children(() => ref.current?.close())}
    </dialog>
  )
}
