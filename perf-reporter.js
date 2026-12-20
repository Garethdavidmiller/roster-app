// @ts-check
/**
 * perf-reporter.js — records anonymous page-load latency to Firestore (Project 0 instrumentation).
 * The performance analogue of usage-reporter.js: reads the browser's timing entries, buckets the durations,
 * and lets firebase-client.js do the I/O. Fire-and-forget — it must never throw and never block rendering.
 *
 * What it records, per page load (the App Speed card reads every one of these, and nothing else):
 *   fcp            — first-contentful-paint: something first appears (on the Calendar, the splash)
 *   domReady       — domContentLoadedEventEnd: the app's code has loaded
 *   ready          — `markPageReady`: the page's own content is on screen and usable
 *   readyUpdate    — the same moment on a load a RELEASE caused, timed as the wait a person had
 *   rosterSnapshot — the Calendar painting a member's own stored roster before the sign-in check
 *   loginTotal     — from pressing "Sign in" until the page was usable (page id 'login')
 *   leftBeforeReady — a watched open LEFT before it was usable, bucketed by how long it had waited
 *                    (`_armLeftBeforeReady`): the opens `ready` cannot see, because nobody stayed for them
 *   docOpen / docFailed / docLeft — a Daily Huddle, Retail Circular or Newsletter tap (page id = the
 *                    document): on screen, "Couldn't load", or closed or left before either (`startDocTiming`)
 *
 * ── A SAMPLE IS TIME SOMEBODY SPENT WAITING, AND NOTHING ELSE ─
 *   · TIME NOBODY WAS WATCHING. The Calendar's release reload runs while hidden by design (sw-register.js,
 *   `deferWhileVisible`), and a hidden page is slowed or frozen by the phone. So a reading counts only if the
 *   page was watched from the start of the load up to it (`_watched`); a load that STARTED hidden — a Chrome
 *   prerender included — records none of the ordinary metrics.
 *   · TIME A PERSON SPENT TYPING. Every page signs in on the page itself, so `ready` is dropped once the page
 *   has started waiting for a person (`markAwaitingInput`, when the sign-in form or a Calendar lock card
 *   appears); sign-in has its own figure, `loginTotal`. `fcp` and `domReady` cannot include typing, so they
 *   are kept.
 *
 * A release reload that ran while hidden is not thrown away: `readyUpdate` times what the member actually
 * waited for — from coming back to the page until it was usable, or a token instant if it was ready first.
 *
 * Privacy: NO member identity is ever recorded — only coarse dimensions (version, page, metric, duration
 * BUCKET, PWA display mode, kind of device). Call once per page from the coordinator where recordUsage()
 * runs (after the Firebase Auth session is being established), so the write satisfies the analytics rule
 * (`isKnownIdentity` — a member or the admin).
 *
 * Retired metrics (boot phases, other ladder rungs, `ttfb`, the worker's fetch count) are in LATENCY.md.
 */

import { recordPerfSample } from './firebase-client.js';
import { bucketDuration, loginDurationBucket, deviceClass } from './perf-stats.js';
import { CONFIG } from './roster-data.js';
import { SW_UPDATE_RELOAD as SW_RELOAD_KEY } from './storage-keys.js';
import { isStandalone } from './display-mode.js';

// Sign-in timing marker: a timestamp stored at the "Sign in" click (login-overlay.js), read once on the
// destination page to record login-to-usable time. sessionStorage, so it survives a post-login reload in the
// same tab; cleared on read and on a failed sign-in, and recency-guarded so an abandoned attempt can't log a
// bogus time. (iOS private mode throws — all access is wrapped.)
const LOGIN_T0_KEY = 'myb_perf_login_t0';

/** Mark the start of a sign-in attempt (call when the user commits — i.e. the network sign-in begins). */
export function markLoginStart() {
    try { sessionStorage.setItem(LOGIN_T0_KEY, String(Date.now())); } catch { /* sessionStorage unavailable */ }
}

/** Clear the sign-in marker — call on a FAILED sign-in, or a sign-in that leads to no page, so a
 *  later page load can't record a stale time. */
export function clearLoginStart() {
    try { sessionStorage.removeItem(LOGIN_T0_KEY); } catch { /* sessionStorage unavailable */ }
}

