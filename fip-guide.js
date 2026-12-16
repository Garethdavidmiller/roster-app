// @ts-check
// FIP Travel Guide — country finder, open-on-jump and print preparation.
//
// Three jobs, all progressive enhancement (CSP blocks inline scripts, so this is a `defer`-loaded external
// file; with JS off every country is visible):
//   1. Country finder: a search box live-filters the country cards AND the country jump list by country name
//      or operator/train text.
//   2. Open-on-jump: a bare anchor-scroll to a native <details> leaves it COLLAPSED, so we open the target on
//      a deep link, on every in-page jump and on Back/Forward — and, if it was filtered out, clear the search
//      first so the jump lands (C1).
//   3. Print: open every country for the PDF, print what the finder is showing, and the per-country "⤓ Print
//      <country>" buttons; guide-print.js does the printing.
//
// THE CHIP BAR IS NOT THIS FILE'S: it is guide-chips.js's, as on every other guide, loaded before this one.
// Nothing here needs its internals — a chip jumps to a section heading, never to a country.

/** decodeURIComponent that never throws — a malformed hash (e.g. a lone "%") would otherwise raise an
 *  uncaught URIError on load / hashchange. Falls back to the raw string (which matches no id → no-op). */
function safeDecode(/** @type {string} */ s) {
    try { return decodeURIComponent(s); } catch { return s; }
}

/** Open the <details> with the given id, if it is a collapsed <details>. @param {string} id */
function openDetails(id) {
    if (!id) return;
    var el = document.getElementById(id);
    if (el && el.tagName === 'DETAILS') {
        /** @type {HTMLDetailsElement} */ (el).open = true;
    }
}

// ── Country finder ────────────────────────────────────────────────────────────────────────────
var searchInput = /** @type {HTMLInputElement|null} */ (document.getElementById('countrySearch'));
var clearBtn    = document.getElementById('countryClear');
var countEl     = document.getElementById('countryCount');
var noMatchEl    = document.getElementById('countryNoMatch');
// The country cards (<details>, plus the not-FIP <div>s), each id="country-XX". **Never write the count
// down** — a number in a comment is a claim nobody re-checks; the finder counts the DOM. (Finder control ids
// use no hyphen — countrySearch/countryClear/… — so they never match this selector.) They are CARDS, and the
// count says so: one is Lake Constance's ferries, not a country.
var countryCards = Array.prototype.slice.call(document.querySelectorAll('[id^="country-"]'));
// The country jump list's chips (in card order, not A–Z), kept in lockstep with their target card's visibility.
var jumpChips = Array.prototype.slice.call(document.querySelectorAll('.country-jump a[href^="#country-"]'));

/**
 * The WORDS of a text, accents folded — the way the drawer's cross-guide search reads it (guide-search.js
 * `tokeniseText`), so "obb", "mav" and "krakow" typed on a UK keyboard find their operator or city, and "cie"
 * does not match the middle of "Société".
 * A stroke or a ligature is part of its letter, so NFKD cannot take it off ("Łódź", "København"). The same
 * table as guide-search.js's WHOLE_LETTERS, kept inside this function so guide-search.test.mjs can run it
 * beside the drawer's.
 * @param {string} s @returns {string[]}
 */
function foldWords(s) {
    /** @type {Record<string, string>} */
    var whole = { 'ł': 'l', 'đ': 'd', 'ø': 'o', 'æ': 'ae', 'œ': 'oe', 'ß': 'ss' };
    return (s || '').toLowerCase().replace(/[łđøæœß]/g, function (c) { return whole[c]; })
        .normalize('NFKD').replace(/[\u0300-\u036f]/g, '')
        .split(/[^a-z0-9]+/).filter(Boolean);
}
// Each card's words, read once: the cards are static, and the filter runs on every keystroke.
// WITHOUT ITS "✓ Checked" LINE (guides audit, 16 Dec 2026). Every card ends "✓ Checked <Mon> <Year> against Rail
// Staff Travel", so "rail", "staff", "travel", "checked" and the month each matched every card, and a reader who
// typed "rail" was shown every card, counted, which reads as a broken filter. The line is evidence ABOUT the
// card, not what it says. (The "⤓ Print <country>" buttons are not read either: they are added further down.)
var cardWords = countryCards.map(function (card) {
    var copy = /** @type {Element} */ (card.cloneNode(true));
    copy.querySelectorAll('.country-reviewed').forEach(function (line) { line.remove(); });
    return foldWords(copy.textContent || '');
});

