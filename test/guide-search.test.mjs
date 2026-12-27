// @ts-check
// @lane hygiene
/**
 * guide-search.test.mjs — the pure cross-guide search rules, organised by what a wrong answer
 * COSTS at the gateline or in the mess room:
 *
 *  - LAUNDERED DOUBT is the dangerous direction: a provisional state the page declares (conflict /
 *    draft / unconfirmed) dropped or merged on the way to a result row, so a claim the guide
 *    itself refuses to certify reads like settled fact. Every evidence case pins the list
 *    VERBATIM — order, count, and content.
 *  - AN UNFINDABLE ANSWER is the quiet failure: the tokeniser folding differently than the index
 *    was built with, or AND-semantics refusing a query one keystroke early.
 *  - A DOUBLED ANSWER is the noisy one: a card and its own section both returned for one question.
 *
 * Runs in test:hygiene — no DOM, no mocks. The INDEX side is guide-index-parity.test.mjs.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { foldWords, tokeniseText, searchGuideIndex, ALSO_MEANS } from '../guide-search.js';

/** Small hand-built index — shapes mirror the generator's output exactly. */
const UNIT = (over) => ({ page: 'railcard-guide.html', id: 'x', t: 'X', tt: '', k: '', e: [], p: null, ...over });
const IDX = [
    UNIT({ id: 'rc-cards', t: 'The railcards', tt: 'the railcards', k: 'annual gold veterans network discount' }),
    UNIT({ id: 'rc-gold', t: 'Annual Gold Card', tt: 'annual gold card', k: 'season ticket discount first class', p: 'rc-cards' }),
    UNIT({ id: 'rc-network', t: 'Network Railcard', tt: 'network railcard', k: 'minimum fare morning', p: 'rc-cards' }),
    UNIT({ page: 'rangers-guide.html', id: 'rr-thames', t: 'Thames Rover — 7 Day', tt: 'thames rover day',
        k: 'reading oxford operator geography', e: ['conflict'], p: 'rr-elsewhere' }),
    UNIT({ page: 'rangers-guide.html', id: 'rr-elsewhere', t: 'Valid elsewhere', tt: 'valid elsewhere', k: 'thames rover reading oxford' }),
    UNIT({ page: 'fip-guide.html', id: 'country-fr', t: '🇫🇷 France', tt: 'france', k: 'eurostar sncf paris coupon', e: ['draft', 'unconfirmed'] }),
];

test('tokeniser: case, punctuation and accents fold; short fragments drop; order and dedupe hold', () => {
    assert.deepEqual(tokeniseText('Thames Rover — 7 Day (Rover!)'), ['thames', 'rover', 'day']);
    assert.deepEqual(tokeniseText('Génève, café'), ['geneve', 'cafe']);
    assert.deepEqual(tokeniseText('a I x'), []);
    assert.deepEqual(tokeniseText(''), []);
    // @ts-expect-error non-string input is a caller bug the search box can still produce
    assert.deepEqual(tokeniseText(null), []);
});

// Whole-app review, Nov 2026: NFKD takes an ACCENT off its letter, but a stroke or a ligature IS the
// letter, so Ł and ø survived the fold, split their words, and "lodz", "kobenhavn" and "LKA" — the
// names typed on a UK keyboard — found nothing. These are the guides' own words.
test('tokeniser: a stroke or a ligature folds to the letters a UK keyboard types', () => {
    assert.deepEqual(tokeniseText('Øresundståg København ŁKA KMŁ Łódź Słoneczny'),
        ['oresundstag', 'kobenhavn', 'lka', 'kml', 'lodz', 'sloneczny']);
    assert.deepEqual(tokeniseText('Đakovo Straße Æbeltoft Œuvre'), ['dakovo', 'strasse', 'aebeltoft', 'oeuvre']);
});

// The FIP guide's country finder folds with `foldWords`, the tokeniser's own first step (fip-guide.js imports
// it), so it cannot fold a letter differently from the drawer. What it must keep that the tokeniser drops is a
// one-letter word: the finder filters on the first keystroke ("f" → France, Finland).
test('foldWords is the tokeniser before it drops short and repeated words, and keeps a one-letter word', () => {
    const words = 'Øresundståg København ŁKA KMŁ Łódź Đakovo Straße Æbeltoft Œuvre ÖBB MÁV Kraków Société ČD ℹ️ 100 km f km';
    assert.deepEqual([...new Set(foldWords(words).filter(w => w.length >= 2))], tokeniseText(words));
    assert.deepEqual(foldWords('F'), ['f']);
    assert.deepEqual(tokeniseText('F'), []);
});

test('every query token must match — one alien token refuses the unit (AND, not OR)', () => {
    assert.equal(searchGuideIndex(IDX, 'gold zzz').length, 0);
    assert.ok(searchGuideIndex(IDX, 'gold').some(r => r.id === 'rc-gold'));
});

