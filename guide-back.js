// @ts-check
/**
 * guide-back.js — points a guide's back links at the page you actually came FROM.
 *
 * A CLASSIC script on every guide page (see .claude/rules/guide-pages.md); it runs once on load.
 *
 * Why: each guide's ← is a hardcoded destination, and guides open in the SAME tab (a new tab wrapped them in Android's
 * Custom Tab or iOS's in-app Safari), so a guide opened from Admin would go back to the Calendar. In an installed iOS
 * app that arrow is the only back control there is.
 *
 * How: nav-panel.js appends `?from=<page>` when it opens a guide; this rewrites the arrow to match. The value is
 * checked against an ALLOWLIST of the app's own pages, never used as a raw URL, so `?from=https://elsewhere` cannot
 * become the back arrow. No `from`, or an unknown one, leaves the authored href.
 *
 * THE FOOTER LINK FOLLOWS IT TOO (owner decision): `.guide-back-link` goes where the arrow goes and names that page
 * ("← Back to Admin").
 *
 * GOING BACK IS GOING BACK, WHERE THE PAGE BEFORE IS THE ONE NAMED. The drawer opens a guide by REPLACING its own
 * entry, so following a link would leave Admin, guide, Admin, and the phone's Back from Admin land on the guide again.
 * So when `document.referrer` IS the destination (same origin and path), the back links call `history.back()`. THAT
 * HOLDS WITH NO `from` TOO: a page's own link to its guide (Pay's footer and About links, the Calendar's About) adds
 * none, and the AUTHORED href is that very page — written in the page, never read from the address, so it needs no
 * allowlist. The href is followed whenever that is not certain: no referrer, another origin, no history, or a reader
 * who has since moved within the guide (the FIP guide's country links push an entry each). The entry the guide LOADED
 * on is marked in `history.state`, so the links know.
 *
 * ⚠ THE ALLOWLIST IS WRITTEN BY `npm run generate:copies`, from scripts/app-pages.mjs and the drawer's page names.
 * Never edit its rows by hand: nothing errors on a missing page.
 */
(function () {
    'use strict';

    /** The app pages that can open a guide from the drawer → the label the arrow and the footer link both carry.
     *  @type {Record<string, { href: string, label: string }>} */
    var DESTINATIONS = {
        'index.html':      { href: './',                label: 'Back to calendar' },
        'admin.html':      { href: './admin.html',      label: 'Back to Admin' },
        'paycalc.html':    { href: './paycalc.html',    label: 'Back to Pay Calculator' },
        'operations.html': { href: './operations.html', label: 'Back to Operations' },
        'settings.html':   { href: './settings.html',   label: 'Back to Settings' },
        'newlink.html':    { href: './newlink.html',    label: 'Back to New CEA Link' },
        'links-selector.html': { href: './links-selector.html', label: 'Back to Links Selector' },
    };

    var back = document.querySelector('.btn-back');
    if (!back) return;

    // TWO `from`s ARE POSSIBLE: a bookmark made from the menu names its page, and "We've moved" adds its own mark after
    // it (old-address.js). Each is read for what it says.
    /** @type {string[]} */
    var froms;
    try {
        froms = new URLSearchParams(window.location.search).getAll('from');
    } catch (_e) {
        return;   // no URLSearchParams — keep the authored hrefs
    }

    var named = froms.filter(function (f) { return Object.prototype.hasOwnProperty.call(DESTINATIONS, f); })[0];
    var dest = named ? DESTINATIONS[named] : null;
    var footer = document.querySelector('.guide-back-link');

    if (dest) {
        back.setAttribute('href', dest.href);
        back.setAttribute('aria-label', dest.label);
        if (footer) {
            footer.setAttribute('href', dest.href);
            // The arrow is drawn, never read out ("left arrow"), as in the page's own link.
            footer.innerHTML = '<span aria-hidden="true">←</span> ';
            footer.append(dest.label);
        }
    }

    // An old bookmark of a guide, sent on by "We've moved" (old-address.js): its mark goes on to the app page, which
    // reads it, as a guide loads no module that could.
    var old = froms.filter(function (f) { return f === 'old' || f === 'old-pay'; })[0];
    if (old) [back, footer].forEach(function (a) { if (a) a.setAttribute('href', a.getAttribute('href') + '?from=' + old); });
    // The named page, or the page's own authored href.
    var backHref = back.getAttribute('href');
    if (!backHref) return;

    /** A page's path with any trailing `index.html` dropped: `/` and `/index.html` are one page. @param {string} p */
    function pagePath(p) { return p.replace(/\/index\.html$/, '/'); }

    var MARK = 'mybGuideLanding';
    var cameFromDest;
    /** Whether the footer link goes where the arrow goes, so it may step back too. @type {boolean} */
    var footerSame = false;
    try {
        var ref = document.referrer ? new URL(document.referrer) : null;
        var target = new URL(backHref, window.location.href);
        var footerHref = footer ? footer.getAttribute('href') : null;
        footerSame = !!footerHref && pagePath(new URL(footerHref, window.location.href).pathname) === pagePath(target.pathname);
        cameFromDest = !!ref && ref.origin === window.location.origin && target.origin === window.location.origin
            && pagePath(ref.pathname) === pagePath(target.pathname)
            && window.history.length > 1;
        if (cameFromDest) {
            var state = window.history.state;
            var marked = (state && typeof state === 'object') ? Object.assign({}, state) : {};
            marked[MARK] = true;
            window.history.replaceState(marked, '');
        }
    } catch (_e) {
        cameFromDest = false;   // a URL or history this engine will not read — the hrefs stand
    }
    if (!cameFromDest) return;

    /** Go back to the page before, when that is certainly the destination; else follow the href. @param {MouseEvent} e */
    function goBack(e) {
        if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
        var state = window.history.state;
        if (!state || state[MARK] !== true) return;   // moved within the guide since it loaded
        e.preventDefault();
        window.history.back();
    }
    back.addEventListener('click', /** @type {EventListener} */ (goBack));
    if (footer && footerSame) footer.addEventListener('click', /** @type {EventListener} */ (goBack));
}());