var printBtn = document.querySelector('.btn-print');
/**
 * Say what the ⤓ button will actually print, now that it prints what is on screen.
 *
 * The VISIBLE label is the glyph alone (since v29.24 the button sits in the guide's door, `.sp-gdoor`, beside the
 * title — not in the sticky header, so it scrolls away with the door). A glyph carries no word for WCAG 2.5.3
 * (Label in Name) to require, so the scope goes in the accessible name, which costs the layout nothing; the name
 * still opens with "PDF", the word a reader hears for this control on every guide.
 *
 * No page count: it would rot in a string.
 * @param {number|null} shown — how many country cards the filter is showing, or null when unfiltered.
 */
function describePrintScope(shown) {
    if (!printBtn) return;
    // "the guide with …", not "the N countries": the general chapters print as well. CARDS, as the finder's
    // count line says (above `countryCards`): one of them is a lake's ferries.
    var label = shown === null ? 'PDF \u2014 save or print the whole FIP guide'
        : shown === 0          ? 'PDF \u2014 save or print the guide without countries, as none matches your search'
        : shown === 1          ? 'PDF \u2014 save or print the 1 card shown, with what to carry and the key rules'
        :                        'PDF \u2014 save or print the ' + shown + ' cards shown, with what to carry and the key rules';
    printBtn.setAttribute('aria-label', label);
}
describePrintScope(null);

/** Filter the country cards + jump chips to the query (matched against each card's full text, so an
 *  operator/train name like "ÖBB" or "Railjet" finds its country too). A query with no words resets. */
function applyCountryFilter(/** @type {string} */ raw) {
    var terms = foldWords(raw);
    // FILTERING MEANS A WORD WAS TYPED, not that the box holds something. Only punctuation or an emoji has no
    // words and matches every card, so it must not show the ✕, a count, or turn ⤓ into a print of the
    // cards alone. filterShowsCards (print) asks the same question.
    var q = terms.length > 0;
    var shown = 0;
    countryCards.forEach(function (card, i) {
        // Every typed word must START a word of the card — accents folded on both sides.
        var match = !q || terms.every(function (t) {
            return cardWords[i].some(function (w) { return w.indexOf(t) === 0; });
        });
        card.hidden = !match;
        if (match) shown++;
    });
    jumpChips.forEach(function (chip) {
        var target = document.getElementById((chip.getAttribute('href') || '').slice(1));
        chip.hidden = !!(target && target.hidden);
    });
    if (clearBtn) clearBtn.hidden = !q;
    describePrintScope(q ? shown : null);
    if (countEl) {
        // Show the count only while filtering AND something matched — on zero matches the no-match
        // message is the sole live-region announcement (avoids a double aria-live read).
        var showCount = !!q && shown > 0;
        countEl.hidden = !showCount;
        // The second clause is the VISIBLE half of describePrintScope: a sighted reader filtering to one
        // country needs to see that ⤓ follows their filter. It states the RULE, not the number, so it
        // reads correctly at one country and at twelve. It NAMES THE CONTROL AS IT IS DRAWN, and where
        // (guides audit, 16 Dec 2026): since v29.24 the button is a bare ⤓ in the door at the top of the
        // page, out of sight while the reader filters far below it, and "the PDF" named a button that no
        // longer says PDF.
        countEl.textContent = showCount
            ? ('Showing ' + shown + ' of ' + countryCards.length + ' cards · the ⤓ button at the top saves these, with what to carry and the key rules')
            : '';
    }
    if (noMatchEl) {
        var none = !!q && shown === 0;
        noMatchEl.hidden = !none;
        // "No country CARD", and where the rest lives: the finder reads the cards only, and the page covers
        // operators such as Eurostar in sections of their own.
        noMatchEl.textContent = none
            ? ('No country card matches “' + (searchInput ? searchInput.value.trim() : '')
                + '”. Eurostar and the ferries have their own sections — tap Eurostar or Ferries at the top. Or try a different term.')
            : '';
    }
}

