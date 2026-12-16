/**
 * Copies text and says whether it worked; never throws (R-55-01).
 * `navigator.clipboard` exists only on HTTPS and localhost, so on plain HTTP
 * a temporary text field and `execCommand('copy')` are the only way. This is
 * the one place that uses either; the structure guard enforces it (R-55-03).
 */
export async function copyText(text: string): Promise<boolean> {
  // Without `await` before it, the fallback runs inside the click's gesture.
  if (typeof navigator === 'undefined' || !navigator.clipboard?.writeText) {
    return copyWithField(text)
  }
  try {
    await navigator.clipboard.writeText(text)
    return true
  } catch {
    return copyWithField(text)
  }
}

function copyWithField(text: string): boolean {
  const previous =
    document.activeElement instanceof HTMLElement
      ? document.activeElement
      : null
  // The modal's focus trap would pull focus out of a field outside the dialog.
  const host = previous?.closest('[role="dialog"]') ?? document.body
  const field = document.createElement('textarea')
  field.value = text
  field.readOnly = true
  field.setAttribute('aria-hidden', 'true')
  field.tabIndex = -1
  Object.assign(field.style, {
    position: 'fixed',
    top: '0',
    left: '0',
    width: '1px',
    height: '1px',
    padding: '0',
    border: '0',
    opacity: '0',
    // 16 px keeps iOS from zooming the page on focus.
    fontSize: '16px',
  })
  try {
    host.appendChild(field)
    field.focus({ preventScroll: true })
    field.select()
    field.setSelectionRange(0, text.length)
    return document.execCommand('copy')
  } catch {
    return false
  } finally {
    field.remove()
    previous?.focus({ preventScroll: true })
  }
}