// The marker `sw-register.js` writes immediately before an update reload, read once on the load that follows.
// Compared with WHEN THIS LOAD STARTED, not with now: a hidden reload can stay frozen for minutes before its
// reading runs, and a "within a minute of now" check dropped the label from exactly those loads. The load
// starts within moments of the marker; ten seconds is generous, plus a second of slack for the two clocks.
// The KEY is `storage-keys.js`'s; the BOUND is this side's, because it protects the metric.
const SW_RELOAD_WINDOW_MS = 10 * 1000;
const SW_RELOAD_SKEW_MS = 1000;

/** @type {boolean|null} this load's answer, once read — the marker is one-shot, the answer is not */
let _followedRelease = null;

/**
 * Did a RELEASE cause this page load? Read once per load and remembered, because two reporters need the
 * answer and the marker can only be consumed once: App Speed labels the wait `readyUpdate`, and the Usage
 * card does not count it as a page view (a reload the app did to itself is not somebody opening a page).
 * `recordUsage` runs first on every page, so unshared it would take the marker from `recordPageLatency`.
 * Best-effort; never throws.
 * @returns {boolean}
 */
export function loadFollowedRelease() {
    if (_followedRelease !== null) return _followedRelease;
    _followedRelease = false;
    try {
        const t = Number(sessionStorage.getItem(SW_RELOAD_KEY));
        if (t) {
            sessionStorage.removeItem(SW_RELOAD_KEY);
            const gap = _loadStartEpoch() - t;
            _followedRelease = gap >= -SW_RELOAD_SKEW_MS && gap < SW_RELOAD_WINDOW_MS;
        }
    } catch { /* sessionStorage unavailable — this load simply reports no release */ }
    return _followedRelease;
}

/** The mark `markPageReady` writes and `recordPageLatency` reads. */
const PAGE_READY_MARK = 'myb-page-ready';

/**
 * Resolves with the `ready` timestamp the moment `markPageReady` stamps. Reading the mark table at call time
 * dropped four Calendar loads in five, not at random, because the two sit on separate promise chains. Only
 * `ready` waits. Deliberately unbounded — a page that never becomes ready gives no sample, rather than a
 * fabricated one at an arbitrary cut-off.
 */
/** @type {(t: number) => void} */
let _resolveReady = () => {};
/** @type {Promise<number>} */
const _pageReady = new Promise((resolve) => { _resolveReady = resolve; });

// ── WHEN NOBODY WAS LOOKING ─────────────────────────────────────────────────────────────────────
//
// Times are `performance.now()` values — the clock every mark and timing entry uses.
/** The first moment this page was hidden. 0 when it loaded hidden; Infinity while never. */
let _firstHiddenAt = Infinity;
/** The first moment it was hidden AFTER somebody had seen it (a page that loaded hidden, then shown). */
let _hiddenAgainAt = Infinity;
/** The LATEST moment it was hidden: -Infinity while never. A document open is timed only if this is still before
 *  the tap when it ends — hidden at any moment in between, and the reading is a frozen tab, not a wait. */
let _lastHiddenAt = -Infinity;
/** Called once each, with the moment, the next time the page is hidden or unloads (`_onNextHide`). @type {Array<(t: number) => void>} */
let _hideWaiters = [];
/** @param {number} t */
function _hidden(t) {
    _lastHiddenAt = t;
    const waiters = _hideWaiters; _hideWaiters = [];
    for (const fn of waiters) { try { fn(t); } catch { /* telemetry never breaks the page */ } }
}
/** Run `fn` the next time the page is hidden or unloads. @param {(t: number) => void} fn */
function _onNextHide(fn) { _hideWaiters.push(fn); }
/** The first moment it was visible: 0 when it loaded visible; null until then. */
let _firstVisibleAt = /** @type {number|null} */ (null);
/** @type {(t: number) => void} */
let _resolveVisible = () => {};
/** Resolves when the page is first visible. @type {Promise<number>} */
const _visible = new Promise((resolve) => { _resolveVisible = resolve; });

