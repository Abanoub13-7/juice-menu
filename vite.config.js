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
            writeFileSync(swPath, readFileSync(swPath, 'utf8').split('__BUILD_ID__').join(build));
        },
    };
}
export default defineConfig({
    plugins: [react(), stampServiceWorker()],
});
