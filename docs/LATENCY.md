# LATENCY.md — sign-in and Calendar start

*Not version-stamped; not a runtime asset.* **CLOSED 19 Sep 2026.** The readings, the decision rules and
every phase are in git (`git show e2a33b139:docs/archive/LATENCY.md`, "the archive" below, same headings). This page
keeps what still binds and the headings code cites.

**The verdict.** The Calendar's start wall is the one `accounts:lookup` round trip every boot makes, and
what is left to `Recognised` is the **price of the security model** — a cost that was chosen, not a
problem nobody solved. **Do not go looking for a Phase 5 to make the plan feel finished**: twice,
measuring first stopped confident work worth five milliseconds. And **a shipped change is not a measured
one**. Since the close: the fast path was retired (`DECISIONS.md` → "The provisional paint"), the member's
own stored roster is painted before the grant (`CALENDAR_DATA.md` 17), and the App Speed card was
trimmed, so every reading before November 2026 was taken on an instrument that no longer exists.

**The one reading left:** Signing in on the December card (`MAINTENANCE_CALENDAR.md`). Compare
December's count of sign-ins with November's before its colour: a sample is kept only when the page
stayed on screen from the moment it loaded (`_watched`, `perf-reporter.js`).

Design detail lives beside the code — `perf-reporter.js` and `perf-stats.js` for what is measured,
`CALENDAR_DATA.md` for the invariants any change here must not break.

**Lazy-loading behind the sign-in card: measured and declined, 5 Dec 2026** — the archive.

## Taps — the check of 21 December 2026

Pages open from the device's own copy in about a second on any signal; the slow part was the answer to a TAP. One selector,
`.sp-door-head:not(:has(…)) > *`, restyled the whole page after every change on it: as a class, taps answered 11–29%
sooner. **A `:has()` never styles a bare `*`** (`css-scale-parity.test.mjs`, block 7). Rules that start `body:has(` were
suspected first and cost nothing. The other `:has()` rules still cost Pay 10–60ms a tap at 4× slower CPU.

**Downloads.** A first visit took 8–10 seconds on slow 4G and 2–3 on average 4G, two thirds of the app's own bytes being
comments; they are stripped as the site is published (`DECISIONS.md`), measured at about 3 seconds off
the first and 0.5–0.7 off the second.

## First reading — 22 Aug 2026

In the archive. What it established still holds: a session restore slow enough to miss the boot's access
budget put a sign-in card up — routine, not an edge case, and the "asked for my password every time"
complaints.

## THE CLOSING READ — 19 September 2026

In the archive. The Firestore SDK holds every read, cache reads included, until Firebase Auth has
initialised, and for a stored user that IS the `accounts:lookup` round trip — so no reordering of the
Calendar's own reads can step round it.

## THE CARD WAS TRIMMED, AND THE TIMINGS CHANGED — 25 October 2026 (v24.98)

In the archive; the decision is `DECISIONS.md` → "The App Speed card answers live questions only".

## THE NOVEMBER READ — 14 November 2026

Signing in: 8% under 1 s · 64% 1–3 s · 28% over 3 s, on 25 sign-ins (half a month). Two of its waits were the app's own and
are gone: a first password attempt that could not succeed (v26.12) and the reload after a sign-in (v26.40). **December's card is
compared with these figures.** The rest is in the archive.

## Phase 3 — split Firebase Auth from Firestore

**Declined as a latency fix** (30 Aug 2026, `git show 01ec1a5be2:experiments/auth-firestore-split-proof/README.md`): the split saves
4.6 ms at 1× CPU and 52 ms at 6× against a wall of over a second. It may still be worth doing on
architectural grounds; it may not be sold as the treatment for this ladder. The measured critical path
(~782 KB of unminified JS across 40 modules, `myb-sdk-ready` at 682 ms under 6× throttling) is an input
to `DECISIONS.md` → "No build step", not a trigger by itself. The table and the shape: the archive.
