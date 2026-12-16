/* The last line of defence against a blank page.

   A deploy replaces the files the page asks for. A phone that kept an older shell, or a
   browser that held an older index.html, then asks for a script the deploy has already
   removed, gets the site's HTML fallback instead of a script, and refuses to run it. The
   bundle's own recovery code never runs in that case, because the bundle is the thing
   that failed, so the check has to live outside it. This file is not versioned and never
   disappears.

   Installed on a phone there is no address bar and no reload button, so a page that
   never mounts has to say something by itself: it reloads once onto the current build,
   and if that does not work it draws the one line and the one button the person needs,
   in place, without asking the browser for anything. */
(function () {
  var AT_KEY = 'jm-boot-reload-at'
  var RESET_KEY = 'jm-boot-reset-at'
  function read(key) {
    try { return localStorage.getItem(key) || sessionStorage.getItem(key) || '' } catch (e) { return '' }
  }
  function write(key, value) {
    try { sessionStorage.setItem(key, value) } catch (e) { /* storage is optional */ }
    try { localStorage.setItem(key, value) } catch (e) { /* storage is optional */ }
  }

  /* What a person does by hand when a site will not open: clear its data. This is that
     part, from inside the page - every cache the worker filled goes and the worker is
     removed, so the next load comes from the server instead of from the copy that cannot
     run. The session and the console's saved copies are left where they are. */
  function clearSite() {
    var work = []
    try {
      if (window.caches && caches.keys) {
        work.push(caches.keys().then(function (names) {
          return Promise.all(names.map(function (name) { return caches.delete(name).catch(function () { return false }) }))
        }).catch(function () { return false }))
      }
    } catch (e) { /* nothing kept */ }
    try {
      if (navigator.serviceWorker && navigator.serviceWorker.getRegistrations) {
        work.push(navigator.serviceWorker.getRegistrations().then(function (list) {
          return Promise.all(list.map(function (reg) { return reg.unregister().catch(function () { return false }) }))
        }).catch(function () { return false }))
      }
    } catch (e) { /* no worker to remove */ }
    return Promise.all(work)
  }

  function clearAndReload() {
    clearSite().then(function () { window.location.reload() }, function () { window.location.reload() })
  }
  function mounted() {
    var root = document.getElementById('root')
    if (!root || !root.childElementCount) return false
    // The document draws its own first frame inside the root, so a child is not proof
    // that the app is up: only a child that is not that frame is.
    if (root.childElementCount === 1 && root.firstElementChild && root.firstElementChild.id === 'jm-boot-splash') return false
    return true
  }

  /* The same sentence the worker shows when it will not serve half a shell. */
  function showFallback() {
    var root = document.getElementById('root')
    if (!root || root.getAttribute('data-boot-fallback') === '1') return
    root.setAttribute('data-boot-fallback', '1')
    root.innerHTML =
      '<div style="min-height:100vh;display:flex;align-items:center;justify-content:center;background:#f6f3e9;color:#0a3d33;font-family:system-ui,-apple-system,sans-serif;padding:24px;text-align:center">' +
      '<div><p style="font-weight:800;font-size:17px;margin:0 0 8px">بنحدّث الصفحة…</p>' +
      '<p style="font-size:13px;margin:0 0 16px;opacity:.75">افتح الصفحة تاني لو مااشتغلتش لوحدها.</p>' +
      '<button type="button" id="jm-boot-retry" style="padding:10px 18px;border-radius:12px;background:#0a3d33;color:#f6f3e9;font-weight:800;font-size:14px;border:0">تحديث</button></div></div>'
    var button = document.getElementById('jm-boot-retry')
    if (button) {
      button.addEventListener('click', function () {
        write(AT_KEY, '0')
        write(RESET_KEY, String(Date.now()))
        // The button says «تحديث», and a plain reload is what he already tried by the
        // time he presses it: this one also takes the worker and its caches out first.
        clearAndReload()
      })
    }
  }

  /* Something to press within a few seconds.
     The first frame is the document's own splash, and it is only taken away when the app
     mounts. If the app never mounts - a bundle that is slow, a worker that is stuck, a
     request that never answers - the person looks at «جارٍ التحميل…» with nothing to do
     about it. This puts a retry on top of the splash at four seconds, without touching the
     splash: a page that is merely slow still becomes the app, and the bar leaves with it. */
  var WAIT_MS = 4000
  function showWaiting() {
    if (mounted()) return
    if (document.getElementById('jm-boot-wait')) return
    var bar = document.createElement('div')
    bar.id = 'jm-boot-wait'
    bar.setAttribute('role', 'status')
    bar.style.cssText = 'position:fixed;inset-inline:0;bottom:0;z-index:2147483000;display:flex;align-items:center;justify-content:center;gap:10px;padding:12px 14px;background:#0a3d33;color:#f6f3e9;font-family:system-ui,-apple-system,sans-serif;font-size:13px;font-weight:700'
    bar.innerHTML = '<span>الصفحة بتاخد وقت أطول من المعتاد…</span>' +
      '<button type="button" id="jm-boot-wait-retry" style="padding:8px 14px;border-radius:10px;background:#f6f3e9;color:#0a3d33;font-weight:800;font-size:13px;border:0">تحديث</button>'
    document.body.appendChild(bar)
    var button = document.getElementById('jm-boot-wait-retry')
    if (button) button.addEventListener('click', clearAndReload)
    var watch = window.setInterval(function () {
      if (!mounted()) return
      window.clearInterval(watch)
      var gone = document.getElementById('jm-boot-wait')
      if (gone && gone.parentNode) gone.parentNode.removeChild(gone)
    }, 500)
  }

  function recover() {
    if (mounted()) return
    var last = Number(read(AT_KEY) || 0)
    // One reload in ten seconds. A second failure in that window is not a stale build,
    // it is a build that is not coming, so the page takes the worker and its caches out
    // and asks the server once more before it says anything.
    if (Date.now() - last < 10000) {
      var lastReset = Number(read(RESET_KEY) || 0)
      if (Date.now() - lastReset > 60000) {
        write(RESET_KEY, String(Date.now()))
        clearAndReload()
        return
      }
      showFallback()
      return
    }
    write(AT_KEY, String(Date.now()))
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
  window.setTimeout(showWaiting, WAIT_MS)
  window.setTimeout(recover, 8000)
})()
