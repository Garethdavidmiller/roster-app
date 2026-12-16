// @ts-check
/**
 * operations-attention.js — the "Needs attention" strip at the top of operations.html.
 *
 * Operations is a dozen cards, most collapsed. The strip is an INDEX OF EXCEPTIONAL STATES, and its whole
 * design is three refusals:
 *
 *  - IT RUNS NO READS. Every count arrives from the card that owns the data, via `report()`, on
 *    the same load the card paints from — a parallel query set here could disagree with the card
 *    it points at, and an index that contradicts its target is worse than none.
 *  - IT IS QUIET WHEN CLEAN, AND ONLY WHEN IT KNOWS. Once EVERY item has reported a definite zero, one
 *    green band says nothing needs attention (owner, 27 Nov 2026: the admin should not have to open
 *    the cards to learn there is no job). Until every item has answered — a card still loading, one
 *    that failed and reports nothing, a withdrawn count — the strip is absent: it only ever claims
 *    what it has been told, and a failed load is never a reassuring zero (`allClear`). ONE exception,
 *    the owner's: a reset queue that could not be read says "couldn't check" (`unchecked()`). Its
 *    card stays closed, so an absent item reads exactly like "nothing outstanding" — and a member
 *    waiting on a reset is the one backlog the admin cannot infer from anywhere else.
 *  - IT OWNS NO NAVIGATION. Items are plain hash anchors into the page's existing deep-link
 *    machinery (DEEP_LINK_CARDS — the same route the reset-request push notification takes), plus
 *    an `onJump` callback so a repeat tap still opens and scrolls when the hash has not changed.
 *
 * The CATALOGUE is the one declaration of what can need attention. `report()` THROWS on an id it does not
 * know: a typo'd id silently reporting into the void would be an exceptional state that never surfaces
 * anywhere, which is this feature's own failure mode.
 *
 * Pure half (`buildAttentionItems`) tested by operations-attention.test.mjs (test:hygiene); the wiring — real
 * card loads feeding the strip in a real browser — by e2e/operations.spec.js.
 */

/**
 * What can need attention, in display order. `after` is what the item's name says AFTER its count
 * ("waiting", "members"), or nothing; `truncated` (errors only) means the card's own query cap hid
 * entries it could not read, so the number honestly becomes a floor — "2+", or "more to load" when none of
 * the entries shown is an error (`attentionBadge`) — and
 * the strip must not understate a backlog its target card states.
 */
export const ATTENTION_CATALOGUE = /** @type {const} */ ({
    resets: {
        emoji: '🙋',
        hash: '#reset-requests',
        short: 'Password resets',
        after: () => 'waiting',
    },
    // Grouped BY REMEDY, not by cause: everything in `accountSetup` — no account, a
    // disabled one, a claim that was never applied — is fixed by pressing Set up accounts, so it is
    // one item. A leaver still able to sign in needs the separate confirmed disable sweep, so it is
    // its own. Splitting by cause would make the admin do that mapping; splitting by button does not.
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
    // NOT HERE, deliberately: members with no work email. A missing login is a mistake; a missing work email
    // may be a CHOICE — members add their own in Settings, and it buys nothing today beyond a future
    // self-service recovery route (SECURITY_RELEASE_PLAN track C2). It is also a COVERAGE figure, normally
    // non-zero, and a count that is always there becomes furniture — how an exceptions index stops being
    // read. Its home is the Account status card's own summary line ("38/51 work email").
    errors: {
        emoji: '🐛',
        hash: '#error-log',
        short: 'Unresolved errors',
        after: () => '',
    },
});

/**
 * The ONE spelling of a count, worn by the strip's badge AND the Error Log's header chip, so the two cannot
 * disagree. With `truncated` the card's query cap hid entries it could not read, so the count is a FLOOR and
 * says "+" — the count of real errors, never the cap: the cap is shared with slow-save diagnostics, which are
 * listed and never counted (client-errors.js).
 *
 * NONE SEEN, MORE NOT LOADED, IS SAID IN WORDS: "more to load" (owner, 16 Dec 2026 — O2). "0+" was honest and
 * unreadable: a zero with a plus reads as a typo, not as "none of the entries shown is an error, and the ones
 * not loaded may be". It stays an item, because absence would read as nothing to do. The Error Log's chip
 * shows nothing then (`errorChipText`, operations-errors.js): a count chip is for counts, and the card's own
 * truncation note says the rest. Empty means known clean: the chip's `:empty` hides it and the strip renders
 * no item.
 * @param {number} count @param {boolean} [truncated]
 * @returns {string}
 */
export function attentionBadge(count, truncated = false) {
    if (truncated) return count > 0 ? `${count}+` : MORE_TO_LOAD;
    return count > 0 ? String(count) : '';
}

/** A cut list with no error among the entries shown (`attentionBadge`). */
const MORE_TO_LOAD = 'more to load';

/**
 * The pure decision: which items render, in catalogue order, saying what. `short` + `badge` are the visual
 * pill (the card-header echo — "Password resets ‹2›", where the badge matches the count chip on the card the
 * item opens), and `text`, the accessible name, is BUILT FROM THEM — "Password resets: 2 waiting" — so a
 * voice user can say what they read (WCAG 2.5.3 Label in Name; axe checks it). `badge` is `attentionBadge`,
 * so a truncated backlog reads as the floor it is — the strip must never understate a backlog its target card
 * states.
 * An `unchecked` report renders as "couldn't check" in place of a count: a load that FAILED, said out loud
 * (`unchecked()` below), which is not the same thing as a count of none.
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
        if (!badge) continue;                                // known clean — nothing to index
        const after = entry.after(r.count);
        out.push({
            id, hash: entry.hash, emoji: entry.emoji, short: entry.short, badge,
            text: `${entry.short}: ${badge}${after ? ` ${after}` : ''}`, unchecked: false,
        });
    }
    return out;
}

/**
 * Has EVERY item answered, with nothing to show? Only then may the strip say so. An item not yet
 * reported (still loading, failed, withdrawn) or one that could not be checked is not a zero.
 * @param {Record<string, {count: number, truncated?: boolean, unchecked?: boolean}>} reports
 * @returns {boolean}
 */
