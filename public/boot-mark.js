/* The shop's own mark, if this browser has seen the shop.
 *
 * Runs before the bundle so the first frame is the shop rather than the platform, and no
 * platform mark is fetched for a shop that has a logo. It lives in a file rather than an
 * inline <script> because the site's Content-Security-Policy is script-src 'self': an
 * inline script is blocked, which left the splash on the platform mark for every shop.
 */
;(function () {
  var mark = null
  try {
    mark = localStorage.getItem('jm-shop-mark')
  } catch (e) {
    mark = null
  }
  var img = document.getElementById('jm-boot-mark')
  if (img) {
    // Offline, a remembered shop logo may not be in this phone's cache yet. A broken
    // picture on the first frame is worse than the platform mark, so it falls back to the
    // one file the worker always keeps.
    img.onerror = function () {
      if (img.src.indexOf('/splash-mark.png') === -1) img.src = '/splash-mark.png'
    }
    img.src = mark || '/splash-mark.png'
  }
  var links = document.querySelectorAll('link[rel="icon"],link[rel="apple-touch-icon"]')
  for (var i = 0; i < links.length; i++) {
    var fallback = links[i].getAttribute('data-fallback')
    if (fallback) links[i].href = mark || fallback
  }
})()
