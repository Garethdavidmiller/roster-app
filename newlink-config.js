// @ts-check
/**
 * newlink-config.js — the new link page's settings, set by hand (newlink.html).
 *
 * The page presents the three shortlisted proposals to the colleagues who will work the new link. Everything it SAYS
 * about them is generated (newlink-data.js, from the pack's tooling); everything here is a DECISION, one line each, so
 * a decision can change without the page being touched. All are the owner's, 2 Nov 2026; who leads the change the
 * owner's of 4 Nov 2026 (CONTACT_ROLE).
 *
 * ── WHO IS IN CHARGE ───────────────────────────────────────────────────────────────────────────
 *
 * S. Silva, as the RMT rep, leads the roster change. The admin built the page and tooling and is in charge of neither
 * the change nor the choice (owner, 4 Nov 2026): no line may name the admin as deciding, recommending or collecting
 * views. "Have your say" says who leads the change and that a vote decides it (owner, 28 Nov 2026) AND NO MORE: how the
 * vote is run is not settled, so nothing is said of it, here as in the pack (owner: "It is deliberately vague"). The
 * process is in DECISIONS.md → The new CEA link, not in anything colleagues read. newlink-config.test.mjs and
 * e2e/newlink.spec.js hold the wording to both.
 *
 * ── THE LIFECYCLE ──────────────────────────────────────────────────────────────────────────────
 *
 * `PHASE` and `AUDIENCE` are DECLARATIONS, read by no page: who may open the page is auth-policy.js's `newlinkAudience`
 * role — every colleague on a normal CEA contract, and the managers (owner, 9 Nov 2026: "send the new links section live
 * for everyone with a cea contract and the managers") — read by the `newlink` policy and, through `canOpenNewlink`, the
 * nav pill's `newlinkAudienceOnly`. The role is written there, not imported from here, because newlink-boundary.test.mjs
 * keeps this file out of the roster pages' reach; newlink-config.test.mjs holds these declarations, the role and the pill
 * to one story, so changing who may read it means editing auth-policy.js, and this line with it. 'preview' was the
 * admin's and the named previewers' (CONFIG.NEWLINK_PREVIEW) until v25.59; 'decided' (owner, 10 Nov 2026) follows from
 * naming the chosen design in CHOSEN, and changes what the page SAYS, never who may read it.
 *
 * ── WHAT IT IS NOT ─────────────────────────────────────────────────────────────────────────────
 *
 * Not a ballot: nothing collects a view, a vote or a name (owner: no voting on this page, no stored feedback). Not a
 * roster: no proposal is mixed into the Calendar, Team Week, the day panel or the Pay Calculator
 * (newlink-boundary.test.mjs fails if their modules import the proposals). Not secret: served to anyone. It names one
 * person — CONTACT, with CONTACT_ROLE — on the owner's instruction (4 Nov 2026); nothing a stranger should not read
 * belongs here.
 */
import { teamMembers, MONTH_NAMES } from './roster-data.js';
import { PROPOSALS, proposalDisplayName } from './link-designer-proposals.js';

/**
 * THE NEW LINK'S FIRST SUNDAY — THE ONE SETTING FOR WHEN IT STARTS. Every page that dates the link reads it from here:
 * this page (as `STARTS`, below) and the Links Selector (links-selector-core.js, which may import this file and nothing
 * else of the New CEA Link's). It was three hand-kept copies, two of them with "date not final" written in by hand
 * (an outside audit of v29.65, 17 Dec 2026): agreeing the day would have meant finding every one.
 *
 * PROVISIONAL (owner, 27 Nov 2026: "It should provisionally start on Sunday 17th January"). NOT the timetable's date:
 * the new timetable starts in December and the link follows (owner, 2 Nov 2026).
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
 * provisional — a day the page named and then moved is the one colleagues would plan around (owner, 8 Nov 2026: "We
 * don't now know exactly what day"). Until it starts, today's link carries on, and the page says so.
 */
