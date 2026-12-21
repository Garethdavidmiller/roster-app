// @ts-check
/**
 * sw-register.js — Service worker registration and update lifecycle.
 *
 * Shared by every app page's coordinator (grep for the import; a list here goes stale).
 *
 * Pattern: register → activate any waiting worker immediately → on controllerchange, reload (or call
 * beforeReload). An hourly update check is wired via visibilitychange, so it pauses while hidden and fires on
 * return.
 *
 * No reload an update causes — the default, `reloadWhenNotBusy`, `reloadWhileHidden`, `reloadForUpdate`,
 * `lazyImport` — runs while a write no page started is on its way, on any page, whatever its own busy check
 * says; and a notification tap finds such a page busy. Why: the note beside `backgroundWriteOnItsWay`.
 */

import { SW_UPDATE_RELOAD as SW_RELOAD_KEY } from './storage-keys.js';
// claim-retry.js imports nothing but the two pure modules it re-exports, so this file stays free of the Firebase SDK and still loads in Node
// with no mocks (sw-register.test.mjs runs in test:hygiene).
import { backgroundWritesInFlight } from './claim-retry.js';
import { signInUnderWay } from './unsaved-work.js';   // imports nothing
// Christmas 2026's background pattern, until 31 December (festive.js): every app page loads this module at start-up.
import './festive.js';

// ── A WRITE NO PAGE STARTED HOLDS EVERY UPDATE RELOAD ─────────────────────────────
//
// The forced password change (password-force.js) can open on any page after a sign-in; its password write and
// the record after it (`changeOwnPassword`) are counted while on their way (`trackBackgroundWrite`,
// claim-retry.js). Only Admin, Settings and Operations read that count in their own busy checks, so elsewhere
// an update arriving in that second reloaded the page under the write, and the member was asked to choose a
// password again at the next sign-in.
// So it is asked HERE, once, by every reload this file makes. A held reload waits, as `reloadWhenNotBusy`
// does, for the next time the page is hidden with nothing on its way. Nothing is shown — the member did not
// ask for the write.
const backgroundWriteOnItsWay = () => backgroundWritesInFlight() > 0;

// ── A NOTIFICATION TAP IS TAKING THIS PAGE SOMEWHERE: NO UPDATE RELOAD UNTIL IT HAS GONE ─────────
//
// A reload started while a page load is on its way CANCELS that load. On Android a tap usually wakes a
// backgrounded PWA a release claimed while it slept, so the woken page's update reload would fire while the tap's
// `navigate()` was still loading, landing the member on the Calendar instead. The page that loads is served by the
// new worker anyway, so the
// update loses nothing by waiting.
//
// So once this page has told a tap it is free to go (answerNotificationTaps), the member has said "Open it",
// or the page is unloading (`pagehide`, not into the back-forward cache), every update reload here holds for
// `LEAVE_HOLD_MS`; after that, a tap that never arrived leaves the held reload to the next hide.
const LEAVE_HOLD_MS = 10_000;
let _leavingUntil = 0;
/** This page is on its way somewhere else. @param {number} [ms] */
const markLeaving = (ms = LEAVE_HOLD_MS) => { _leavingUntil = Math.max(_leavingUntil, Date.now() + ms); };
/** True while a reload would cancel the trip this page is taking. */
const leaving = () => Date.now() < _leavingUntil;
/** What `lazyImport` asks: a write no page started still on its way, or this page leaving. NOT a sign-in: a page that
 *  cannot load the module it needs after one is stuck without the reload. */
const cannotLeaveYet = () => backgroundWriteOnItsWay() || leaving();
/** Every other update reload also waits for a sign-in under way, on every page, whatever its own busy check asks
 *  (sign-in audit, 21 Dec 2026: a release arriving as somebody typed their password blanked the card). */
const holdUpdateReload = () => cannotLeaveYet() || signInUnderWay();

// Once-per-page-life guard: a coordinator whose init() is RE-INVOKED (the in-place sign-in re-entry on
// operations/links/paycalc) must not stack a second controllerchange handler and hourly interval.
let _registered = false;
// Latches TRUE once the single controllerchange listener is attached, and — unlike `_registered`, which the
// .catch resets so a re-invocation can RETRY registration — is NEVER reset. The listener is attached BEFORE
// register(), so without this a retry stacked a SECOND listener and fired a double "reload?" confirm on the
// next update.
let _controllerListenerAttached = false;
// The same latch for the notification-tap `message` listener, for the same reason: a stacked second one
// answered one tap twice (two "Open it anyway?" dialogs).
let _tapListenerAttached = false;

/** TEST-ONLY: reset the once-per-page-life guards between test cases. */
export function _resetForTest() { _leavingUntil = 0; _registered = false; _controllerListenerAttached = false; _tapListenerAttached = false; _hiddenReloadArmed = false; _busyReloadArmed = false; _updateClaimed = false; }

