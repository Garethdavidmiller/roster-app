// @ts-check
/**
 * guide-search.js — the PURE rules of cross-guide search: how a query becomes tokens, how tokens match the
 * generated index, and what a result is allowed to say.
 *
 * Five guides answer overlapping questions ("someone has a Network Railcard", "can FIP reach Eurostar?"), and
 * a member usually knows the TERM, not which guide owns it. Search answers that only if three rules hold,
 * each easy for an innocent edit to break:
 *
 *   1. EVIDENCE STATE PASSES THROUGH UNTOUCHED. A guide claim can be provisional — a source
 *      conflict, an unread source (draft), an unconfirmed claim — and the guides keep those states
 *      distinct (guide-sources.test.mjs pins the marker vocabulary). A result that flattened
 *      "⚠ source conflict" into an ordinary row would launder doubt the page itself declares, as
 *      somebody decides at a gateline. Results carry the index's evidence list VERBATIM — never
 *      summarised into a worst state, never dropped under a display cap.
 *   2. ONE TOKENISER, SHARED. The index's extractor (scripts/guide-index-lib.mjs, which
 *      scripts/generate-guide-index.mjs runs) imports `tokeniseText` from HERE: tokenised differently, a term would be in the index and unfindable
 *      by the box, with nothing failing anywhere.
 *   3. A CARD BEATS ITS OWN SECTION. Cards (a railcard, a rover, a country) sit inside an h2 section
 *      the index also carries, so both match; the section row is the vaguer answer and buries the
 *      card rows. When a result's id is another result's parent, the parent is dropped.
 *
 * Matching is AND across tokens, with the LAST token a prefix — the query is usually mid-keystroke ("euro" →
 * Eurostar). Title hits outrank body hits; ties keep index order, which is the guides' own editorial order.
 *
 * Pure — no DOM, no imports. Tested by guide-search.test.mjs (test:hygiene); the index is pinned to the guide
 * HTML by guide-index-parity.test.mjs.
 */

/** Minimum characters for a token. One-letter fragments match half the corpus and rank noise. */
const MIN_TOKEN_LEN = 2;

/**
 * Letters whose mark is PART of the letter — a stroke or a ligature — so NFKD leaves them whole and the
 * accent strip cannot reach them ("Łódź" read as "odz", "København" as "benhavn"). Lower-case only, because
 * the text is lower-cased first.
 * @type {Readonly<Record<string, string>>}
 */
const WHOLE_LETTERS = Object.freeze({ 'ł': 'l', 'đ': 'd', 'ø': 'o', 'æ': 'ae', 'œ': 'oe', 'ß': 'ss' });

/**
 * The WORDS of a text: lower-case, fold the whole letters above, strip accents, split on anything that is
 * not a letter or digit. Every word, one letter included, in order. The FIP guide's country finder reads a
 * card and a query with this (fip-guide.js), where the first keystroke must already filter, so the drawer
 * and the finder fold one way because there is one fold.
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
 * `foldWords`, less short fragments, deduped. The ONE tokeniser — the generator imports this; see rule
 * 2 above.
 * @param {string} text
 * @returns {string[]} unique tokens, first-seen order
 */
export function tokeniseText(text) {
    return [...new Set(foldWords(text).filter(w => w.length >= MIN_TOKEN_LEN))];
}

/**
 * @typedef {object} GuideIndexUnit
 * @property {string} page  guide filename, e.g. "railcard-guide.html"
 * @property {string} id    anchor id within the page
 * @property {string} t     display title
 * @property {string} tt    title tokens, space-joined
 * @property {string} k     body tokens, space-joined
 * @property {string[]} e   provisional evidence states declared by the page ([] when none)
 * @property {string[]} [c] the states in `e` declared ONLY by a claim-level marker — one rule in a card, not the card
 *                          (scripts/guide-index-lib.mjs → CLAIM_MARKERS); absent or [] when none
 * @property {string|null} p enclosing section id, for parent suppression
 */

/**
 * A heading's own leading emoji — a flag (two regional indicators) or a pictograph with its variation
 * selector, skin tone or joined parts. A result row already leads with its GUIDE's emoji, so a second
 * one read "🇪🇺 📋 Can International Rail book it?" (28 Nov 2026); the guide page keeps its own.
 */
const LEADING_EMOJI = /^(?:\p{Regional_Indicator}{2}|\p{Extended_Pictographic}(?:\uFE0F|\p{Emoji_Modifier}|\u200D\p{Extended_Pictographic}\uFE0F?)*)\s*/u;

/**
 * @typedef {object} GuideSearchResult
 * @property {string} page
 * @property {string} id
 * @property {string} title     the heading's words, its own leading emoji left out (LEADING_EMOJI)
 * @property {string[]} evidence  verbatim from the index — see rule 1 in the header
 * @property {string[]} claim     the index's `c`, verbatim: which of those states belong to one claim, not the whole unit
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

    /** @type {(GuideSearchResult & {p: string|null, order: number})[]} */
    const hits = [];
    index.forEach((unit, order) => {
        const titleTokens = (unit.tt || '').split(' ');
        const bodyTokens  = (unit.k  || '').split(' ');
        let score = 0;
        for (let i = 0; i < qTokens.length; i++) {
            const q = qTokens[i];
            const isLast = i === qTokens.length - 1;
            const inTitle = isLast ? titleTokens.some(t => t.startsWith(q)) : titleTokens.includes(q);
            const inBody  = isLast ? bodyTokens.some(t => t.startsWith(q))  : bodyTokens.includes(q);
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

    // A card beats its own section (rule 3): drop any hit that is the PARENT of another hit.
    const hitIds = new Set(hits.map(h => `${h.page}|${h.id}`));
    const kept = hits.filter(h => !hits.some(o => o.p && o.page === h.page && o.p === h.id && hitIds.has(`${o.page}|${o.id}`)));

    kept.sort((a, b) => b.score - a.score || a.order - b.order);
    return kept.slice(0, limit).map(({ p: _p, order: _o, ...r }) => r);
}
