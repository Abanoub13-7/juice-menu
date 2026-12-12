---
name: menu-pdf
description: The A3 menu PDF renderer - puppeteer-core 26, the Lambda chromium pack, the two-pass measure/render, and the pixel comparison a version bump must pass. Read before touching api/menu-pdf.ts or src/lib/menuPdfServer.ts.
---

# The menu PDF

## Shape of it
- `api/menu-pdf.ts` is the Vercel function: keep its server-side platform-admin authorization in place. It fetches `get_menu_bundle`, and it streams the PDF back.
- `src/lib/menuPdfServer.ts` does the work: measure the rows at the column width, pack them into
  columns, render the sheet, print it. `src/lib/menuPrint.ts` and `src/lib/menuInput.ts` are the pure
  parts shared with the browser preview.
- `api/_menu-renderer.mjs` is a **generated bundle** of `menuPdfServer.ts`, committed so the function
  can import it. Never edit it: edit the TypeScript and run `node scripts/bundle-renderer.mjs` (part of
  `npm run build`).

## The browser
- `puppeteer-core` 26, which needs **Node 22.12 or newer** (`engines.node` is `22.x` for that reason).
- Serverless: `@sparticuz/chromium-min`, which ships no browser. The version in
  `CHROMIUM_PACK_URL` (`v131.0.1`) is the release pack downloaded into `/tmp` on a cold start, with a
  45 second cap; a pack that cannot be fetched answers 503 `browser-unavailable`, not a hang.
- Local: `/usr/bin/google-chrome`, or `CHROME_PATH`.
- `api/menu-pdf.ts` sets `AWS_EXECUTION_ENV=AWS_Lambda_nodejs22.x` before the browser module loads,
  so the pack unpacks the right system libraries. Removing that line breaks the deploy, not the dev
  machine.

## Printing
A3 is pinned: `page.pdf({ width: '420mm', height: '297mm', printBackground: true, preferCSSPageSize: true })`.
Photos are redrawn once at the size they are actually printed (560px, lossless PNG, transparency kept
for the logo); a photo too small for the band is marked `imageSmall` and framed smaller instead of
being stretched. Previews are JPEG screenshots of each `.page` element, so the owner approves the sheet
he will get.

## Changing a dependency or the renderer
The sheet is the product: a bump that shifts a line by a pixel is a regression the owner sees. So:
1. Render the real menu (`alharam` is the one with 16 sections and 3 pages) before and after with the same menu snapshot and assets.
2. Compare page count, page box, extracted text, and **pixel-diff every page** at 72dpi. The bar is
   zero differing pixels; anything else must be explained before it ships.
3. Do the same through the deployed path (the Lambda pack, `VERCEL=1`) as through the local Chrome,
   because that is the browser production actually runs.
4. State the Node requirement and the pack version in the patch notes: a puppeteer major moves the
   Node floor, and the pack is pinned separately from it.
