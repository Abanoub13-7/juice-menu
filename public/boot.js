/* The last line of defence against a blank page.

   A deploy replaces the files the page asks for. A phone that kept an older shell, or a
   browser that held an older index.html, then asks for a script the deploy has already
   removed, gets the site's HTML fallback instead of a script, and refuses to run it. The
   bundle's own recovery code never runs in that case, because the bundle is the thing
   that failed, so the check has to live outside it. This file is not versioned and never
   disappears: it waits for the app to mount, and if nothing mounted it reloads once onto
   the current build instead of leaving a cream rectangle.

   It reloads at most once in ten seconds, so a genuinely broken build shows a broken
   build rather than an endless refresh loop. */
(function () {
  var KEY = 'jm-boot-reload-at'
  var WAIT_MS = 8000
  function lastTry() {
    try { return Number(sessionStorage.getItem(KEY) || 0) } catch (e) { return 0 }
  }
  function markTry() {
    try { sessionStorage.setItem(KEY, String(Date.now())) } catch (e) { /* storage is optional */ }
  }
  function mounted() {
    var root = document.getElementById('root')
    return Boolean(root && root.childElementCount > 0)
  }
  function recover() {
    if (mounted()) return
    if (Date.now() - lastTry() < 10000) return
    markTry()
    try {
      var url = new URL(window.location.href)
      url.searchParams.set('r', String(Date.now()))
      window.location.replace(url.toString())
    } catch (e) {
      window.location.reload()
    }
  }
  window.addEventListener('error', function (event) {
    var target = event && event.target
    if (target && target.tagName === 'SCRIPT') window.setTimeout(recover, 400)
  }, true)
  window.setTimeout(recover, WAIT_MS)
})()
