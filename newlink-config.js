// @ts-check
/**
 * newlink-config.js — the new link page's settings (newlink.html), set by hand. What the page SAYS is
 * newlink-data.js and newlink-guide.js; everything here is a DECISION, one line each. All are owner decisions,
 * CONTACT_ROLE included.
 *
 * ── WHO IS IN CHARGE ──
 * S. Silva, as the RMT rep, leads the roster change. The admin built the page and tooling and is in charge of
 * neither the change nor the choice (owner decision): no line may name the admin as deciding, recommending or
 * collecting views. How the vote was run is deliberately unsaid (owner: "It is deliberately vague").
 * newlink-render.test.mjs and e2e/newlink.spec.js hold every word a colleague reads to both.
 *
 * ── WHO MAY READ IT ──
 * `AUDIENCE` is a DECLARATION, read by no page. Who may open the page is auth-policy.js's `newlinkAudience` role:
 * every colleague on a normal CEA contract, and the managers (owner decision). It is written there because
 * newlink-boundary.test.mjs keeps this file out of the roster pages' reach, and newlink-config.test.mjs holds the
 * two to one story, so changing who may read it means editing both. To close the page, take 'newlinkAudience' out
 * of the `newlink` policy.
 *
 * `CHOSEN` must name one of the three: nothing reads a null.
 *
 * ── WHAT IT IS NOT ──
 * Not a ballot: nothing collects a view, a vote or a name (owner: no voting on this page, no stored feedback). Not
 * a roster: no proposal is mixed into the Calendar, Team Week, the day panel or the Pay Calculator
 * (newlink-boundary.test.mjs). Not secret: served to anyone. It names one person, CONTACT, on the owner's
 * instruction; nothing a stranger should not read belongs here.
 */
import { teamMembers, MONTH_NAMES } from './roster-data.js';
import { PROPOSALS, proposalDisplayName } from './newlink-proposals.js';

/**
 * THE NEW LINK'S FIRST SUNDAY: THE ONE SETTING FOR WHEN IT STARTS. This page (as `STARTS`) and the Links Selector
 * (links-selector-core.js, which may import this file and nothing else of the New CEA Link's) both read it here.
 *
 * PROVISIONAL (owner decision). NOT the timetable's date: the new timetable comes first and the link follows (owner
 * decision).
 *
 * WHEN THE DAY IS AGREED: set it here, set `START_DAY_CONFIRMED` to true, and set the pack's copy
 * (docs/links-26/tooling/link.mjs → LINK_STARTS, held to `STARTS` by newlink-config.test.mjs). Nothing else: both
 * pages' words follow.
 */
export const START_DAY = '2027-01-17';

/** Is `START_DAY` agreed? false while it is provisional. @type {boolean} */
export const START_DAY_CONFIRMED = false;

/**
 * When the new link starts, as THIS page says it: only its month ('YYYY-MM') while the day is provisional, because
 * a day the page named and then moved is the one colleagues would plan around (owner decision).
 */
export const STARTS = START_DAY_CONFIRMED ? START_DAY : START_DAY.slice(0, 7);

/**
 * Whether the link's start is certainly behind us: a day from that day; a month only from the next month, as
 * "starts in January" stays true during it.
 * @param {string} starts 'YYYY-MM' or 'YYYY-MM-DD' @param {string} today 'YYYY-MM-DD'
 */
export function startIsPast(starts, today) {
    const m = /^(\d{4})-(\d{2})$/.exec(starts);
    if (!m) return today >= starts;
    return today >= (+m[2] === 12 ? `${+m[1] + 1}-01` : `${m[1]}-${String(+m[2] + 1).padStart(2, '0')}`);
}

/**
 * Whether the new link has started, as every page that dates it says it. False for a start nobody can read, or no
 * today.
 * @param {string|null|undefined} starts @param {string|null|undefined} today 'YYYY-MM-DD'
 */
export const linkStarted = (starts, today) => /^\d{4}-(0[1-9]|1[0-2])(-\d{2})?$/.test(starts ?? '') && !!today
    && startIsPast(/** @type {string} */ (starts), today);

/**
 * What follows a written start day while it is provisional, in the Selector's words: never "provisional", which
 * nobody says aloud.
 * @param {boolean} [confirmed]
 * @returns {string}
 */
export const startQualifier = (confirmed = START_DAY_CONFIRMED) => (confirmed ? '' : ' (date not final)');

/** When the new TIMETABLE starts, 'YYYY-MM-DD': the status line changes tense on it. */
export const TIMETABLE_STARTS = '2026-12-13';

/**
 * Who colleagues go to about the new link, named in full (owner decision). Every line naming a person is built from
 * this, here and in the pack (pack.py and the deck builders read it). On the roster and in CONFIG.NEWLINK_PREVIEW
 * she stays S. Silva: newlink-config.test.mjs holds this name to that member.
 */
export const CONTACT = 'Sara Silva';