test('the LAST token is a prefix — a mid-keystroke query already finds its answer', () => {
    assert.ok(searchGuideIndex(IDX, 'euro').some(r => r.id === 'country-fr'));
    // …but NON-last tokens are exact: "euro gold" must not treat "euro" as a prefix of anything
    assert.equal(searchGuideIndex(IDX, 'euro france').filter(r => r.id === 'country-fr').length, 0);
});

test('title hits outrank body hits — even when the body hit comes first in the index', () => {
    // NOT `IDX` (test audit, 7 Nov 2026). There the body hit for "network" is `rc-cards`, the title
    // hit's own PARENT, so suppression removed it and this test passed with the title weighting
    // deleted. Here the body hit is nobody's parent and sits FIRST, so index order — the tie-break —
    // would put it on top: only the weighting can lift the card above it.
    const idx = [
        UNIT({ id: 'rc-intro', t: 'Railcards at the gateline', tt: 'railcards at the gateline', k: 'network discount morning' }),
        UNIT({ id: 'rc-network', t: 'Network Railcard', tt: 'network railcard', k: 'minimum fare' }),
    ];
    assert.deepEqual(searchGuideIndex(idx, 'network').map(r => r.id), ['rc-network', 'rc-intro']);
    // …and the two units really are different answers: the card is refused a word it does not carry.
    assert.deepEqual(searchGuideIndex(idx, 'network discount').map(r => r.id), ['rc-intro'],
        'AND across tokens: the card does not say "discount" anywhere');
});

test('a card beats its own section: the parent row is dropped when both match', () => {
    const ids = searchGuideIndex(IDX, 'gold').map(r => r.id);
    assert.ok(ids.includes('rc-gold'));
    assert.ok(!ids.includes('rc-cards'), 'the section that merely contains the card must not double the answer');
});

test('parent suppression is per PAGE — a same-named id in another guide is not anybody\'s parent', () => {
    const idx = [
        UNIT({ id: 'shared', t: 'Gold section', tt: 'gold section' }),
        UNIT({ page: 'fip-guide.html', id: 'card', t: 'Gold thing', tt: 'gold thing', p: 'shared' }),
    ];
    // fip's card names a parent id that exists in ANOTHER page; the railcard section must survive.
    assert.equal(searchGuideIndex(idx, 'gold').length, 2);
});

test('evidence passes through VERBATIM — never merged, never dropped, never reordered', () => {
    const thames = searchGuideIndex(IDX, 'thames rover').find(r => r.id === 'rr-thames');
    assert.deepEqual(thames?.evidence, ['conflict']);
    const fr = searchGuideIndex(IDX, 'france').find(r => r.id === 'country-fr');
    assert.deepEqual(fr?.evidence, ['draft', 'unconfirmed'], 'two states stay two states');
    // and a result mutation cannot reach back into the index
    fr?.evidence.push('tampered');
    assert.deepEqual(IDX[5].e, ['draft', 'unconfirmed']);
});

test('no tokens (empty, whitespace, all-short) → no results, no throw', () => {
    assert.deepEqual(searchGuideIndex(IDX, ''), []);
    assert.deepEqual(searchGuideIndex(IDX, '  ! '), []);
    assert.deepEqual(searchGuideIndex(/** @type {any} */ (null), 'gold'), []);
});

// The guides audit, 27 Dec 2026: "sick" and "logout" found nothing, because the guides keep to the app's words.
test('a colleague’s own word finds what the guides call something else', async () => {
    const { GUIDE_INDEX } = await import('../guide-index.js');
    const found = (/** @type {string} */ q) => searchGuideIndex(GUIDE_INDEX, q).map(r => r.title);
    for (const q of ['sick', 'sic', 'off sick', 'bereavement']) assert.equal(found(q)[0], 'Leave & absence', q);
    for (const q of ['log in', 'logout', 'locked out', 'forgot password', 'recovery code']) assert.ok(found(q).includes('Signing in'), q);
    const words = new Set(GUIDE_INDEX.flatMap(u => `${u.tt} ${u.k}`.split(' ')));
    for (const [typed, means] of Object.entries(ALSO_MEANS)) {
        assert.ok(found(typed).length, `"${typed}" still finds nothing`);
        for (const w of means.split(' ')) assert.ok(words.has(w), `no guide says "${w}"`);
    }
    assert.deepEqual(found('sick zebra'), [], 'every word typed still has to be met');
});

