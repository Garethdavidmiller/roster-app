// @ts-check
/**
 * sw-register.js — Service worker registration and update lifecycle.
 *
 * Shared by every app page's coordinator — grep for the import rather than keeping a list here,
 * because a list here goes stale whenever a page is added.
 *
 * Pattern: register → activate any waiting worker immediately → listen for
 * future updates → on controllerchange, reload (or call beforeReload).
 * An hourly update check is wired via visibilitychange so it pauses when the
 * tab is hidden and fires immediately on return.
 *
 * No reload an update causes runs while a write no page started is on its way (the forced password
 * change's, or the record after a password change) — not the default, `reloadWhenNotBusy`,
 * `reloadWhileHidden`, `reloadForUpdate` or `lazyImport`'s — on any page, whatever its own busy check
 * says, and a notification tap finds such a page busy. Why that is asked here, once, rather than by
 * each page: the note beside `backgroundWriteOnItsWay`, below.
 */

import { SW_UPDATE_RELOAD as SW_RELOAD_KEY } from './storage-keys.js';
// claim-retry.js imports nothing, so this file stays free of the Firebase SDK and still loads in Node
// with no mocks (sw-register.test.mjs runs in test:hygiene).
import { backgroundWritesInFlight } from './claim-retry.js';
// Christmas 2026's background pattern, until 31 December (festive.js): every app page loads this module at start-up.
import './festive.js';

// ── A WRITE NO PAGE STARTED HOLDS EVERY UPDATE RELOAD (13 Nov 2026) ─────────────────────────────
//
// The forced password change (password-force.js) can open on any page after a sign-in, and its
// password write and the record that follows it (`changeOwnPassword`) are counted while they are on
// their way (`trackBackgroundWrite`, claim-retry.js). Only Admin, Settings and Operations read that
// count, in their own busy checks. So on the Pay Calculator, Trains, New link, Link Designer and Overtime,
// and on the Calendar once it was hidden, an update arriving in the second the write took reloaded
// the page under it, and the member was asked to choose a password again at the next sign-in
// (found by the sign-in audit, and closed at v26.01).
// Asking on each page meant changing every page's start-up, so it is asked HERE, once, by every
// reload this file makes. A held reload waits the way `reloadWhenNotBusy` always has: for the next
// time the page is hidden with nothing on its way. Nothing is shown — the member did not ask for
// the write and has nothing to wait for — and with nothing on its way every path is what it was.
const backgroundWriteOnItsWay = () => backgroundWritesInFlight() > 0;

// ── A NOTIFICATION TAP IS TAKING THIS PAGE SOMEWHERE: NO UPDATE RELOAD UNTIL IT HAS GONE ─────────
//
// A reload started while a page load is on its way CANCELS that load, and the browser stays where it
// was. On Android a tap usually wakes a backgrounded PWA that a release claimed while it slept, so the
// woken page's update reload (the Calendar's 500ms timer, or a page's default reload) fired while the
// tap's `navigate()` to Pay, Operations or Trains was still loading — and the member landed on the
// Calendar instead (owner, 26 Nov 2026: "it almost always takes me to the calendar"). The page that
// loads is served by the new worker anyway, so the update loses nothing by waiting.
//
// So once this page has told a tap it is free to go (answerNotificationTaps), or the member has said
// "Open it", or the page is unloading (`pagehide`, not into the back-forward cache), every update
// reload this file makes holds: for `LEAVE_HOLD_MS`, after which a tap that never arrived (a
// navigate() that failed and opened a new window instead) leaves the held reload to the next hide.
const LEAVE_HOLD_MS = 10_000;
let _leavingUntil = 0;
/** This page is on its way somewhere else. @param {number} [ms] */
const markLeaving = (ms = LEAVE_HOLD_MS) => { _leavingUntil = Math.max(_leavingUntil, Date.now() + ms); };
/** True while a reload would cancel the trip this page is taking. */
const leaving = () => Date.now() < _leavingUntil;
/** Every update reload asks this: a write no page started still on its way, or this page leaving. */
const holdUpdateReload = () => backgroundWriteOnItsWay() || leaving();

// Once-per-page-life guard (v16.23): coordinators whose init() can be RE-INVOKED (the in-place
// sign-in re-entry on operations/links/paycalc) must not stack a second controllerchange handler
// + a second hourly update interval — each registration call wired its own set.
let _registered = false;
// Latches TRUE once the single page-life controllerchange listener is attached, and — unlike
// `_registered` — is NEVER reset on a register() failure (review B3). `_registered` resets in the
// .catch so the in-place-login re-invocation can RETRY registration; but the controllerchange listener
// is attached BEFORE register() (v16.88 first-install race fix), so without this a retry stacked a
// SECOND listener — each with its own beforeReload closure, firing a DOUBLE "reload?" confirm on the
// next SW update (links/paycalc). The listener needs attaching exactly once per page life.
let _controllerListenerAttached = false;
// The same latch for the notification-tap `message` listener, and for the same reason: it is attached
// before register() too, so a retry after a failed registration stacked a second one and one tap was
// answered twice — two "Open it anyway?" dialogs, and cancelling one left the other up.
let _tapListenerAttached = false;

