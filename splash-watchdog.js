// @ts-check
// splash-watchdog.js — CLASSIC (non-module) recovery script for every app page. It keeps its first name because a page
// half of one release and half of the next, the fault it is for, asks for the file by the name the older half knows.
//
// Loaded as a plain `<script defer src>` (NOT `type="module"`), so it is INDEPENDENT of the app's ES-module graph. That
// is the whole point: if the graph fails to LOAD (a failed gstatic SDK import, a stale service-worker cache, any broken
// module) no other code runs at all: the Calendar's splash stays up FOREVER, and any other page is drawn from its markup
// and looks right with nothing behind it — Pay says "No entries saved" and keeps nothing typed. This runs regardless: one
// guarded auto-reload, then a manual Reload / Reset-cache panel.
//
// ── EVERY PAGE BUT THE CALENDAR IS JUDGED ONCE, AS IT FINISHES LOADING (owner, 25 Dec 2026) ──
// The browser's `load` waits for every module a page names, and each has run or failed by then (Chromium and WebKit, a
// missing file and a missing export alike). Such a page marks itself drawn as its own script runs (`.page-drawn`,
// page-start.js), so one unmarked at `load` never will be. NO TIMER: a slow connection has not reached `load`, so it is
// never reloaded. The usual cause is a phone that saved only part of the last release opening the page just after the
// next, whose worker is seconds from taking over: the reload waits for it (`whenNewestInCharge`), or it would load the
// same mixture again with the one reload spent.
//
// ── THE CALENDAR: IT WATCHES THE PAGE, NOT THE SPLASH ──
// `calendar-app.js` dismisses the splash at module-execution time, while the ACCESS DECISION resolves later, so "splash
// gone" can still be a page showing nothing at all. The question is "is anything usable on screen?": the splash gone
// AND the Calendar rendered, or a lock card up, or the member's own stored roster, or an error banner. The boot
// skeleton is deliberately NOT on that list: at 20s a skeleton is a load that has failed.
//
// `script-src 'self'` forbids inline scripts, so this must be a same-origin file. Guarded on `document` so importing it
// in tests is a no-op.
(function () {
    'use strict';
    if (typeof document === 'undefined') return;

    // 20s, not 10s: a healthy FIRST install over poor mobile can take >10s to fetch the SDK and the module graph, and
    // must not be reloaded and shown a false recovery panel.
    var TIMEOUT_MS = 20000;
    var RELOAD_KEY = 'myb_splash_reloaded'; // sessionStorage guard: AT MOST one auto-reload per launch (no loop)
    var WORKER_WAIT_MS = 8000; // how long a reload waits for a new worker: one that never answers must not hold the page

    /**
     * Is there anything on screen the member can use or act on? `#errorBanner` and `#calendarDisplay` are in index.html
     * on every load, so their mere existence says nothing.
     */
    function pageIsUsable() {
        // Any lock card is a working page with a next step on it. Asked by the slot's CLASS, never a list of ids, which
        // can miss a card that would then be reloaded and covered.
        if (document.querySelector('section.cal-lock')) return true;
        // The member's own stored roster, labelled as the stored copy and painted before the access decision
        // (CALENDAR_DATA.md, invariant 17). It is the answer the member came for; a reload would take it away.
        if (document.getElementById('calendarSnapshot')) return true;
        // An error banner is calendar-app.js's own catch reporting, so the app ran. A reload would hide the message.
        var banner = document.getElementById('errorBanner');
        if (banner && banner.classList.contains('visible')) return true;
        // The Calendar itself. The renderer owns its markup, so this names no class of it.
        var display = document.getElementById('calendarDisplay');
        return !!(display && display.firstElementChild);
    }

    // ── 20 SECONDS OF THE PAGE BEING SEEN, NOT 20 SECONDS FROM LOAD ──
    // A hidden page cannot finish loading here: the splash comes down inside a requestAnimationFrame, and a hidden page
    // runs none. That is ordinary (an update reloads the Calendar WHILE hidden, `reloadWhileHidden`, sw-register.js; a
    // member switches away during a cold launch), so a timer from load would reload or cover a healthy page.
    //
    // So a page hidden at any time in its window is not judged: the next time it is looked at, a fresh window starts. A
    // HEALTHY verdict is taken whenever it is true, because it reloads nothing and covers nothing.
    //
    // A HEALTHY CHECK GIVES THE RELOAD BACK, so "one reload" means one per STUCK LAUNCH, not one per tab. A launch
    // still stuck after its reload finds the flag, so it cannot loop.
    var timer = 0;
    var hiddenInWindow = false;   // hidden at any time since the current window began
    var waiting = false;          // a window ended while hidden; the next look starts a fresh one
    var done = false;             // healthy, reloaded or showing the panel — nothing left to judge

    /** Start a fresh window from now. */
    function arm() {
        waiting = false;
        hiddenInWindow = document.visibilityState === 'hidden';
        clearTimeout(timer);
        timer = setTimeout(check, TIMEOUT_MS);
    }

    function onVisibility() {
        if (done) return;
        if (document.visibilityState === 'hidden') { hiddenInWindow = true; return; }
        if (waiting || hiddenInWindow) arm();
    }

    /** Healthy: stop watching, and give the session its one reload back. */
    function standDown() {
        done = true;
        clearTimeout(timer);
        document.removeEventListener('visibilitychange', onVisibility);
        try { sessionStorage.removeItem(RELOAD_KEY); } catch (_e) { /* unavailable: nothing was stored */ }
    }

    /** The end of a window. */
    function check() {
        if (done) return;
        var splash = document.getElementById('splash');
        var splashUp = !!(splash && document.body.contains(splash) && !splash.classList.contains('hidden'));
        // Either half alone is not enough: a splash still up is a stuck launch, and a splash gone with an empty page is
        // the blank-page case.
        if (!splashUp && pageIsUsable()) { standDown(); return; }

        // Not seen for the whole window, so not judged.
        if (document.visibilityState === 'hidden') { waiting = true; return; }
        if (hiddenInWindow) { arm(); return; }

        // The new worker has had the whole window to take over.
        recover(splash, function (reload) { reload(); });
    }

    /**
     * Stuck. Try ONE reload: it picks up a freshly-deployed SW and re-runs the module load (the common mid-deploy case).
     * Only if the flag was recorded, so it can NEVER loop; without sessionStorage (iOS private mode), the panel.
     * @param {HTMLElement|null} splash @param {(reload: () => void) => void} when  when the reload runs
     */
    function recover(splash, when) {
        done = true;
        document.removeEventListener('visibilitychange', onVisibility);
        var canReload = false;
        try {
            if (!sessionStorage.getItem(RELOAD_KEY)) {
                sessionStorage.setItem(RELOAD_KEY, '1');
                canReload = true;
            }
        } catch (_e) { /* sessionStorage unavailable: the loop cannot be guarded, so no reload */ }
        if (canReload) { when(function () { location.reload(); }); return; }

        showRecovery(splash);
    }

    /**
     * Run `go` once the newest release's worker answers for this page: at once where no worker does, or where there is
     * nothing newer. @param {() => void} go
     */
    function whenNewestInCharge(go) {
        var gone = false;
        var once = function () { if (!gone) { gone = true; go(); } };
        var sw = navigator.serviceWorker;
        if (!sw || !sw.controller) { once(); return; }
        setTimeout(once, WORKER_WAIT_MS);
        sw.addEventListener('controllerchange', once);
        sw.getRegistration().then(function (reg) {
            if (!reg) { once(); return undefined; }
            // Settles once a newer worker, if there is one, has begun to install; offline it rejects.
            return reg.update().then(function () {
                if (!reg.installing && !reg.waiting && !(reg.active && reg.active.state === 'activating')) once();
            });
        }).catch(once);
    }

    // `page-waits`: every app page but the Calendar (shared-cards.css → THE LOADING SHEET).
    if (document.body.classList.contains('page-waits')) {
        window.addEventListener('load', function () {
            if (document.documentElement.classList.contains('page-drawn')) standDown();
            else recover(null, whenNewestInCharge);
        });
    } else {
        document.addEventListener('visibilitychange', onVisibility);
        arm();
    }

    /**
     * Replace the splash with a self-contained recovery panel, or BUILD one where the splash has already gone. Inline
     * styles, so it renders even if index.css never loaded; textContent only.
     *  @param {HTMLElement|null} splash
     */
    function showRecovery(splash) {
        // Recreate the full-screen surface rather than append to a page whose layout we cannot rely on.
        if (!splash || !document.body.contains(splash)) {
            splash = document.createElement('div');
            splash.id = 'splash';
            // Shown at once: the loading sheet holds a page's own parts hidden for three seconds (shared-cards.css).
            splash.style.cssText = 'position:fixed;inset:0;z-index:9999;visibility:visible;animation:none';
            document.body.appendChild(splash);
        }
        while (splash.firstChild) splash.removeChild(splash.firstChild);
        splash.classList.remove('hidden');
        splash.setAttribute('aria-hidden', 'false');
        // An alertdialog NAMED from its title and holding focus, because a role switched on an element already on the
        // page is the case a screen reader is least likely to announce.
        splash.setAttribute('role', 'alertdialog');
        splash.setAttribute('aria-modal', 'true');
        splash.setAttribute('aria-labelledby', 'splashRecoveryTitle');
        splash.setAttribute('aria-describedby', 'splashRecoveryText');
        splash.style.background = '#001e3c';   // navy fallback if index.css didn't load
        splash.style.pointerEvents = 'auto';
        splash.style.opacity = '1';            // whatever hid it, it is being reused now

        var title = document.createElement('div');
        title.id = 'splashRecoveryTitle';
        title.textContent = 'Marylebone Roster couldn’t finish loading';
        title.style.cssText = 'font:700 20px/1.3 system-ui,-apple-system,sans-serif;color:#fff;text-align:center;max-width:320px;margin-bottom:8px';

        var sub = document.createElement('div');
        sub.id = 'splashRecoveryText';
        // Neutral wording: the cause could be a slow network OR a stale cache, and a first install has no cache. "Took too
        // long" was true of the Calendar alone: every other page is judged as it finishes loading.
        sub.textContent = 'Some of the app didn’t load. Check your connection, then reload.';
        sub.style.cssText = 'font:16px/1.45 system-ui,-apple-system,sans-serif;color:#fff;opacity:.85;text-align:center;text-wrap:balance;max-width:320px;margin-bottom:24px';

        var reloadBtn = document.createElement('button');
        reloadBtn.type = 'button';
        reloadBtn.textContent = 'Reload';
        reloadBtn.style.cssText = 'font:600 16px system-ui,-apple-system,sans-serif;min-height:48px;min-width:200px;padding:0 24px;border:0;border-radius:12px;background:#fff;color:#001e3c;cursor:pointer;margin-bottom:32px';
        reloadBtn.addEventListener('click', function () { location.reload(); });

        var resetBtn = document.createElement('button');
        resetBtn.type = 'button';
        resetBtn.textContent = 'Reset the app';
        resetBtn.style.cssText = 'font:600 16px system-ui,-apple-system,sans-serif;min-height:44px;min-width:200px;padding:0 24px;border:1px solid rgba(255,255,255,.4);border-radius:12px;background:transparent;color:#fff;cursor:pointer';
        resetBtn.addEventListener('click', function () {
            resetBtn.disabled = true;
            resetBtn.textContent = 'Resetting…';
            resetApp();
        });

        // What a reset does and what it leaves alone: "start fresh" read as losing one's pay figures. It clears the app's
        // files only (`resetApp`), never localStorage or the sign-in.
        var resetNote = document.createElement('div');
        resetNote.textContent = 'Still stuck? Resetting downloads the app again. You stay signed in, and your pay figures are kept.';
        resetNote.style.cssText = 'font:14px/1.45 system-ui,-apple-system,sans-serif;color:#fff;opacity:.85;text-align:center;max-width:320px;margin-bottom:12px';

        var wrap = document.createElement('div');
        wrap.style.cssText = 'display:flex;flex-direction:column;align-items:center;justify-content:center;height:100%;padding:24px;box-sizing:border-box';
        wrap.appendChild(title);
        wrap.appendChild(sub);
        wrap.appendChild(reloadBtn);
        wrap.appendChild(resetNote);
        wrap.appendChild(resetBtn);
        splash.appendChild(wrap);
        // What makes a screen reader read the name and the description above.
        try { reloadBtn.focus(); } catch (_e) { /* nothing focusable here — the panel still shows */ }
    }

    /**
     * THIS APP's cache clear: unregister its service worker, delete its caches, clear the reload guard, then reload.
     * Best-effort: always reloads even if a step fails.
     *
     * SCOPED, not origin-wide: the GitHub Pages mirror's origin can host other apps, and "Reset app" must not take out
     * their offline data. Both filters fail towards doing LESS: an unreadable scope or unexpected cache name is left
     * alone, because the alternative to an incomplete reset is deleting somebody else's data.
     *
     * The SW filter matches the SCRIPT, not the scope: a ROOT scope (`/`) is a prefix of `/roster-app/`, so another
     * app's root-scoped worker would match. `sw-register.js` registers `./service-worker.js`, so ours is that file in
     * this directory. All three worker slots are consulted; a registration with none of them is not ours to remove.
     */
    function resetApp() {
        var done = false;
        var reload = function () {
            if (done) return;               // race guard: fire the reload exactly once
            done = true;
            try { sessionStorage.removeItem(RELOAD_KEY); } catch (_e) { /* ignore */ }
            location.reload();
        };
        // Even if a SW/cache op HANGS (the wedged-storage state this targets): a .catch handles a rejection, not a
        // hang, and the button would sit on "Resetting…" forever.
        setTimeout(reload, 4000);
        var jobs = [];
        var ourScript = location.pathname.replace(/[^/]*$/, '') + 'service-worker.js';
        if ('serviceWorker' in navigator) {
            jobs.push(navigator.serviceWorker.getRegistrations()
                .then(function (regs) {
                    return Promise.all(regs.filter(function (r) {
                        var w = r.active || r.waiting || r.installing;
                        if (!w || !w.scriptURL) return false;
                        try { return new URL(w.scriptURL).pathname === ourScript; }
                        catch (_e) { return false; }
                    }).map(function (r) { return r.unregister(); }));
                })
                .catch(function () { /* ignore */ }));
        }
        if ('caches' in window) {
            jobs.push(caches.keys()
                .then(function (keys) {
                    return Promise.all(keys.filter(function (k) {
                        // The prefix of every cache service-worker.js creates.
                        return k.indexOf('myb-roster') === 0;
                    }).map(function (k) { return caches.delete(k); }));
                })
                .catch(function () { /* ignore */ }));
        }
        Promise.all(jobs).then(reload, reload);
    }
})();