(function watchVisibility() {
    /** @param {number} t */
    const seen = (t) => { if (_firstVisibleAt === null) { _firstVisibleAt = t; _resolveVisible(t); } };
    try {
        const doc = /** @type {any} */ (globalThis).document;
        // No document at all (a test, a worker): nothing can hide it, so it is watched throughout.
        if (!doc) { seen(0); return; }
        // A prerendered page reports itself hidden until it is shown; the flag is checked as well
        // because the two are separate properties and an engine may set one without the other.
        const hiddenNow = doc.visibilityState === 'hidden' || doc.prerendering === true;
        if (hiddenNow) { _firstHiddenAt = 0; _lastHiddenAt = 0; }
        else {
            // A hide BEFORE this module ran — between the navigation and the first script — is read
            // back from the browser's own visibility timeline where it keeps one (Chrome 115+).
            let earlier;
            try { earlier = performance.getEntriesByType?.('visibility-state')?.find((e) => e.name === 'hidden')?.startTime; }
            catch { /* no timeline — the listener below covers everything from here on */ }
            if (typeof earlier === 'number') { _firstHiddenAt = earlier; _lastHiddenAt = earlier; }
            seen(0);
        }
        doc.addEventListener('visibilitychange', () => {
            let now = 0;
            try { now = performance.now(); } catch { /* no clock */ }
            if (doc.visibilityState === 'hidden') {
                if (_firstHiddenAt === Infinity) _firstHiddenAt = now;
                if (_firstVisibleAt !== null && _hiddenAgainAt === Infinity) _hiddenAgainAt = now;
                _hidden(now);
            } else {
                seen(now);
            }
        });
        // An unload that is not preceded by a hide (a same-tab navigation on some engines) is a leaving too.
        try {
            if (typeof addEventListener === 'function') addEventListener('pagehide', () => {
                let now = 0;
                try { now = performance.now(); } catch { /* no clock */ }
                _hidden(now);
            });
        } catch { /* no window: a test or a worker */ }
    } catch { /* best-effort — a page we cannot observe is treated as watched */ }
})();

/** A reading taken `t` ms into the load counts only if the page had been watched until then.
 *  @param {number} t */
function _watched(t) { return t < _firstHiddenAt; }

// ── WHEN THE PAGE WAS WAITING FOR A PERSON ──────────────────────────────────────────────────────
/** When the page first asked somebody to type. null while it never has. @type {number|null} */
let _awaitingInputAt = null;

/**
 * Note that the page is now waiting for a person (a sign-in form or Calendar lock card has appeared); `ready`
 * and `rosterSnapshot` are not recorded past it. Idempotent: the first call wins. Never throws.
 * Called by login-overlay.js on mount, and by calendar-app.js through the lock cards' `onAwaitingInput` —
 * those modules import no telemetry.
 * @returns {void}
 */
export function markAwaitingInput() {
    try { if (_awaitingInputAt === null) _awaitingInputAt = performance.now(); } catch { /* no clock */ }
}

/** @param {number} t */
function _beforeTyping(t) { return _awaitingInputAt === null || t < _awaitingInputAt; }

/** Epoch ms at which this load started. `timeOrigin` where the browser has it; otherwise derived.
 *  @returns {number} */
function _loadStartEpoch() {
    try {
        const o = /** @type {any} */ (performance).timeOrigin;
        if (typeof o === 'number' && o > 0) return o;
        return Date.now() - (typeof performance.now === 'function' ? performance.now() : 0);
    } catch { return Date.now(); }
}

/**
 * milestone id → performance.mark name. `rosterSnapshot` is the Calendar painting a member's own stored
 * roster before the sign-in check answers (calendar-snapshot.js) — when they first SEE their shifts, which
 * `ready` (the grid after the check) does not time. An open with no stored copy gives it no time.
 *  @type {Record<string, string>}
 */
const MILESTONE_MARKS = { rosterSnapshot: 'myb-roster-snapshot' };
/** @type {Record<string, (t: number) => void>} */
const _resolveMilestone = {};
/** @type {Record<string, Promise<number>>} */
const _milestone = {};
for (const id of Object.keys(MILESTONE_MARKS)) {
    _milestone[id] = new Promise((resolve) => { _resolveMilestone[id] = resolve; });
}

/**
 * Mark a milestone. Idempotent, silent without the Performance API, and — like `markPageReady` — it must
 * never be able to break the page it times.
 * @param {'rosterSnapshot'} id
 * @returns {void}
 */
export function markMilestone(id) {
    const name = MILESTONE_MARKS[id];
    if (!name) return;
    try {
        if (performance.getEntriesByName?.(name)?.length) return;
        performance.mark(name);
        const t = performance.getEntriesByName?.(name)?.[0]?.startTime;
        if (typeof t === 'number') _resolveMilestone[id]?.(t);
    } catch { /* Performance API unavailable — the metric is simply absent */ }
}

