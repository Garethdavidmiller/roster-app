// @ts-check
/**
 * operations-attention.js — the "Needs attention" strip at the top of operations.html.
 *
 * Operations is a dozen cards, most collapsed. The strip is an INDEX OF EXCEPTIONAL STATES, with three refusals:
 *
 * - IT RUNS NO READS. Every count arrives from the card that owns the data, via `report()`: a query of its own could
 *   disagree with the card it points at.
 * - IT IS QUIET WHEN CLEAN, AND ONLY WHEN IT KNOWS. Once EVERY item has reported a definite zero, one green band says
 *   nothing needs attention (owner decision: the admin should not have to open the cards to learn there is no job).
 *   Until then — a card loading, one that failed and reports nothing, a withdrawn count — the strip is absent: a
 *   failed load is never a reassuring zero (`allClear`). ONE exception, the owner's decision: a reset queue that
 *   could not be read says "couldn't check" (`unchecked()`). Its card stays closed, so an absent item reads like
 *   "nothing outstanding", and a member waiting on a reset is the one backlog the admin cannot infer from anywhere
 *   else.
 * - IT OWNS NO NAVIGATION. Items are plain hash anchors into the page's DEEP_LINK_CARDS, plus an `onJump` callback so
 *   a repeat tap still opens and scrolls.
 *
 * `report()` THROWS on an id the CATALOGUE does not know: a typo would be an exceptional state that never surfaces.
 *
 * Tests: operations-attention.test.mjs (the pure half), e2e/operations.spec.js (the wiring).
 */

/** What can need attention, in display order. `after` is what the item's name says AFTER its count, or nothing. */
export const ATTENTION_CATALOGUE = /** @type {const} */ ({
    resets: {
        emoji: '🙋',
        hash: '#reset-requests',
        short: 'Password resets',
        after: () => 'waiting',
    },
    // Grouped BY REMEDY, not by cause: everything in `accountSetup` is fixed by pressing Set up accounts, so it is
    // one item. A leaver still able to sign in needs the separate confirmed disable sweep, so it is its own.
    accountSetup: {
        emoji: '🔐',
        hash: '#login-accounts',
        short: 'Not set up',
        after: (/** @type {number} */ n) => (n === 1 ? 'member' : 'members'),
    },
    accountLeavers: {
        emoji: '🚪',
        hash: '#login-accounts',
        short: 'Leavers still active',
        after: () => '',
    },
    // NOT HERE, deliberately: members with no work email. A missing login is a mistake; a missing work email may be a
    // CHOICE. It is also a COVERAGE figure, normally non-zero, and a count that is always there is how an exceptions
    // index stops being read. Its home is the Account status card's summary line.
    errors: {
        emoji: '🐛',
        hash: '#error-log',
        short: 'Unresolved errors',
        after: () => '',
    },
});

/**
 * The ONE spelling of a count, worn by the strip AND the Error Log's header chip, so the two cannot disagree.
 * `truncated` means the card's query cap hid entries, so the count is a FLOOR and says "+" — the count of real
 * errors, never the cap, which slow-save diagnostics share (client-errors.js).
 *
 * NONE SEEN, MORE NOT LOADED, IS SAID IN WORDS: "more to load" (owner decision), never "0+", which reads as a typo.
 * It stays an item, because absence would read as nothing to do. The Error Log's chip shows nothing then
 * (`errorChipText`, operations-errors.js). Empty means known clean.
 * @param {number} count @param {boolean} [truncated]
 * @returns {string}
 */
export function attentionBadge(count, truncated = false) {
    if (truncated) return count > 0 ? `${count}+` : MORE_TO_LOAD;
    return count > 0 ? String(count) : '';
}

const MORE_TO_LOAD = 'more to load';