if (searchInput) {
    // Capture into a const so TS narrows it inside these callbacks (a closed-over `var` is not
    // narrowed — it could in principle be reassigned before the listener fires).
    const si = searchInput;
    si.addEventListener('input', function () { applyCountryFilter(si.value); });
    si.addEventListener('keydown', function (e) {
        if (e.key === 'Escape' && si.value) { e.preventDefault(); si.value = ''; applyCountryFilter(''); }
    });
}
if (clearBtn && searchInput) {
    const si = searchInput;
    clearBtn.addEventListener('click', function () { si.value = ''; applyCountryFilter(''); si.focus(); });
}

// ── Open-on-jump ──────────────────────────────────────────────────────────────────────────────

/**
 * Make a jump to `id` land: if the finder has hidden its card, clear the search first, then open it.
 * Idempotent — a second call finds the card shown and open, and does nothing.
 * @param {string} id
 * @returns {HTMLElement|null} the card, when it had to be revealed; otherwise null
 */
function revealAndOpen(id) {
    var target = id ? document.getElementById(id) : null;
    var revealed = null;
    if (target && target.hidden && searchInput && searchInput.value) {
        searchInput.value = '';
        applyCountryFilter('');   // reveal all so the jump lands on the now-visible card
        revealed = target;
    }
    openDetails(id);
    return revealed;
}

/** Open whatever the current URL hash points at (deep links + back/forward navigation). A Back to a country the
 *  finder has since hidden cleared nothing until 16 Dec 2026 (guides audit), so the page went nowhere. The
 *  browser has already tried to scroll by the time `hashchange` arrives — to a card that was hidden — so a card
 *  revealed here is scrolled to; a link's click (below) reveals BEFORE its own scroll, and needs no help. */
function openHashTarget() {
    var revealed = revealAndOpen(safeDecode(location.hash.slice(1)));
    if (revealed) revealed.scrollIntoView();
}

window.addEventListener('hashchange', openHashTarget);

// Delegated click for EVERY country jump link (the jump list, popular shortcuts, in-body links): re-tapping a
// link whose hash is already current fires no hashchange. Idempotent with the hashchange handler.
document.addEventListener('click', function (e) {
    var a = /** @type {HTMLAnchorElement|null} */ (
        /** @type {Element} */ (e.target).closest && /** @type {Element} */ (e.target).closest('a[href^="#country-"]'));
    if (!a) return;
    revealAndOpen(safeDecode((a.getAttribute('href') || '').slice(1)));
});

openHashTarget();   // first load: honour a deep link (defer → the DOM is already parsed)

