// @ts-check
/**
 * perf-reporter.js — records anonymous page-load latency to Firestore. It reads the browser's timing entries and
 * buckets the durations; firebase-client.js does the I/O. Fire-and-forget: it must never throw and never block
 * rendering.
 *
 * What it records, per page load (the App Speed card reads every one of these, and nothing else):
 *   fcp             — something first appears (on the Calendar, the splash)
 *   domReady        — domContentLoadedEventEnd: the app's code has loaded
 *   ready           — `markPageReady`: the page's own content is on screen and usable
 *   readyUpdate     — the same moment on a load a RELEASE caused, timed as the wait a person had
 *   rosterSnapshot  — the Calendar painting a member's own stored roster before the sign-in check
 *   loginTotal      — from pressing "Sign in" until the page was usable (page id 'login')
 *   leftBeforeReady — a watched open LEFT before it was usable (`_armLeftBeforeReady`)
 *   docOpen / docFailed / docLeft — a document tap (page id = the document): on screen, "Couldn't load", or closed or
 *   left before either (`startDocTiming`)
 *
 * ── A SAMPLE IS TIME SOMEBODY SPENT WAITING, AND NOTHING ELSE ──
 * · TIME NOBODY WAS WATCHING. The Calendar's release reload runs while hidden by design (sw-register.js,
 *   `deferWhileVisible`), and the phone slows or freezes a hidden page. So a reading counts only if the page was
 *   watched from the start of the load up to it (`_watched`); a load that STARTED hidden, a Chrome prerender
 *   included, records none of the ordinary metrics. `readyUpdate` alone times what a member waited after coming back
 *   to one.
 * · TIME A PERSON SPENT TYPING. `ready` is dropped once the page has started waiting for a person
 *   (`markAwaitingInput`); sign-in has its own figure, `loginTotal`. `fcp` and `domReady` cannot include typing.
 *
 * Privacy: NO member identity is ever recorded — only version, page, metric, duration BUCKET, PWA display mode and
 * kind of device. Call once per page where recordUsage() runs, once the Firebase Auth session is being established,
 * so the write satisfies the analytics rule (`isKnownIdentity`).
 *
 * Retired metrics are in LATENCY.md.
 */

import { recordPerfSample } from './firebase-client.js';
import { bucketDuration, loginDurationBucket, deviceClass } from './perf-stats.js';
import { CONFIG } from './roster-data.js';
import { SW_UPDATE_RELOAD as SW_RELOAD_KEY } from './storage-keys.js';
import { isStandalone } from './display-mode.js';

// A timestamp stored at the "Sign in" click (login-overlay.js), read once on the destination page. sessionStorage
// survives a post-login reload in the same tab; it is cleared on read and on a failed sign-in, and recency-guarded,
// so an abandoned attempt can't log a bogus time. iOS private mode throws, so all access is wrapped.
const LOGIN_T0_KEY = 'myb_perf_login_t0';

/** Call when the network sign-in begins. */
export function markLoginStart() {
    try { sessionStorage.setItem(LOGIN_T0_KEY, String(Date.now())); } catch { /* sessionStorage unavailable */ }
}

/** Call on a FAILED sign-in, or one that leads to no page, so a later load can't record a stale time. */
export function clearLoginStart() {
    try { sessionStorage.removeItem(LOGIN_T0_KEY); } catch { /* sessionStorage unavailable */ }
}

// The marker `sw-register.js` writes immediately before an update reload. Compared with WHEN THIS LOAD STARTED, not
// with now: a hidden reload can stay frozen for minutes before its reading runs. Ten seconds is generous, plus a
// second of slack for the two clocks.
const SW_RELOAD_WINDOW_MS = 10 * 1000;
const SW_RELOAD_SKEW_MS = 1000;

/** @type {boolean|null} this load's answer, once read */
let _followedRelease = null;

/**
 * Did a RELEASE cause this page load? Read once and remembered, because the marker can only be consumed once and two
 * reporters need it: App Speed labels the wait `readyUpdate`, and Usage does not count it as a page view (a reload
 * the app did to itself is not somebody opening a page). Never throws.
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

const PAGE_READY_MARK = 'myb-page-ready';

/**
 * Resolves with the `ready` timestamp the moment `markPageReady` stamps: read at call time, the mark is often not
 * there yet, because the two sit on separate promise chains. Deliberately unbounded: a page that never becomes ready
 * gives no sample, rather than a fabricated one.
 */