export function allClear(reports) {
    // An unchecked report needs no clause of its own: `buildAttentionItems` lists every one as an item.
    return Object.keys(ATTENTION_CATALOGUE).every(id => reports[id])
        && buildAttentionItems(reports).length === 0;
}

/** What the strip says once every item has answered with nothing to do. */
const ALL_CLEAR_LINE = 'Nothing needs your attention';

/**
 * The Staff Login Accounts card's two items, reported from ONE answer of its audit — or withdrawn
 * together when a check could not answer.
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

/** What a failed check says in place of a count — in the pill and in its accessible name alike. */
const UNCHECKED = 'couldn’t check';

/**
 * Wire the strip. Renders into `container`, kept `hidden` until an item exists or every item has reported zero
 * (`allClear`), when it shows the one all-clear line, `ALL_CLEAR_LINE`, on the green band.
 *
 * @param {{container: HTMLElement|null, onJump?: (hash: string) => void}} cfg
 * @returns {{report: (id: string, count: number, extra?: {truncated?: boolean}) => void, withdraw: (id: string) => void, unchecked: (id: string) => void}}
 */
export function createAttentionStrip({ container, onJump }) {
    /** @type {Record<string, {count: number, truncated?: boolean, unchecked?: boolean}>} */
    const reports = {};
    if (!container) return { report: () => {}, withdraw: () => {}, unchecked: () => {} };
    // Re-bound after the guard so the closures below see a non-null type (narrowing does not
    // survive into a nested function).
    const host = container;

    host.addEventListener('click', (e) => {
        const a = /** @type {HTMLElement|null} */ (/** @type {Element} */ (e.target).closest('a[href^="#"]'));
        // The anchor's default sets the hash, which operations-app.js follows (re-reading the card) and
        // then takes back off the history, so a tap leaves nothing for Back to step through. The
        // callback opens the card at once whatever the page does with the hash: this module owns no
        // navigation, and a page that kept the hash would fire no hashchange for a second tap.
        if (a) onJump?.(a.getAttribute('href') || '');
    });

    // UPDATED IN PLACE, never rebuilt. Reports keep arriving — four over the first seconds, another on every
    // return to the tab — and a rebuild destroyed the link a keyboard user had tabbed to. So the heading and
    // list are made once, an item's link is kept for as long as its item is shown and only its words change,
    // and a new item is INSERTED in catalogue order: an existing link is never moved, because moving a node
    // drops its focus as surely as removing it.
    /** @type {HTMLUListElement|null} */ let list = null;
    /** @type {HTMLHeadingElement|null} */ let head = null;
    /** The all-clear line shown once every item has answered with nothing to do. @type {HTMLParagraphElement|null} */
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
                host.hidden = false;
            } else { clearLine?.remove(); clearLine = null; host.hidden = true; }
            return;
        }
        clearLine?.remove(); clearLine = null;

        if (!list) {
            // The strip's line, in its amber tone (the shared status strip, as Settings' summary).
            head = document.createElement('h2');
            head.className = 'status-strip-line';
            const glyph = document.createElement('span');
            glyph.setAttribute('aria-hidden', 'true');
            glyph.textContent = '⚠';
            head.append(glyph, ' Needs attention');
            list = document.createElement('ul');
            list.className = 'attn-items';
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
                // The strip's own count class, not the Error Log header's `errorlog-count-chip`: the strip's look is
                // `#attentionStrip .attn-count` (Satin's block, operations-reports.css), and a shared name tied the two.
                count.className = 'card-year-chip attn-count';
                a.append(icon, ` ${item.short} `, count);
                li.append(a);
                list.insertBefore(li, prev ? prev.li.nextSibling : list.firstChild);
                row = { li, a, count };
                shown.set(item.id, row);
            }
            // The pill shows the card-header ECHO (emoji · name · the same count chip the target
            // card's header wears), so what you tap looks like where you land; its accessible name
            // leads with those same words and then says what the count is of.
            row.a.setAttribute('aria-label', item.text);
            row.count.textContent = item.badge;
            // A failed check is not a count, so it does not wear the count's alarm colour.
            row.count.classList.toggle('attn-count--unchecked', item.unchecked);
            prev = row;
        }
        host.setAttribute('data-tone', 'todo');
        host.hidden = false;
    }

    return {
        report(id, count, extra = {}) {
            if (!(id in ATTENTION_CATALOGUE)) {
                // A typo here would silently un-index an exceptional state for ever — fail loudly
                // in the first test that runs it instead.
                throw new Error(`[attention] unknown id "${id}" — add it to ATTENTION_CATALOGUE`);
            }
            reports[id] = { count, truncated: !!extra.truncated };
            render();
        },
        /**
         * Back to UNKNOWN: a card whose RELOAD failed withdraws what it reported before, rather than leaving
         * a count it can no longer stand behind. Not a zero — a failed load claims nothing either way (the
         * header).
         * @param {string} id
         */
        withdraw(id) {
            delete reports[id];
            render();
        },
        /**
         * A load that FAILED, said out loud: the item stays on the strip and reads "couldn't
         * check". Only the reset queue uses it (owner, 10 Nov 2026 — see the header); every other
         * card's failure still withdraws.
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
