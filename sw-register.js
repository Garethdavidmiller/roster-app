// @ts-check
/**
 * sw-register.js — service worker registration and update lifecycle, shared by every app page.
 *
 * Register → activate any waiting worker immediately → on controllerchange, reload (or call beforeReload). An hourly
 * update check pauses while hidden and runs on return.
 *
 * No reload an update causes — the default, `reloadWhenNotBusy`, `reloadWhileHidden`, `lazyImport`
 * — runs while a write no page started is on its way, whatever the page's own busy check says; and a notification tap
 * finds such a page busy. Why: the note beside `backgroundWriteOnItsWay`.
 */

import { SW_UPDATE_RELOAD as SW_RELOAD_KEY } from './storage-keys.js';
// claim-retry.js imports only pure modules, so this file stays free of the Firebase SDK and loads in Node with no
// mocks.
import { backgroundWritesInFlight } from './claim-retry.js';
import { signInUnderWay } from './unsaved-work.js';   // imports nothing
import { APP_VERSION } from './app-version.js';
import { versionNumber } from './perf-stats.js';   // pure
// Christmas 2026's background pattern, until 31 December (festive.js): every app page loads this module at start-up.
import './festive.js';

// ── A WRITE NO PAGE STARTED HOLDS EVERY UPDATE RELOAD ──
//
// The forced password change (password-force.js) can open on any page, and its writes are counted while on their way
// (`trackBackgroundWrite`). A reload landing on one makes the member choose a password again. Only some pages read
// that count in their own busy checks, so it is asked HERE, once, by every reload this file makes; a held one waits
// for the next hide with nothing on its way. Nothing is shown: the member did not ask for the write.
const backgroundWriteOnItsWay = () => backgroundWritesInFlight() > 0;

// ── A NOTIFICATION TAP IS TAKING THIS PAGE SOMEWHERE: NO UPDATE RELOAD UNTIL IT HAS GONE ──
//
// A reload started while a page load is on its way CANCELS that load. On Android a tap usually wakes a backgrounded
// PWA that a release claimed while it slept, so the update reload would land the member on the Calendar instead. The
// page that loads is served by the new worker anyway, so nothing is lost by waiting.
//
// So once this page has told a tap it is free to go, the member has said "Open it", or the page is unloading
// (`pagehide`, not into the back-forward cache), every update reload holds for `LEAVE_HOLD_MS`; after that, a held
// reload is left to the next hide.
const LEAVE_HOLD_MS = 10_000;
let _leavingUntil = 0;
/** This page is on its way somewhere else. @param {number} [ms] */
const markLeaving = (ms = LEAVE_HOLD_MS) => { _leavingUntil = Math.max(_leavingUntil, Date.now() + ms); };
/** True while a reload would cancel the trip this page is taking. */
const leaving = () => Date.now() < _leavingUntil;
/**
 * What `lazyImport` asks. NOT a sign-in: a page that cannot load the module it needs after one is stuck without the
 * reload.
 */
const cannotLeaveYet = () => backgroundWriteOnItsWay() || leaving();
/**
 * Every other update reload also waits for a sign-in under way, on every page, or a release blanks a card
 * mid-password.
 */
const holdUpdateReload = () => cannotLeaveYet() || signInUnderWay();

/** How often an open page asks whether there is a new release. */
const UPDATE_CHECK_MS = 60 * 60 * 1000;

// Once per page life: a coordinator whose init() is RE-INVOKED (an in-place sign-in) must not stack a second hourly
// interval.
let _registered = false;
// Unlike `_registered`, which the .catch resets so registration can be RETRIED, this is NEVER reset: the listener is
// attached BEFORE register(), so a retry would stack a SECOND one and fire a double "reload?" confirm.
let _controllerListenerAttached = false;
// The same latch for the notification-tap listener: a second one answers one tap twice.
let _tapListenerAttached = false;

/** TEST-ONLY: reset the once-per-page-life guards between test cases. */
export function _resetForTest() { _leavingUntil = 0; _registered = false; _controllerListenerAttached = false; _tapListenerAttached = false; _hiddenReloadArmed = false; _busyReloadArmed = false; _updateClaimed = false; _openAfter = null; _afterUpdateReload = followsUpdateReload(); }

