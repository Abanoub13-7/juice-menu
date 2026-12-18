# The guest's JavaScript, and where this pass stopped

A walk-in customer's download before the menu draws was 185,001 B of gzipped
JavaScript (entry chunk 73,413 B + react 53,058 B + supabase-js 58,530 B), and the
entry chunk carried console code the guest never runs.

## What landed

| commit | change | entry chunk (raw / gzip) |
| --- | --- | --- |
| 375f36f | the failure screen stops importing console.tsx; its three presentational pieces move to consoleTokens.tsx | 244,228 / 73,413 -> 231,343 / 69,647 |
| 0b9d011 | the one shop's subscription reads move out of lib/platform.ts into lib/shopSubscription.ts | 231,343 / 69,647 -> 219,304 / 66,279 |
| b03b8c5 | the saved-access half of lib/staff.ts moves to lib/savedAccess.ts | 219,304 / 66,279 -> 213,868 / 64,256 |

Guest total after all three: 175,844 B gzipped. What is left in the entry chunk that a
guest does not need is ConsoleThemeSync, ConsoleLanguageLock, lib/consoleTheme and the
console's three style tokens.

## What was measured and then dropped: the slim guest client

supabase-js is 58,530 B gzipped of the guest's download, and createClient builds
RealtimeClient and StorageClient eagerly, so the bytes cannot be removed by lazy access
at the call sites. Bundled on their own, minified and gzipped: realtime-js 17,369 B,
storage-js 7,440 B, auth-js 25,881 B, postgrest-js 5,637 B, functions-js 1,565 B.

The guest uses postgrest, auth and functions. Realtime appears once (lib/platform.ts's
dashboard channel) and storage only in platform.ts's image uploads, both console-only.
So a client assembled from postgrest-js + auth-js + functions-js would be about 33.1 KB
against 58.5 KB - roughly 25 KB, and about 150,400 B gzipped in total.

Two shapes were considered:

1. One core client for everything, with the console's realtime and storage loaded at the
   six call sites that use them. One auth instance, so the single-flight refresh in
   lib/supabase.ts is untouched.
2. Two clients: slim for the guest, createClient untouched for the console. Two
   GoTrueClients on one stored session, which is exactly the bug lib/supabase.ts was
   written to prevent - a refresh token is single use, and racing readers left the
   console holding a dead session. The slim client would have had to read the session
   and never refresh, which makes a signed-in owner's own menu fail on an expired token.

Neither was built. Decision on 18 Dec 2026: 25 KB out of 175 KB is not worth changing
how auth is constructed on a live shop that is healthy, when the guest's measured LCP is
already 1460 ms and interactive 547 ms on the throttled profile. The branch
perf/slim-guest-client exists with only this note on it.

If it is ever picked up again, shape 1 is the one to build, and the acceptance checks
are: an anonymous guest menu/cart/checkout, an owner's session written by the console
client and read by the new one, and the console's dashboard channel, a logo upload, the
image URLs and a two-step-protected action - then staging, then production.
