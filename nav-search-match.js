// @ts-check
/**
 * nav-search-match.js — WHAT A TYPED WORD LEADS TO: the pure rules of the menu's search. A colleague types what they
 * want in their own words ("how do i change my password"); this says which screens, which parts of the guides, and
 * whether the app can simply ANSWER.
 *
 * ── THE RULES ──
 * 1. **THE LITTLE WORDS ARE NOT ASKED FOR.** "How do I change my password" is about "change" and "password". They are
 *    dropped (`FILLER`), for the guides too. While they are all there is ("how do i…") the question is not asked yet: only
 *    a guide's heading that says them ("What do I need?") or a word one of them starts ("can", cancel) is offered.
 * 2. **A SCREEN BY ITS NAME BEATS ONE BY AN EVERYDAY WORD**, and one named in full beats both. A tie keeps the menu's order.
 * 3. **A CARD BEATS ITS PAGE**, as a guide's card beats its section (guide-search.js, rule 3): the page is offered
 *    beside its own card only when the page was asked for by name.
 * 4. **NEVER A DEAD END, AND NEVER A SILENT GUESS.** Words that match nothing are tried as misspellings, then without
 *    the odd word out. Either way `said` tells the reader what was looked for instead.
 * 5. **AN ANSWER ONLY FOR A WHOLE WORD** the glossary has ("lieu" is Lieu day; "code" is not Tax code), or a date the app works out itself. The screens still follow:
 *    "RDW" may be somebody asking what it is or somebody with one to record.
 *
 * Pure: no DOM, no clock (`today` is handed in). Tests: nav-search-match.test.mjs.
 */

import { foldWords, searchGuideIndex } from './guide-search.js';
import { getPaydaysAndCutoffs } from './special-days.js';
import { formatISO } from './date-format.js';

/** Words that carry no subject. @type {ReadonlySet<string>} */
export const FILLER = new Set(('a an and any are am as at be been by can could did do does for from get getting give go going got had has have he her here him his how '
    + 'id if im in into is it its ive just let like look made me my need not of on or our please put see she should show so some someone somebody take tell than that the their them there these they '
    + 'this those to up us use using want was we were what whats when where which why will with would you your find open').split(' '));

const LITTLE = new Set([...FILLER].map(w => w.replace(/e$/, '')));

