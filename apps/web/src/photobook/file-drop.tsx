import {
  useEffect,
  useState,
  type DragEvent,
  type DragEventHandler,
} from 'react'
import { useTranslation } from 'react-i18next'

/** Real files only: an image dragged out of the page also carries its address. */
function hasFiles(event: DragEvent): boolean {
  const types = Array.from(event.dataTransfer.types)
  return (
    types.includes('Files') &&
    !types.includes('text/uri-list') &&
    !types.includes('text/html')
  )
}

/**
 * Files dragged over the book (R-56-10). Spread `handlers` on the element that
 * takes the drop. `active` is false for visitors, paused uploads and while a
 * dialog covers the book: then a file drop does nothing, and no overlay shows.
 */
export function useFileDrop(options: {
  active: boolean
  onFiles: (files: File[]) => void
}): {
  dragging: boolean
  handlers: {
    onDragEnter: DragEventHandler
    onDragOver: DragEventHandler
    onDragLeave: DragEventHandler
    onDrop: DragEventHandler
  }
} {
  const { active, onFiles } = options
  const [dragging, setDragging] = useState(false)

  useEffect(() => {
    if (!active) setDragging(false)
  }, [active])

  // Always cancelled for files, so the browser never leaves the page for one.
  const over: DragEventHandler = (event) => {
    if (!hasFiles(event)) return
    event.preventDefault()
    event.dataTransfer.dropEffect = active ? 'copy' : 'none'
    if (active) setDragging(true)
  }

  return {
    dragging: dragging && active,
    handlers: {
      onDragEnter: over,
      onDragOver: over,
      onDragLeave: (event) => {
        // Moving onto a child also leaves: only leaving the element counts.
        const to = event.relatedTarget
        if (to instanceof Node && event.currentTarget.contains(to)) return
        setDragging(false)
      },
      onDrop: (event) => {
        setDragging(false)
        if (!hasFiles(event)) return
        event.preventDefault()
        const files = Array.from(event.dataTransfer.files)
        if (active && files.length > 0) onFiles(files)
      },
    },
  }
}

/** “Drop photos to add them”; fills its nearest positioned ancestor. */
export function DropOverlay() {
  const { t } = useTranslation()
  return (
    <div
      data-testid="drop-overlay"
      className="pointer-events-none absolute inset-0 z-30 bg-card/90 p-3"
    >
      <p className="m-0 flex h-full items-center justify-center rounded-card border-2 border-dashed border-foreground px-4 text-center text-lg font-semibold">
        {t('photobook.dropOverlay')}
      </p>
    </div>
  )
}
