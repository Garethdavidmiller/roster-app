// @ts-check
/**
 * newlink-guide.js — what the new link changes for the colleague who will work it, in words and figures (newlink.html).
 *
 * The page was built to help a colleague compare three proposals; since the vote it is the guide to one. The frozen
 * record (newlink-data.js) speaks of "all three", so what the guide says about the chosen one ALONE lives here: today's
 * figure and the new one, in three groups — better, harder, the same.
 *
 * ── RULES AN EDIT CAN BREAK ─────────────────────────────────────────────────────────────────────
 *
 * 1. **Every figure is the rotas' own.** Each is one the vote's tooling worked out (docs/links-26/tooling/), held to it by
 *    newlink-guide.test.mjs. A figure typed from memory is the one a colleague plans a year around.
 * 2. **A cost is never softened, and a gain never oversold.** Where a cover week can undo a gain — five days in a row, but
 *    ten if it falls badly — the same line says so (`note`).
 * 3. **It is about one design** (`GUIDE_FOR`), held to newlink-config.js → CHOSEN by the same test.
 */

/** The design these words are about. */
export const GUIDE_FOR = 'Balanced V6';

/** @typedef {{ label: string, today: string, now: string, note?: string }} Change  one thing that changes: today's figure, the new one, and what a cover week can do to it */

/** @type {{ better: ReadonlyArray<Change>, harder: ReadonlyArray<Change>, same: ReadonlyArray<string> }} */
export const CHANGES = Object.freeze({
    better: Object.freeze([
        { label: 'Full weekends off', today: '10', now: '12' },
        { label: 'Most days at work in a row', today: '7', now: '5', note: 'If a cover week falls badly: 10 (today 9).' },
        { label: 'Least time off between shifts', today: '12h 30m', now: '14h 20m', note: 'Not counting cover weeks.' },
        { label: 'Weekday closing shift', today: '8h 40m', now: '8h 10m', note: 'Saturday and Sunday closing shifts are shorter too.' },
        { label: 'Avoidable fatigue warnings', today: '4', now: '0', note: 'If a cover week falls badly: 4 (today 5).' },
    ]),
    harder: Object.freeze([
        { label: 'Finishes at 23:00 or later', today: '39', now: '42' },
        { label: 'Saturdays at work', today: '26', now: '28' },
        { label: 'Weeks of earlies, or of lates, in a row', today: '2', now: '3', note: 'If a cover week falls badly: 5 (today 3).' },
        { label: 'Breaks of three or four rest days', today: 'about 13', now: 'about 6' },
        { label: 'Single rest days', today: '10', now: '22', note: 'A day off on its own.' },
        { label: 'Weeks with the same shift every weekday', today: '18', now: '14', note: 'Not counting weeks that mix earlies and lates.' },
        { label: 'Earlies finishing before 14:00', today: '26', now: '20' },
    ]),
    same: Object.freeze([
        '35 hours a week, so the same basic pay.',
        'About 219 days at work a year.',
        'Four full weeks off, Sunday to Saturday, from 14 days’ leave.',
    ]),
});

/** What each way of working finds in the chosen link, by the frozen data's persona ids. @type {Readonly<Record<string, string>>} */
export const GUIDE_GISTS = Object.freeze({
    earlies: 'Slightly fewer earlies, a few minutes longer on average, and in longer runs. Fewer start at 06:20.',
    lates: 'Six more lates a year, in longer runs. Every closing shift is shorter, the weekday one by half an hour.',
    swap: 'Swapping the shortest earlies brings less overtime than today: about £630 a year, where it was about £930. Other swaps may still add paid time.',
    sundays: 'About £200 a year less, before tax: two more Saturdays at time and a quarter, but fewer, shorter Sundays.',
    'no-overtime': 'A little better off: about £140 a year, before tax, from two more Saturdays at time and a quarter.',
    leave: '14 days’ leave still buys four full weeks off, or up to 30 days off in a row. There are fewer three- and four-day breaks, and more single rest days: 22 a year, where today has 10.',
});

/**
 * The frozen personas, cut to today and the chosen link, in the guide's words.
 * @param {ReadonlyArray<import('./newlink-data.js').Persona>} personas @param {ReadonlyArray<string>} columns @param {string} [design]
 * @returns {import('./newlink-data.js').Persona[]}
 */
export function guidePersonas(personas, columns, design = GUIDE_FOR) {
    const at = columns.indexOf(design);
    return personas.map(p => ({ ...p, gist: GUIDE_GISTS[p.id] ?? p.gist, rows: p.rows.map(r => ({ label: r.label, cells: [r.cells[0], r.cells[at]] })) }));
}

/**
 * The shift times a proposal has and today's link has not, earliest first, each with the days it is worked.
 * `today` is today's list of times.
 * @param {{ patterns: Record<string, Record<string, string>> }} proposal @param {ReadonlyArray<string>} today
 * @returns {{ time: string, days: string[] }[]}
 */
export function newShiftTimes(proposal, today) {
    /** @type {Map<string, Set<string>>} */
    const seen = new Map();
    for (const week of Object.values(proposal.patterns)) for (const [day, s] of Object.entries(week)) {
        if (/^\d\d:\d\d-\d\d:\d\d$/.test(s) && !today.includes(s)) seen.set(s, (seen.get(s) ?? new Set()).add(day));
    }
    return [...seen].sort(([a], [b]) => a.localeCompare(b)).map(([time, days]) => ({ time, days: [...days] }));
}

/** Today's 18 shift times, as they stood at the vote (docs/links-26/tooling/frozen-inputs.json, held by the test). */
export const TODAY_TIMES = Object.freeze([
    '06:20-13:35', '06:20-13:45', '06:20-14:00', '06:20-14:20', '06:20-14:50', '07:15-15:45',
    '08:00-16:30', '08:30-16:30', '11:00-19:30', '12:00-20:00', '13:00-21:00', '13:30-21:00',
    '13:30-22:00', '14:00-22:30', '14:30-22:00', '14:30-23:25', '14:45-23:55', '15:15-23:55',
]);