// A newer release has taken control of this page (a genuine update, not the first-install claim). While its
// reload is held, the new worker serves the NEW release's files, so a LAZY import fetches new code that links
// against the old static modules, and a missing export fails it. `lazyImport` turns that into a reload.
let _updateClaimed = false;

/**
 * Has a newer release taken control of this page and not yet reloaded it? About's "Update ready" reads this:
 * `registration.waiting` alone is never left set (the worker `skipWaiting()`s at install), so a held reload
 * showed the OLD version as "Up to date".
 * @returns {boolean}
 */
export function hasPendingUpdate() { return _updateClaimed; }

/**
 * Run a lazy `import()`. If it fails AFTER a newer release has claimed the page, reload onto that release
 * instead of leaving the control dead; either way the rejection still reaches the caller, which keeps its own
 * fallback. Only for pages where a reload loses nothing the member typed (the Calendar's cards and Team
 * View).
 *
 * NOT while a write no page started is on its way (the note above): that write is the one thing a reload
 * WOULD lose here. The tap gets the caller's fallback; a control failing for a second is the cheaper loss
 * than choosing a password again.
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

// ── THE MARKER THAT SAYS "THIS LOAD FOLLOWED A RELEASE" ──────────────────────────────────────────
//
// A reload arrives as one more ordinary page-load sample, so the latency instrumentation cannot see an
// interrupted member. `perf-reporter.js` reads this marker on the NEXT load and records a `readyUpdate`
// sample beside the ordinary `ready` one.
//
// WRITTEN WHERE THE RELOAD ACTUALLY HAPPENS, AND NOWHERE ELSE: a `beforeReload` may decline or hold the
// reload, and a marker stamped at controllerchange then labelled whatever that tab opened next. Every reload
// path stamps immediately before its own `reload()` — `reloadWhileHidden`, `reloadWhenNotBusy` (and
// `reloadForUpdate` through it), `lazyImport` — on a held reload when it finally runs, never when armed. A
// TIMESTAMP, not a flag: the reader compares it with when its own load STARTED, so a marker that outlived its
// reload is refused there.
//
// sessionStorage, so it dies with the tab. iOS private mode throws on any access, hence the wrapper — and a
// failure here must never stop the reload, which is why this is a statement of its own. The spelling lives in
// `storage-keys.js`.

// ── THE RELOAD ITSELF MUST CHECK AGAIN ──────────────────────────────────────────────────
//
// `deferWhileVisible` decides at controllerchange time, and the Calendar's `beforeReload` then waits 500ms.
// On Android a backgrounded PWA is FROZEN, so an update that claimed it while frozen runs controllerchange on
// resume, still hidden, and the timer would fire a moment later with the member looking — usually after a
// notification tap, bringing back the Calendar with no Huddle. The reload asks again when it would run.

let _hiddenReloadArmed = false;

/**
 * Reload now if nobody is looking; otherwise wait until they look away. For a `beforeReload` that delays its
 * reload: decided when the reload would actually happen. Hidden with a write no page started still on its way
 * (the note beside `backgroundWriteOnItsWay`), it waits for the next hide after the write has landed.
 * @param {() => void} [reload]
 */