test('limit caps results after suppression, not before', () => {
    // The old fixture had no parents at all, so it could not tell the two orders apart (test audit,
    // 7 Nov 2026): capping first passed it. Here five SECTIONS come first in the index, each the parent
    // of a card that also matches. Capped before suppression, the five places go to the sections,
    // suppression then drops all five, and the member is told nothing matched.
    const sections = Array.from({ length: 5 }, (_, i) => UNIT({ id: `s${i}`, t: `Section ${i}`, tt: `section s${i}x`, k: 'gold' }));
    const cards = Array.from({ length: 5 }, (_, i) => UNIT({ id: `c${i}`, t: `Gold card ${i}`, tt: `gold card c${i}x`, p: `s${i}` }));
    assert.deepEqual(searchGuideIndex([...sections, ...cards], 'gold', { limit: 5 }).map(r => r.id),
        ['c0', 'c1', 'c2', 'c3', 'c4']);
    const many = Array.from({ length: 20 }, (_, i) => UNIT({ id: `u${i}`, t: `Gold ${i}`, tt: `gold u${i}x` }));
    assert.equal(searchGuideIndex(many, 'gold', { limit: 5 }).length, 5);
});

test('the limit keeps the BEST results, not the first ones in the index', () => {
    // Six body mentions come before the one card titled with the word. Capped before ranking, the
    // twelve shown on the real index lose their best answer whenever it sits late in the guides.
    const body = Array.from({ length: 6 }, (_, i) => UNIT({ id: `b${i}`, t: `Body ${i}`, tt: `body b${i}x`, k: 'gold' }));
    const r = searchGuideIndex([...body, UNIT({ id: 'gold-card', t: 'Gold Card', tt: 'gold card' })], 'gold', { limit: 5 });
    assert.equal(r.length, 5);
    assert.equal(r[0].id, 'gold-card', 'the title hit is ranked first, and is not cut by the limit');
    assert.deepEqual(r.slice(1).map(x => x.id), ['b0', 'b1', 'b2', 'b3'], 'ties keep index order');
});

// A result row already leads with its GUIDE's emoji (nav-guide-search.js), so a heading's own read twice:
// "🇪🇺 📋 Can International Rail book it?" (28 Nov 2026). Run over the REAL index, so every leading emoji the
// guides ship — a flag, a pictograph with its variation selector — is covered, not only the fixture's.
test('a result title leaves out its heading\'s leading emoji — the row leads with the guide\'s', async () => {
    const { GUIDE_INDEX } = await import('../guide-index.js');
    assert.equal(searchGuideIndex(IDX, 'france')[0].title, 'France');
    const titles = (/** @type {string} */ q) => searchGuideIndex(GUIDE_INDEX, q, { limit: 50 }).map(r => r.title);
    assert.ok(titles('international rail').includes('Can International Rail book it? Country by country'));
    assert.ok(titles('lithuania').includes('Lithuania'));
    assert.ok(titles('stena').some(t => t.startsWith('Stena Line')), 'a ferry heading (⛴️ with its selector) loses its emoji');
    const startsWithEmoji = /^[\p{Extended_Pictographic}\p{Regional_Indicator}️]/u;
    const leading = GUIDE_INDEX.filter(u => startsWithEmoji.test(u.t));
    assert.ok(leading.length >= 30, 'the index has headings that lead with an emoji, or this test proves nothing');
    for (const u of leading) {
        const hit = searchGuideIndex([u], u.tt.split(' ')[0] || 'x')[0];
        assert.ok(hit && !startsWithEmoji.test(hit.title) && hit.title.trim() === hit.title, `"${u.t}" → "${hit?.title}"`);
    }
});

// ONE RULE IN CONFLICT IS NOT A PRODUCT IN CONFLICT (rangers audit O3, 16 Dec 2026). The index says which states a unit
// declares only through a claim-level marker (`c`); the result carries it verbatim beside the evidence, which it changes
// in nothing — rule 1 still holds.
test('a claim-level state passes through as `claim`, and the evidence is untouched by it', () => {
    const idx = [UNIT({ page: 'rangers-guide.html', id: 'rr-shakespeare', t: 'Shakespeare Explorer', tt: 'shakespeare explorer',
        e: ['conflict'], c: ['conflict'] }), UNIT({ id: 'rc-gold', t: 'Gold', tt: 'gold', e: ['conflict'] })];
    const [r] = searchGuideIndex(idx, 'shakespeare');
    assert.deepEqual(r.evidence, ['conflict']);
    assert.deepEqual(r.claim, ['conflict']);
    assert.deepEqual(searchGuideIndex(idx, 'gold')[0].claim, [], 'a unit with no `c` (an older index, a card marker) has none');
    r.claim.push('tampered');
    assert.deepEqual(idx[0].c, ['conflict'], 'a result cannot reach back into the index');
});

// THE COUNT IS THE WHOLE COUNT (guides check, 16 Dec 2026). The drawer draws eight rows, and said "8 matches" for any query
// with more — read out through the live region as the whole answer.
test('the drawer\'s count says how many of how many when the rows are capped', async () => {
    const { searchStatusText } = await import('../nav-guide-search.js');
    assert.equal(searchStatusText(0, 0), 'No matches in the guides — try a different word');
    assert.equal(searchStatusText(1, 1), '1 match');
    assert.equal(searchStatusText(3, 3), '3 matches');
    assert.equal(searchStatusText(8, 23), '8 of 23 matches');
    assert.equal(searchStatusText(8, 8), '8 matches');
});