/** What CONTACT is, as the page words it beside the name (owner decision). A change of contact changes this too. */
export const CONTACT_ROLE = 'the RMT rep';

/**
 * Who a preferred start week goes to, as the Links Selector words it, and the last day for one (owner decision).
 * The Calendar's notice asks by the same day and may not import this (newlink-boundary.test.mjs), so
 * newlink-config.test.mjs holds the two equal.
 */
export const PREFERENCE_TO = 'Howard at Resources';
export const PREFERENCE_LAST_DAY = '2026-12-28';

/**
 * The design chosen by the vote, by its page name. Both pages read it through `chosenProposal`, which THROWS on a
 * name off the shortlist, so a typo can never put one proposal forward as chosen.
 * @type {string}
 */
export const CHOSEN = 'Balanced V6';

/**
 * WHAT THE PAGE IS, IN ONE LINE: the first of its sign-in words and the line under its name in the page head (owner
 * decision). The arguments are for a test.
 * @param {import('./newlink-proposals.js').Proposal} [chosen] @param {string} [starts] 'YYYY-MM' or 'YYYY-MM-DD'
 * @returns {string}
 */
export function pageLine(chosen = chosenProposal(), starts = STARTS) {
    return `${proposalDisplayName(chosen)} is the new link from ${MONTH_NAMES[Number(starts.slice(5, 7)) - 1]} ${starts.slice(0, 4)}.`;
}

/**
 * Who the page is for, and who keeps their own links: the lines after `pageLine`. "The page", not "they", which
 * would have nothing to point back to. The audience itself is auth-policy.js's (the header).
 */
export const FOR_WHOM = Object.freeze([
    'The page is for colleagues on a normal CEA contract, and the managers.',
    'Colleagues on a bilingual contract, CESs and Dispatchers keep their own links.',
]);

/**
 * The chosen design as a proposal, read by both pages, so they cannot disagree. A name off the shortlist THROWS
 * rather than guess. The argument is for a test.
 * @param {string} [chosen]
 * @returns {import('./newlink-proposals.js').Proposal}
 */
export function chosenProposal(chosen = CHOSEN) {
    const picked = PROPOSALS.find(p => proposalDisplayName(p) === chosen);
    if (!picked) throw new Error(`[newlink] CHOSEN is "${chosen}", which is not one of the shortlist`);
    return picked;
}

/**
 * Who the page is for: the colleagues on the new link (owner decision). Not decided by name yet, so null stands for
 * everyone on a normal CEA contract. It is the CONTRACT (`bilingualContract`), not the line: a normal-contract
 * colleague who spent a fortnight on the bilingual link is on the new link (owner decision), and one who moved to
 * another grade is not. A CEA bilingual contract keeps its own links (owner decision). To set it, spell the names
 * as `teamMembers` does.
 * @type {ReadonlyArray<string>|null}
 */
export const AUDIENCE = null;

/** AUDIENCE, or everyone on a normal CEA contract while it is null. @returns {string[]} */
export function audienceNames() {
    if (AUDIENCE) return [...AUDIENCE];
    return teamMembers.filter(m => m.role === 'CEA' && !m.bilingualContract && !m.hidden && !m.managerOnly).map(m => m.name);
}

/**
 * Where the pack's PDFs are served: `newlink-pack/`, byte-for-byte copies of the originals under docs/links-26/
 * (newlink-config.test.mjs), on Firebase Hosting's SECOND address. Not this one: an installed app must find the
 * pack OUTSIDE its own scope, or "Open the PDF on its own" opens in the app's window with no way back on an iPhone
 * (pdf-viewer-core.js → `canOpenOutside`). So the CSP's connect-src names it, and firebase.json gives the folder
 * CORS.
 */
export const PACK_BASE = 'https://myb-roster.firebaseapp.com/newlink-pack/';

/**
 * The film of the chosen link against today's (owner, 24 Dec 2026). It plays on the page from THIS address, not
 * `PACK_BASE`: the CSP's own 'self' covers it. Only the files card's row, which opens it on its own, uses `PACK_BASE`,
 * for the reason above. It speaks of one design, so the page shows it only while that design is the chosen one. Its
 * voice's credit is newlink-pack/CREDITS.md, and the page's own `?` panel.
 */
export const FILM = Object.freeze({
    design: 'Balanced V6', file: 'Balanced-V6-film.mp4', captions: 'Balanced-V6-film.vtt',
    label: 'The film', meta: 'Video \u00b7 2 min 15 sec',
    // Its parts, in the words of the page's own cards, at the second each one's caption is about to start (newlink-config.test.mjs).
    parts: Object.freeze([
        { at: 0, label: 'How it works' }, { at: 17.6, label: 'The 26 weeks' }, { at: 30.6, label: 'Gets better', kind: 'gain' },
        { at: 90, label: 'Gets harder', kind: 'cost' }, { at: 100.3, label: 'More lates', kind: 'cost' }, { at: 112.7, label: 'Stays the same' },
    ]),
});