/** Set by the first `markPageReady` call; later calls do nothing. */
let _readyRequested = false;

/**
 * THE PAGE HAS DRAWN WHAT IT FIRST SHOWS — the moment Satin's loading sheet may lift (the end of shared-cards.css → `html.page-drawn`).
 * Satin dresses a card page early, before the page's own script has run (satin-early.js), and on a first visit that
 * script waits behind the Firebase download: the sheet lifted over bare headings at 0.5s and the page filled in at
 * 1.9s, every section below the first moving down at once (New CEA Link 0.81, Pay 0.23; the speed audit, 10 Dec 2026).
 * So the sheet waits for THIS: `startPage` (page-start.js) once its decision has drawn the page, the sign-in card or
 * the refusal, and `markPageReady` for a page that draws without it. Harmless on a page with no sheet.
 */
export function markPageDrawn() {
    /** @type {boolean} */ let first;
    try {
        first = !document.documentElement.classList.contains('page-drawn');
        document.documentElement.classList.add('page-drawn');
    } catch { return; /* no document: a test */ }
    for (const fn of _whenDrawn.splice(0)) {
        try { fn(); } catch (err) { console.error('[perf-reporter] a when-drawn step failed:', err); }
    }
    // Satin's dress listens for this rather than importing this module (satin-common.js → PAGE_DRAWN_EVENT, same name).
    if (first) document.dispatchEvent(new Event(PAGE_DRAWN_EVENT));
}

/** The event `markPageDrawn` dispatches on `document` the first time (satin-common.js listens for it). */
export const PAGE_DRAWN_EVENT = 'myb:page-drawn';

/** @type {Array<() => void>} */
const _whenDrawn = [];

/**
 * Run `fn` once the page is marked drawn — at once if it already is. FOR WHAT A HIDDEN PAGE CANNOT DO: until then
 * Satin's sheet holds the page at `visibility: hidden`, and a hidden control cannot take focus, so the sign-in card's
 * opening focus landed nowhere (found when Satin became the default, 10 Dec 2026). @param {() => void} fn
 */
export function whenPageDrawn(fn) {
    let drawn = true;
    try { drawn = document.documentElement.classList.contains('page-drawn'); } catch { /* no document: a test */ }
    if (drawn) fn(); else _whenDrawn.push(fn);
}

/**
 * Mark the instant this page's MAIN CONTENT is on screen and usable.
 *
 * `fcp` is the first pixel (on the Calendar, the SPLASH) and `domReady` fires while the Calendar can still be
 * blank, so a page calls this once, when its own content is genuinely usable — the Calendar's first grid
 * render, and the pages whose `.container` is hidden until `body.auth-ready`.
 *
 * STAMPED AFTER THE FRAME THAT SHOWS IT: callers mark at the end of their setup, and synchronous work can
 * still follow in the same task, so the stamp waits for `requestAnimationFrame` then `setTimeout` — when that
 * frame has been presented. A hidden page draws no frames, so it stamps at once (and its reading is left out
 * anyway). The first call wins.
 * @returns {void}
 */
export function markPageReady() {
    markPageDrawn();
    if (_readyRequested) return;
    _readyRequested = true;
    const stamp = () => {
        try {
            if (performance.getEntriesByName?.(PAGE_READY_MARK)?.length) return;
            performance.mark(PAGE_READY_MARK);
            // Read back rather than trusted from the return value: `performance.mark()` returns the
            // entry in modern browsers and nothing in older ones.
            const t = performance.getEntriesByName?.(PAGE_READY_MARK)?.[0]?.startTime;
            if (typeof t === 'number') _resolveReady(t);
        } catch { /* Performance API unavailable — the metric is skipped, nothing else changes */ }
    };
    try {
        const doc = /** @type {any} */ (globalThis).document;
        if (typeof requestAnimationFrame === 'function' && doc && doc.visibilityState === 'visible') {
            requestAnimationFrame(() => setTimeout(stamp, 0));
            return;
        }
    } catch { /* fall through and stamp now */ }
    stamp();
}

/** Read non-identifying environment dimensions: PWA display mode, and the kind of device (`deviceClass`). */
function envContext() {
    const mode = isStandalone() ? 'standalone' : 'browser';
    let device = 'unknown';
    try { device = deviceClass(/** @type {any} */ (globalThis).navigator); } catch { /* no navigator */ }
    return { mode, device };
}

