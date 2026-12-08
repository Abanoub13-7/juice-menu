import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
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
            var swPath = join(dist, 'sw.js');
            writeFileSync(swPath, readFileSync(swPath, 'utf8').split('__BUILD_ID__').join(build).split('__VAPID_PUBLIC_KEY__').join('BIj97_WO2Oh_4cfvOllbORTVnUCJ078gw27mL93pzJ0ATGFWHNWjLUd3VzhEJH8uVn0MOVWPx-EwILSfuO0Hh5o')
                // The worker reports when the phone actually drew an alert, so the one hop no
                // server can see stops being a guess. Same public values the page already ships.
                .split('__SUPABASE_URL__').join(process.env.VITE_SUPABASE_URL || '')
                .split('__SUPABASE_ANON_KEY__').join(process.env.VITE_SUPABASE_ANON_KEY || ''));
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