/** Asking what a word MEANS. */
const ASKS_MEANING = /\b(?:mean|means|meaning|define|definition|explain|stand for|stands for)\b|^\s*what(?:[’']?s| is| are)\s/i;
/** The words of the question, which are not its subject. */
const MEANING_WORDS = new Set(['mean', 'means', 'meaning', 'define', 'definition', 'explain', 'stand', 'stands']);

/**
 * The words a query is about.
 * @param {string} query
 * @returns {{ words: string[], asksMeaning: boolean, onlyFiller: boolean }}
 *   `onlyFiller`: nothing but little words so far (rule 1)
 */
export function readQuery(query) {
    const text = String(query ?? '');
    // Two words that are one thing: "in" and "out" are otherwise little words.
    const joined = text.replace(/\b(?:sign|log)(?:ing|ed)?[\s-]*(?:me )?(?:in|on)\b/gi, 'signin').replace(/\b(?:sign|log)(?:ing|ed)?[\s-]*(?:me )?(?:out|off)\b/gi, 'signout')
        .replace(/\bpay[\s-]+da(?:y|te)s?\b/gi, 'payday').replace(/\bcut[\s-]+offs?\b/gi, 'cutoff')
        // "When do I get paid" is payday. "When is HPP paid" is about HPP, whose own day it is not.
        .replace(/\bwhen\b(.*)\bpaid\b/gi, (said, between) => (foldWords(between).every(w => w.length < 2 || FILLER.has(w) || w === 'next' || w === 'last') ? 'payday' : said))
        .replace(/\bnot work(?:ing|s)?\b/gi, 'broken');
    const all = [...new Set(foldWords(joined).filter(w => w.length > 1))];
    const asksMeaning = ASKS_MEANING.test(text);
    const about = all.filter(w => !FILLER.has(w) && !(asksMeaning && MEANING_WORDS.has(w)));
    return about.length ? { words: about, asksMeaning, onlyFiller: false } : { words: all, asksMeaning, onlyFiller: true };
}

/** Words whose ending is part of them: "training" is not a train. */
const WHOLE = new Set(['training', 'meeting', 'morning', 'evening', 'during', 'news']);
/**
 * A word without its ending, so "swapped" and "swaps" are "swap", and "changed" is "change". Both sides are cut the same
 * way, so what is left need not be a word. @param {string} w
 */
export function stem(w) {
    if (WHOLE.has(w) || w.length < 4) return w;
    const cut = w.replace(/(?<=\w{3})(?:ings?|ed)$/, '').replace(/(?<=[^s]{3})s$/, '');
    return cut.replace(/(?<=\w{2})([bdglmnprt])\1$/, '$1').replace(/(?<=\w{3})e$/, '');
}

/**
 * @template {{ title: string, words: string }} P
 * @param {ReadonlyArray<P & { card?: string|null, colorClass?: string, last?: boolean }>} places
 * @param {string[]} words
 * @returns {Array<P & { score: number, missed: number }>} every place any of the words is about, best first
 */
export function matchPlaces(places, words) {
    if (!words.length) return [];
    const asked = words.map(stem), typed = words[words.length - 1], last = asked.length - 1;
    const lists = places.map(p => ({ title: foldWords(p.title).map(stem), also: foldWords(p.words).map(stem), raw: foldWords(`${p.title} ${p.words}`) }));
    // The word being typed is matched by its start only while nothing has it whole: "al" is leave, not "alerts".
    const starts = !lists.some(l => l.title.includes(asked[last]) || l.also.includes(asked[last]));
    const scored = places.map((p, order) => {
        const { title, also, raw } = lists[order];
        let score = 0, missed = 0, named = 0;
        asked.forEach((w, i) => {
            const has = (/** @type {string[]} */ list) => list.includes(w) || (starts && i === last && list.some(t => t.startsWith(w)));
            if (has(title)) { score += 4; named++; } else if (has(also) || (starts && i === last && raw.some(t => t.startsWith(typed)))) score += 2; else missed++;
        });
        const over = title.filter(t => !asked.includes(t));   // what its name says beyond what was asked
        if (p.last && over.length) score -= 2;   // "roster" is the Calendar's before the card that uploads one
        return { ...p, score: score + (!over.length ? 3 : over.every(t => LITTLE.has(t)) ? 2 : 0), missed, named, order };
    }).filter(p => p.score > 0);
    const kept = scored.sort((a, b) => a.missed - b.missed || b.score - a.score || a.order - b.order);
    // Rule 3. A place on a page carries its page's colour, and a page's own entry has no card.
    return kept.filter(p => !(p.card === null && !p.named && kept.some(o => o.card && o.colorClass === p.colorClass && o.score > p.score)));
}

/** A glossary entry's own words for itself: "Early, Late, Night" is three. @param {{ term: string }} e */
const termsOf = (e) => e.term.split(', ').map(t => foldWords(t).join(' '));

/**
 * The glossary entry the words ARE, or null: by its term, whichever way round it is said ("day in lieu", Lieu day); by the
 * one word the app writes for it ("lieu"); or, when asked for a meaning, by what it stands for.
 * @template {{ term: string, full?: string, match?: ReadonlyArray<RegExp> }} E
 * @param {ReadonlyArray<E>} glossary @param {string[]} words @param {boolean} asksMeaning @returns {E|null}
 */
export function matchGlossary(glossary, words, asksMeaning) {
    const said = words.join(' ').replace(/\bcutoff\b/, 'cut off');
    const one = (/** @type {string} */ w) => w === said || `${w}s` === said || w === `pay ${said}`;
    const bag = (/** @type {string[]} */ ws) => ws.map(stem).sort().join(' ');
    return glossary.find(e => termsOf(e).some(one))
        ?? glossary.find(e => words.length > 1 && termsOf(e).some(t => bag(t.split(' ')) === bag(words)))
        ?? glossary.find(e => !e.full && e.match?.some(m => m.exec(said)?.[0] === said)) ?? (asksMeaning ? glossary.find(e => e.full && one(foldWords(e.full).join(' '))) : null) ?? null;
}

const longDay = (/** @type {Date} */ d, /** @type {Date} */ today) => d.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', ...(d.getFullYear() !== today.getFullYear() ? { year: 'numeric' } : {}) }).replace(',', '');

/**
 * "When is payday", answered. @param {string[]} words @param {Date} today
 * @returns {{ title: string, line: string }|null}
 */
function paydayAnswer(words, today) {
    const cut = words.includes('cutoff');
    if (!cut && !words.includes('payday') && !words.includes('paydays')) return null;
    const iso = formatISO(today), y = today.getFullYear();
    const all = [y, y + 1].flatMap(n => { const { paydays, cutoffs } = getPaydaysAndCutoffs(n); return paydays.map((/** @type {Date} */ p, /** @type {number} */ i) => ({ p, c: cutoffs[i] })); });
    const next = all.find(x => formatISO(cut ? x.c : x.p) >= iso);
    if (!next) return null;
    const p = longDay(next.p, today), c = longDay(next.c, today);
    if (cut) return { title: formatISO(next.c) === iso ? 'Today is the pay cut-off' : `Next pay cut-off: ${c}`, line: `Shifts up to the end of that day are paid on ${p}.` };
    const passed = formatISO(next.c) < iso;
    return { title: formatISO(next.p) === iso ? 'Today is payday' : `Next payday: ${p}`, line: passed ? `It pays shifts up to ${c}, which was its cut-off.` : `It pays shifts up to ${c}, its cut-off.` };
}

/**
 * How many slips of the finger apart two words are (a letter wrong, missing, extra, or two swapped), or 3 for "far".
 * @param {string} a @param {string} b
 */
export function slipsApart(a, b) {
    if (Math.abs(a.length - b.length) > 2) return 3;
    /** @type {number[][]} */ const d = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]);
    for (let j = 1; j <= b.length; j++) d[0][j] = j;
    for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++) {
        d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
        if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1);
    }
    return Math.min(3, d[a.length][b.length]);
}

