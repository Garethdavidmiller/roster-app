// @ts-check
/**
 * guide-search.js — the PURE rules of cross-guide search: how a query becomes tokens, how tokens match the
 * generated index, and what a result is allowed to say.
 *
 * A member usually knows the TERM, not which of five guides owns it. Three rules must hold:
 *
 *   1. EVIDENCE STATE PASSES THROUGH UNTOUCHED. A guide claim can be provisional (a source conflict, a draft, an
 *      unconfirmed claim), and a result that flattened "⚠ source conflict" into an ordinary row would launder doubt the
 *      page declares, as somebody decides at a gateline. Results carry the index's evidence list VERBATIM — never
 *      summarised into a worst state, never dropped under a display cap.
 *   2. ONE TOKENISER, SHARED. The index's extractor (scripts/guide-index-lib.mjs) imports `tokeniseText` from HERE:
 *      tokenised differently, a term would be in the index and unfindable, with nothing failing.
 *   3. A CARD BEATS ITS OWN SECTION. Both are in the index and both match; the section row is the vaguer answer, so
 *      when a result's id is another result's parent, the parent is dropped.
 *
 * Matching is AND across tokens, with the LAST token a prefix, as the query is usually mid-keystroke. Title hits
 * outrank body hits; ties keep index order, the guides' own editorial order.
 *
 * Pure — no DOM, no imports. Tests: guide-search.test.mjs, guide-index-parity.test.mjs.
 */

/** Minimum characters for a token: one-letter fragments match half the corpus. */
const MIN_TOKEN_LEN = 2;

/**
 * Letters whose mark is PART of the letter, which NFKD leaves whole ("Łódź" would read as "odz"). Lower-case only, as
 * the text is lower-cased first.
 * @type {Readonly<Record<string, string>>}
 */
const WHOLE_LETTERS = Object.freeze({ 'ł': 'l', 'đ': 'd', 'ø': 'o', 'æ': 'ae', 'œ': 'oe', 'ß': 'ss' });

/**
 * The WORDS of a text: lower-case, accents and whole letters folded, split on anything not a letter or digit. Every
 * word, one letter included, in order: the FIP guide's country finder uses it, and must filter at once.
 * @param {string} text
 * @returns {string[]}
 */
export function foldWords(text) {
    if (typeof text !== 'string' || !text) return [];
    return text.toLowerCase().replace(/[łđøæœß]/g, c => WHOLE_LETTERS[c])
        .normalize('NFKD').replace(/[\u0300-\u036f]/g, '')
        .split(/[^a-z0-9]+/).filter(Boolean);
}

/**
 * `foldWords`, less short fragments, deduped, in first-seen order. The ONE tokeniser (rule 2).
 * @param {string} text
 * @returns {string[]}
 */
export function tokeniseText(text) {
    return [...new Set(foldWords(text).filter(w => w.length >= MIN_TOKEN_LEN))];
}

/**
 * WHAT A COLLEAGUE TYPES → THE GUIDES' OWN WORDS for it, tried as well as the word itself: "sick" and "logout" found
 * nothing (guides audit, 27 Dec 2026). The guides stay in the app's words; every word of an answer must be there.
 * @type {Readonly<Record<string, string>>}
 */
export const ALSO_MEANS = Object.freeze({
    sick: 'absence', sickness: 'absence', ill: 'absence', illness: 'absence', poorly: 'absence', bereavement: 'absence',
    log: 'sign', logout: 'sign out', logoff: 'sign out', signout: 'sign out', signin: 'sign in', locked: 'password', forgot: 'forgotten',
    recovery: 'code', alerts: 'notifications', wages: 'pay', edit: 'change', mutual: 'swap', exchange: 'swap', nights: 'night', rota: 'roster', ytd: 'year date',
});

/** What a typed word may match: itself, and what it also means, looked up by its start from three letters while it is still
 *  being typed. @param {string} q @param {boolean} isLast @returns {string[][]} */
