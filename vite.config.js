import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
/**
 * Every file a cold offline open needs, read off the build's own output.
 *
 * The worker used to keep only what index.html named, which is the entry script and the
 * stylesheet: the console, the board and every platform screen are fetched when their
 * address is opened, so their chunk was never on the phone and a cold offline open of
 * one of them died on a failed import. This walks dist/ instead of trusting a list that
 * someone has to remember to update, so a new page's chunk is precached the moment it is
 * built.
 *
 * Left out on purpose: the worker itself, the iOS startup pictures (the system draws
 * those before the page exists, so they never pass through the worker) and the social
 * share image.
 */
var PRECACHE_EXTENSIONS = /\.(js|mjs|css|html|woff2?|ttf|otf|png|jpe?g|webp|avif|svg|ico|json|webmanifest|mp3|wav|ogg)$/i;
var PRECACHE_SKIP = [
    /^sw\.js$/,
    /^og-image\.(png|jpe?g)$/,
    /^splash\//,
    /^_redirects$/,
    /^manifest\.json$/,
    // The platform's icon set: a browser asks for these only as a tab or home-screen mark, and
    // a shop with a logo draws its own there. Precaching them put 456KB of marks on every phone
    // on the first visit, for a picture the page never draws. They still load on demand for a
    // shop without a logo. splash-mark and store-logo stay: the document draws one and the
    // no-logo header draws the other, so they belong in a cold offline open.
    /^icon-192\.png$/,
    /^icon-512\.png$/,
    /^apple-touch-icon\.png$/,
    /^icon-maskable-512\.png$/,
    // The map stack is 1.8MB and it is created only when someone scrolls to the shop's
    // location, so precaching it put it on every phone that ever opened a menu. The runtime
    // cache keeps it the moment it is actually drawn, which is the same offline result for a
    // guest who scrolled there and no cost for one who did not.
    /^assets\/StoreMap-/,
    /^assets\/maplibre-gl-csp-worker-/,
    /^assets\/mapbox-gl-rtl-text/,
    /^assets\/mapTiles-/,
    // Platform branding and the QR poster artwork: 860KB of pictures the first screen never
    // draws. Both are kept by the runtime cache when they are used.
    /^platform-logo\.(png|webp)$/,
    /^qr-poster\.jpg$/,
];
function walk(dir, base, out) {
    if (base === void 0) { base = dir; }
    if (out === void 0) { out = []; }
    var _loop_1 = function (entry) {
        var full = join(dir, entry);
        var rel = relative(base, full).split(sep).join('/');
        if (statSync(full).isDirectory()) {
            if (PRECACHE_SKIP.some(function (rule) { return rule.test("".concat(rel, "/")); }))
                return "continue";
            walk(full, base, out);
            return "continue";
        }
        if (!PRECACHE_EXTENSIONS.test(rel))
            return "continue";
        if (PRECACHE_SKIP.some(function (rule) { return rule.test(rel); }))
            return "continue";
        out.push("/".concat(rel));
    };
    for (var _i = 0, _a = readdirSync(dir); _i < _a.length; _i++) {
        var entry = _a[_i];
        _loop_1(entry);
    }
    return out;
}
/**
 * Stamps the built worker with the bundle it ships with.
 *
 * The worker names its cache after that stamp, so a deploy is a new cache, and the
 * copy from the deploy before it is deleted the moment the new worker takes over.
 * Without the stamp the worker would keep one cache name forever and an old copy
 * could sit on a phone through any number of deploys.
 */
function stampServiceWorker() {
    return {
        name: 'stamp-service-worker',
        apply: 'build',
        closeBundle: function () {
            var dist = join(process.cwd(), 'dist');
            var html = readFileSync(join(dist, 'index.html'), 'utf8');
            var match = html.match(/assets\/index-([\w-]+)\.js/);
            var build = match ? match[1] : "t".concat(Date.now());
            var precache = walk(dist).sort();
            if (!precache.includes('/index.html'))
                throw new Error('precache manifest: the build produced no index.html');
            if (!precache.some(function (url) { return /^\/assets\/.+\.js$/.test(url); }))
                throw new Error('precache manifest: the build produced no scripts');
            var swPath = join(dist, 'sw.js');
            var source = readFileSync(swPath, 'utf8');
            if (!source.includes("['__PRECACHE__']"))
                throw new Error('precache manifest: the worker has no placeholder to fill');
            var stamped = source.split("['__PRECACHE__']").join(JSON.stringify(precache))
                .split('__BUILD_ID__').join(build).split('__VAPID_PUBLIC_KEY__').join('BIj97_WO2Oh_4cfvOllbORTVnUCJ078gw27mL93pzJ0ATGFWHNWjLUd3VzhEJH8uVn0MOVWPx-EwILSfuO0Hh5o')
                // The worker reports when the phone actually drew an alert, so the one hop no
                // server can see stops being a guess. Same public values the page already ships.
                .split('__SUPABASE_URL__').join(process.env.VITE_SUPABASE_URL || '')
                .split('__SUPABASE_ANON_KEY__').join(process.env.VITE_SUPABASE_ANON_KEY || '');
            if (stamped.includes('__PRECACHE__') || stamped.includes('__BUILD_ID__')) {
                throw new Error('precache manifest: a placeholder survived the stamp');
            }
            writeFileSync(swPath, stamped);
            // One line per build for whoever reads the deploy log: how many files a phone will
            // keep so that a cold offline open of any screen works.
            console.log("precache: ".concat(precache.length, " files stamped into dist/sw.js for build ").concat(build));
        },
    };
}
export default defineConfig({
    plugins: [react(), stampServiceWorker()],
    build: {
        rollupOptions: {
            output: {
                /**
                 * Three files instead of one, so the guest's first screen does not wait behind
                 * the parts it does not use yet:
                 *  - react: the framework, which never changes between deploys and stays cached
                 *    on the phone;
                 *  - supabase: the database client, needed by every data read;
                 *  - the app's own code, which is what a deploy actually changes.
                 * The menu itself stays in the entry, because a walk-in customer opens nothing
                 * else; every other page is already fetched on demand.
                 */
                manualChunks: {
                    react: ['react', 'react-dom', 'react-router-dom'],
                    supabase: ['@supabase/supabase-js'],
                },
            },
        },
    },
});