/**
 * The word somebody meant, or null: one slip in a word of four letters or more, two in one of eight or more. The word
 * still being typed is compared with the START of each. In a word of FOUR letters a wrong letter makes another word, and it
 * is never a start: "mode" is not "code", nor "bike" the Bakerloo. @param {string} w @param {ReadonlyArray<string>} known
 * @param {boolean} typing
 */
function meantWord(w, known, typing) {
    if (w.length < 4 || /\d/.test(w)) return null;
    let best = w.length > 7 ? 3 : 2, found = null;
    for (const k of known) {
        if (k.length < 4 || (w.length === 4 && k.length === 4 && [...w].sort().join() !== [...k].sort().join())) continue;
        const d = Math.min(slipsApart(w, k), typing && w.length > 4 && k.length > w.length + 1 ? slipsApart(w, k.slice(0, w.length)) + 0.5 : 3);
        if (d < best) { best = d; found = k; }
    }
    return found;
}

/**
 * @typedef {object} AppSearchResult
 * @property {{ icon: string, title: string, line: string, kind: string }|null} answer
 * @property {import('./nav-places.js').Findable[]} places
 * @property {import('./guide-search.js').GuideSearchResult[]} guides
 * @property {string} said    what was looked for INSTEAD of what was typed, or ''
 * @property {boolean} active whether there is anything yet to show or to say
 */

/**
 * The whole search.
 * @param {object} o
 * @param {string} o.query
 * @param {ReadonlyArray<any>} o.places   what this reader may open (nav-places.js → `placesFor`, and the menu's own rows)
 * @param {import('./guide-search.js').GuideIndexUnit[]} o.index
 * @param {ReadonlyArray<import('./glossary.js').GlossaryEntry>} o.glossary
 * @param {Date} o.today
 * @param {boolean} [o.paid]  whether paydays are this reader's (not an Other Staff login)
 * @returns {AppSearchResult}
 */