// A newer release has taken control of this page (a genuine update, not the first-install claim). While its reload is
// held, a LAZY import fetches the NEW release's code, which links against the old static modules, and a missing
// export fails it. `lazyImport` turns that into a reload.
let _updateClaimed = false;

/**
 * Has a newer release taken control of this page and not yet reloaded it? About's "Update ready" reads this, because
 * `registration.waiting` is never left set (the worker `skipWaiting()`s at install).
 * @returns {boolean}
 */
export function hasPendingUpdate() { return _updateClaimed; }

/**
 * Run a lazy `import()`. If it fails AFTER a newer release has claimed the page, reload onto that release instead of
 * leaving the control dead; either way the rejection still reaches the caller, which keeps its own fallback. Only for
 * pages where a reload loses nothing the member typed (the Calendar's cards and Team View).
 *
 * NOT while a write no page started is on its way: a control failing for a second is a cheaper loss than choosing a
 * password again.
 * @template T
 * @param {() => Promise<T>} load  e.g. `() => import('./login-overlay.js')`
 * @returns {Promise<T>}
 */
export async function lazyImport(load) {
    try { return await load(); }
    catch (err) {
        if (_updateClaimed && !cannotLeaveYet()) { markUpdateReload(); try { window.location.reload(); } catch { /* nothing more to do */ } }
        throw err;
    }
}

// ── THE MARKER THAT SAYS "THIS LOAD FOLLOWED A RELEASE" ──
//
// perf-reporter.js reads it on the NEXT load and records a `readyUpdate` sample, so interrupted members can be seen.
//
// WRITTEN WHERE THE RELOAD ACTUALLY HAPPENS, AND NOWHERE ELSE: a `beforeReload` may decline or hold the reload, and a
// marker stamped at controllerchange would label whatever that tab opened next. So every reload path stamps
// immediately before its own `reload()`, never when armed. A TIMESTAMP, not a flag: `updateCausedLoad` compares it with when
// the load STARTED, so one that outlived its reload is refused. A failure to stamp must never stop the reload
// (iOS private mode throws).

// ── THE RELOAD ITSELF MUST CHECK AGAIN ──
//
// `deferWhileVisible` decides at controllerchange time, and the Calendar's `beforeReload` then waits 500ms. On
// Android a backgrounded PWA is FROZEN, so an update that claimed it runs controllerchange on resume, still hidden,
// and the timer would fire with the member looking — usually after a notification tap, losing the Huddle it opened.

let _hiddenReloadArmed = false;

/**
 * Reload now if nobody is looking and nothing is on its way; otherwise at the next hide when both are true. For a
 * `beforeReload` that delays its reload: decided when the reload would actually happen.
 * @param {() => void} [reload]
 */
export function reloadWhileHidden(reload = () => window.location.reload()) {
    const clear = () => document.visibilityState === 'hidden' && !holdUpdateReload();
    if (clear()) { markUpdateReload(); reload(); return; }
    if (_hiddenReloadArmed) return;   // one reload serves every update that arrives while they read
    _hiddenReloadArmed = true;
    document.addEventListener('visibilitychange', () => {
        if (!_hiddenReloadArmed || !clear()) return;
        _hiddenReloadArmed = false;
        markUpdateReload();
        reload();
    });
}

/**
 * Is somebody looking at an open dialog, panel or menu? A reload there takes it from under them, and leaves its step in
 * Back with nothing to answer it.
 */
const beingRead = () => document.visibilityState === 'visible' && !!document.querySelector('.lb-overlay.visible, #navPanel.open');

/**
 * Reload once nothing is in flight — now if the page is idle, otherwise the next time it is hidden AND idle. Not `{
 * once: true }`: hidden-while-busy would spend the one listener and the page would never reload. `isBusy` is asked
 * again at the moment of reloading, and a write no page started counts as busy whatever it says.
 * @param {() => boolean} isBusy  unsaved work on screen, or a write still on its way
 * @param {() => void} [reload]
 */
