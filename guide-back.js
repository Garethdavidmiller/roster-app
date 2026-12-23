// @ts-check
/**
 * guide-back.js — points a guide's back links at the page you actually came FROM.
 *
 * Loaded as a CLASSIC script by all five guide pages (the guides load no shared.css, and only guide-print.js
 * as a module — see .claude/rules/guide-pages.md). No exports; it runs once on load.
 *
 * Why: each guide's ← is a hardcoded destination (the Staff, Railcard, Rangers and FIP guides → the calendar,
 * paycalc-guide → the pay calculator), and guides open in the SAME tab (a new tab wrapped every guide in
 * Android's Custom Tab / iOS's in-app Safari), so opening the Railcard Guide from Admin and tapping ← would
 * land on the Calendar. In an installed iOS PWA that arrow is the only back control there is.
 *
 * How: nav-panel.js appends `?from=<page>` when it opens a guide; this rewrites the arrow to match. The value
 * is checked against an ALLOWLIST of the app's own pages, never used as a raw URL, so a crafted `?from=`
 * can't turn the back arrow into an off-site link. No `from` (a direct visit, a bookmark, a shared link)
 * leaves the authored href as written (and may still step back to it, below).
 *
 * THE FOOTER LINK FOLLOWS IT TOO (owner decision). The Railcard, Rangers and FIP guides end with a "← Back
 * to calendar" link (`.guide-back-link`); it goes where the arrow goes and names that page as the arrow's
 * label does ("← Back to Admin") — one page, one way back. With no or an unknown `from` it stays "← Back to
 * calendar" to `./`.
 *
 * GOING BACK IS GOING BACK, WHERE THE PAGE BEFORE IS THE ONE NAMED. A link to Admin is a NEW visit pushed on
 * top of the guide, and the drawer opens a guide by REPLACING its own entry (nav-panel.js), so Admin → drawer
 * → guide → ← would leave Admin, guide, Admin, and the phone's Back from Admin land on the guide again. So
 * when the page this guide was opened from IS the destination — same origin and path, from
 * `document.referrer` — the back links call `history.back()`. THAT HOLDS WITH NO `from` TOO: a page's own link to its guide — the Pay Calculator's footer and About links, the Calendar's About — adds
 * no `from`, and the guide's AUTHORED href is that very page, so Pay → guide → ‹ would push a second Pay. The authored href is written in the page, never read from the
 * address, so stepping back to it needs no allowlist. The href stays as the fallback, followed
 * whenever that is not certain: no referrer, another origin, a tab with no history, or a reader who has since
 * moved within the guide (the FIP guide's country links push a `#fragment` entry each). The entry the guide
 * LOADED on is marked in `history.state`, so the links know.
 *
 * ⚠ THE ALLOWLIST IS WRITTEN BY `npm run generate:copies`, from scripts/app-pages.mjs and the drawer's page
 * names — hand-kept, it falls behind, and nothing errors on an unrecognised `from` (right for a hostile value,
 * and exactly what hides a legitimate one). It stays a FIXED list in this file, because the allowlist is what stops
 * `?from=https://elsewhere` becoming the back arrow. Never edit its rows by hand.
 */
(function () {
    'use strict';

    /** The app pages that can open a guide from the nav drawer → the label the arrow and the footer
     *  link both carry. The Calendar is "calendar" in both, as the app names it everywhere else.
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

    var from = '';
    try {
        from = new URLSearchParams(window.location.search).get('from') || '';
    } catch (_e) {
        return;   // no URLSearchParams / malformed query — keep the authored hrefs
    }

    var dest = Object.prototype.hasOwnProperty.call(DESTINATIONS, from) ? DESTINATIONS[from] : null;
    var footer = document.querySelector('.guide-back-link');

    // An old bookmark of a guide, sent on by "We've moved" (old-address.js): its mark goes on to the app page, which reads
    // it. A guide loads no module, so it was lost here.
    if (from === 'old' || from === 'old-pay') {
        [back, footer].forEach(function (a) { if (a) a.setAttribute('href', a.getAttribute('href') + '?from=' + from); });
    }

    if (dest) {
        back.setAttribute('href', dest.href);
        back.setAttribute('aria-label', dest.label);
        if (footer) {
            footer.setAttribute('href', dest.href);
            footer.textContent = '← ' + dest.label;
        }
    }
    // Where the arrow goes: the named page, or with no (or an unknown) `from` the page's own authored href.
    var backHref = dest ? dest.href : back.getAttribute('href');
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
