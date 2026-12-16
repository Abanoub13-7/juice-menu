import puppeteer from 'puppeteer-core'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
const BASE = 'https://juice-menu-eight.vercel.app'
const SHOP = 'alharam'
const wait = (ms) => new Promise((r) => setTimeout(r, ms))
const browser = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: true,
  userDataDir: mkdtempSync(join(tmpdir(), 'mk-')), args: ['--no-sandbox', '--disable-dev-shm-usage', '--disable-gpu'] })
async function frame(label) {
  const page = await browser.newPage()
  await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 3, isMobile: true, hasTouch: true })
  await page.setBypassServiceWorker(true)
  await page.setCacheEnabled(false)
  await page.setRequestInterception(true)
  page.on('request', (req) => (/\/assets\/index-[A-Za-z0-9_-]+\.js/.test(req.url()) ? req.abort('failed') : req.continue()))
  await page.goto(`${BASE}/s/${SHOP}`, { waitUntil: 'domcontentloaded', timeout: 40000 })
  await wait(320)
  const state = await page.evaluate(() => {
    const img = document.getElementById('jm-boot-mark')
    return { splash: Boolean(document.getElementById('jm-boot-splash')), src: img ? img.getAttribute('src') : null,
      painted: img ? img.complete && img.naturalWidth > 0 : false, natural: img ? `${img.naturalWidth}x${img.naturalHeight}` : null }
  })
  console.log(`[live/${label}] ${JSON.stringify(state)}`)
  await page.screenshot({ path: `/downloads/proof-mark/live-${label}.png` })
  await page.close()
}
await frame('first-visit')
const warm = await browser.newPage()
await warm.setViewport({ width: 390, height: 844, deviceScaleFactor: 3, isMobile: true, hasTouch: true })
await warm.goto(`${BASE}/s/${SHOP}`, { waitUntil: 'domcontentloaded', timeout: 60000 })
await wait(13000)
console.log('[live/warm] stored=' + JSON.stringify(await warm.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith('jm-shop-mark')))))
await warm.close()
await frame('second-visit')
await browser.close()
