// @ts-check
/**
 * operations-reports.js — what the three reporting cards SHARE, and the one import they present.
 *
 * Owns: the failure/retry helper every card on the page uses, the page and document metadata both
 *   the Usage and App Speed cards read, the privacy footer they close on, and two formatters.
 * Does NOT own: any card. Error Log is `operations-errors.js`, Usage is `operations-usage.js`,
 *   App Speed is `operations-speed.js`, and each is imported DIRECTLY by `operations-app.js`.
 *
 * There is deliberately no re-export barrel here. The first cut had one, and `import-graph.test.mjs`
 * refused it immediately: a barrel that re-exports the cards while the cards import the shared
 * helpers from it is a cycle, however tidily it reads. One import line saved is not worth a cycle
 * in the module every page's Operations card depends on.
 *
 * ── WHY THE SPLIT (v21.32) ──────────────────────────────────────────────────────────────────────
 *
 * This was one 1,137-line module holding three cards, and the coordinator ratchet was one edit from
 * refusing it. The response was SPLIT rather than EXTRACT because no RULE was in here to take out —
 * the maths already lives in `perf-stats.js`, `usage-stats.js` and `client-errors.js`, and what
 * remained was three unrelated jobs sharing a file. Three subjects, three files.
 *
 * They were always independent: each awaits `sessionReady`, reads Firestore, and renders into its
 * own card by id, and none touches coordinator state. That is what made the split mechanical rather
 * than a redesign — and it is why the shared surface below is four small things and no logic.
 */
import { formatDayMonth, formatClock } from './date-format.js';
import { NAV_PAGES, pageName } from './nav-destinations.js';
import { CONFIG } from './roster-data.js';
import { linkDesignerEnabled, overtimeEnabled } from './auth-policy.js';

/**
 * The privacy footer both reporting cards end on — ONE declaration, two consumers (v21.29).
 *
 * It was written twice, and the two copies had drifted into saying the same two things in the
 * opposite order and slightly different words. That matters more here than ordinary duplication:
 * it is the app's most-repeated promise to staff, and a promise phrased differently each time it
 * appears reads as approximate. Exclusion first, anonymity last, so both cards close on the
 * stronger claim.
 */
// "while signed in as admin" since v25.00: both cards leave out only a SIGNED-IN admin, never a selected
// row (usage-reporter.js header says why), so "your own opens" alone would promise more than either does.
const PRIVACY_FOOTER = 'Your own opens while signed in as admin are excluded. Anonymous — we never record who.';

/**
 * Emoji + label for each page id — shared by the Usage and App Speed cards.
 *
 * ── READ FROM THE DRAWER, NOT KEPT BESIDE IT (26 Nov 2026) ──────────────────────────────────────
 *
 * This was a hand-kept table, and a missing entry was invisible until the page had traffic: both
 * cards fall back to the raw id and a generic 📄, so `overtime` rendered lower-case beside six
 * title-case names for twenty-five releases. Every emoji was already the page's own nav pill
 * (`NAV_PAGES`), so the table is now read from there — a page with a pill has a row here. The one
 * name that differs is the Pay Calculator, whose pill is the short "Pay": its `name` says so.
 * `page-contract-parity.test.mjs` still fails when a served page has no entry.
 * @type {Record<string, { emoji: string, label: string }>}
 */
const PAGE_META = Object.fromEntries(NAV_PAGES.map((page) => [page.id, {
    emoji: page.label.slice(0, page.label.indexOf(' ')), label: pageName(page),
}]));

/**
 * The pages OPEN TO STAFF, whose row the Usage card shows even at 0 (owner, 28 Nov 2026: "Links Selector should appear
 * on the usage page"). The card listed only a page somebody had opened, and the admin's own opens are never counted, so a
 * page that had just opened — the Links Selector — was simply absent, which reads as "not counted" rather than "nobody
 * yet". Every drawer page but two kinds: the admin's own (Operations: its every open is an admin's, never counted, so it
 * would always say 0), and a page that is PAUSED or still the admin's beta, read from the switch its drawer pill obeys —
 * through auth-policy.js's one client reading of each pause (`linkDesignerEnabled`, `overtimeEnabled`), so its e2e seam
 * reaches this list too.
 * @param {{ linkDesigner?: boolean, overtime?: boolean, selector?: boolean }} [switches] each defaults to the live switch
 * @returns {string[]}
 */
function staffPageIds({
    linkDesigner = linkDesignerEnabled(), overtime = overtimeEnabled(), selector = CONFIG.LINKS_SELECTOR_OPEN === true,
} = {}) {
    return NAV_PAGES.filter(p => !p.adminOnly
        && !(p.linksDesignerOnly && !linkDesigner)
        && !(p.overtimeAudienceOnly && !overtime)
        && !(p.selectorAudienceOnly && !selector)).map(p => p.id);
}

/**
 * A month's page views with every page open to staff listed: the counted ones as they came (busiest first), then each
 * one nobody has opened yet, at 0, in the drawer's order — so a quiet page reads as quiet, never as missing.
 * @param {Array<{ page: string, count: number }>} counts busiest first
 * @param {ReadonlyArray<string>} ids `staffPageIds()`
 * @returns {Array<{ page: string, count: number }>}
 */
function withEveryStaffPage(counts, ids) {
    const have = new Set(counts.map(c => c.page));
    return [...counts, ...ids.filter(id => !have.has(id)).map(page => ({ page, count: 0 }))];
}