export const STARTS = START_DAY_CONFIRMED ? START_DAY : START_DAY.slice(0, 7);

/**
 * What follows a written start day while it is provisional — " (date not final)", the Selector's words ("Date not
 * final", not "provisional", the word nobody says aloud) — and nothing once it is agreed.
 * @param {boolean} [confirmed]
 * @returns {string}
 */
export const startQualifier = (confirmed = START_DAY_CONFIRMED) => (confirmed ? '' : ' (date not final)');

/**
 * When the new TIMETABLE starts, 'YYYY-MM-DD' — the day the status line's "comes first, in December" becomes "started
 * in December". The Trains page owns it (`CHANGE_DATE`, trains-data.js); this copy keeps the timetable out of this
 * page, and newlink-config.test.mjs fails if the two differ.
 */
export const TIMETABLE_STARTS = '2026-12-13';

/**
 * Who colleagues go to about the new link (owner, 2 Nov 2026: "Sara Silva (S. Silva) is the primary contact for it not
 * me"), named in full (owner, 8 Nov 2026). Every line naming a person is built from this, here and in the pack's
 * read-me and presentations (pack.py and the deck builders read it). On the roster and in CONFIG.NEWLINK_PREVIEW she
 * stays S. Silva: newlink-config.test.mjs holds this name to that member.
 */
export const CONTACT = 'Sara Silva';

/**
 * What CONTACT is, as the page words it beside the name: the RMT rep, who leads the change (owner, 4 Nov 2026). A
 * change of contact changes this line too.
 */
export const CONTACT_ROLE = 'the RMT rep';

/**
 * The design chosen for the new link, by its page name — 'Balanced V6', 'Level Crossing' or 'Middle Ground' — or null
 * while nothing is decided. THE ONE LINE THAT SWITCHES THE PAGE TO 'decided' (owner, 10 Nov 2026): the status card says
 * which and when the link starts, and the page stops inviting views. A name not one of the three is refused (as though
 * nothing were chosen) and newlink-config.test.mjs fails on it. Still null when STARTS comes, the page stops inviting
 * views anyway and says only that CONTACT will confirm the outcome — never naming a design itself.
 * THE CALENDAR'S NOTICE GOES WITH IT: its words (index.html and calendar-notices.js's archived copy) say the choice
 * "will be decided by a vote" as fixed text, and the Calendar may not import this file (newlink-boundary.test.mjs).
 * Setting a name here means rewording or retiring that notice in the same commit (/new-notice); newlink-config.test.mjs
 * fails until it is done.
 * @type {string|null}
 */
export const CHOSEN = 'Balanced V6';

/** @typedef {'preview'|'open'|'decided'} Phase  'preview' until v25.59, 'open' since v25.60, 'decided' once CHOSEN is set */

/** @type {Phase} Where the page is in its life. 'decided' FOLLOWS from CHOSEN, so the two cannot disagree; the page is open to
 *  the same people in both (auth-policy.js `newlink`). A declaration the test holds auth-policy.js to (the header). */
export const PHASE = CHOSEN ? 'decided' : 'open';

/**
 * WHAT THE PAGE IS, IN ONE LINE — the first of its sign-in words (newlink-app.js → ABOUT) and the line under its name in
 * Satin's page head. It FOLLOWS the vote (owner, 10 Dec 2026: "Doesn't the new cea link title in Satin need updating now
 * that a proposal has been chosen?"): while the vote is open, the three to read and compare; once CHOSEN names one, that
 * one as the new link, from the month it starts, with the shortlist still there to read beside it. It names a design only
 * through `chosenProposal` and a month only from a readable STARTS ('YYYY-MM' or 'YYYY-MM-DD'), so a typo in either
 * gives the open line, as the status card does (`statusPhase`), never a design or a month the page does not show.
 * `invite: false` leaves off "Read it beside the other two" — for a colleague the page is not for (newlink-app.js).
 * `chosen` and `starts` are for a test.
 * @param {string|null} [chosen] @param {string} [starts] 'YYYY-MM' or 'YYYY-MM-DD' @param {{ invite?: boolean }} [o]
 * @returns {string}
 */