export function reloadWhenNotBusy(isBusy, reload = () => window.location.reload()) {
    const busy = () => holdUpdateReload() || isBusy();
    if (!busy() && !beingRead()) { markUpdateReload(); reload(); return; }
    if (_busyReloadArmed) return;   // one armed reload serves every update that arrives while busy
    _busyReloadArmed = true;
    const onHidden = () => {
        if (document.visibilityState !== 'hidden' || busy()) return;
        document.removeEventListener('visibilitychange', onHidden);
        _busyReloadArmed = false;
        markUpdateReload();
        reload();
    };
    document.addEventListener('visibilitychange', onHidden);
}
/** Whether a busy-page reload is already waiting for an idle hide: a latch of its own, apart from `_hiddenReloadArmed`. */
let _busyReloadArmed = false;

/** Note that the reload about to happen was caused by an update. Best-effort; never throws. */
function markUpdateReload() {
    try { sessionStorage.setItem(SW_RELOAD_KEY, String(Date.now())); } catch { /* sessionStorage unavailable */ }
}

// Compared with WHEN THIS LOAD STARTED, not with now: a hidden reload can stay frozen for minutes before its reading
// runs. Ten seconds is generous, plus a second of slack for the two clocks.
const RELOAD_WINDOW_MS = 10 * 1000;
const RELOAD_SKEW_MS = 1000;

/** When this load started, on the wall clock. @returns {number} */
export function loadStartEpoch() {
    try {
        const o = performance.timeOrigin;
        if (typeof o === 'number' && o > 0) return o;
        return Date.now() - (typeof performance.now === 'function' ? performance.now() : 0);
    } catch { return Date.now(); }
}

/**
 * Did an update's own reload cause this load? The ONE reading of the marker, for the loop guard below and for
 * perf-reporter.js. @param {string|null} marker what `SW_UPDATE_RELOAD` holds @returns {boolean}
 */
export function updateCausedLoad(marker) {
    const gap = loadStartEpoch() - Number(marker);
    return !!Number(marker) && gap >= -RELOAD_SKEW_MS && gap < RELOAD_WINDOW_MS;
}

/** The same, asked of storage. Unreadable storage counts as yes: see `askWorkerRelease`. */
function followsUpdateReload() {
    try { return updateCausedLoad(sessionStorage.getItem(SW_RELOAD_KEY)); } catch { return true; }
}
// Read as this module loads: perf-reporter.js consumes the marker later in the same load.
let _afterUpdateReload = followsUpdateReload();

/**
 * THE CLAIM THAT CAME BEFORE ANYBODY WAS LISTENING. A new release takes over about a second after the page starts to
 * load, and a slow phone's modules can take longer than that to run. That `controllerchange` is lost, and a page
 * nobody reopens stays on the old release, with About calling it the latest. So the worker in charge is asked which
 * release it is, once, after the listener is on; a newer one than this page's is the update that was missed.
 *
 * Never on a load an update's reload caused: were the two still to differ, asking again would reload for ever.
 * @param {() => void} onNewer
 */
function askWorkerRelease(onNewer) {
    const worker = navigator.serviceWorker.controller;
    if (!worker || _afterUpdateReload) return;
    try {
        const channel = new MessageChannel();
        worker.postMessage({ type: 'myb-version?' }, [channel.port2]);   // an older worker gives no answer
        channel.port1.onmessage = (e) => {
            channel.port1.close();
            if (versionNumber(e.data?.version) > versionNumber(APP_VERSION)) onNewer();
        };
    } catch { /* no MessageChannel: the next release's claim still comes */ }
}

/** Is `url` this very document — same origin, path and query, whatever its #hash? @param {unknown} url */
function sameDocument(url) {
    if (typeof url !== 'string') return false;
    try {
        const u = new URL(url, location.href);
        return u.origin === location.origin && u.pathname === location.pathname && u.search === location.search;
    } catch { return false; }
}

// Where the question below leads, while it is on screen. ONE QUESTION AT A TIME: a second notification tapped before it is
// answered changes where it leads, or the same question stood under itself, asked again by its own "Stay here".
/** @type {(() => void)|null} */
let _openAfter = null;