/**
 * Which items render, in catalogue order, saying what. `text`, the accessible name, is BUILT FROM the pill's own
 * words (`short` + `badge`) — "Password resets: 2 waiting" — so a voice user can say what they read (WCAG 2.5.3 Label
 * in Name). An `unchecked` report says "couldn't check" in place of a count: a load that FAILED is not a count of
 * none.
 * @param {Record<string, {count: number, truncated?: boolean, unchecked?: boolean}>} reports
 * @returns {{id: string, hash: string, emoji: string, short: string, badge: string, text: string, unchecked: boolean}[]}
 */
export function buildAttentionItems(reports) {
    const out = [];
    for (const [id, entry] of Object.entries(ATTENTION_CATALOGUE)) {
        const r = reports[id];
        if (!r) continue;                                    // never reported — unknown, not zero
        if (r.unchecked) {
            out.push({
                id, hash: entry.hash, emoji: entry.emoji, short: entry.short, badge: UNCHECKED,
                text: `${entry.short}: ${UNCHECKED}`, unchecked: true,
            });
            continue;
        }
        const badge = attentionBadge(r.count, r.truncated);
        if (!badge) continue;                                // known clean
        const after = entry.after(r.count);
        out.push({
            id, hash: entry.hash, emoji: entry.emoji, short: entry.short, badge,
            text: `${entry.short}: ${badge}${after ? ` ${after}` : ''}`, unchecked: false,
        });
    }
    return out;
}

/**
 * Has EVERY item answered, with nothing to show? One not yet reported, or that could not be checked, is not a zero.
 * @param {Record<string, {count: number, truncated?: boolean, unchecked?: boolean}>} reports
 * @returns {boolean}
 */
export function allClear(reports) {
    // `buildAttentionItems` lists every unchecked report as an item, so it needs no clause here.
    return Object.keys(ATTENTION_CATALOGUE).every(id => reports[id])
        && buildAttentionItems(reports).length === 0;
}

const ALL_CLEAR_LINE = 'Nothing needs your attention';

/**
 * The Staff Login Accounts card's two items, reported from ONE answer of its audit, or withdrawn together.
 * @param {{ report: (id: string, count: number) => void, withdraw: (id: string) => void }} strip
 * @param {{ setUp: number, leavers: number }} counts
 */
export function reportLoginAccounts(strip, { setUp, leavers }) {
    strip.report('accountSetup', setUp);
    strip.report('accountLeavers', leavers);
}

/** Every item the Staff Login Accounts card feeds, back to unknown. @param {{ withdraw: (id: string) => void }} strip */
export function withdrawLoginAccounts(strip) {
    for (const id of ['accountSetup', 'accountLeavers']) strip.withdraw(id);
}

const UNCHECKED = 'couldn’t check';

/**
 * Wire the strip. `container` stays EMPTY until an item exists or every item has reported zero (`allClear`), and an empty
 * one takes no room (operations-reports.css). Never `hidden`: a live region put on the page with its words already in it
 * is not read out, and the first item is the one that matters.
 * @param {{container: HTMLElement|null, onJump?: (hash: string) => void}} cfg
 * @returns {{report: (id: string, count: number, extra?: {truncated?: boolean}) => void, withdraw: (id: string) => void, unchecked: (id: string) => void}}
 */