/**
 * Run `cb` with the navigation entry once its DOMContentLoaded END is known. Called from inside a page's
 * boot, the field can still read 0, and a 0 is dropped — which removed `domReady` from the fastest opens. So
 * a 0 waits for the event and one more turn, then reads again; a page already past it reads at once.
 * @param {(nav: any) => void} cb
 */
function _whenDomReadyKnown(cb) {
    const read = () => /** @type {any} */ (performance.getEntriesByType?.('navigation')?.[0]);
    const nav = read();
    if (!nav) return;   // Navigation Timing L2 unsupported (old Safari) — skip silently
    if (nav.domContentLoadedEventEnd > 0) { cb(nav); return; }
    try {
        const doc = /** @type {any} */ (globalThis).document;
        const again = () => setTimeout(() => { const n = read(); if (n && n.domContentLoadedEventEnd > 0) cb(n); }, 0);
        if (doc && doc.readyState === 'loading') doc.addEventListener('DOMContentLoaded', again, { once: true });
        else again();
    } catch { /* no document — nothing more to wait for */ }
}

/**
 * Record this page's latency (bucketed), anonymously. Best-effort and silent: any missing API or
 * error simply records nothing.
 * @param {string} page - stable page id: 'calendar' | 'admin' | 'paycalc' | 'operations' | 'settings' | 'links' | …
 * @param {string|null} [identity] - the signed-in member's name; if it is an admin (the developer),
 *        this session is the developer testing the app, so NOTHING is recorded — the figures must
 *        reflect real staff, not test loads.
 * @returns {void}
 */
export function recordPageLatency(page, identity = null) {
    try {
        // Exclude the admin's own sessions (CONFIG.ADMIN_NAMES) so the figures reflect real staff — but still
        // CONSUME both one-shot markers below, so an excluded load can't leave one to mis-time or mis-label a
        // later staff load.
        const excluded = !!(identity && CONFIG.ADMIN_NAMES.includes(identity));
        const { mode, device } = envContext();

        // Sign-in time: from pressing "Sign in" until this page was USABLE (its `ready` mark). Attributed to
        // the synthetic page id 'login' (one number, not split by destination). The marker is ALWAYS cleared;
        // the sample is RECORDED only for a real staff load watched until usable.
        try {
            const t0 = Number(sessionStorage.getItem(LOGIN_T0_KEY));
            if (t0) {
                sessionStorage.removeItem(LOGIN_T0_KEY);
                if (!excluded) {
                    _pageReady.then((readyAt) => {
                        if (!_watched(readyAt)) return;
                        const bucket = loginDurationBucket(t0, _loadStartEpoch() + readyAt);
                        if (bucket) recordPerfSample({ page: 'login', metric: 'loginTotal', bucket, mode, device });
                    }).catch(() => { /* never rejects */ });
                }
            }
        } catch { /* sessionStorage unavailable — skip login timing */ }

        // Did this load follow a release? One-shot by the SAME rule as the login marker above, and
        // read through the shared answer — the usage counter has usually asked first.
        const afterUpdate = loadFollowedRelease();

        if (excluded) return;   // developer's own session: markers consumed above, nothing else recorded

        // First Contentful Paint (metric 'fcp') — when the user first SEES content. From the Paint
        // Timing API, a separate timeline to Navigation Timing, so recorded independently of it.
        recordFcp(page, mode, device);

        // ── `ready`, WHENEVER IT ARRIVES ────────────────────────────────────────────────────────
        // A load watched until usable, with nobody asked to type first, is recorded; a release reload watched
        // from its start also records `readyUpdate` — a SUBSET, from the same reading.
        const recordReady = (/** @type {number} */ readyAt) => {
            if (!_watched(readyAt) || !_beforeTyping(readyAt)) return;
            const bucket = bucketDuration(readyAt);
            if (!bucket) return;
            recordPerfSample({ page, metric: 'ready', bucket, mode, device });
            if (afterUpdate) recordPerfSample({ page, metric: 'readyUpdate', bucket, mode, device });
        };
        let readyNow;
        try { readyNow = performance.getEntriesByName?.(PAGE_READY_MARK)?.[0]?.startTime; }
        catch { /* no marks — fall through and wait, which on such a platform simply never fires */ }
        if (typeof readyNow === 'number') recordReady(readyNow);
        else _pageReady.then(recordReady).catch(() => { /* never rejects */ });

        // A release reload that ran WHILE HIDDEN (the Calendar's, by design): time the wait the member
        // actually had — from coming back until usable, or a token instant (the fastest band) if it was ready
        // first. If they leave again before it is ready, or have to type, there is no wait to report.
        if (afterUpdate && _firstHiddenAt === 0) {
            Promise.all([_pageReady, _visible]).then(([readyAt, seenAt]) => {
                if (readyAt > seenAt && readyAt >= _hiddenAgainAt) return;
                if (!_beforeTyping(readyAt)) return;
                const bucket = bucketDuration(Math.max(1, readyAt - seenAt));
                if (bucket) recordPerfSample({ page, metric: 'readyUpdate', bucket, mode, device });
            }).catch(() => { /* never rejects */ });
        }

        // The milestones, by the same rule as `ready`. A milestone that did not happen must not be given a
        // time.
        for (const id of Object.keys(MILESTONE_MARKS)) {
            const write = (/** @type {number} */ t) => {
                if (!_watched(t) || !_beforeTyping(t)) return;
                const b = bucketDuration(t);
                if (b) recordPerfSample({ page, metric: id, bucket: b, mode, device });
            };
            let now;
            try { now = performance.getEntriesByName?.(MILESTONE_MARKS[id])?.[0]?.startTime; }
            catch { /* no marks on this platform — the await below simply never fires */ }
            if (typeof now === 'number') write(now);
            else _milestone[id]?.then(write).catch(() => { /* never rejects */ });
        }

        // An open nobody stayed for: left before it was usable.
        _armLeftBeforeReady(page, mode, device);

        // The app's code having loaded (DOMContentLoaded). It cannot include typing, so only the
        // watched rule applies.
        _whenDomReadyKnown((nav) => {
            const dcl = nav.domContentLoadedEventEnd;
            if (!_watched(dcl)) return;
            const bucket = bucketDuration(dcl);
            if (bucket) recordPerfSample({ page, metric: 'domReady', bucket, mode, device });
        });
    } catch { /* best-effort — latency telemetry must never affect the app */ }
}