/**
 * A NOTIFICATION TAP MUST NOT THROW AWAY WORK. The worker's `notificationclick` ASKS first (`myb-busy?` over a
 * MessageChannel) and, when told busy, leaves the page where it is and sends `myb-open-later`, which this page turns
 * into a question. A page that does not answer within half a second is navigated, so every page answers at once:
 * `isBusy` absent means "not busy", and a write no page started means busy.
 * @param {(() => boolean)|undefined} isBusy  the same predicate the page's update reload waits on
 */
function answerNotificationTaps(isBusy) {
    // Unloading for good (not into the back-forward cache): a reload now would replace wherever it is going.
    window.addEventListener('pagehide', (/** @type {any} */ e) => { if (!e?.persisted) markLeaving(); });
    navigator.serviceWorker.addEventListener('message', (e) => {
        const data = /** @type {any} */ (e.data) || {};
        if (data.type === 'myb-busy?' && e.ports && e.ports[0]) {
            let busy;
            try { busy = backgroundWriteOnItsWay() || !!isBusy?.(); } catch { busy = true; }   // a predicate that throws must not cost work
            // The worker navigates this page next, so no update reload may cancel it — unless it is going to THIS
            // document (a #huddle tap on the Calendar), where nothing unloads. An older worker sends no url.
            if (!busy && !sameDocument(data.url)) markLeaving();
            e.ports[0].postMessage({ busy });
        } else if (data.type === 'myb-open-later' && typeof data.url === 'string') {
            const url = new URL(data.url, location.href);
            if (url.origin !== location.origin) return;
            // SAME PAGE, NEW #hash: a same-document hop loses nothing, so it goes straight through.
            const samePage = url.pathname === location.pathname && url.search === location.search;
            if (samePage && url.hash && url.hash !== location.hash) { markLeaving(); location.href = url.href; return; }
            // THE ANSWER IS A LEAVE, announced to page-session.js (`LEAVE_ANSWERED`, spelled here because importing
            // it would put the Firebase client behind this module), or the browser's "Leave site?" asks a second time
            // and a draft is kept of work the member chose to leave. The address the page is already on needs a real
            // reload: assigning it reloads nothing.
            const asked = _openAfter !== null;
            _openAfter = samePage && url.hash === location.hash ? () => location.reload() : () => { location.href = url.href; };
            if (asked) return;
            import('./overlay.js').then(({ confirmDialog, arriving }) => {
                const answer = confirmDialog({
                    title: 'Open the notification?',
                    message: 'This page has unsaved changes, or a change still on its way to the server. If you open the notification now, they may be lost.',
                    confirmLabel: samePage ? 'Reload' : 'Open it', cancelLabel: 'Stay here', danger: true,
                });
                arriving();   // asked over the page, so a tap already on its way must not press "Open it"
                return answer;
            }).then(ok => {
                const go = _openAfter; _openAfter = null;
                if (ok) { window.dispatchEvent(new Event('myb-leave-answered')); markLeaving(); go?.(); }
            }).catch(err => { _openAfter = null; console.warn('[sw-register] could not offer the notification\'s page:', err); });
        }
    });
}

/**
 * Register the service worker and handle the skip-waiting → reload lifecycle.
 * @param {object}   [opts]
 * @param {Function} [opts.beforeReload]  called instead of window.location.reload(): it decides if and when to reload
 * @param {boolean}  [opts.bfcache]  manage the update-check interval across a back-forward-cache restore
 * @param {() => boolean} [opts.isBusy]  unsaved work or a write in flight — asked by a notification tap before it
 *   navigates this page (answerNotificationTaps)
 * @param {boolean}  [opts.deferWhileVisible]  hold an update's reload until the page is hidden; opt-in, the Calendar
 *   only (see the controllerchange handler)
 */
