/* The shop's own mark, if this browser has seen the shop.
 *
 * Runs before the bundle so the first frame is the shop rather than the platform, and no
 * platform mark is fetched for a shop that has a logo. It lives in a file rather than an
 * inline <script> because the site's Content-Security-Policy is script-src 'self': an
 * inline script is blocked, which left the splash on the platform mark for every shop.
 */
;(function () {
  /* Which mark the first frame draws.
   *
   * The shop's own, when this phone has already seen that shop - it is kept under the
   * shop's slug, so opening one shop never draws another's mark. Otherwise the platform's
   * own logo, which is a file on this origin and always there. Nothing here fetches: a
   * mark that is not in storage yet is simply not used, and the splash never waits. */
  // a 208 px copy of the platform mark: the splash draws 104 CSS px, and the full-size
  // logo is 94 KB of the first visit for nothing
  var PLATFORM = '/splash-logo.webp'
  var slug = ''
  var match = /^\/s\/([^/?#]+)/.exec(window.location.pathname || '')
  if (match) slug = decodeURIComponent(match[1])
  var mark = null
  if (slug) {
    try {
      mark = localStorage.getItem('jm-shop-mark:' + slug)
    } catch (e) {
      mark = null
    }
  }
  var img = document.getElementById('jm-boot-mark')
  if (img) {
    // A remembered logo that is not in this phone's cache yet is a broken picture on the
    // first frame, which is worse than the platform's own mark: fall back, do not wait.
    img.onerror = function () {
      if (img.src.indexOf(PLATFORM) === -1) img.src = PLATFORM
    }
    img.src = mark || PLATFORM
  }
  var links = document.querySelectorAll('link[rel="icon"],link[rel="apple-touch-icon"]')
  for (var i = 0; i < links.length; i++) {
    var fallback = links[i].getAttribute('data-fallback')
    if (fallback) links[i].href = mark || fallback
  }
})()
