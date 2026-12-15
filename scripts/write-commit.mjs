/**
 * Stamps the built site with the commit it was built from.
 *
 * The gate deploys a candidate commit to staging and then has to prove that what is being
 * served is that commit and not an older deployment: a READY status says a build finished,
 * not which code it holds. Vercel sets VERCEL_GIT_COMMIT_SHA for a git build, so the build
 * writes it next to the assets and the gate reads it back off the running site.
 */
import { writeFileSync, mkdirSync } from 'node:fs'

const sha = process.env.VERCEL_GIT_COMMIT_SHA || process.env.GITHUB_SHA || 'unknown'
mkdirSync('dist', { recursive: true })
writeFileSync('dist/build-commit.txt', sha + '\n')
console.log('build-commit.txt:', sha.slice(0, 7))
