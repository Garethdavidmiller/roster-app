// @ts-check
/**
 * newlink-config.js — the new link page's settings, set by hand (newlink.html).
 *
 * The page is the guide to the new CEA link — Balanced V6, chosen by the vote (DECISIONS.md → The vote's result) — with
 * the other two shortlisted proposals folded away as the record. What it SAYS is newlink-data.js (generated from the pack's
 * tooling) and newlink-guide.js (held to the same rotas); everything here is a DECISION, one line each, so a decision can change
 * without the page being touched. All are owner decisions, CONTACT_ROLE included.
 *
 * ── WHO IS IN CHARGE ───────────────────────────────────────────────────────────────────────────
 *
 * S. Silva, as the RMT rep, leads the roster change. The admin built the page and tooling and is in charge of neither
 * the change nor the choice (owner decision): no line may name the admin as deciding, recommending or collecting
 * views. How the vote was run is deliberately unsaid, here as in the pack (owner: "It is deliberately vague"). The
 * process is in DECISIONS.md → The new CEA link, not in anything colleagues read. newlink-render.test.mjs and
 * e2e/newlink.spec.js hold every word a colleague reads to both.
 *
 * ── WHO MAY READ IT ────────────────────────────────────────────────────────────────────────────
 *
 * `AUDIENCE` is a DECLARATION, read by no page: who may open the page is auth-policy.js's `newlinkAudience` role — every
 * colleague on a normal CEA contract, and the managers (owner decision) — read by the `newlink` policy and, through `canOpenNewlink`, the nav pill's
 * `newlinkAudienceOnly`. The role is written there, not imported from here, because newlink-boundary.test.mjs keeps this
 * file out of the roster pages' reach; newlink-config.test.mjs holds the declaration, the role and the pill to one story,
 * so changing who may read it means editing auth-policy.js, and this file with it. Closing the page is the policy line
 * alone: 'newlinkAudience' out of the `newlink` policy.
 *
 * ── BEFORE THE VOTE ────────────────────────────────────────────────────────────────────────────
 *
 * The vote is decided: `CHOSEN` must name one of the three, and nothing reads a null. git history has the open page
 * ("Have your say", a closing date, a phase switch) if a vote is ever run here again.
 *
 * ── WHAT IT IS NOT ─────────────────────────────────────────────────────────────────────────────
 *
 * Not a ballot: nothing collects a view, a vote or a name (owner: no voting on this page, no stored feedback). Not a
 * roster: no proposal is mixed into the Calendar, Team Week, the day panel or the Pay Calculator
 * (newlink-boundary.test.mjs fails if their modules import the proposals). Not secret: served to anyone. It names one
 * person — CONTACT, with CONTACT_ROLE — on the owner's instruction; nothing a stranger should not read
 * belongs here.
 */
import { teamMembers, MONTH_NAMES } from './roster-data.js';
import { PROPOSALS, proposalDisplayName } from './link-designer-proposals.js';

/**
 * THE NEW LINK'S FIRST SUNDAY — THE ONE SETTING FOR WHEN IT STARTS. Every page that dates the link reads it from here:
 * this page (as `STARTS`, below) and the Links Selector (links-selector-core.js, which may import this file and nothing
 * else of the New CEA Link's), so agreeing the day is one edit, never a hunt for hand-kept copies.
 *
 * PROVISIONAL (owner decision). NOT the timetable's date: the new timetable starts in December and the link follows
 * (owner decision).
 *
 * WHEN THE DAY IS AGREED: set it here, set `START_DAY_CONFIRMED` to true, and set the pack's copy
 * (docs/links-26/tooling/link.mjs → LINK_STARTS, held to `STARTS` by newlink-config.test.mjs). Nothing else: "date not
 * final" leaves the Selector by itself (`startQualifier`), and this page names the day instead of the month.
 */
export const START_DAY = '2027-01-17';

/** Is `START_DAY` agreed? false while it is provisional. @type {boolean} */
export const START_DAY_CONFIRMED = false;

/**
 * When the new link starts, as THIS page says it: the day once it is agreed, only its month ('YYYY-MM') while it is
 * provisional — a day the page named and then moved is the one colleagues would plan around (owner decision). Until it starts, today's link carries on, and the page says so.
 */
export const STARTS = START_DAY_CONFIRMED ? START_DAY : START_DAY.slice(0, 7);

/**
 * Whether the link's start is certainly behind us: a day from that day; a month (day unknown) only from the next month
 * — during it "starts in January" stays true.
 * @param {string} starts 'YYYY-MM' or 'YYYY-MM-DD' @param {string} today 'YYYY-MM-DD'
 */
export function startIsPast(starts, today) {
    const m = /^(\d{4})-(\d{2})$/.exec(starts);
    if (!m) return today >= starts;
    return today >= (+m[2] === 12 ? `${+m[1] + 1}-01` : `${m[1]}-${String(+m[2] + 1).padStart(2, '0')}`);
}

/**
 * Whether the new link has started, as every page that dates it says it ("not on your roster yet" until then): this page's
 * flags and hint, and all the Links Selector says. False for a start nobody can read, or no today.
 * @param {string|null|undefined} starts @param {string|null|undefined} today 'YYYY-MM-DD'
 */
export const linkStarted = (starts, today) => /^\d{4}-(0[1-9]|1[0-2])(-\d{2})?$/.test(starts ?? '') && !!today
    && startIsPast(/** @type {string} */ (starts), today);

/**
 * What follows a written start day while it is provisional — " (date not final)", the Selector's words ("Date not
 * final", not "provisional", the word nobody says aloud) — and nothing once it is agreed.
 * @param {boolean} [confirmed]
 * @returns {string}
 */
export const startQualifier = (confirmed = START_DAY_CONFIRMED) => (confirmed ? '' : ' (date not final)');