/** @type {(t: number) => void} */
let _resolveReady = () => {};
/** @type {Promise<number>} */
const _pageReady = new Promise((resolve) => { _resolveReady = resolve; });

// ── WHEN NOBODY WAS LOOKING ──
// Times are `performance.now()` values, as every mark and timing entry's are.
/** The first moment this page was hidden. 0 when it loaded hidden; Infinity while never. */
let _firstHiddenAt = Infinity;
/** The first moment it was hidden AFTER somebody had seen it. */
let _hiddenAgainAt = Infinity;
/**
 * The LATEST moment it was hidden: -Infinity while never. A document open is timed only if this is still before the
 * tap when it ends; hidden in between, the reading is a frozen tab, not a wait.
 */
let _lastHiddenAt = -Infinity;
/** Called once each, with the moment. @type {Array<(t: number) => void>} */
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
/** @type {Promise<number>} */
const _visible = new Promise((resolve) => { _resolveVisible = resolve; });

(function watchVisibility() {
    /** @param {number} t */
    const seen = (t) => { if (_firstVisibleAt === null) { _firstVisibleAt = t; _resolveVisible(t); } };
    try {
        const doc = /** @type {any} */ (globalThis).document;
        // No document (a test, a worker): nothing can hide it, so it is watched throughout.
        if (!doc) { seen(0); return; }
        // A prerendered page reports itself hidden until shown; an engine may set one property without the other.
        const hiddenNow = doc.visibilityState === 'hidden' || doc.prerendering === true;
        if (hiddenNow) { _firstHiddenAt = 0; _lastHiddenAt = 0; }
        else {
            // A hide BEFORE this module ran is read back from the browser's visibility timeline (Chrome 115+).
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
        // A same-tab navigation can unload with no hide first on some engines; that is a leaving too.
        try {
            if (typeof addEventListener === 'function') addEventListener('pagehide', () => {
                let now = 0;
                try { now = performance.now(); } catch { /* no clock */ }
                _hidden(now);
            });
        } catch { /* no window: a test or a worker */ }
    } catch { /* best-effort — a page we cannot observe is treated as watched */ }
})();

/** A reading taken `t` ms into the load counts only if the page had been watched until then. @param {number} t */
function _watched(t) { return t < _firstHiddenAt; }

// ── WHEN THE PAGE WAS WAITING FOR A PERSON ──
/** null while it never has. @type {number|null} */
let _awaitingInputAt = null;

/**
 * The page is now waiting for a person (a sign-in form or Calendar lock card has appeared); `ready` and
 * `rosterSnapshot` are not recorded past it. The first call wins. Never throws.
 * @returns {void}
 */
export function markAwaitingInput() {
    try { if (_awaitingInputAt === null) _awaitingInputAt = performance.now(); } catch { /* no clock */ }
}

/** @param {number} t */
function _beforeTyping(t) { return _awaitingInputAt === null || t < _awaitingInputAt; }

/** Epoch ms at which this load started; derived where the browser has no `timeOrigin`. @returns {number} */
function _loadStartEpoch() {
    try {
        const o = /** @type {any} */ (performance).timeOrigin;
        if (typeof o === 'number' && o > 0) return o;
        return Date.now() - (typeof performance.now === 'function' ? performance.now() : 0);
    } catch { return Date.now(); }
}

/**
 * milestone id → performance.mark name. `rosterSnapshot` is when a member first SEES their shifts, from the stored
 * copy (calendar-snapshot.js), which `ready` does not time.
 * @type {Record<string, string>}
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
 * Mark a milestone. Idempotent, and it must never be able to break the page it times.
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

let _readyRequested = false;

/**
 * THE PAGE HAS DRAWN WHAT IT FIRST SHOWS — the moment a card page's loading sheet may lift (shared-cards.css → THE
 * LOADING SHEET). On a first visit the page's own script waits behind the Firebase download, so a sheet lifted at
 * load would show bare headings, then every section moving down at once. `startPage` (page-start.js) calls this once
 * its decision has drawn the page, the sign-in card or the refusal, and `markPageReady` for a page that draws without
 * it. Harmless with no sheet.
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
    // page-shell.js listens for this rather than importing this module.
    if (first) document.dispatchEvent(new Event(PAGE_DRAWN_EVENT));
}

/** Dispatched on `document` by the first `markPageDrawn`. page-shell.js holds the same name. */
export const PAGE_DRAWN_EVENT = 'myb:page-drawn';

/** @type {Array<() => void>} */
const _whenDrawn = [];

/**
 * Run `fn` once the page is marked drawn, or at once if it already is. FOR WHAT A HIDDEN PAGE CANNOT DO: until then
 * Satin's sheet holds the page at `visibility: hidden`, and a hidden control cannot take focus, so the sign-in card's
 * opening focus would land nowhere.
 * @param {() => void} fn
 */
export function whenPageDrawn(fn) {
    let drawn = true;
    try { drawn = document.documentElement.classList.contains('page-drawn'); } catch { /* no document: a test */ }
    if (drawn) fn(); else _whenDrawn.push(fn);
}

/**
 * Mark the instant this page's MAIN CONTENT is on screen and usable: the Calendar's first grid render, or a page
 * whose `.container` is hidden until `body.auth-ready`. The first call wins.
 *
 * STAMPED AFTER THE FRAME THAT SHOWS IT: synchronous work can still follow in the caller's task, so the stamp waits
 * for `requestAnimationFrame` then `setTimeout`. A hidden page draws no frames, so it stamps at once (and its reading
 * is left out anyway).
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
            // Read back: `performance.mark()` returns nothing in older browsers.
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

/** Non-identifying: PWA display mode, and the kind of device. */
function envContext() {
    const mode = isStandalone() ? 'standalone' : 'browser';
    let device = 'unknown';
    try { device = deviceClass(/** @type {any} */ (globalThis).navigator); } catch { /* no navigator */ }
    return { mode, device };
}

/**
 * Run `cb` with the navigation entry once its DOMContentLoaded END is known. During boot the field can still read 0,
 * and a dropped 0 would remove `domReady` from the fastest opens, so a 0 waits for the event and one more turn.
 * @param {(nav: any) => void} cb
 */
function _whenDomReadyKnown(cb) {
    const read = () => /** @type {any} */ (performance.getEntriesByType?.('navigation')?.[0]);
    const nav = read();
    if (!nav) return;   // Navigation Timing L2 unsupported (old Safari)
    if (nav.domContentLoadedEventEnd > 0) { cb(nav); return; }
    try {
        const doc = /** @type {any} */ (globalThis).document;
        const again = () => setTimeout(() => { const n = read(); if (n && n.domContentLoadedEventEnd > 0) cb(n); }, 0);
        if (doc && doc.readyState === 'loading') doc.addEventListener('DOMContentLoaded', again, { once: true });
        else again();
    } catch { /* no document — nothing more to wait for */ }
}

/**
 * Record this page's latency (bucketed), anonymously. Best-effort and silent.
 * @param {string} page - stable page id: 'calendar' | 'admin' | 'paycalc' | …
 * @param {string|null} [identity] - the signed-in member's name; an admin's session is the developer testing the app,
 *   so NOTHING is recorded for it
 * @returns {void}
 */
export function recordPageLatency(page, identity = null) {
    try {
        // An excluded load still CONSUMES both one-shot markers below, so it can't leave one to mis-time a later
        // staff load.
        const excluded = !!(identity && CONFIG.ADMIN_NAMES.includes(identity));
        const { mode, device } = envContext();

        // Sign-in time, under the synthetic page id 'login': one number, not split by destination. The marker is
        // ALWAYS cleared, but RECORDED only for a staff load watched until usable.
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

        // One-shot too, through the shared answer: the usage counter has usually asked first.
        const afterUpdate = loadFollowedRelease();

        if (excluded) return;   // markers consumed above, nothing else recorded

        recordFcp(page, mode, device);

        // `ready`, WHENEVER IT ARRIVES. A release reload watched from its start also records `readyUpdate`, a SUBSET,
        // from the same reading.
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

        // A release reload that ran WHILE HIDDEN: time the wait the member actually had, from coming back until
        // usable, or a token instant (the fastest band) if it was ready first. If they leave again before it is
        // ready, or have to type, there is no wait to report.
        if (afterUpdate && _firstHiddenAt === 0) {
            Promise.all([_pageReady, _visible]).then(([readyAt, seenAt]) => {
                if (readyAt > seenAt && readyAt >= _hiddenAgainAt) return;
                if (!_beforeTyping(readyAt)) return;
                const bucket = bucketDuration(Math.max(1, readyAt - seenAt));
                if (bucket) recordPerfSample({ page, metric: 'readyUpdate', bucket, mode, device });
            }).catch(() => { /* never rejects */ });
        }

        // By the same rule as `ready`. A milestone that did not happen must not be given a time.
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

        _armLeftBeforeReady(page, mode, device);

        // It cannot include typing, so only the watched rule applies.
        _whenDomReadyKnown((nav) => {
            const dcl = nav.domContentLoadedEventEnd;
            if (!_watched(dcl)) return;
            const bucket = bucketDuration(dcl);
            if (bucket) recordPerfSample({ page, metric: 'domReady', bucket, mode, device });
        });
    } catch { /* best-effort — latency telemetry must never affect the app */ }
}

/**
 * AN OPEN NOBODY STAYED FOR. `ready` is recorded only for an open watched until usable, so the slower a page got, the
 * fewer of its opens would count. This records an open watched from its start and LEFT (hidden, or unloaded) before
 * it was usable, bucketed by how long it had waited.
 *
 * NOT COUNTED: a load that started hidden (nobody was waiting); an open that had already asked somebody to type (they
 * left a form, not a slow page); and a page that never marks `ready` (only pages that call `markPageReady` call
 * `recordPageLatency`; page-contract-parity.test.mjs pins it). The write is sent at once (`flush`), because the page may be
 * going. A FLOOR, not a count: an unload can still take the write with it.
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
    // Hidden before this ran: left at its first hide if it is STILL hidden. One that is visible again was come back
    // to, and is not counted, rather than counted as a leaving that a glance at another app made.
    if (_firstHiddenAt !== Infinity) {
        let hiddenNow = false;
        try { hiddenNow = globalThis.document?.visibilityState === 'hidden'; } catch { /* no document */ }
        if (hiddenNow) left(_firstHiddenAt);
        return;
    }
    _onNextHide(left);
}