export function registerServiceWorker({ beforeReload, bfcache = false, deferWhileVisible = false, isBusy } = {}) {
    if (!('serviceWorker' in navigator)) return;
    if (_registered) return;
    _registered = true;
    if (!_tapListenerAttached) { _tapListenerAttached = true; answerNotificationTaps(isBusy); }
    let reloadFired = false;
    // `deferWhileVisible`: the update that is waiting for the member to look away.
    let pendingReload = /** @type {null | (() => void)} */ (null);
    let hiddenHookAttached = false;
    // TRUE first install = no registration existed when the page started. Not the controller alone: a HARD RELOAD
    // also leaves controller null, and keying on it swallows the NEXT genuine update's reload.
    navigator.serviceWorker.getRegistration().catch(() => undefined)
        .then(existing => {
            // The page was just loaded from the network, so it already IS the newest version: a reload on the first
            // claim would double-load every new device, and could eat login input.
            let suppressNextClaim = !existing && !navigator.serviceWorker.controller;
            // Attached BEFORE register(): a fast first-install claim could otherwise fire before the listener
            // existed, leave suppressNextClaim unconsumed, and so suppress the NEXT genuine update. Not {once:true}:
            // a beforeReload that declines (a confirm → Cancel) must still receive the next update.
            if (!_controllerListenerAttached) {
                _controllerListenerAttached = true;
                const onUpdate = () => {
                    _updateClaimed = true;
                    const run = () => {
                        // NOT stamped here: a `beforeReload` may decline or wait (the marker's note, above).
                        if (beforeReload) { beforeReload(); return; }
                        if (reloadFired) return;
                        reloadFired = true;   // fired, or armed behind a write no page started: one serves every update
                        reloadWhenNotBusy(() => false);   // held only by a write no page started
                    };
                    // ── A RELEASE MUST NOT TAKE THE PAGE AWAY WHILE SOMEBODY IS READING IT ──
                    //
                    // An update must reload (or the device runs old JS against the new cache), but releases are
                    // frequent and each claims on install, so the reload waits for the member to look away — on a
                    // phone, seconds. If they never do, they keep a working page on the old version until they
                    // navigate.
                    //
                    // OPT-IN, and the Calendar is the only caller: the other pages wait for an idle moment
                    // (`reloadWhenNotBusy`) or reload at once. Already hidden ⇒ run now: nobody is watching.
                    if (deferWhileVisible && document.visibilityState === 'visible') {
                        pendingReload = run;   // a second update supersedes the first; one reload serves both
                        if (!hiddenHookAttached) {
                            hiddenHookAttached = true;
                            document.addEventListener('visibilitychange', () => {
                                if (document.visibilityState !== 'hidden') return;
                                const fn = pendingReload;
                                pendingReload = null;
                                if (fn) fn();
                            });
                        }
                        return;
                    }
                    run();
                };
                navigator.serviceWorker.addEventListener('controllerchange', () => {
                    if (suppressNextClaim) { suppressNextClaim = false; return; }
                    onUpdate();
                });
                askWorkerRelease(() => { if (!_updateClaimed) onUpdate(); });
            }
            return navigator.serviceWorker.register('./service-worker.js').then(registration => {
                /** @param {ServiceWorker} w */
                function activate(w) { w.postMessage({ type: 'SKIP_WAITING' }); }
                // Not on first install (waiting but no controller): the SW self-activates anyway.
                if (registration.waiting && navigator.serviceWorker.controller) activate(registration.waiting);
                registration.addEventListener('updatefound', () => {
                    const nw = registration.installing;
                    if (!nw) return;
                    nw.addEventListener('statechange', () => {
                        if (nw.state === 'installed' && navigator.serviceWorker.controller) activate(nw);
                    });
                });
                const check = () => { registration.update().catch(() => {}); };
                let hourly = setInterval(check, UPDATE_CHECK_MS);
                /** Back on screen: check now, then hourly again. */
                const resume = () => { clearInterval(hourly); check(); hourly = setInterval(check, UPDATE_CHECK_MS); };
                document.addEventListener('visibilitychange', () => { if (document.hidden) clearInterval(hourly); else resume(); });
                if (bfcache) {
                    window.addEventListener('pagehide', () => clearInterval(hourly));
                    // A RESTORE only: an ordinary load's navigation has already checked for an update.
                    window.addEventListener('pageshow', (e) => { if (/** @type {PageTransitionEvent} */ (e).persisted) resume(); });
                }
            });
        })
        // Release the once-guard on failure, or a transient register() rejection leaves the page PERMANENTLY
        // unregistered: the in-place sign-in re-invocation retries it.
        .catch(e => { _registered = false; console.warn('[SW] Registration failed:', e); });
}