export function pageLine(chosen = CHOSEN, starts = STARTS, { invite = true } = {}) {
    const picked = chosenProposal(chosen);
    const m = /^(\d{4})-(\d{2})(?:-\d{2})?$/.exec(starts ?? '');
    if (!picked || !m || +m[2] < 1 || +m[2] > 12) return 'The three shortlisted proposals for the new CEA link, to read and compare.';
    const fact = `${proposalDisplayName(picked)} is the new CEA link from ${MONTH_NAMES[+m[2] - 1]} ${m[1]}.`;
    return invite ? `${fact} Read it beside the other two on the shortlist.` : fact;
}

/**
 * Who the page is for, and who keeps their own links — the lines after `pageLine` on the sign-in card and the card a
 * colleague it is not for sees (newlink-app.js), in either phase. "The page", not "they": once the first line names one
 * design, "they" had nothing to point back to. The audience itself is auth-policy.js's `newlinkAudience` (the header).
 */
export const FOR_WHOM = Object.freeze([
    'The page is for colleagues on a normal CEA contract, and the managers.',
    'Colleagues on a bilingual contract, CESs and Dispatchers keep their own links.',
]);

/**
 * The chosen design as a proposal, or null — read by both pages, so they cannot disagree about which one it is (6 Dec
 * 2026: the Links Selector shows the chosen design alone, and New CEA Link puts it first). By the name the pages SHOW, as
 * CHOSEN is spelt; a name that is none of the shortlist is null, as `statusPhase` (newlink-render.js) refuses it, so a
 * typo can never put one proposal forward as chosen. `chosen` is for a test; the pages pass nothing.
 * @param {string|null} [chosen]
 * @returns {import('./link-designer-proposals.js').Proposal|null}
 */
export function chosenProposal(chosen = CHOSEN) {
    return chosen ? PROPOSALS.find(p => proposalDisplayName(p) === chosen) ?? null : null;
}

/**
 * The last day for views, 'YYYY-MM-DD' — or null (owner: "Not set yet"), when the page says "Have your say before the decision is made".
 * @type {string|null}
 */
export const CLOSES = null;

/**
 * Who the page is for once it opens: the colleagues on the new link (owner: "The exact 26 on the new link"). Not
 * decided yet ("Decide later"), so null stands for everyone on a normal CEA contract today. NOT a CEA bilingual
 * contract, which keeps its own links (owner, 8 Nov 2026). It is the CONTRACT, `bilingualContract`, as the leave
 * allowance reads it, not the line: a normal-contract colleague who spent a fortnight on the bilingual link is on the
 * new link (owner, 8 Nov 2026), and one who moved to another grade is not, read off the grade. newlink-config.test.mjs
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
 * Where the pack's PDFs are served. Firebase Hosting serves nothing under docs/ (firebase.json `ignore`); the GitHub
 * Pages mirror serves the whole repository, so both addresses read them from there, in the app's PDF viewer — why the
 * CSP's connect-src names the mirror. Retiring the mirror breaks the pack: move the files into a served folder first.
 */
export const PACK_BASE = 'https://garethdavidmiller.github.io/roster-app/docs/links-26/';

/**
 * "Have your say", in the reader's order: what to do, who leads the change, what the page does not do. CORRECTED by the
 * owner on 4 Nov 2026 (it said the managers decide which link is used, which was not so): it says who leads the change
 * and no more — how the choice is made is deliberately unsaid (the header, WHO IS IN CHARGE).
 */
export const HAVE_YOUR_SAY = Object.freeze([
    `Tell ${CONTACT} or your manager what worries you about any of the three, even if it is small.`,
    `${CONTACT}, ${CONTACT_ROLE}, is leading the change.`,
    'Which of the three proposals goes forward will be decided by a vote.',
    'There is nothing to fill in here: this page does not collect views or votes.',
]);
