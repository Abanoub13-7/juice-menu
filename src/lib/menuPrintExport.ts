/**
 * Hands the owner the shop's printable menu.
 *
 * The sheet is measured and built inside a hidden frame and then printed from that frame,
 * which is what keeps it off the app's own styles and gives it a real 420x297mm page box.
 * The browser's print sheet is where it becomes a PDF: on every platform that is the
 * "Save as PDF" destination, so the file the owner keeps is vector text at the sheet's own
 * size, not a picture of the page.
 *
 * The two passes are needed: column packing depends on the real height of every row, and
 * heights only exist after the browser has laid the rows out at the column width.
 */

import { measureHtml, pageCount, renderHtml, type MenuHeights, type MenuPrintInput } from './menuPrint'

function createFrame(): HTMLIFrameElement {
  const frame = document.createElement('iframe')
  frame.setAttribute('aria-hidden', 'true')
  frame.setAttribute('tabindex', '-1')
  frame.style.cssText = 'position:fixed;left:-10000px;top:0;width:1240px;height:1754px;border:0;opacity:0;pointer-events:none'
  document.body.appendChild(frame)
  return frame
}

async function write(frame: HTMLIFrameElement, html: string): Promise<Document> {
  await new Promise<void>((resolve, reject) => {
    const timer = window.setTimeout(() => reject(new Error('frame-timeout')), 15000)
    frame.onload = () => {
      window.clearTimeout(timer)
      resolve()
    }
    const doc = frame.contentDocument
    if (!doc) {
      window.clearTimeout(timer)
      reject(new Error('frame-missing'))
      return
    }
    doc.open()
    doc.write(html)
    doc.close()
  })
  const doc = frame.contentDocument
  if (!doc) throw new Error('frame-missing')
  return doc
}

/** Fonts and photos have to be there before anything is measured or printed. */
async function settle(doc: Document): Promise<void> {
  try {
    await doc.fonts?.ready
  } catch {
    // an older engine without the font set: the stylesheet's own fallback applies
  }
  const images = Array.from(doc.images)
  await Promise.all(
    images.map(
      (image) =>
        new Promise<void>((resolve) => {
          if (image.complete) {
            resolve()
            return
          }
          const done = () => resolve()
          image.addEventListener('load', done, { once: true })
          image.addEventListener('error', done, { once: true })
        }),
    ),
  )
  await new Promise<void>((resolve) => window.requestAnimationFrame(() => resolve()))
}

function readHeights(doc: Document): MenuHeights {
  const heights: MenuHeights = {}
  doc.querySelectorAll<HTMLElement>('[data-h]').forEach((element) => {
    const id = element.dataset.h
    if (id) heights[id] = element.getBoundingClientRect().height
  })
  return heights
}

export interface MenuExportResult {
  pages: number
}

/** Builds the shop's menu sheet and opens the print sheet on it. */
export async function exportMenuPdf(input: MenuPrintInput): Promise<MenuExportResult> {
  const frame = createFrame()
  try {
    const measureDoc = await write(frame, measureHtml(input))
    await settle(measureDoc)
    const heights = readHeights(measureDoc)
    const pages = pageCount(input, heights)
    const printHtml = renderHtml(input, heights)
    const printDoc = await write(frame, printHtml)
    await settle(printDoc)
    const target = frame.contentWindow
    if (!target) throw new Error('frame-missing')
    try {
      target.focus()
      target.print()
    } catch {
      // A browser that will not print a frame still gets the sheet, on its own tab, where
      // its own print or share sheet can take it from there.
      const url = URL.createObjectURL(new Blob([printHtml], { type: 'text/html' }))
      window.open(url, '_blank', 'noopener')
      window.setTimeout(() => URL.revokeObjectURL(url), 120000)
    }
    return { pages }
  } finally {
    // The frame has to outlive the print call: the sheet is drawn from it.
    window.setTimeout(() => frame.remove(), 120000)
  }
}
