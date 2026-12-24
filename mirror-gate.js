// @ts-check
/**
 * mirror-gate.js — CLASSIC (non-module) script: at the GitHub Pages mirror the app does not open, on any device
 * (owner decision). The page is replaced by `moved.html`, a page saying the app has moved,
 * linking to the same page at myb-roster.web.app, with the steps for the device it is on.
 *
 * ONE FILE, TWO JOBS, so the rules below exist once: on every app page and guide it is the GATE; on `moved.html` it
 * FILLS the page (the button's address, the Pay Calculator's way through) or, where the page is not due, sends the
 * reader back to the app.
 *
 * ── WHO IS SENT AWAY ───────────────────────────────────────────────────────────────────────────────────────────
 *
 * Every device at the mirror: computers, phones, tablets and the installed app. No clock is read. The installed app
 * reaches `moved.html` from its own cache — the service worker precaches it, and a navigation is matched with its
 * query ignored — so it shows offline too.
 *
 * The page shows a computer the bookmark steps and anything else the phone steps (`fill`, below). A computer is the
 * mirror's address in a browser tab, not the home-screen app, with a FINE primary pointer. An iPad with a keyboard
 * keeps a coarse primary pointer, so it counts as a tablet.
 *
 * ── WHY A PAGE OF ITS OWN, NOT THE MESSAGE DRAWN HERE ──────────────────────────────────────────────────────────
 *
 * Not `window.stop()` and the message drawn in place: a page stopped in its head never paints in Chromium, so the
 * message would be a blank window. `location.replace` leaves before any stylesheet or module of the app loads (this runs in the
 * head, straight after its policy line, as in a guide), and Back does not return to the gate.
 *
 * ── THE ONE WAY THROUGH: PAY FIGURES SAVED AT THIS ADDRESS ─────────────────────────────────────────────────────
 *
 * Not a redirect with no exception: storage belongs to an ADDRESS, so a member's Pay Calculator figures here
 * would be left behind unsaid. A browser holding them (any
 * `myb_pc_` key that is not one of the device's own flags — paycalc-migrations.js → DEVICE_KEYS, copied below and
 * held equal by mirror-gate.test.mjs) is told so on `moved.html`, and offered the Pay Calculator HERE to save a
 * backup (💾 Move Your Pay Data). That is `paycalc.html?keep=pay`, the only address the gate lets through, and only
 * for such a browser.
 *
 * The button keeps the page's own file name, query and hash, so a bookmark of Pay becomes a
 * bookmark of Pay, and adds `from=old`, or `from=old-pay` while no copy of the figures here is known to be saved (old-address.js).
 * Only a plain file name is carried, never a path, so nothing typed into the address bar can steer
 * the link off the main address.
 *
 * ── THE INSTALLED APP ON ANDROID: THE BUTTON OPENS THE BROWSER ───────────────────────────────────────────────────
 *
 * An installed app on Android opens a link to another site in its own viewer, which has no address bar and no ⋮
 * menu, so the new address could not be added to the home screen from it (owner, 21 Dec 2026). There, and only
 * there, the button is an Android `intent:` address naming the browser the app was installed from (its user agent:
 * Samsung Internet, Edge, Firefox, else Chrome), which opens the new address in that browser proper. Its
 * `browser_fallback_url` is the plain address, for a phone without that browser. The page's own hash cannot ride in an
 * `intent:` address (its `#` starts the intent's part), so this one path drops it. The step under the button says
 * what to do if the browser still does not appear.
 *
 * ── THE PHONE'S STEPS: ONLY ITS OWN WORDS ───────────────────────────────────────────────────────────────────────
 *
 * "For dummies" (owner, 21 Dec 2026): the phone's steps come in variants, and `fill` shows one of each — by phone
 * (`data-device`: ios as display-mode.js → isIOS reads it, android, else other, which names both) and by where the
 * page is open (`data-in`: a browser tab, or the installed app, whose link may open with no address bar).
 *
 * CSP: `script-src 'self'` forbids inline scripts, so this is a same-origin file. Guarded on `document`, so loading
 * it in a unit test without one is a no-op.
 */
