/** Copies text to the clipboard and says whether it actually landed.
 *
 *  The Clipboard API only works on a secure page and only when the browser lets the
 *  page write; on a plain-http page, or in a browser that refuses, it throws. The old
 *  selection trick is the fallback: a temporary hidden field, selected and copied. If
 *  both fail the caller shows the text so it can still be selected by hand. */
export async function copyText(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text)
      return true
    }
  } catch {
    // fall through to the selection trick
  }
  try {
    const field = document.createElement('textarea')
    field.value = text
    field.setAttribute('readonly', '')
    field.style.position = 'fixed'
    field.style.top = '-1000px'
    field.style.opacity = '0'
    document.body.appendChild(field)
    field.select()
    field.setSelectionRange(0, text.length)
    const copied = document.execCommand('copy')
    document.body.removeChild(field)
    return copied
  } catch {
    return false
  }
}