/** TEST-ONLY: reset the once-per-page-life guards between test cases. */
export function _resetForTest() { _leavingUntil = 0; _registered = false; _controllerListenerAttached = false; _tapListenerAttached = false; _hiddenReloadArmed = false; _busyReloadArmed = false; _updateClaimed = false; }

// A newer release has taken control of this page (a genuine update, not the first-install claim).
// While its reload is held — `deferWhileVisible`, a declined confirm — the new worker serves the
// NEW release's files, so a LAZY import now fetches new code that links against the old static
// modules already loaded, and a missing export fails it. `lazyImport` turns that into a reload.
let _updateClaimed = false;

/**
 * Has a newer release taken control of this page and not yet reloaded it? The About panel's "Update
 * ready" reads this (whole-app review, Oct 2026): it checked `registration.waiting` alone, which this
 * worker never leaves set — it `skipWaiting()`s at install — so while the Calendar held a release's
 * reload, or a busy page waited for a quiet moment, the panel showed the OLD version as "Up to date".
 * @returns {boolean}
 */
export function hasPendingUpdate() { return _updateClaimed; }

/**
 * Run a lazy `import()`. If it fails AFTER a newer release has claimed the page, reload onto that
 * release instead of leaving the control that asked for it dead; either way the rejection still
 * reaches the caller, which keeps its own fallback. Only for pages where a reload loses nothing
 * the member typed — the Calendar's cards and Team View, not a page with unsaved work.
 *
 * NOT while a write no page started is on its way (the note above), because that write is the one
 * thing on such a page a reload WOULD lose. The tap then gets the caller's own fallback, as it does
 * when no update is pending; the release's reload stays held for the page (the Calendar's, until the
 * member looks away with the write landed), and a tap once it has landed is handled as before. A
 * control that fails for a second is the cheaper loss: the other is choosing a password again.
 * @template T
 * @param {() => Promise<T>} load  e.g. `() => import('./login-overlay.js')`
 * @returns {Promise<T>}
 */
export async function lazyImport(load) {
    try { return await load(); }
    catch (err) {
        if (_updateClaimed && !holdUpdateReload()) { markUpdateReload(); try { window.location.reload(); } catch { /* nothing more to do */ } }
        throw err;
    }
}

// ── THE MARKER THAT SAYS "THIS LOAD FOLLOWED A RELEASE" ──────────────────────────────────────────
//
// v22.90 stopped a release interrupting a member mid-read. Nothing could then say how often that
// path runs, or what the load after it costs, because the latency instrumentation is structurally
// blind to it: a reload arrives as one more ordinary page-load sample, so an interrupted member
// looks like two unremarkable opens. `perf-reporter.js` reads this marker on the NEXT load and
// records a `readyUpdate` sample beside the ordinary `ready` one.
//
// WRITTEN WHERE THE RELOAD ACTUALLY HAPPENS, AND NOWHERE ELSE (whole App Speed review, Oct 2026).
// `run()` used to stamp it at controllerchange, before asking `beforeReload` — and a `beforeReload`
// may decline (links' confirm offers Cancel) or hold the reload while the page is busy, so the
// marker then sat in sessionStorage and labelled whatever that tab opened next. Every reload path
// now stamps immediately before its own `reload()`: `reloadWhileHidden`, `reloadWhenNotBusy` (and
// `reloadForUpdate`, which reloads through it) and `lazyImport` — on a held reload too, when it finally
// runs, never when it was armed. A TIMESTAMP still, not a flag: the reader compares it with
// when its own load STARTED, so a marker that outlived its reload is refused there.
//
// sessionStorage, so it dies with the tab and never reaches another one. iOS private mode throws on
// any access, hence the wrapper — and a failure here must never stop the reload, which is why this
// is a statement of its own and not folded into the reload expression.
// The spelling lives in `storage-keys.js`, with every other key two modules have to agree on.

// ── THE RELOAD ITSELF MUST CHECK AGAIN (v24.28) ──────────────────────────────────────────────────
//
// `deferWhileVisible` decides at controllerchange time. The Calendar's `beforeReload` then waits
// 500ms before reloading, and nothing looked again when that timer fired. On Android a backgrounded
// PWA is FROZEN: its timers stop and its events queue. So an update that claimed the page while it
// was frozen ran its controllerchange on resume, still hidden, and armed that timer — and the timer
// fired a moment later, when the member was already looking at the page. The commonest resume is a
// notification tap, and the Huddle viewer had just taken `#huddle` off the URL (so a repeat tap
// re-fires hashchange), so the reload brought back the Calendar with no Huddle. Reported by the
// owner, 26 Sep 2026: "the huddle notification isn't always opening". The intermittency is the
// release cadence — it needs an update to have landed while the app sat in the background.