/**
 * AN OPEN NOBODY STAYED FOR (App Speed, 20 Dec 2026). `ready` is recorded only for an open watched until usable,
 * so a page slow enough that people gave up on it was invisible: the slower it got, the fewer of its opens were
 * counted, and its figure looked no worse. This records the other side — an open watched from its start and
 * LEFT (hidden, or unloaded) before it was usable, bucketed by how long it had waited, so the card can say what
 * share of opens never got there.
 *
 * NOT COUNTED, by the same rules as `ready`: a load that started hidden (nobody was waiting); an open that had
 * already asked somebody to type (`markAwaitingInput` — the sign-in form, a Calendar lock card: they left a form,
 * not a slow page); and a page that never marks `ready` at all, which records nothing here because only the pages
 * that call `markPageReady` call `recordPageLatency` too (perf-reporter.test.mjs pins it). The write is sent at
 * once (`flush`): this is the moment a page is most likely to go. A FLOOR, not a count — an unload can still take
 * the write with it, as it can any sample (analytics-client.js → the perf batcher).
 * @param {string} page @param {string} mode @param {string} device
 */
function _armLeftBeforeReady(page, mode, device) {
    if (_readyRequested || _firstHiddenAt === 0) return;
    let done = false;
    const left = (/** @type {number} */ t) => {
        if (done) return;
        done = true;
        if (_readyRequested || !_beforeTyping(t)) return;
        const bucket = bucketDuration(t);
        if (bucket) recordPerfSample({ page, metric: 'leftBeforeReady', bucket, mode, device, flush: true });
    };
    // Hidden before this ran (the reading waits on the session): left at its first hide if it is STILL hidden. One
    // that is visible again was come back to, and the open goes on — not counted, rather than counted as a leaving
    // that a glance at another app made (a hide 50ms in, read back from the browser's timeline).
    if (_firstHiddenAt !== Infinity) {
        let hiddenNow = false;
        try { hiddenNow = globalThis.document?.visibilityState === 'hidden'; } catch { /* no document */ }
        if (hiddenNow) left(_firstHiddenAt);
        return;
    }
    _onNextHide(left);
}

