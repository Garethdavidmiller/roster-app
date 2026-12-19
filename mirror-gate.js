// @ts-check
/**
 * mirror-gate.js — CLASSIC (non-module) script: at the GitHub Pages mirror the app does not open — on a computer since
 * 11 December 2026, and on EVERY device since Friday 18 December 2026. The page is
 * replaced by `moved.html`, a page in the new design (Satin) saying the app has moved, linking to the same page at
 * myb-roster.web.app, with the steps for the device it is on (owner, 11 Dec 2026: "Can we block access to the github
 * pages version of the app on desktop with a highly designed satin message saying that the site has moved and to update
 * bookmarks"; 16 Dec 2026, asked whether the copy really closes: "Yes, close 17 Dec" — usable through the whole of
 * Thursday 17 December). It replaced the "this address is closing" line a computer saw there from v27.03
 * (mirror-move.js), retired on 11 December (owner: "can be removed").
 *
 * ONE FILE, TWO JOBS, so the rules below exist once: on every app page and guide it is the GATE; on `moved.html` it
 * FILLS the page (the button's address, the Pay Calculator's way through) or, where the page is not due, sends the
 * reader back to the app.
 *
 * ── WHO IS SENT AWAY ───────────────────────────────────────────────────────────────────────────────────────────
 *
 * Every device at the mirror: computers, phones, tablets and the installed app. Until 18 December a phone or a tablet
 * there still opened the app (a computer only was sent away, from 11 December); that date test went at v29.75, once no
 * clock could still read before it that mattered. The installed app reaches `moved.html` from its own cache — the
 * service worker precaches it, and a navigation is matched with its query ignored — so it shows offline too.
 *
 * The page shows a computer the bookmark steps and anything else the phone steps (`fill`, below). A computer is the
 * mirror's address in a browser tab, not the home-screen app, with a FINE primary pointer. An iPad with a keyboard
 * keeps a coarse primary pointer, so it counts as a tablet.
 *
 * ── WHY A PAGE OF ITS OWN, NOT THE MESSAGE DRAWN HERE ──────────────────────────────────────────────────────────
 *
 * The first version stopped the page (`window.stop()`) and drew the message in its place. A page stopped in its
 * head never painted in Chromium — not one animation frame ran (measured, 11 Dec 2026) — so the message would have
 * been a blank window. `location.replace` leaves before any stylesheet or module of the app loads (this runs in the
 * head, straight after `satin-early.js`; in a guide, after its policy line), and Back does not return to the gate.
 *
 * ── THE ONE WAY THROUGH: PAY FIGURES SAVED AT THIS ADDRESS ─────────────────────────────────────────────────────
 *
 * A redirect with no exception was ruled out in v27.03 for a reason that still holds: storage belongs to an
 * ADDRESS, so a member's Pay Calculator figures here would be left behind unsaid. A browser holding them (any
 * `myb_pc_` key that is not one of the device's own flags — paycalc-migrations.js → DEVICE_KEYS, copied below and
 * held equal by mirror-gate.test.mjs) is told so on `moved.html`, and offered the Pay Calculator HERE to save a
 * backup (💾 Move Your Pay Data). That is `paycalc.html?keep=pay`, the only address the gate lets through, and only
 * for such a browser.
 *
 * The button keeps the page's own file name, query and hash (the retired line's rule), so a bookmark of Pay becomes a
 * bookmark of Pay. Only a plain file name is carried, never a path, so nothing typed into the address bar can steer
 * the link off the main address.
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
        'myb_pc_hpp_notice_2526_shown', 'myb_pc_ns_migrated', 'myb_pc_ns_claim', 'myb_pc_pay_welcome_shown',
        'myb_pc_ytd_notice_shown'];

    var loc = window.location;
    var file = (loc.pathname.split('/').pop() || '').toLowerCase();
    var onMoved = file === 'moved.html';

    var standalone = false;
    var coarse = true;   // unknown: treat as a phone, and show it the phone steps
    try {
        standalone = (window.matchMedia && window.matchMedia('(display-mode: standalone)').matches)
            || /** @type {{ standalone?: boolean }} */ (/** @type {unknown} */ (window.navigator)).standalone === true;
        if (window.matchMedia) coarse = window.matchMedia('(pointer: coarse)').matches;
    } catch (_e) { /* keep the defaults */ }
    var computer = !standalone && !coarse;
    var due = /github\.io$/i.test(loc.hostname);

    var payHere = false;
    try {
        for (var i = 0; i < window.localStorage.length; i++) {
            var k = window.localStorage.key(i) || '';
            if (k.indexOf('myb_pc_') === 0 && DEVICE_KEYS.indexOf(k) === -1) { payHere = true; break; }
        }
    } catch (_e) { /* storage unreadable: nothing here to move */ }

    /** A plain page file name, or '' (the Calendar, or anything else). @param {string} f */
    function plainPage(f) { return /^[a-z0-9-]+\.html$/.test(f) && f !== 'index.html' && f !== 'moved.html' ? f : ''; }

    if (!onMoved) {
        // THE GATE.
        if (!due) return;
        if (file === 'paycalc.html' && payHere && /[?&]keep=pay(&|$)/.test(loc.search)) return;
        var q = '?p=' + encodeURIComponent(plainPage(file))
            + (loc.search.length > 1 ? '&q=' + encodeURIComponent(loc.search.slice(1)) : '')
            + (loc.hash.length > 1 ? '&h=' + encodeURIComponent(loc.hash.slice(1)) : '');
        loc.replace('./moved.html' + q);
        return;
    }

    // THE MOVED PAGE. Not due (the main address, or anywhere but the mirror): this page is not for them — back to the
    // page they asked for, at this address.
    var params;
    try { params = new URLSearchParams(loc.search); } catch (_e) { params = null; }
    var page = plainPage(String((params && params.get('p')) || '').toLowerCase());
    var search = String((params && params.get('q')) || '');
    var hash = String((params && params.get('h')) || '');
    if (!due) { loc.replace('./' + page + (search ? '?' + search : '') + (hash ? '#' + hash : '')); return; }

    var target = MAIN + page + (search ? '?' + search : '') + (hash ? '#' + hash : '');
    function fill() {
        var go = document.getElementById('mmGo');
        if (go) go.setAttribute('href', target);
        var pay = document.getElementById('mmPay');
        if (pay && payHere) pay.hidden = false;
        // The steps for this device: a computer's bookmark (shown by default), or a phone's home screen.
        var desk = document.getElementById('mmDesk');
        var phone = document.getElementById('mmPhone');
        if (desk) desk.hidden = !computer;
        if (phone) phone.hidden = computer;
    }
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', fill);
    else fill();
}());