// ── Print: expand every country ─────────────────────────────────────────────────────────────────
// Modern Chromium collapses a closed <details>'s body via ::details-content (content-visibility), which the
// print CSS `.detail-body{display:block}` cannot reach — a printed guide showed each country as an empty
// strip. So every <details> is forced OPEN for the print run, and the on-screen state restored afterwards.
//
// IT PRINTS WHAT IS ON SCREEN. Opening a collapsed card is a RENDERING repair; un-hiding a filtered one would
// override the reader's choice — a traveller who searched "Belgium" would get the whole book. The button SAYS
// which it will do, from the finder's count.
//
// PREPARE ON THE BUTTON, NOT ONLY ON `beforeprint`: iOS Safari does not fire beforeprint for AirPrint
// (calendar-app.js records the same), and most of the guide's pages exist only because the handler ran (it
// opens every country) — with nothing on the paper to say it was incomplete. So ⤓ prepares
// SYNCHRONOUSLY, in the capture phase, before `guide-print.js` reaches `window.print()`; `beforeprint` stays
// as the fallback for the browser's own menu.
//
// BOTH HALVES MUST BE IDEMPOTENT. Where both routes fire, prepare runs twice; a second snapshot would record
// every <details> as ALREADY open, and restore would leave the guide expanded for good. `_fipPrepared` is
// what stops that.
/** @type {Array<[HTMLDetailsElement, boolean]>} */
var _fipOpenRestore = [];
var _fipPrepared = false;
// A SEARCH PRINTS ITS CARDS AND THE KEY RULES, NOT THE BOOK (owner, 18 Nov 2026): the cards plus "What to
// carry" and "Important to know", not the general chapters. The same CSS-state pattern as "Print this
// country" below (`body[data-print-filtered]`, the kept blocks marked `fip-filter-print`), set here because
// both print routes come through this function, and taken off by the restore. A search that matches nothing
// prints the whole guide without countries: the key rules alone would be about nothing.
function filterShowsCards() {
    // A query with no WORDS filters nothing (applyCountryFilter), so it prints the whole guide.
    return !!searchInput && foldWords(searchInput.value).length > 0
        && countryCards.some(function (c) { return !c.hidden; });
}
function expandAllForPrint() {
    if (_fipPrepared) return;          // second route through — the snapshot below is already true
    _fipPrepared = true;
    if (filterShowsCards() && !document.body.hasAttribute('data-print-country')) {
        document.body.setAttribute('data-print-filtered', '');
    }
    _fipOpenRestore = [];
    // A HIDDEN card's <details> is opened too, deliberately: `hidden` keeps it off the paper (fip-guide.css
    // expands only `details:not([hidden])` in print), and leaving it closed would mean restoring the filter
    // and the disclosure state in the right order.
    document.querySelectorAll('details').forEach(function (d) {
        var det = /** @type {HTMLDetailsElement} */ (d);
        _fipOpenRestore.push([det, det.open]);
        det.open = true;
    });
    armPrintEnd();
}
function restoreAfterPrint() {
    if (!_fipPrepared) return;         // afterprint can fire twice, or without a prepare at all
    _fipPrepared = false;
    disarmPrintEnd();
    document.body.removeAttribute('data-print-filtered');
    _fipOpenRestore.forEach(function (p) { p[0].open = p[1]; });
    _fipOpenRestore = [];
}

// A PRINT IS OVER WHEN THE READER IS BACK. `afterprint` is not sent by iOS for AirPrint, and its sheet need
// not change visibility either, so the page could stay as the prepare left it. The print sheet is MODAL, so
// any touch, key or scroll the page receives after a prepare means the print has gone.
//
// The prepare's own effects must not end it. Opening every country moves the page (scroll anchoring,
// dispatched a frame later), so a scroll counts only if the page has moved from where it stood once the cards
// were open — and only on screen: laying out for paper fires `scroll` without the reader. The pointerdown and
// keydown that START a print come before its click, so they cannot end it; while a blocking `window.print()`
// (Chromium) has its dialog open, nothing reaches the page.
var PRINT_END_EVENTS = ['pointerdown', 'keydown', 'scroll'];
var _fipPrintEndArmed = false;
var _fipPrintEndY = 0;
/** @param {Event} e */
function onReaderBack(e) {
    if (e.type === 'scroll' && (window.matchMedia('print').matches || Math.abs(window.scrollY - _fipPrintEndY) <= 2)) return;
    resetStalePrint();
}
/** Called at the END of a prepare, once every card is open. */
function armPrintEnd() {
    _fipPrintEndY = window.scrollY;
    if (_fipPrintEndArmed) return;
    _fipPrintEndArmed = true;
    PRINT_END_EVENTS.forEach(function (type) {
        window.addEventListener(type, onReaderBack, { capture: true, passive: true });
    });
}
function disarmPrintEnd() {
    if (!_fipPrintEndArmed) return;
    _fipPrintEndArmed = false;
    PRINT_END_EVENTS.forEach(function (type) {
        window.removeEventListener(type, onReaderBack, { capture: true });
    });
}
window.addEventListener('beforeprint', expandAllForPrint);
window.addEventListener('afterprint', restoreAfterPrint);
// The restore needs the same defence as the prepare: the engine that sends no `beforeprint` for AirPrint
// sends no `afterprint`, and every card the reader had closed would stay open for good. Becoming visible
// again is the signal every engine sends; where `afterprint` fired, this is a no-op.
document.addEventListener('visibilitychange', function () {
    if (document.visibilityState === 'visible') restoreAfterPrint();
});
// Capture phase, so this runs before guide-print.js's bubble-phase handler calls window.print() — not relying
// on the <script> order in fip-guide.html.
//
// START FROM THE PAGE ON SCREEN: with no `afterprint` or `visibilitychange`, a "Print <country>" can still be
// in force here, and this button would print that country. `resetStalePrint` is idempotent.
function resetStalePrint() {
    clearCountryPrint();
    restoreAfterPrint();
}
document.querySelector('.btn-print')?.addEventListener('click', function () {
    resetStalePrint();
    expandAllForPrint();
}, true);
// …and when guide-print.js REFUSES the print (a home-screen app on iOS 27), nothing will restore
// what the prepare opened — so the refusal says so, and the page puts itself back (whole-app review).
document.addEventListener('guide:print-refused', resetStalePrint);