let _hiddenReloadArmed = false;

/**
 * Reload now if nobody is looking; otherwise wait until they look away. For a `beforeReload` that
 * delays its reload: whatever the page looked like when the update arrived, this is decided when
 * the reload would actually happen. Hidden with a write no page started still on its way (the note
 * beside `backgroundWriteOnItsWay`), it waits for the next hide after the write has landed.
 * @param {() => void} [reload]
 */
export function reloadWhileHidden(reload = () => window.location.reload()) {
    // Nobody looking, and nothing still on its way — asked now, and again at every hide.
    const clear = () => document.visibilityState === 'hidden' && !holdUpdateReload();
    // Stamped as the reload actually runs (the marker's note, above): on the re-armed path that can be
    // hours after the update arrived, and perf-reporter compares it with when the next load started.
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
 * Reload once nothing is in flight — now if the page is idle, otherwise the next time it is hidden
 * AND idle (v24.61, iOS audit B2). The shape Admin had hand-rolled and Operations had got slightly
 * wrong (`{ once: true }`: hidden-while-busy spent the one listener, and the page never reloaded);
 * Settings and Overtime had no guard at all, so a release landing while a password change's two
 * writes were half done reloaded between them. `isBusy` is asked again at the moment of reloading,
 * never only when the update arrived — and a write no page started counts as busy whatever `isBusy`
 * says (the note beside `backgroundWriteOnItsWay`): Overtime's check, for one, knows only its form.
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
 * Reload onto the update that has just claimed this page — and say so first, so the next load's
 * speed sample knows a release caused it. For a `beforeReload` that reloads directly once it has its
 * answer (links' confirm), and for the default path below. Now — unless a write no page started is
 * on its way (the note beside `backgroundWriteOnItsWay`), when it waits for the next time the page is
 * hidden with nothing on its way; a Reload answered in Link Designer's question in that second takes effect
 * when the member next looks away. It is `reloadWhenNotBusy` for a page with nothing of its own to
 * wait for, so the single armed listener and the stamp before the reload are that function's.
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
 * A NOTIFICATION TAP MUST NOT THROW AWAY WORK (Oct 2026 review). The worker's `notificationclick`
 * used to navigate the first app window it found, so tapping a Huddle notice while Admin held staged
 * edits — or while a range booking was still committing in chunks — took the page away under them.
 * The worker now ASKS first (`myb-busy?` over a MessageChannel) and, when told busy, leaves the page
 * where it is and sends `myb-open-later` instead, which this page turns into a question. A page that
 * does not answer within the worker's half-second is navigated exactly as before, so an older release
 * still on screen behaves as it always did. Every page answers — `isBusy` absent means "not busy",
 * answered at once, so the Calendar and the Pay Calculator pay no wait for a check they do not need.
 * And every page is busy while a write no page started is on its way, whatever `isBusy` says: it is
 * the hold every update reload here keeps (the note beside `backgroundWriteOnItsWay`), and a tap that
 * navigated would take the page away from the same write.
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
            // THIS document (a #huddle tap on the Calendar): nothing unloads then, and holding the reload only
            // cost a failed import its recovery (24-hour check, 27 Nov 2026). An older worker sends no url.
            if (!busy && !sameDocument(data.url)) markLeaving();
            e.ports[0].postMessage({ busy });
        } else if (data.type === 'myb-open-later' && typeof data.url === 'string') {
            const url = new URL(data.url, location.href);
            if (url.origin !== location.origin) return;
            // SAME PAGE, NEW #hash (same-day bug check): that is a same-document hop — nothing unloads,
            // nothing is lost — so it goes straight through. The 🙋 reset-request notice tapped while
            // Operations reviews an upload was being told it would "open another page".
            const samePage = url.pathname === location.pathname && url.search === location.search;
            if (samePage && url.hash && url.hash !== location.hash) { markLeaving(); location.href = url.href; return; }
            // THE ANSWER IS A LEAVE, AND IT DOES WHAT IT SAYS (confirm review, Nov 2026). Two things went wrong
            // after "Open it": page-session was never told the question had been answered, so the browser's own
            // "Leave site?" asked a second time on a desktop and a draft was kept of the work the member had just
            // chosen to leave; and "Reload" on this page at its own #hash assigned the URL it was already on,
            // which is a same-document hop that reloads nothing. The answer is announced to page-session.js
            // (`LEAVE_ANSWERED`, spelled here because importing it would put the Firebase client behind this
            // module), which stands both aside; and the address the page is already on is a real reload.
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
    // TRUE first install = no registration existed when the page started (v16.23). The
    // first-install reload suppression used to key on `navigator.serviceWorker.controller`
    // alone — but a HARD RELOAD (or any SW-bypassed load) also leaves controller null while
    // the registration and its active SW still exist. Keying on the controller alone
    // misclassified the NEXT genuine update's controllerchange on such a page as a
    // "first-install claim" and swallowed its reload (and its beforeReload), leaving the tab
    // on old JS against the new SW's version cache for a whole deploy cycle.
    navigator.serviceWorker.getRegistration().catch(() => undefined)
        .then(existing => {
            // First-install claim suppression: the page went uncontrolled → controlled, but it
            // was just loaded straight from the network, so it already IS the newest version —
            // reloading there double-loaded every brand-new device (and could eat mid-typing
            // login input). The claim only matters for future fetches. A hard-reloaded page
            // (existing registration, null controller) does NOT suppress: when a new SW claims
            // it, that is a genuine update and must reload.
            let suppressNextClaim = !existing && !navigator.serviceWorker.controller;
            // Attach the controllerchange listener BEFORE register() (v16.88 — first-install race
            // fix). Attached inside register().then (as it was), a very fast first-install claim
            // could fire its controllerchange in the microtask gap AFTER register() resolves but
            // BEFORE the listener existed — the claim would be MISSED, suppressNextClaim would stay
            // unconsumed, and the NEXT genuine update's controllerchange would then be wrongly
            // suppressed (leaving the device on old JS against the new SW's cache for a whole deploy
            // cycle). Registering it here — before register() is even called — guarantees the FIRST
            // controllerchange (the first-install claim) is the event that consumes the flag. The
            // handler needs no `registration` reference, so the earlier attach is behaviour-neutral
            // for every other path. Not {once:true}: a beforeReload that declines to reload (links'
            // confirm → Cancel) must still receive the NEXT update's controllerchange, or that page
            // silently never updates again. The default path double-fire is guarded by reloadFired.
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
                    // An update reloads, and that is right: it is how a device stops running old JS
                    // against the new SW's version cache. What was wrong is WHEN. This app shipped
                    // 62 releases in the 14 days to 5 Sep 2026 — 17 on one day — and each one claims
                    // the moment it installs, so a member with the Calendar open watched their
                    // roster vanish and rebuild, paying a second full boot INCLUDING the auth round
                    // trip that `LATENCY.md` measures as the wall. It reads as "the calendar is
                    // slow", and the latency instrumentation cannot see it: a reload is recorded as
                    // one more page-load sample, so the ladder shows two ordinary loads rather than
                    // one member interrupted.
                    //
                    // So the reload waits for the member to look away. On a phone that is seconds —
                    // locking the screen or switching apps both fire it — and they come back to a
                    // page that is already new. If they never look away they keep a working page on
                    // the old version until they navigate, which is the correct trade: the update is
                    // not urgent, and interrupting them is what caused the complaint.
                    //
                    // OPT-IN, and the Calendar is the only caller. The pages with work to lose decide
                    // for themselves: Admin, Operations, Settings and Overtime wait for an idle moment
                    // (`reloadWhenNotBusy`), and Link Designer asks first while it holds unsaved edits —
                    // holding THAT question until the app is backgrounded would greet the member with
                    // a confirm dialog on return. The rest reload at once. And every one of them waits
                    // for a write no page started (the note beside `backgroundWriteOnItsWay`).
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
                // Skip the SKIP_WAITING message on first install (waiting but no controller) —
                // the SW self-activates anyway (skipWaiting on install); messaging it is
                // redundant there. The first-install RELOAD suppression is the suppressNextClaim
                // check in the controllerchange handler above — this guard alone never
                // prevented it, because the SW's own install-time skipWaiting + claim fire
                // controllerchange regardless of whether we send the message.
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
                        // A RESTORE only. An ordinary load fires pageshow too, and its navigation has
                        // already made the browser check for an update — a second check there is waste.
                        if (!(/** @type {PageTransitionEvent} */ (e)).persisted) return;
                        clearInterval(updateInterval);
                        // Check immediately on bfcache restore (mirrors the visibilitychange path) —
                        // otherwise a restored tab waits up to a full hour for the next check.
                        registration.update().catch(() => {});
                        updateInterval = setInterval(() => registration.update().catch(() => {}), 60 * 60 * 1000);
                    });
                }
            });
        })
        // Release the once-guard on failure (v16.23): _registered latches synchronously, so a
        // transient register() rejection would otherwise leave the page PERMANENTLY without a
        // SW registration — the in-place sign-in re-invocation (the very flow the guard exists
        // for) used to retry it, and still can this way.
        .catch(e => { _registered = false; console.warn('[SW] Registration failed:', e); });
}
