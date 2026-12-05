// Bundles the A3 menu renderer into api/_menu-renderer.mjs. The function runtime loads
// plain ES modules, so the TypeScript sources under src/ (extension-less imports) cannot be
// imported from api/ directly; one self-contained file can. The headless browser stays external.
import { build } from 'esbuild'

await build({
  entryPoints: ['src/lib/menuPdfServer.ts'],
  outfile: 'api/_menu-renderer.mjs',
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node20',
  external: ['puppeteer-core', '@sparticuz/chromium'],
  banner: { js: "import { createRequire as __cr } from 'node:module'; const require = __cr(import.meta.url);" },
  logLevel: 'info',
})