// ── PRINT THIS COUNTRY ────────────────────────────────────────────────────────────────
//
// "Most readers want France, not the book" — a traveller checking one coupon needs one card.
//
// A BUTTON PER CARD, not one header control, which would need a picker or "whichever is open" (wrong when two
// are). Inside the card the country is the one you are reading. Injected, not hand-written into every card.
//
// PRINTING ONE CARD IS A CSS STATE, NOT A DOM EDIT: `body[data-print-country]` plus a marker class on the
// card; `@media print` hides the rest. Nothing is removed, so an interrupted print cannot leave the page
// missing a country.
//
// IT REUSES THE EXPAND, DELIBERATELY: the hidden cards cost nothing on paper, and one prepare/restore pair is
// one thing to keep idempotent.
var PRINT_COUNTRY_MARK = 'is-print-country';
/** @type {HTMLElement | null} */
var _fipPrintTarget = null;

function clearCountryPrint() {
    if (_fipPrintTarget) _fipPrintTarget.classList.remove(PRINT_COUNTRY_MARK);
    _fipPrintTarget = null;
    document.body.removeAttribute('data-print-country');
}

// THE SAME TWO ROUTES as the expand/restore pair, registered separately — not by reassigning
// `restoreAfterPrint` (`no-func-assign`; a reader of that function would not know a later line replaced it).
// `clearCountryPrint` is unconditionally idempotent, with no snapshot to protect, so it needs no flag.
// `visibilitychange` covers the engine that fires no `afterprint` for AirPrint.
window.addEventListener('afterprint', clearCountryPrint);
document.addEventListener('visibilitychange', function () {
    if (document.visibilityState === 'visible') clearCountryPrint();
});

// THE FERRY CARDS PRINT ALONE TOO (owner, 24 Nov 2026: "yes"). Lake Constance's card is a `country-` id and had a
// button; the three ferries beside it are `ferry-` ids and had none, though they are the same kind of card.
var printableCards = countryCards.concat(Array.prototype.slice.call(document.querySelectorAll('details[id^="ferry-"]')));

printableCards.forEach(function (card) {
    var body = card.querySelector('.detail-body');
    if (!body) return;                                  // the two not-FIP <div>s have no body
    // A card whose title says more than its name ("Latvia — not a FIP member") names itself in `data-print-name`
    // (whole-app review, 24 Nov 2026): the button repeated the status line.
    var name = card.getAttribute('data-print-name')
        || (card.querySelector('summary')?.textContent || '').replace('▾', '').trim().replace(/^\S+\s/, '');
    var btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'btn-print-country';
    // The country is NAMED in the label, so a screen reader's element list does not show copies of one
    // string.
    btn.textContent = '⤓ Print ' + name;
    btn.addEventListener('click', function () {
        resetStalePrint();   // a previous country's print may never have been restored — see above
        _fipPrintTarget = /** @type {HTMLElement} */ (card);
        card.classList.add(PRINT_COUNTRY_MARK);
        document.body.setAttribute('data-print-country', card.id);
        expandAllForPrint();
        // No `window.print()` here since v24.61: guide-print.js's delegated handler prints (or, in a
        // home-screen app on iOS 27, explains why it cannot) once this handler has prepared the page.
    });
    body.appendChild(btn);
});
