// @ts-check
// FIP Travel Guide — country finder, open-on-jump and print preparation.
//
// Three jobs, all progressive enhancement: with JS off every country is visible.
//   1. Country finder: a search box filters the country cards AND the country jump list, by country name or
//      operator/train text. It folds words as the drawer's search does (`foldWords`), so "obb" and "krakow" match.
//   2. Open-on-jump: an anchor scroll to a native <details> leaves it COLLAPSED, so the target is opened on a deep
//      link, an in-page jump and Back/Forward — and the search cleared first if it had filtered the target out.
//   3. Print: open every country, print what the finder is showing, and the per-country "⤓ Print <country>" buttons;
//      guide-print.js does the printing.
//
// THE CHIP BAR IS NOT THIS FILE'S: it is guide-chips.js's, as on every guide, loaded before this one.

import { foldWords } from './guide-search.js';

/** decodeURIComponent that never throws: a malformed hash falls back to the raw string, which matches no id. */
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
// The country cards (<details>, plus the not-FIP <div>s), each id="country-XX"; finder control ids use no hyphen, so
// they never match. **Never write the count down**: the finder counts the DOM. They are CARDS, and the count says so:
// one is Lake Constance's ferries, not a country.
var countryCards = Array.prototype.slice.call(document.querySelectorAll('[id^="country-"]'));
// The country jump list's chips, kept in step with their card's visibility.
var jumpChips = Array.prototype.slice.call(document.querySelectorAll('.country-jump a[href^="#country-"]'));

// Each card's words, read once, as the filter runs on every keystroke. WITHOUT ITS "✓ Checked … against Rail Staff
// Travel" LINE, or "rail", "staff", "travel" and the month would match every card.
var cardWords = countryCards.map(function (card) {
    var copy = /** @type {Element} */ (card.cloneNode(true));
    copy.querySelectorAll('.country-reviewed').forEach(function (line) { line.remove(); });
    return foldWords(copy.textContent || '');
});

var printBtn = document.querySelector('.btn-print');
/**
 * Say what the ⤓ button will actually print: what is on screen. The visible label is the glyph alone, so the scope goes
 * in the accessible name, which still opens with "PDF", as on every guide. No page count: it would rot in a string.
 * @param {number|null} shown — how many country cards the filter is showing, or null when unfiltered.
 */
function describePrintScope(shown) {
    if (!printBtn) return;
    // "the guide with …", not "the N countries": the general chapters print as well.
    var label = shown === null ? 'PDF \u2014 save or print the whole FIP guide'
        : shown === 0          ? 'PDF \u2014 save or print the guide without countries, as none matches your search'
        : shown === 1          ? 'PDF \u2014 save or print the 1 card shown, with what to carry and the key rules'
        :                        'PDF \u2014 save or print the ' + shown + ' cards shown, with what to carry and the key rules';
    printBtn.setAttribute('aria-label', label);
}
describePrintScope(null);

/** Filter the country cards + jump chips to the query, matched against each card's full text. No words resets it. */
function applyCountryFilter(/** @type {string} */ raw) {
    var terms = foldWords(raw);
    // FILTERING MEANS A WORD WAS TYPED: punctuation or an emoji matches every card, so it must not show the ✕ or a
    // count, or turn ⤓ into a print of the cards alone. `filterShowsCards` (print) asks the same question.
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
        // On zero matches the no-match message is the only live-region announcement.
        var showCount = !!q && shown > 0;
        countEl.hidden = !showCount;
        // The second clause is the VISIBLE half of describePrintScope. It names the ⤓ as drawn, and where: it is in the
        // door at the top of the page, out of sight while the reader filters far below.
        countEl.textContent = showCount
            ? ('Showing ' + shown + ' of ' + countryCards.length + ' cards · the ⤓ button at the top saves these, with what to carry and the key rules')
            : '';
    }
    if (noMatchEl) {
        var none = !!q && shown === 0;
        noMatchEl.hidden = !none;
        // Where the rest lives, too: the finder reads cards only, and Eurostar has a section of its own.
        noMatchEl.textContent = none
            ? ('No country card matches “' + (searchInput ? searchInput.value.trim() : '')
                + '”. Eurostar and the ferries have their own sections — tap Eurostar or Ferries at the top. Or try a different term.')
            : '';
    }
}

