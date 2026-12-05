/**
 * Prints the shop's menu sheet from the browser.
 *
 * The sheet is measured and built inside a hidden frame and printed from that frame, which
 * keeps it off the app's own styles and gives it a real 420x297mm page box: the stylesheet
 * carries `@page { size: 420mm 297mm; margin: 0 }`, so the print sheet opens on A3 landscape
 * instead of whatever the device defaults to.
 *
 * Two passes are needed: column packing depends on the real height of every row, and heights
 * only exist after the browser has laid the rows out at the column width.
 */

import { measureHtml, pageCount, renderHtml, type MenuHeights, type MenuPrintInput } from './menuPrint'

function createFrame(): HTMLIFrameElement {
  const frame = document.createElement('iframe')
  frame.setAttribute('aria-hidden', 'true')
  frame.setAttribute('tabindex', '-1')
  frame.style.cssText =
    'position:fixed;left:-10000px;top:0;width:1240px;height:1754px;border:0;opacity:0;pointer-events:none'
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
  await Promise.all(
    Array.from(doc.images).map(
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

export interface MenuSheet {
  /** The sheet exactly as it prints. */
  printHtml: string
  /** The same sheet, scaled down to be looked at on a phone. */
  previewHtml: string
  pages: number
}

/** Builds the sheet and measures it, without printing anything yet. */
export async function prepareMenuSheet(input: MenuPrintInput): Promise<MenuSheet> {
  const frame = createFrame()
  try {
    const measureDoc = await write(frame, measureHtml(input))
    await settle(measureDoc)
    const heights = readHeights(measureDoc)
    const pages = pageCount(input, heights)
    const printHtml = renderHtml(input, heights)
    const previewHtml = printHtml.replace('</head>', '<style>html{background:#eee9dd}body{zoom:.34}</style></head>')
    return { printHtml, previewHtml, pages }
  } finally {
    frame.remove()
  }
}

/** Opens the device's print sheet on the menu, with the page box already A3 landscape. */
export async function printMenuSheet(printHtml: string): Promise<void> {
  const frame = createFrame()
  try {
    const doc = await write(frame, printHtml)
    await settle(doc)
    const target = frame.contentWindow
    if (!target) throw new Error('frame-missing')
    target.focus()
    target.print()
  } finally {
    // The frame has to outlive the print call: the sheet is drawn from it.
    window.setTimeout(() => frame.remove(), 120000)
  }
}