/** Document/guide OPEN counters (v18.20) — share the pv_ counts map with the page ids above but
 *  render as their own "opens" group (an open is a different act from a page view). Emojis match
 *  each feature's in-app icon (nav drawer / notification signature).
 * @type {Record<string, { emoji: string, label: string }>}
 */
const OPEN_META = {
    'huddle':         { emoji: '📋', label: 'Daily Huddle' },
    'circular':       { emoji: '📰', label: 'Weekly Retail Circular' },
    'newsletter':     { emoji: '🗞️', label: 'Marylebone Newsletter' },
    // Every guide, not two (v19.95; five now, one per NAV_GUIDES entry). The Staff & Admin Guide and the Pay Calculator Guide are
    // the two most likely to answer a question staff would otherwise ask a manager, and they were
    // the two with no counter at all — so the group answered "which of the two REFERENCE guides is
    // read more" while reading as "which guides are read". Emojis match NAV_GUIDES.
    'guide-staff':    { emoji: '📘', label: 'Staff & Admin Guide' },
    'guide-paycalc':  { emoji: '💷', label: 'Pay Calculator Guide' },
    'guide-railcard': { emoji: '🎫', label: 'Railcard Guide' },
    'guide-fip':      { emoji: '🇪🇺', label: 'FIP Travel Guide' },
    'guide-rangers':  { emoji: '🗺️', label: 'Rangers & Rovers Guide' },
};

/**
 * Render a monitoring-card load failure with a "Try again" button that re-runs JUST this card
 * (B2). Previously each card's catch told the admin to "reload" — a full page reload that re-runs
 * every other card too, for a blip on one. The button clears the card and re-invokes its own init
 * function, so a transient failure costs one tap, not a whole-page refresh.
 * @param {HTMLElement} content   the card's content container
 * @param {string} message        the failure message (no "reload" wording — the button IS the retry)
 * @param {() => void} retryFn     the card's own init function
 */
function _cardLoadError(content, message, retryFn) {
    content.innerHTML = '';
    const p = document.createElement('p');
    p.className = 'auth-desc';
    p.style.color = 'var(--error-red)';
    p.textContent = message;
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'btn-action btn-secondary card-retry-btn';
    btn.textContent = '↻ Try again';
    btn.addEventListener('click', () => { btn.disabled = true; content.setAttribute('aria-busy', 'true'); retryFn(); });
    content.appendChild(p);
    content.appendChild(btn);
}

/**
 * The "This month / Last month" pair the Usage and App Speed cards share: a labelled group of two buttons, each saying
 * whether it is pressed, starting on "This month".
 * @param {(which: 'this'|'last') => void} onChange called with the month newly pressed, never for the one already on
 * @returns {HTMLElement}
 */
function _monthToggle(onChange) {
    const group = document.createElement('div');
    group.className = 'speed-toggle';
    group.setAttribute('role', 'group');
    group.setAttribute('aria-label', 'Time window');
    /** @type {'this'|'last'} */ let active = 'this';
    for (const [key, label] of /** @type {Array<['this'|'last', string]>} */ ([['this', 'This month'], ['last', 'Last month']])) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'speed-toggle-btn' + (key === active ? ' speed-toggle-btn--on' : '');
        btn.textContent = label;
        btn.dataset.month = key;
        btn.setAttribute('aria-pressed', String(key === active));
        btn.addEventListener('click', () => {
            if (active === key) return;
            active = key;
            group.querySelectorAll('.speed-toggle-btn').forEach(b => {
                const on = /** @type {HTMLElement} */ (b).dataset.month === active;
                b.classList.toggle('speed-toggle-btn--on', on);
                b.setAttribute('aria-pressed', String(on));
            });
            onChange(key);
        });
        group.appendChild(btn);
    }
    return group;
}

/** "2026-06" → "June 2026" for the Usage card heading. */
function _usageMonthLabel(/** @type {string} */ ym) {
    const [y, m] = String(ym).split('-').map(Number);
    if (!y || !m) return ym;
    return new Date(y, m - 1, 1).toLocaleString('en-GB', { month: 'long', year: 'numeric' });
}

/** Format a relative time string with the exact time appended, e.g. "3h ago · 22 Jun, 14:23".
 *  EXPORTED (v18.93) so the Password Reset Requests card in operations-app.js reads identically to the
 *  Error Log rows beside it — a second formatter would have drifted. */
function _relativeTime(/** @type {Date} */ date) {
    const secs = Math.floor((Date.now() - date.getTime()) / 1000);
    const exact = `${formatDayMonth(date)}, ${formatClock(date)}`;
    let rel;
    // Both callers pass SERVER stamps, which run ahead of a device whose clock is slow — and "-90s ago"
    // is not a time. Anything this device does not yet see as past reads "just now" (Nov 2026 review).
    if (secs < 1)          rel = 'just now';
    else if (secs < 60)    rel = `${secs}s ago`;
    else if (secs < 3600)  rel = `${Math.floor(secs / 60)}m ago`;
    else if (secs < 86400) rel = `${Math.floor(secs / 3600)}h ago`;
    else                   rel = `${Math.floor(secs / 86400)}d ago`;
    return `${rel} · ${exact}`;
}

export { PRIVACY_FOOTER, PAGE_META, OPEN_META, staffPageIds, withEveryStaffPage, _cardLoadError, _monthToggle, _usageMonthLabel, _relativeTime };
