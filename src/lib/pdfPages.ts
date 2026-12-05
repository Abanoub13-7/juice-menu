/**
 * Draws the pages of a finished PDF as pictures, in the browser, so the owner can look at the
 * very file that will be saved. The viewer library is loaded only when a menu is exported.
 */
export async function renderPdfPages(pdf: Blob, width = 900): Promise<string[]> {
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs')
  const worker = (await import('pdfjs-dist/legacy/build/pdf.worker.min.mjs?url')).default
  pdfjs.GlobalWorkerOptions.workerSrc = worker
  const doc = await pdfjs.getDocument({ data: new Uint8Array(await pdf.arrayBuffer()) }).promise
  const pages: string[] = []
  try {
    for (let number = 1; number <= doc.numPages; number += 1) {
      const page = await doc.getPage(number)
      const base = page.getViewport({ scale: 1 })
      const viewport = page.getViewport({ scale: width / base.width })
      const canvas = document.createElement('canvas')
      canvas.width = Math.round(viewport.width)
      canvas.height = Math.round(viewport.height)
      const context = canvas.getContext('2d')
      if (!context) throw new Error('canvas')
      await page.render({ canvasContext: context, viewport }).promise
      pages.push(canvas.toDataURL('image/jpeg', 0.85))
      page.cleanup()
    }
  } finally {
    await doc.destroy()
  }
  return pages
}