if (searchInput) {
    // A const, so TypeScript narrows it inside these callbacks.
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
 * Make a jump to `id` land: if the finder has hidden its card, clear the search first, then open it. Idempotent.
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

/** Open whatever the URL hash points at, including a Back to a country the finder has since hidden. The browser has
 *  already tried to scroll by the time `hashchange` arrives, so a card revealed here is scrolled to; a link's click
 *  (below) reveals BEFORE its own scroll and needs no help. */
function openHashTarget() {
    var revealed = revealAndOpen(safeDecode(location.hash.slice(1)));
    if (revealed) revealed.scrollIntoView();
}

window.addEventListener('hashchange', openHashTarget);

// Every country jump link: re-tapping one whose hash is already current fires no hashchange.
document.addEventListener('click', function (e) {
    var a = /** @type {HTMLAnchorElement|null} */ (
        /** @type {Element} */ (e.target).closest && /** @type {Element} */ (e.target).closest('a[href^="#country-"]'));
    if (!a) return;
    revealAndOpen(safeDecode((a.getAttribute('href') || '').slice(1)));
});

openHashTarget();   // first load: honour a deep link (defer → the DOM is already parsed)

// ── Print: expand every country ──
// Chromium hides a closed <details>'s body in a way print CSS cannot undo, so a printed country would be an empty
// strip. Every <details> is forced OPEN for the print, and the on-screen state restored afterwards.
//
// IT PRINTS WHAT IS ON SCREEN: a filtered-out card stays hidden, or a search for "Belgium" prints the whole book.
//
// PREPARE ON THE BUTTON, NOT ONLY ON `beforeprint`: iOS Safari does not fire it for AirPrint, and the paper would be
// incomplete with nothing to say so. So ⤓ prepares SYNCHRONOUSLY, in the capture phase, before `guide-print.js`
// prints; `beforeprint` stays for the browser's own menu.
//
// BOTH HALVES MUST BE IDEMPOTENT. Where both routes fire, a second snapshot would record every <details> as ALREADY
// open, and restore would leave the guide expanded for good. `_fipPrepared` stops that.
/** @type {Array<[HTMLDetailsElement, boolean]>} */
var _fipOpenRestore = [];
var _fipPrepared = false;
// A SEARCH PRINTS ITS CARDS AND THE KEY RULES, NOT THE BOOK (owner decision): the cards plus "What to carry" and
// "Important to know". A CSS state (`body[data-print-filtered]`, the kept blocks marked `fip-filter-print`), set here
// because both print routes come through this function, and taken off by the restore. A search that matches nothing
// prints the whole guide without countries.
function filterShowsCards() {
    return !!searchInput && foldWords(searchInput.value).length > 0
        && countryCards.some(function (c) { return !c.hidden; });
}
function expandAllForPrint() {
    if (_fipPrepared) return;          // the second route: the snapshot below is already true
    _fipPrepared = true;
    if (filterShowsCards() && !document.body.hasAttribute('data-print-country')) {
        document.body.setAttribute('data-print-filtered', '');
    }
    _fipOpenRestore = [];
    // A HIDDEN card's <details> is opened too, deliberately: `hidden` keeps it off the paper (fip-guide.css), and
    // leaving it closed would mean restoring the filter and the disclosure state in the right order.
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

// A PRINT IS OVER WHEN THE READER IS BACK. iOS sends no `afterprint` for AirPrint and may not change visibility either.
// The print sheet is MODAL, so any touch, key or scroll the page receives after a prepare means the print has gone.
// The prepare's own effects must not end it: opening every country moves the page (scroll anchoring, a frame later), so
// a scroll counts only if the page has moved since, and only on screen, as laying out for paper fires `scroll` too.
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
// Becoming visible again is the signal every engine sends; where `afterprint` fired, this is a no-op.
document.addEventListener('visibilitychange', function () {
    if (document.visibilityState === 'visible') restoreAfterPrint();
});
// Capture phase, so this runs before guide-print.js's bubble-phase handler prints, whatever the <script> order. It
// starts from the page on screen: a "Print <country>" may still be in force, and this button would print that country.
function resetStalePrint() {
    clearCountryPrint();
    restoreAfterPrint();
}
document.querySelector('.btn-print')?.addEventListener('click', function () {
    resetStalePrint();
    expandAllForPrint();
}, true);
// When guide-print.js REFUSES the print (a home-screen app on iOS 27), nothing else will restore the page.
document.addEventListener('guide:print-refused', resetStalePrint);

// ── PRINT THIS COUNTRY ──
// A BUTTON PER CARD, not one header control, which could not know which of two open cards you mean.
//
// PRINTING ONE CARD IS A CSS STATE, NOT A DOM EDIT: `body[data-print-country]` plus a marker class on the card;
// `@media print` hides the rest, so an interrupted print cannot leave the page missing a country. It reuses the expand
// above, so there is one prepare/restore pair to keep idempotent.
var PRINT_COUNTRY_MARK = 'is-print-country';
/** @type {HTMLElement | null} */
var _fipPrintTarget = null;

function clearCountryPrint() {
    if (_fipPrintTarget) _fipPrintTarget.classList.remove(PRINT_COUNTRY_MARK);
    _fipPrintTarget = null;
    document.body.removeAttribute('data-print-country');
}

// The same two routes as the restore above, registered separately, never by reassigning `restoreAfterPrint`.
window.addEventListener('afterprint', clearCountryPrint);
document.addEventListener('visibilitychange', function () {
    if (document.visibilityState === 'visible') clearCountryPrint();
});

// THE FERRY CARDS PRINT ALONE TOO (owner decision): Lake Constance's card is a `country-` id, the rest `ferry-` ids.
var printableCards = countryCards.concat(Array.prototype.slice.call(document.querySelectorAll('details[id^="ferry-"]')));

printableCards.forEach(function (card) {
    var body = card.querySelector('.detail-body');
    if (!body) return;                                  // the two not-FIP <div>s have no body
    // A card whose title says more than its name ("Latvia — not a FIP member") names itself in `data-print-name`.
    var name = card.getAttribute('data-print-name')
        || (card.querySelector('summary')?.textContent || '').replace('▾', '').trim().replace(/^\S+\s/, '');
    var btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'btn-print-country';
    // The country is NAMED, so a screen reader's element list does not show copies of one string.
    btn.textContent = '⤓ Print ' + name;
    btn.addEventListener('click', function () {
        resetStalePrint();   // a previous country's print may never have been restored
        _fipPrintTarget = /** @type {HTMLElement} */ (card);
        card.classList.add(PRINT_COUNTRY_MARK);
        document.body.setAttribute('data-print-country', card.id);
        expandAllForPrint();
        // No `window.print()` here: guide-print.js's delegated handler prints, or explains why it cannot.
    });
    body.appendChild(btn);
});
