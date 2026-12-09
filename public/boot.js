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
  function read(key) {
    try { return sessionStorage.getItem(key) || '' } catch (e) { return '' }
  }
  function write(key, value) {
    try { sessionStorage.setItem(key, value) } catch (e) { /* storage is optional */ }
  }
  function mounted() {
    var root = document.getElementById('root')
    return Boolean(root && root.childElementCount > 0)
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
        window.location.reload()
      })
    }
  }

  function recover() {
    if (mounted()) return
    var last = Number(read(AT_KEY) || 0)
    // One reload in ten seconds. A second failure in that window is not a stale build,
    // it is a build that is not coming, so say so instead of refreshing forever.
    if (Date.now() - last < 10000) {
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
  window.setTimeout(recover, 8000)
})()