export function searchApp({ query, places, index, glossary, today, paid = true }) {
    const { words, asksMeaning, onlyFiller } = readQuery(query);
    const none = { answer: null, places: [], guides: [], said: '', active: false };
    if (!words.length) return none;

    if (onlyFiller) {   // rule 1
        const says = (/** @type {string} */ tt) => words.every((w, i) => tt.split(' ').some(t => (i === words.length - 1 ? t.startsWith(w) : t === w)));
        const started = words.length === 1 ? matchPlaces(places, words) : [], headed = searchGuideIndex(index.filter(u => says(u.tt)), words.join(' '), { limit: Infinity });
        return { ...none, places: started, guides: headed, active: started.length + headed.length > 0 };
    }

    const typing = !/\s$/.test(query);
    const meaningOf = (/** @type {import('./glossary.js').GlossaryEntry} */ e) => ({ icon: e.icon, kind: e.kind ?? '', title: e.full ? `${e.term} — ${e.full}` : e.term, line: e.line });
    const run = (/** @type {string[]} */ ws) => {
        const entry = matchGlossary(glossary, ws, asksMeaning);
        const pay = !asksMeaning && paid ? paydayAnswer(ws, today) : null;
        const found = matchPlaces(places, ws);
        return {
            answer: pay ? { icon: '💷', kind: 'pay', ...pay } : entry ? meaningOf(entry) : null,
            places: found.filter(p => found[0].missed === p.missed),
            // One word over in a longer question is let go ("change my shift to a late").
            full: found.some(p => !p.missed || (ws.length > 2 && p.missed === 1)),
            guides: searchGuideIndex(index, ws.join(' ').replace(/\bcutoff\b/, 'cut off'), { limit: Infinity }),
        };
    };
    const first = run(words);
    if (first.answer || first.full || first.guides.length) return { ...first, places: first.full ? first.places : [], said: '', active: true };
    // A word no screen or guide has, in one glossary entry's name: "bilingual".
    const named = glossary.filter(e => { const own = foldWords(`${e.term} ${e.full ?? ''}`); return words.every((w, i) => own.some(o => (typing && i === words.length - 1 ? o.startsWith(w) : o === w))); });
    if (named.length === 1) return { ...none, answer: meaningOf(named[0]), active: true };
    // Rule 4. Every word the app itself uses: the places' first, so a slip lands on a screen before a guide.
    const known = [...new Set([...places.flatMap(p => foldWords(`${p.title} ${p.words}`)), ...glossary.flatMap(e => foldWords(`${e.term} ${e.full ?? ''}`)), ...index.flatMap(u => u.tt.split(' '))])].filter(w => !FILLER.has(w));
    const bodies = new Set(index.flatMap(u => u.k.split(' ')).filter(w => !FILLER.has(w)));
    // A word the app has with another ending is looked for as the app has it: the guides are matched by whole words ("printing", print).
    const own = new Set([...known, ...bodies]), byStem = new Map([...own].sort((a, b) => b.length - a.length).map(k => [stem(k), k]));
    const fixed = words.map((w, i) => { const last = typing && i === words.length - 1; return own.has(w) || (last && known.some(k => k.startsWith(w))) ? w : byStem.get(stem(w)) ?? meantWord(w, known, last); });
    const kept = /** @type {string[]} */ (fixed.filter(Boolean));
    if (kept.length && kept.join() !== words.join()) {
        const again = run(kept);
        if (again.answer || again.full || again.guides.length) return { ...again, places: again.full ? again.places : [], said: kept.join(' '), active: true };
    }
    // Words that are each known, but never together: the places two of them are about, else what one of them names.
    const about = kept.length ? kept : words, close = matchPlaces(places, about);
    const near = (close.some(p => about.length - p.missed > 1) ? close.filter(p => about.length - p.missed > 1) : close.filter(p => p.named)).slice(0, 3);
    if (near.length || kept.length < 2) return { ...none, places: near, said: near.length ? '…' : '', active: true };
    // …else one of them by itself, said to be: a screen before a guide, then the word fewest parts of the guides are about. A word
    // only some guide's small print has is not one: "meal break" is not the ferry that serves meals.
    const [one] = kept.filter(w => known.includes(w)).map(w => ({ w, ...run([w]) })).filter(r => r.full || r.guides.length).sort((a, b) => Number(b.full) - Number(a.full) || a.guides.length - b.guides.length);
    return one ? { answer: one.answer, places: one.full ? one.places : [], guides: one.guides, said: one.w, active: true } : { ...none, active: true };
}

/**
 * What the search says to a screen reader, which cannot see the rows arrive.
 * @param {{ answered: boolean, places: number, guides: number }} n every match, drawn or not @returns {string}
 */
export function searchStatusText({ answered, places, guides }) {
    const count = (/** @type {number} */ k, /** @type {string} */ one, /** @type {string} */ many) => (k ? [`${k} ${k === 1 ? one : many}`] : []);
    return [...(answered ? ['1 answer'] : []), ...count(places, 'place to go', 'places to go'), ...count(guides, 'match in the guides', 'matches in the guides')].join(', ');
}