/**
 * When the new TIMETABLE starts, 'YYYY-MM-DD' — the day the status line's "comes first, in December" becomes "started
 * in December". Chiltern's December 2026 timetable change.
 */
export const TIMETABLE_STARTS = '2026-12-13';

/**
 * Who colleagues go to about the new link, named in full (owner decision). Every line naming a person is built from this, here and in the pack's
 * read-me and presentations (pack.py and the deck builders read it). On the roster and in CONFIG.NEWLINK_PREVIEW she
 * stays S. Silva: newlink-config.test.mjs holds this name to that member.
 */
export const CONTACT = 'Sara Silva';

/**
 * What CONTACT is, as the page words it beside the name: the RMT rep, who leads the change (owner decision). A
 * change of contact changes this line too.
 */
export const CONTACT_ROLE = 'the RMT rep';

/**
 * Who a preferred start week goes to, as the Links Selector words it, and the last day for one, 'YYYY-MM-DD' (owner
 * decision). The Calendar's notice asks for the same thing by the same day and may not import this
 * (newlink-boundary.test.mjs), so newlink-config.test.mjs holds the two days equal.
 */
export const PREFERENCE_TO = 'Howard at Resources';
export const PREFERENCE_LAST_DAY = '2026-12-28';

/**
 * The design chosen for the new link, by its page name — 'Balanced V6', 'Level Crossing' or 'Middle Ground' (the
 * vote). Both pages read it through `chosenProposal`: New CEA Link leads with it, the Links Selector shows it
 * alone. A name off the shortlist is refused LOUDLY — `chosenProposal` throws, and newlink-config.test.mjs fails first —
 * so a typo can never put one proposal forward as chosen.
 * @type {string}
 */
export const CHOSEN = 'Balanced V6';

/**
 * WHAT THE PAGE IS, IN ONE LINE — the first of its sign-in words (newlink-app.js → ABOUT) and the line under its name in
 * Satin's page head (owner decision): the chosen one as the new link, from the month it starts. `chosen` and `starts` are
 * for a test.
 * @param {import('./link-designer-proposals.js').Proposal} [chosen] @param {string} [starts] 'YYYY-MM' or 'YYYY-MM-DD'
 * @returns {string}
 */
export function pageLine(chosen = chosenProposal(), starts = STARTS) {
    return `${proposalDisplayName(chosen)} is the new CEA link from ${MONTH_NAMES[Number(starts.slice(5, 7)) - 1]} ${starts.slice(0, 4)}.`;
}

/**
 * Who the page is for, and who keeps their own links — the lines after `pageLine` on the sign-in card and the card a
 * colleague it is not for sees (newlink-app.js). "The page", not "they": the first line names one design, so "they"
 * would have nothing to point back to. The audience itself is auth-policy.js's `newlinkAudience` (the header).
 */
export const FOR_WHOM = Object.freeze([
    'The page is for colleagues on a normal CEA contract, and the managers.',
    'Colleagues on a bilingual contract, CESs and Dispatchers keep their own links.',
]);

/**
 * The chosen design as a proposal — read by both pages, so they cannot disagree about which one it is (the
 * Links Selector shows the chosen design alone, and New CEA Link puts it first). By the name the pages SHOW, as CHOSEN
 * is spelt. A name that is none of the shortlist THROWS rather than guess (newlink-config.test.mjs fails on it before it
 * ships). `chosen` is for a test; the pages pass nothing.
 * @param {string} [chosen]
 * @returns {import('./link-designer-proposals.js').Proposal}
 */
export function chosenProposal(chosen = CHOSEN) {
    const picked = PROPOSALS.find(p => proposalDisplayName(p) === chosen);
    if (!picked) throw new Error(`[newlink] CHOSEN is "${chosen}", which is not one of the shortlist`);
    return picked;
}

/**
 * Who the page is for: the colleagues on the new link (owner decision). Not
 * decided yet ("Decide later"), so null stands for everyone on a normal CEA contract today. NOT a CEA bilingual
 * contract, which keeps its own links (owner decision). It is the CONTRACT, `bilingualContract`, as the leave
 * allowance reads it, not the line: a normal-contract colleague who spent a fortnight on the bilingual link is on the
 * new link (owner decision), and one who moved to another grade is not, read off the grade. newlink-config.test.mjs
 * holds the list to the roster. Set it to the names, spelt as `teamMembers` spells them.
 * @type {ReadonlyArray<string>|null}
 */
export const AUDIENCE = null;

/** The page's audience, as names: AUDIENCE, or everyone on a normal CEA contract while it is null. @returns {string[]} */
export function audienceNames() {
    if (AUDIENCE) return [...AUDIENCE];
    return teamMembers.filter(m => m.role === 'CEA' && !m.bilingualContract && !m.hidden && !m.managerOnly).map(m => m.name);
}

/**
 * Where the pack's PDFs are served: `newlink-pack/`, byte-for-byte copies of the originals under docs/links-26/
 * (test/newlink-config.test.mjs holds them equal), on Firebase Hosting's SECOND address (20 Dec 2026). Until then they
 * came from the GitHub Pages mirror, which is retiring. The second address and not this one, because an app
 * installed from myb-roster.web.app must still find the pack OUTSIDE its own scope: there "Open the PDF on its
 * own" opens the phone's own viewer, with Done, where a file inside the scope would open in the app's window with
 * no way back on an iPhone (pdf-viewer-core.js → `canOpenOutside`), and an iPhone too old for the in-app viewer is
 * sent there. Same deploy, same files — so the CSP's connect-src names it, and firebase.json gives the folder CORS.
 */
export const PACK_BASE = 'https://myb-roster.firebaseapp.com/newlink-pack/';
