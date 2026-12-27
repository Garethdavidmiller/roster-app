// @ts-check
// guide-chips.js — the "Jump to section" chip bar, on all five guides. A classic `defer` script with no exports, run
// once against the page's `<nav class="chip-bar">` of `<button class="chip" data-target="ID">`, and wrapped in a
// function so that none of its names is a global shared with the page's other classic scripts.
//
// It owns four things:
//   1. the JUMP — a chip scrolls to its section (instantly under Reduce Motion) and lands focus there;
//   2. the SCROLLSPY — which chip is current while the reader scrolls, and after a jump or a link;
//   3. the STICKY STACK — the bar's `top` and every id's scroll margin, from the MEASURED header: a stale `top` lets
//      page content show through the gap;
//   4. the DEEP-LINK LANDING — a search result opened at a #fragment lands below that stack.
//
// ONE COPY, for every guide. Opening a country's <details> is fip-guide.js's, the ⤓ guide-print.js's, the ‹
// guide-back.js's.

(function () {
    'use strict';

    var chipBar = /** @type {HTMLElement|null} */ (document.querySelector('.chip-bar'));
    var reduceMotion = !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);

    // [{ chip, section }] for the chipped sections, in chip-bar order — which is document order.
    var chipTargets = chipBar
        ? Array.prototype.slice.call(chipBar.querySelectorAll('.chip')).map(function (c) {
            var chip = /** @type {HTMLElement} */ (c);
            return { chip: chip, section: document.getElementById(chip.dataset.target || '') };
        }).filter(function (t) { return t.section; })
        : [];

    /** @type {HTMLElement|null} */
    var activeChip = null;

    /** Mark at most one chip current and reveal it within the bar. */
    function setActiveChip(/** @type {HTMLElement|null} */ chip) {
        if (chip === activeChip) return;
        if (activeChip) activeChip.removeAttribute('aria-current');
        activeChip = chip;
        if (!chip || !chipBar) return;
        chip.setAttribute('aria-current', 'true');
        // This scrolls ONLY the bar's own horizontal overflow, never the page.
        var left = chip.offsetLeft - (chipBar.clientWidth - chip.offsetWidth) / 2;
        var max = chipBar.scrollWidth - chipBar.clientWidth;
        // AT ONCE, never a smooth slide: in Chromium one still running when the page goes to a #section cancels that jump, and
        // the reader is left at the top (71 of 143 with the two made to meet; none this way).
        chipBar.scrollLeft = Math.max(0, Math.min(left, max));
    }

    // ── Scrollspy ──
    // On a page read top to bottom, the current section is the LAST chipped section whose top has scrolled past the
    // sticky header + chip bar. Above the first section the first chip wins (it covers the intro); at the bottom of the
    // page the last does (a short final section may never reach the line). A section headed inside a navy banner (the
    // Staff Guide's "Admin Guide") starts where its BANNER starts, where a jump puts it.
    //
    // TWO COLUMNS HAVE NO CURRENT SECTION: which of two is being read is up to the reader's eye. So the rule runs only
    // while the sections read top to bottom — measured from where they ARE (`oneColumn`), never from a width, so a
    // changed breakpoint cannot leave this behind. On two columns a chip is current only after a jump or a link to it.
    //
    // A JUMP'S CHIP HOLDS UNTIL THE READER MOVES ON — as long as its section stays where the jump put it, even where
    // the rule would answer differently (a section near the end cannot scroll up to the line). The section moving more
    // than 2px hands the bar back to the rule; so does a jump the reader stopped (jumpArrived). The SECTION is watched,
    // not the scroll position: a resize reflows the page without scrolling it.
    //
    // A LINK HOLDS THE SAME WAY, lit from the first paint and held through the landing below. The tap's arrival rule
    // does not judge it, because the landing moves the target more than once: it holds if its target is on screen when
    // the landing ends. A reload or Back/Forward restores the reader's own position, so holds nothing; a hash changed
    // in place ends the link's answer.
    //
    // A TAP'S JUMP IS JUDGED WHEN IT ENDS: at scrollend where the browser has it; the timer only where it does not, and
    // as a net. A timer everywhere judged a long jump still in flight. A jump with nowhere to go fires no scrollend, so
    // it stands at once, as an instant one does.
    var spyPaused = false;
    var spyTimer = 0;
    var spyTicking = false;
    var spyThreshold = 106;   // header + chip-bar + margin, until measured
    var oneColumn = true;
    /** @type {HTMLElement|null} */
    var jumpChip = null;      // the chip a jump or a link holds lit
    /** @type {Element|null} */
    var jumpEl = null;        // what was put in place: the chip's heading, or the linked element
    var jumpTop = NaN;        // where that was left, in viewport pixels; NaN while still in flight
    var jumpByLink = false;   // the hold is a link's: the landing settles it, not the tap's arrival rule
    /** How long a tap's jump may take before it is judged anyway, in ms. */
    var jumpCeilingMs = 'onscrollend' in window ? 5000 : 1500;

    /** The top of what a jump or link put in place, in viewport pixels; NaN once it has gone or is hidden. */
    function heldTop() {
        return jumpEl && jumpEl.isConnected && jumpEl.getClientRects().length ? jumpEl.getBoundingClientRect().top : NaN;
    }

    /** Where a chipped section starts on screen: its banner's top if its heading sits in one. @param {Element} heading */
    function sectionStart(heading) {
        return (heading.closest('.guide-header') || heading).getBoundingClientRect().top;
    }

    /** Cache the sticky-stack height and the layout, so the scroll handler never forces a layout read. */
    function measureSpy() {
        var hdr = /** @type {HTMLElement|null} */ (document.querySelector('.page-header'));
        spyThreshold = (hdr ? hdr.offsetHeight : 54) + (chipBar ? chipBar.offsetHeight : 40) + 12;
        oneColumn = true;
        var prev = -Infinity;
        for (var i = 0; i < chipTargets.length; i++) {
            var r = /** @type {HTMLElement} */ (chipTargets[i].section).getBoundingClientRect();
            if (!r.width && !r.height) continue;   // not laid out: says nothing about columns
            if (r.top < prev - 1) { oneColumn = false; break; }
            prev = r.top;
        }
    }

    /** @returns {HTMLElement|null} */
    function currentChip() {
        if (!chipTargets.length) return null;
        if (jumpChip) {
            if (isNaN(jumpTop) || Math.abs(heldTop() - jumpTop) <= 2) return jumpChip;
            jumpChip = null;   // the reader has moved on; the jump's answer does not come back
        }
        if (!oneColumn) return null;
        if (Math.ceil(window.innerHeight + window.scrollY) >= document.documentElement.scrollHeight - 2) {
            return chipTargets[chipTargets.length - 1].chip;
        }
        var chosen = chipTargets[0].chip;
        for (var i = 0; i < chipTargets.length; i++) {
            if (sectionStart(/** @type {HTMLElement} */ (chipTargets[i].section)) <= spyThreshold) chosen = chipTargets[i].chip;
            else break;
        }
        return chosen;
    }
    function updateSpy() { if (!spyPaused) setActiveChip(currentChip()); }

    /**
     * Did the jump ARRIVE? Its section sits at its own scroll margin, or the page ran out below it. Anywhere else, the
     * reader stopped the scroll, and the chip must not claim a section the reader is not at.
     * @param {Element} target
     */
    function jumpArrived(target) {
        var top = target.getBoundingClientRect().top;
        var line = parseFloat(getComputedStyle(target).scrollMarginTop) || 0;
        var atBottom = Math.ceil(window.innerHeight + window.scrollY) >= document.documentElement.scrollHeight - 2;
        return Math.abs(top - line) <= 2 || (atBottom && top > line);
    }

    /** Lift the post-click pause, note where an arrived jump settled, and set the chip. */
    function resumeSpy() {
        spyPaused = false;
        if (spyTimer) { clearTimeout(spyTimer); spyTimer = 0; }
        // A link's hold is endLanding's to settle: the landing's own scrolls end too, and the first of them would fix
        // the hold before the landing had finished moving it.
        if (jumpChip && !jumpByLink && isNaN(jumpTop)) {
            var top = heldTop();
            if (!isNaN(top) && jumpArrived(/** @type {Element} */ (jumpEl))) jumpTop = top;
            else jumpChip = null;
        }
        updateSpy();
    }

    // While a smooth scroll is in flight the spy is paused, so mid-flight frames don't light other chips.
    if (chipBar) {
        chipBar.addEventListener('click', function (e) {
            var chip = /** @type {HTMLElement|null} */ (/** @type {Element} */ (e.target).closest('.chip'));
            if (!chip) return;
            var target = document.getElementById(chip.dataset.target || '');
            if (!target) return;
            setActiveChip(chip);
            jumpChip = chip;
            jumpEl = target;
            jumpTop = NaN;
            jumpByLink = false;
            var settled = reduceMotion || jumpArrived(target);   // no scrollend will come
            if (!settled) {
                spyPaused = true;
                if (spyTimer) clearTimeout(spyTimer);
                spyTimer = setTimeout(resumeSpy, jumpCeilingMs);
            }
            target.scrollIntoView({ behavior: reduceMotion ? 'auto' : 'smooth', block: 'start' });
            if (settled) jumpTop = heldTop();
            // Focus the section, so keyboard and screen-reader users arrive where the page did.
            target.setAttribute('tabindex', '-1');
            target.focus({ preventScroll: true });
        });
    }

    // ── Deep-link landing ──
    // A guide-search result IS a deep link. The browser scrolls to the #fragment with the stylesheet's FALLBACK
    // scroll-margin, and Chromium stops re-applying a fragment once the page has loaded, usually before the real sticky
    // stack is measured, so a card lands under the chip bar. So each measurement re-lands the fragment while the page
    // is still LANDING: until it has loaded and measured with its fonts, or the reader touches, clicks, wheels or
    // types. A reload or Back/Forward is left alone.
    var landingId = '';
    (function () {
        var nav = /** @type {PerformanceNavigationTiming|undefined} */ (
            window.performance && performance.getEntriesByType ? performance.getEntriesByType('navigation')[0] : undefined);
        if (nav && nav.type !== 'navigate') return;
        try { landingId = decodeURIComponent(location.hash.slice(1)); } catch { landingId = ''; }
    })();

    /**
     * The chip of the section an element sits in: the last chipped heading at or before it, or none before the first
     * section. An element that WRAPS a chipped heading is that section's: such a wrapper reads as PRECEDING, so without
     * the CONTAINS test the loop would stop one chip early. Relies on the chips being in document order
     * (page-contract-parity.test.mjs).
     * @param {Element} el
     */
    function chipFor(el) {
        /** @type {HTMLElement|null} */
        var found = null;
        for (var i = 0; i < chipTargets.length; i++) {
            var heading = /** @type {HTMLElement} */ (chipTargets[i].section);
            var pos = heading.compareDocumentPosition(el);
            if (heading !== el && (pos & Node.DOCUMENT_POSITION_CONTAINS)) return chipTargets[i].chip;
            if (heading !== el && !(pos & Node.DOCUMENT_POSITION_FOLLOWING)) break;
            found = chipTargets[i].chip;
        }
        return found;
    }
    // The link's chip holds from the first paint: the spy starts below this block.
    (function () {
        var target = landingId ? document.getElementById(landingId) : null;
        var chip = target ? chipFor(target) : null;
        if (!chip) return;
        jumpChip = chip;
        jumpEl = target;
        jumpTop = NaN;
        jumpByLink = true;
    })();

    /** The landing is over. A link's hold now stands where its target was left, if the reader can see it. */
    function endLanding() {
        landingId = '';
        if (jumpChip && jumpByLink && isNaN(jumpTop)) {
            var top = heldTop();
            if (top >= 0 && top < window.innerHeight) jumpTop = top;
            else { jumpChip = null; updateSpy(); }
        }
    }
    // Safari draws a press (`:active`, guide-shell.css) only where the document listens for a touch.
    document.addEventListener('touchstart', function () {}, { passive: true });
    ['pointerdown', 'touchstart', 'wheel', 'keydown'].forEach(function (type) {
        window.addEventListener(type, endLanding, { capture: true, passive: true });
    });
    // A hash changed in place is not the link the page opened on.
    window.addEventListener('hashchange', function () {
        if (jumpByLink) jumpChip = null;
        endLanding();
        updateSpy();
    });

    /**
     * While still landing on a deep link, move the target back out from under the sticky stack. Only a target that
     * STARTS under the stack is moved: one near the page's end sits lower and is left there, as is one scrolled past.
     * @param {number} stickyH the measured header + chip bar
     */
    function keepLandingClear(stickyH) {
        if (!landingId) return;
        var target = document.getElementById(landingId);
        if (!target) { landingId = ''; return; }
        var top = target.getBoundingClientRect().top;
        if (top >= 0 && top < stickyH - 1) target.scrollIntoView({ block: 'start' });
    }

    // After the landing block has set any link's hold, so the first paint lights the link's chip.
    if (chipTargets.length) {
        measureSpy();
        window.addEventListener('scroll', function () {
            if (spyTicking) return;
            spyTicking = true;
            // finally: a throw must never latch spyTicking true, which would kill the spy.
            requestAnimationFrame(function () { try { updateSpy(); } finally { spyTicking = false; } });
        }, { passive: true });
        window.addEventListener('resize', function () { measureSpy(); updateSpy(); }, { passive: true });
        window.addEventListener('scrollend', resumeSpy);
        updateSpy();
    }

    // Put the chip bar directly below the header, and give every id a scroll-margin-top that clears both. After fonts
    // load: before Inter applies, the subtitle can wrap and give the wrong height.
    function adjustScrollOffsets() {
        var hdr = /** @type {HTMLElement} */ (document.querySelector('.page-header'));
        var bar = /** @type {HTMLElement} */ (document.querySelector('.chip-bar'));
        var hdrH = hdr.offsetHeight;
        bar.style.top = hdrH + 'px';
        var stickyH = hdrH + bar.offsetHeight + 8;
        document.documentElement.style.setProperty('--guide-stack', stickyH + 'px');   // for what has no id (guide-shell.css)
        // EVERY id, not a list of card classes: anything with an id can be linked to. A heading inside a navy banner
        // (guide-doc.css's `.guide-header`) lands with its BANNER clear of the stack.
        document.querySelectorAll('main [id]').forEach(function (el) {
            var banner = el.closest('.guide-header');
            var inset = banner ? el.getBoundingClientRect().top - banner.getBoundingClientRect().top : 0;
            /** @type {HTMLElement} */ (el).style.scrollMarginTop = (stickyH + Math.max(0, inset)) + 'px';
        });
        keepLandingClear(stickyH);
        measureSpy();
        updateSpy();
    }
    if (document.fonts && document.fonts.ready) {
        document.fonts.ready.then(adjustScrollOffsets);
    } else {
        requestAnimationFrame(adjustScrollOffsets);
    }
    // One last measurement once the page has loaded AND its fonts are ready, then the landing ends.
    Promise.all([
        document.fonts && document.fonts.ready ? document.fonts.ready : Promise.resolve(),
        document.readyState === 'complete' ? Promise.resolve()
            : new Promise(function (resolve) { window.addEventListener('load', resolve, { once: true }); }),
    ]).then(function () {
        requestAnimationFrame(function () { adjustScrollOffsets(); endLanding(); });
    });
    // Re-measure whenever the header's box changes later (late font swap, font-scale change, rotation). The BAR is
    // watched as well: a wrapping bar gains or loses a row with no header change. Only the lit chip's colours change,
    // never its size, so this cannot feed itself.
    if (typeof ResizeObserver === 'function') {
        var _hdrEl = document.querySelector('.page-header');
        if (_hdrEl) {
            var _roScheduled = false;
            var _stackObserver = new ResizeObserver(function () {
                if (_roScheduled) return;
                _roScheduled = true;
                requestAnimationFrame(function () { _roScheduled = false; adjustScrollOffsets(); });
            });
            _stackObserver.observe(_hdrEl);
            if (chipBar) _stackObserver.observe(chipBar);
        }
    }
}());
