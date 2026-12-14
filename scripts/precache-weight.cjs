const fs = require('fs')
const path = require('path')
const sw = fs.readFileSync('dist/sw.js', 'utf8')
const i = sw.indexOf('["/index.html"')
const j = sw.indexOf(']', i)
const list = JSON.parse(sw.slice(i, j + 1))
let total = 0
for (const u of list) {
  const f = path.join('dist', u.replace(/^\//, ''))
  if (fs.existsSync(f)) total += fs.statSync(f).size
}
const icons = ['icon-512.png', 'icon-192.png', 'apple-touch-icon.png']
  .map((n) => fs.statSync('dist/' + n).size)
  .reduce((a, b) => a + b, 0)
console.log(JSON.stringify({
  files: list.length,
  precacheKB: +(total / 1024).toFixed(1),
  removedIconsKB: +(icons / 1024).toFixed(1),
  beforeKB: +((total + icons) / 1024).toFixed(1),
}))