(function () {
    'use strict';
    if (typeof window === 'undefined' || typeof document === 'undefined') return;

    // Where the app lives now — mirror-move-words.js → MAIN_ADDRESS (a classic script cannot import it; the test holds
    // the two equal).
    var MAIN = 'https://myb-roster.web.app/';
    // paycalc-migrations.js → DEVICE_KEYS: the device's own flags, which are not a member's figures.
    var DEVICE_KEYS = ['myb_pc_cea_migrated', 'myb_pc_pension_v882_migrated', 'myb_pc_ytd_notice_2_shown',
        'myb_pc_hpp_notice_2526_shown', 'myb_pc_hpp_notice_2526_2_shown', 'myb_pc_hpp_notice_2526_3_shown', 'myb_pc_hpp_notice_2526_4_shown', 'myb_pc_ns_migrated', 'myb_pc_ns_claim', 'myb_pc_pay_welcome_shown',
        'myb_pc_ytd_notice_shown'];

    var loc = window.location;
    var file = (loc.pathname.split('/').pop() || '').toLowerCase();
    var onMoved = file === 'moved.html';

    var standalone = false;
    var coarse = true;   // unknown: treat as a phone, and show it the phone steps
    readDisplay();
    var computer = !standalone && !coarse;
    var ua = userAgent();
    var androidApp = isAndroidApp();

    /** Is this the installed app, and is its pointer a finger? What cannot be read keeps its default. */
    function readDisplay() {
        try {
            standalone = (window.matchMedia && window.matchMedia('(display-mode: standalone)').matches)
                || /** @type {{ standalone?: boolean }} */ (/** @type {unknown} */ (window.navigator)).standalone === true;
            if (window.matchMedia) coarse = window.matchMedia('(pointer: coarse)').matches;
        } catch (_e) { /* keep the defaults */ }
    }
    /** The browser's user agent, or '' where it cannot be read. @returns {string} */
    function userAgent() {
        try { return String((window.navigator && window.navigator.userAgent) || ''); } catch (_e) { return ''; }
    }
    /** Which phone's words to show (THE PHONE'S STEPS, above). @returns {'ios' | 'android' | 'other'} */
    function deviceKind() {
        var nav = /** @type {{ platform?: string, maxTouchPoints?: number }} */ (window.navigator || {});
        if (/iPad|iPhone|iPod/.test(ua) || ((nav.platform === 'MacIntel' || /Macintosh/.test(ua)) && (nav.maxTouchPoints || 0) > 1)) return 'ios';
        return /Android/i.test(ua) ? 'android' : 'other';
    }
    /** The installed app on Android (THE INSTALLED APP ON ANDROID, above). @returns {boolean} */
    function isAndroidApp() { return standalone && /Android/i.test(ua); }
    var due = /github\.io$/i.test(loc.hostname);

    var pay = payFigures();
    /** Pay Calculator figures at this address, and whether a copy of them was made here or, a download, only started (storage-keys.js → OLD_PAY_SAVED).
     *  Storage unreadable: nothing here to move. @returns {{ here: boolean, saved: boolean, begun: boolean }} */
    function payFigures() {
        try {
            for (var i = 0; i < window.localStorage.length; i++) {
                var k = window.localStorage.key(i) || '';
                if (k.indexOf('myb_pc_') === 0 && DEVICE_KEYS.indexOf(k) === -1) {
                    var copy = window.localStorage.getItem('myb_old_pay_saved');
                    return { here: true, saved: copy === '1', begun: !!copy };
                }
            }
        } catch (_e) { /* as above */ }
        return { here: false, saved: false, begun: false };
    }
    var payAtRisk = pay.here && !pay.saved;

    /** A plain page file name, or '' (the Calendar, or anything else). @param {string} f */
    function plainPage(f) { return /^[a-z0-9-]+\.html$/.test(f) && f !== 'index.html' && f !== 'moved.html' ? f : ''; }

    if (!onMoved) { gate(); return; }

    /** THE GATE: at the mirror, off to `moved.html`, carrying the page asked for (`askedFor` reads it back there). */
    function gate() {
        if (!due) return;
        if (file === 'paycalc.html' && pay.here && /[?&]keep=pay(&|$)/.test(loc.search)) return;
        var q = '?p=' + encodeURIComponent(plainPage(file))
            + (loc.search.length > 1 ? '&q=' + encodeURIComponent(loc.search.slice(1)) : '')
            + (loc.hash.length > 1 ? '&h=' + encodeURIComponent(loc.hash.slice(1)) : '');
        loc.replace('./moved.html' + q);
    }

    // THE MOVED PAGE. Not due (the main address, or anywhere but the mirror): this page is not for them — back to the
    // page they asked for, at this address.
    var asked = askedFor();
    var hash = asked.hash ? '#' + asked.hash : '';
    if (!due) { loc.replace('./' + asked.page + (asked.search ? '?' + asked.search : '') + hash); return; }

    // `from` tells the app who came in this way (old-address.js): its Calendar says to install it, and what is still here.
    var from = 'from=old' + (payAtRisk ? '-pay' : '');
    var target = MAIN + asked.page + '?' + (asked.search ? asked.search + '&' : '') + from + hash;

    /** The page the reader asked for, as `gate` wrote it into this page's address. */
    function askedFor() {
        /** @type {URLSearchParams | null} */
        var params;
        try { params = new URLSearchParams(loc.search); } catch (_e) { params = null; }
        var get = function (/** @type {string} */ key) { return String((params && params.get(key)) || ''); };
        return { page: plainPage(get('p').toLowerCase()), search: get('q'), hash: get('h') };
    }

    /** The installed Android app's way out to the browser (above). @returns {string} */
    function intentHref() {
        var pkg = /SamsungBrowser\//.test(ua) ? 'com.sec.android.app.sbrowser'
            : /EdgA\//.test(ua) ? 'com.microsoft.emmx'
            : /Firefox\//.test(ua) ? 'org.mozilla.firefox'
            : 'com.android.chrome';
        var noHash = target.split('#')[0];
        return 'intent://' + noHash.slice('https://'.length) + '#Intent;scheme=https;package=' + pkg
            + ';S.browser_fallback_url=' + encodeURIComponent(noHash) + ';end';
    }

    function fill() {
        var go = document.getElementById('mmGo');
        if (go) go.setAttribute('href', androidApp ? intentHref() : target);
        var device = deviceKind();
        var where = standalone ? 'app' : 'browser';
        var parts = document.querySelectorAll ? document.querySelectorAll('[data-device], [data-in]') : [];
        for (var j = 0; j < parts.length; j++) {
            var part = /** @type {HTMLElement} */ (parts[j]);
            var d = part.getAttribute('data-device');
            var w = part.getAttribute('data-in');
            part.hidden = (d !== null && d !== device) || (w !== null && w !== where);
        }
        show('mmPay', pay.here);
        show('mmPayAsk', !pay.begun);
        show('mmPayDone', pay.begun);
        // While figures are still only here, saving them is the page's one navy act, and the way on is the quiet one.
        if (pay.here && !pay.begun && document.body) document.body.className += ' mm-pay-first';
        // The steps for this device: a computer's bookmark (shown by default), or a phone's home screen.
        show('mmDesk', computer);
        show('mmPhone', !computer);
        show('mmOnce', !computer);
    }
    /** @param {string} id @param {boolean} on */
    function show(id, on) { var el = document.getElementById(id); if (el) el.hidden = !on; }
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', fill);
    else fill();
}());