/** @typedef {{ shown: () => void, failed: () => void, closed: () => void, cancel: () => void }} DocTiming */
/** A timing that records nothing — what a viewer holds between opens. @type {DocTiming} */
export const NO_DOC_TIMING = Object.freeze({ shown() {}, failed() {}, closed() {}, cancel() {} });

/**
 * TIME A DOCUMENT OPEN (App Speed, 20 Dec 2026) — a Daily Huddle, Retail Circular or Newsletter tap, from the tap
 * (or, for a notification that opened the app, from the start of the load: `fromLoad`) until the reader has
 * something: the Huddle drawn, or the "Open" button ready. Recorded under the document's id in the page slot.
 * The viewer settles it ONCE with the outcome:
 *   · shown()  → `docOpen`, the wait, bucketed — only if the page was watched throughout and nobody was asked to
 *                type in between (a sign-in is not the document being slow);
 *   · failed() → `docFailed`: "Couldn't load", timed to the message, by the same rules;
 *   · closed() → `docLeft`: closed before either, timed to the close; leaving the page does the same, sent at once;
 *   · cancel() → nothing: superseded by another tap, locked, or there was no document to show.
 * The admin's own opens are not timed, as everywhere else. Never throws.
 * @param {string} kind 'huddle' | 'circular' | 'newsletter'
 * @param {string|null} identity the signed-in member, for the admin exclusion
 * @param {{ fromLoad?: boolean }} [opts]
 * @returns {DocTiming}
 */
export function startDocTiming(kind, identity, { fromLoad = false } = {}) {
    try {
        if (identity && CONFIG.ADMIN_NAMES.includes(identity)) return NO_DOC_TIMING;
        const t0 = fromLoad ? 0 : performance.now();
        if (_lastHiddenAt >= t0 || globalThis.document?.visibilityState === 'hidden') return NO_DOC_TIMING;
        const typedBefore = _awaitingInputAt !== null && _awaitingInputAt <= t0;
        const { mode, device } = envContext();
        let settled = false;
        /** @param {string} metric @param {number} t */
        const write = (metric, t) => {
            const bucket = bucketDuration(Math.max(1, t - t0));
            if (bucket) recordPerfSample({ page: kind, metric, bucket, mode, device, flush: metric !== 'docOpen' });
        };
        /** Typed in between: the wait includes a person, not the document. @param {number} t */
        const typedSince = (t) => !typedBefore && _awaitingInputAt !== null && _awaitingInputAt <= t;
        /** @param {'docOpen'|'docFailed'|'docLeft'|null} metric */
        const settle = (metric) => {
            if (settled) return;
            settled = true;
            if (!metric) return;
            let t;
            try { t = performance.now(); } catch { return; }
            // No hide check here: a hide settles the open itself, as `docLeft` (below), before anything else can.
            if (typedSince(t)) return;
            write(metric, t);
        };
        _onNextHide((t) => {
            if (settled) return;
            settled = true;
            if (!typedSince(t)) write('docLeft', t);
        });
        return {
            shown: () => settle('docOpen'),
            failed: () => settle('docFailed'),
            closed: () => settle('docLeft'),
            cancel: () => settle(null),
        };
    } catch { return NO_DOC_TIMING; }
}

/**
 * Record First Contentful Paint for `page` (bucketed), best-effort: the existing paint entry, else one late
 * paint observed. A paint after the page was first hidden is not recorded. Never throws.
 * @param {string} page @param {string} mode @param {string} device
 */
function recordFcp(page, mode, device) {
    try {
        const report = (/** @type {number} */ startTime) => {
            if (!_watched(startTime)) return;
            const bucket = bucketDuration(startTime);
            if (bucket) recordPerfSample({ page, metric: 'fcp', bucket, mode, device });
        };
        const existing = (performance.getEntriesByType?.('paint') || [])
            .find(e => e.name === 'first-contentful-paint');
        if (existing) { report(existing.startTime); return; }
        if (typeof PerformanceObserver !== 'function') return;   // unsupported — skip silently
        const obs = new PerformanceObserver((list) => {
            const e = list.getEntries().find(x => x.name === 'first-contentful-paint');
            if (e) { obs.disconnect(); report(e.startTime); }
        });
        obs.observe({ type: 'paint', buffered: true });
    } catch { /* best-effort — FCP telemetry must never affect the app */ }
}