/** @typedef {{ shown: () => void, failed: () => void, closed: () => void, cancel: () => void }} DocTiming */
/** What a viewer holds between opens. @type {DocTiming} */
export const NO_DOC_TIMING = Object.freeze({ shown() {}, failed() {}, closed() {}, cancel() {} });

/**
 * TIME A DOCUMENT OPEN, from the tap (or, for a notification that opened the app, from the start of the load:
 * `fromLoad`) until the reader has something: the Huddle drawn, or the "Open" button ready. Recorded under the
 * document's id in the page slot. The viewer settles it ONCE:
 * · shown()  → `docOpen` — only if the page was watched throughout and nobody was asked to type in between;
 * · failed() → `docFailed`: "Couldn't load", timed to the message, by the same rules;
 * · closed() → `docLeft`: closed before either; leaving the page does the same, sent at once;
 * · cancel() → nothing: superseded by another tap, locked, or there was no document to show.
 * The admin's own opens are not timed. Never throws.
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
        /** The wait then includes a person, not just the document. @param {number} t */
        const typedSince = (t) => !typedBefore && _awaitingInputAt !== null && _awaitingInputAt <= t;
        /** @param {'docOpen'|'docFailed'|'docLeft'|null} metric */
        const settle = (metric) => {
            if (settled) return;
            settled = true;
            if (!metric) return;
            let t;
            try { t = performance.now(); } catch { return; }
            // No hide check: a hide settles the open itself, as `docLeft` (below), before anything else can.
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
 * First Contentful Paint: the existing paint entry, else one late paint observed. Never throws.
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
        if (typeof PerformanceObserver !== 'function') return;   // unsupported
        const obs = new PerformanceObserver((list) => {
            const e = list.getEntries().find(x => x.name === 'first-contentful-paint');
            if (e) { obs.disconnect(); report(e.startTime); }
        });
        obs.observe({ type: 'paint', buffered: true });
    } catch { /* best-effort — FCP telemetry must never affect the app */ }
}