export function createAttentionStrip({ container, onJump }) {
    /** @type {Record<string, {count: number, truncated?: boolean, unchecked?: boolean}>} */
    const reports = {};
    if (!container) return { report: () => {}, withdraw: () => {}, unchecked: () => {} };
    // Re-bound: narrowing does not survive into a nested function.
    const host = container;

    host.addEventListener('click', (e) => {
        const a = /** @type {HTMLElement|null} */ (/** @type {Element} */ (e.target).closest('a[href^="#"]'));
        // The anchor's default sets the hash, which operations-app.js follows and then takes back off the history.
        // The callback opens the card at once, for a second tap would fire no hashchange on a page that kept the
        // hash.
        if (a) onJump?.(a.getAttribute('href') || '');
    });

    // UPDATED IN PLACE, never rebuilt: reports keep arriving, and a rebuild destroys the link a keyboard user had
    // tabbed to. An item's link is kept while it is shown, and a new item is INSERTED in catalogue order: moving an
    // existing node drops its focus as surely as removing it.
    /** @type {HTMLUListElement|null} */ let list = null;
    /** @type {HTMLHeadingElement|null} */ let head = null;
    /** @type {HTMLParagraphElement|null} */
    let clearLine = null;
    /** @type {Map<string, { li: HTMLLIElement, a: HTMLAnchorElement, count: HTMLSpanElement }>} */
    const shown = new Map();

    function render() {
        const items = buildAttentionItems(reports);
        for (const [id, row] of shown) {
            if (!items.some(i => i.id === id)) { row.li.remove(); shown.delete(id); }
        }
        if (!items.length) {
            list?.remove(); head?.remove(); list = null; head = null;
            if (allClear(reports)) {
                if (!clearLine) {
                    clearLine = document.createElement('p');
                    clearLine.className = 'status-strip-line';
                    const tick = document.createElement('span');
                    tick.setAttribute('aria-hidden', 'true');
                    tick.textContent = '✓';
                    clearLine.append(tick, ` ${ALL_CLEAR_LINE}`);
                    host.append(clearLine);
                }
                host.setAttribute('data-tone', 'all-set');
            } else { clearLine?.remove(); clearLine = null; }
            return;
        }
        clearLine?.remove(); clearLine = null;

        if (!list) {
            head = document.createElement('h2');
            head.className = 'status-strip-line';
            const glyph = document.createElement('span');
            glyph.setAttribute('aria-hidden', 'true');
            glyph.textContent = '⚠';
            head.append(glyph, ' Needs attention');
            list = document.createElement('ul');
            list.className = 'attn-items';
            list.setAttribute('role', 'list');
            host.append(head, list);
        }

        /** @type {{ li: HTMLLIElement }|null} */ let prev = null;
        for (const item of items) {
            let row = shown.get(item.id);
            if (!row) {
                const li = document.createElement('li');
                const a = document.createElement('a');
                a.className = 'attn-item';
                a.href = item.hash;
                const icon = document.createElement('span');
                icon.setAttribute('aria-hidden', 'true');
                icon.textContent = item.emoji;
                const count = document.createElement('span');
                // The strip's own count class, not the Error Log header's `errorlog-count-chip`: a shared name would
                // tie the two looks.
                count.className = 'card-year-chip attn-count';
                a.append(icon, ` ${item.short} `, count);
                li.append(a);
                list.insertBefore(li, prev ? prev.li.nextSibling : list.firstChild);
                row = { li, a, count };
                shown.set(item.id, row);
            }
            // The pill echoes the target card's header, so what you tap looks like where you land.
            row.a.setAttribute('aria-label', item.text);
            row.count.textContent = item.badge;
            // A failed check is not a count, so it does not wear the count's alarm colour.
            row.count.classList.toggle('attn-count--unchecked', item.unchecked);
            prev = row;
        }
        host.setAttribute('data-tone', 'todo');
    }

    return {
        report(id, count, extra = {}) {
            if (!(id in ATTENTION_CATALOGUE)) {
                throw new Error(`[attention] unknown id "${id}" — add it to ATTENTION_CATALOGUE`);
            }
            reports[id] = { count, truncated: !!extra.truncated };
            render();
        },
        /**
         * Back to UNKNOWN: a card whose RELOAD failed withdraws a count it can no longer stand behind.
         * @param {string} id
         */
        withdraw(id) {
            delete reports[id];
            render();
        },
        /**
         * A load that FAILED, said out loud. Only the reset queue uses it (owner decision — the header); every other
         * card's failure withdraws.
         * @param {string} id
         */
        unchecked(id) {
            if (!(id in ATTENTION_CATALOGUE)) {
                throw new Error(`[attention] unknown id "${id}" — add it to ATTENTION_CATALOGUE`);
            }
            reports[id] = { count: 0, unchecked: true };
            render();
        },
    };
}