export function reloadWhileHidden(reload = () => window.location.reload()) {
    // Nobody looking, and nothing still on its way — asked now, and again at every hide.
    const clear = () => document.visibilityState === 'hidden' && !holdUpdateReload();
    // Stamped as the reload actually runs (the marker's note, above) — on the re-armed path hours after the
    // update arrived.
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
 * Reload once nothing is in flight — now if the page is idle, otherwise the next time it is hidden AND idle.
 * Not `{ once: true }`: hidden-while-busy would spend the one listener and the page would never reload.
 * `isBusy` is asked again at the moment of reloading, never only when the update arrived — and a write no
 * page started counts as busy whatever `isBusy` says (the note beside `backgroundWriteOnItsWay`).
 * @param {() => boolean} isBusy  unsaved work on screen, or a write still on its way
 * @param {() => void} [reload]
 */
export function reloadWhenNotBusy(isBusy, reload = () => window.location.reload()) {
    const busy = () => holdUpdateReload() || isBusy();
    if (!busy()) { markUpdateReload(); reload(); return; }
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
/** Whether a busy-page reload is already waiting for an idle hide (same latch as `_hiddenReloadArmed`). */
let _busyReloadArmed = false;

/** Note that the reload about to happen was caused by an update. Best-effort; never throws. */
function markUpdateReload() {
    try { sessionStorage.setItem(SW_RELOAD_KEY, String(Date.now())); } catch { /* sessionStorage unavailable */ }
}

/**
 * Reload onto the update that has just claimed this page, stamping the marker first. For a `beforeReload`
 * that reloads directly once it has its answer (links' confirm), and for the default path. Unless a write no
 * page started is on its way (the note beside `backgroundWriteOnItsWay`): then it waits for the next hide
 * with nothing on its way. It is `reloadWhenNotBusy` for a page with nothing of its own to wait for.
 * @param {() => void} [reload]
 */
export function reloadForUpdate(reload = () => window.location.reload()) {
    reloadWhenNotBusy(() => false, reload);
}

/** Is `url` this very document — same origin, path and query, whatever its #hash? @param {unknown} url */
function sameDocument(url) {
    if (typeof url !== 'string') return false;
    try {
        const u = new URL(url, location.href);
        return u.origin === location.origin && u.pathname === location.pathname && u.search === location.search;
    } catch { return false; }
}

/**
 * A NOTIFICATION TAP MUST NOT THROW AWAY WORK. The worker's `notificationclick` ASKS first (`myb-busy?` over
 * a MessageChannel) and, when told busy, leaves the page where it is and sends `myb-open-later`, which this
 * page turns into a question. A page that does not answer within the worker's half-second is navigated as
 * before, so an older release still on screen behaves as it always did. Every page answers — `isBusy` absent
 * means "not busy", answered at once. And every page is busy while a write no page started is on its way (the
 * note beside `backgroundWriteOnItsWay`): a tap that navigated would take the page away from that write.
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
            // The worker navigates this page next, so no update reload may cancel it — unless it is going to
            // THIS document (a #huddle tap on the Calendar), where nothing unloads. An older worker sends no
            // url.
            if (!busy && !sameDocument(data.url)) markLeaving();
            e.ports[0].postMessage({ busy });
        } else if (data.type === 'myb-open-later' && typeof data.url === 'string') {
            const url = new URL(data.url, location.href);
            if (url.origin !== location.origin) return;
            // SAME PAGE, NEW #hash: a same-document hop — nothing unloads, nothing is lost — so it goes
            // straight through.
            const samePage = url.pathname === location.pathname && url.search === location.search;
            if (samePage && url.hash && url.hash !== location.hash) { markLeaving(); location.href = url.href; return; }
            // THE ANSWER IS A LEAVE, AND IT DOES WHAT IT SAYS. It is announced to page-session.js
            // (`LEAVE_ANSWERED`, spelled here because importing it would put the Firebase client behind this
            // module), which then stands aside — without it the browser's "Leave site?" asked a second time
            // and a draft was kept of the work the member chose to leave. And the address the page is already
            // on is a real reload: assigning it is a same-document hop that reloads nothing.
            const go = samePage && url.hash === location.hash ? () => location.reload() : () => { location.href = url.href; };
            import('./overlay.js').then(({ confirmDialog }) => confirmDialog({
                title: 'Open the notification?',
                message: 'This page has unsaved changes, or a change still on its way to the server. If you open the notification now, they may be lost.',
                confirmLabel: samePage ? 'Reload' : 'Open it', cancelLabel: 'Stay here', danger: true,
            })).then(ok => { if (!ok) return; window.dispatchEvent(new Event('myb-leave-answered')); markLeaving(); go(); })
              .catch(err => console.warn('[sw-register] could not offer the notification\'s page:', err));
        }
    });
}

/**
 * Register the service worker and handle the skip-waiting → reload lifecycle.
 *
 * @param {object}   [opts]
 * @param {Function} [opts.beforeReload]  Called instead of window.location.reload().
 *                                        The callback decides if/when to reload.
 * @param {boolean}  [opts.bfcache]       Add pagehide/pageshow handlers to manage
 *                                        the update-check interval across bfcache restore.
 * @param {() => boolean} [opts.isBusy]    Unsaved work or a write in flight — asked by a notification
 *                                        tap before it navigates this page (answerNotificationTaps).
 * @param {boolean}  [opts.deferWhileVisible] Hold an update's reload until the page is hidden,
 *                                        so a release never takes the page away mid-read. Opt-in;
 *                                        see the controllerchange handler for why only the
 *                                        Calendar uses it.
 */
export function registerServiceWorker({ beforeReload, bfcache = false, deferWhileVisible = false, isBusy } = {}) {
    if (!('serviceWorker' in navigator)) return;
    if (_registered) return;
    _registered = true;
    if (!_tapListenerAttached) { _tapListenerAttached = true; answerNotificationTaps(isBusy); }
    let reloadFired = false;
    // `deferWhileVisible` state: the update that is waiting for the member to look away, and
    // whether the one-shot listener that will run it has been attached.
    let pendingReload = /** @type {null | (() => void)} */ (null);
    let hiddenHookAttached = false;
    // TRUE first install = no registration existed when the page started. Not the controller alone: a HARD
    // RELOAD also leaves controller null while the registration exists, and keying on it swallowed the NEXT
    // genuine update's reload, leaving the tab on old JS against the new SW's cache for a whole deploy cycle.
    navigator.serviceWorker.getRegistration().catch(() => undefined)
        .then(existing => {
            // First-install claim suppression: the page was just loaded from the network, so it already IS
            // the newest version — reloading double-loaded every new device (and could eat login input). A
            // hard-reloaded page (existing registration, null controller) does NOT suppress: a new SW
            // claiming it is a genuine update.
            let suppressNextClaim = !existing && !navigator.serviceWorker.controller;
            // Attach the controllerchange listener BEFORE register(): attached inside register().then, a fast
            // first-install claim could fire in the microtask gap before the listener existed, leave
            // suppressNextClaim unconsumed, and so suppress the NEXT genuine update. Here, the FIRST
            // controllerchange is the one that consumes the flag. Not {once:true}: a beforeReload that
            // declines (links' confirm → Cancel) must still receive the NEXT update's controllerchange, or
            // that page never updates again. The default path's double-fire is guarded by reloadFired.
            if (!_controllerListenerAttached) {
                _controllerListenerAttached = true;
                navigator.serviceWorker.addEventListener('controllerchange', () => {
                    if (suppressNextClaim) { suppressNextClaim = false; return; }
                    _updateClaimed = true;
                    const run = () => {
                        // NOT stamped here: a `beforeReload` may decline or wait, and each one stamps
                        // where it actually reloads (the marker's note, above).
                        if (beforeReload) { beforeReload(); return; }
                        if (reloadFired) return;
                        reloadFired = true;   // fired, or armed behind a write no page started: one serves every update
                        reloadForUpdate();
                    };
                    // ── A RELEASE MUST NOT TAKE THE PAGE AWAY WHILE SOMEBODY IS READING IT ──────
                    //
                    // An update must reload (or the device runs old JS against the new cache); what was wrong
                    // is WHEN. Releases are frequent and each claims on install, so a member with the
                    // Calendar open watched their roster vanish and rebuild, paying a second full boot
                    // including the auth round trip (`LATENCY.md`).
                    //
                    // So the reload waits for the member to look away — on a phone, seconds (locking the
                    // screen or switching apps). If they never do, they keep a working page on the old
                    // version until they navigate: the update is not urgent, and interrupting them is what
                    // caused the complaint.
                    //
                    // OPT-IN, and the Calendar is the only caller. Admin, Operations, Settings and Pay
                    // wait for an idle moment (`reloadWhenNotBusy`); Link Designer asks first while it holds
                    // unsaved edits (held until backgrounded, that confirm would greet the member on return);
                    // the rest reload at once. Every one waits for a write no page started (the note beside
                    // `backgroundWriteOnItsWay`).
                    //
                    // Already hidden ⇒ run now: nobody is watching, which is the whole condition.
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
                });
            }
            return navigator.serviceWorker.register('./service-worker.js').then(registration => {
                /** @param {ServiceWorker} w */
                function activate(w) { w.postMessage({ type: 'SKIP_WAITING' }); }
                // Skip SKIP_WAITING on first install (waiting but no controller): the SW self-activates at
                // install anyway. The first-install RELOAD suppression is `suppressNextClaim`, not this
                // guard.
                if (registration.waiting && navigator.serviceWorker.controller) activate(registration.waiting);
                registration.addEventListener('updatefound', () => {
                    const nw = registration.installing;
                    if (!nw) return;
                    nw.addEventListener('statechange', () => {
                        if (nw.state === 'installed' && navigator.serviceWorker.controller) activate(nw);
                    });
                });
                let updateInterval = setInterval(() => registration.update().catch(() => {}), 60 * 60 * 1000);
                document.addEventListener('visibilitychange', () => {
                    if (document.hidden) clearInterval(updateInterval);
                    else { clearInterval(updateInterval); registration.update().catch(() => {}); updateInterval = setInterval(() => registration.update().catch(() => {}), 60 * 60 * 1000); }
                });
                if (bfcache) {
                    window.addEventListener('pagehide', () => clearInterval(updateInterval));
                    window.addEventListener('pageshow', (e) => {
                        // A RESTORE only: an ordinary load's navigation has already checked for an update.
                        if (!(/** @type {PageTransitionEvent} */ (e)).persisted) return;
                        clearInterval(updateInterval);
                        // Check immediately on bfcache restore, or a restored tab waits up to an hour.
                        registration.update().catch(() => {});
                        updateInterval = setInterval(() => registration.update().catch(() => {}), 60 * 60 * 1000);
                    });
                }
            });
        })
        // Release the once-guard on failure, or a transient register() rejection leaves the page PERMANENTLY
        // unregistered — the in-place sign-in re-invocation retries it.
        .catch(e => { _registered = false; console.warn('[SW] Registration failed:', e); });
}