function readings(q, isLast) {
    const known = ALSO_MEANS[q] ? [q] : isLast && q.length > 2 ? Object.keys(ALSO_MEANS).filter(w => w.startsWith(q)) : [];
    return [[q], ...known.map(w => ALSO_MEANS[w].split(' '))];
}

/**
 * @typedef {object} GuideIndexUnit
 * @property {string} page  guide filename, e.g. "railcard-guide.html"
 * @property {string} id    anchor id within the page
 * @property {string} t     display title
 * @property {string} tt    title tokens, space-joined
 * @property {string} k     body tokens, space-joined
 * @property {string[]} e   provisional evidence states declared by the page ([] when none)
 * @property {string[]} [c] the states in `e` declared ONLY by a claim-level marker: one rule in a card, not the card
 *                          (scripts/guide-index-lib.mjs → CLAIM_MARKERS); absent or [] when none
 * @property {string|null} p enclosing section id, for parent suppression
 */

/**
 * A heading's own leading emoji: a flag or a pictograph, with any modifier. A result row already leads with its GUIDE's
 * emoji, so a second is dropped.
 */
const LEADING_EMOJI = /^(?:\p{Regional_Indicator}{2}|\p{Extended_Pictographic}(?:\uFE0F|\p{Emoji_Modifier}|\u200D\p{Extended_Pictographic}\uFE0F?)*)\s*/u;

/**
 * @typedef {object} GuideSearchResult
 * @property {string} page
 * @property {string} id
 * @property {string} title     the heading's words, without its leading emoji
 * @property {string[]} evidence  verbatim from the index (rule 1)
 * @property {string[]} claim     the index's `c`, verbatim: which of those states belong to one claim
 * @property {number} score
 */

/**
 * Search the generated index.
 *
 * @param {GuideIndexUnit[]} index
 * @param {string} query
 * @param {{limit?: number}} [opts]
 * @returns {GuideSearchResult[]} ranked, parent-suppressed, capped at limit
 */
export function searchGuideIndex(index, query, { limit = 12 } = {}) {
    const qTokens = tokeniseText(query);
    if (!qTokens.length || !Array.isArray(index)) return [];

    const words = qTokens.map((q, i) => readings(q, i === qTokens.length - 1));
    /** @type {(GuideSearchResult & {p: string|null, order: number})[]} */
    const hits = [];
    index.forEach((unit, order) => {
        const titleTokens = (unit.tt || '').split(' ');
        const bodyTokens  = (unit.k  || '').split(' ');
        let score = 0;
        for (let i = 0; i < qTokens.length; i++) {
            const isLast = i === qTokens.length - 1;
            // A prefix is for the word being typed; what it also means is a whole word.
            const has = (/** @type {string[]} */ tokens) => words[i].some((r, alt) => r.every(w => (isLast && !alt ? tokens.some(t => t.startsWith(w)) : tokens.includes(w))));
            const inTitle = has(titleTokens), inBody = has(bodyTokens);
            if (!inTitle && !inBody) { score = -1; break; }   // AND: one miss refuses the unit
            score += inTitle ? 3 : 1;
        }
        if (score < 0) return;
        hits.push({
            page: unit.page, id: unit.id, title: unit.t.replace(LEADING_EMOJI, ''),
            evidence: Array.isArray(unit.e) ? unit.e.slice() : [],
            claim: Array.isArray(unit.c) ? unit.c.slice() : [],
            score, p: unit.p ?? null, order,
        });
    });

    // Rule 3: drop any hit that is the PARENT of another hit.
    const kept = hits.filter(h => !hits.some(o => o.p && o.page === h.page && o.p === h.id));

    kept.sort((a, b) => b.score - a.score || a.order - b.order);
    return kept.slice(0, limit).map(({ p: _p, order: _o, ...r }) => r);
}
