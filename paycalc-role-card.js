// @ts-check
/**
 * paycalc-role-card.js — what the Pay Calculator says to somebody it will not price.
 *
 * The calculator models CEA and CES pay only (`gradeForRole`, roster-data.js), and WITHHOLDS rather than captions for
 * everybody who held neither grade on a day it can show (`payCalculatorPrices`, pay-audience.js): a member told "this
 * may not apply" and handed a £ figure will use it (paycalc.md invariant 13). This module holds the WORDS of that
 * refusal, which differ by who is reading (owner decision):
 *
 *   · A DISPATCHER is told their pay is not covered YET, and the real condition for adding it (confirmed rates),
 *     never a date.
 *   · A MANAGER is told who it is for and why they might point their team at it — no "will be added", which would
 *     be untrue.
 *   · A SESSION NAME THE ROSTER NO LONGER HOLDS (a leaver, a rename) is told what it is — not a role gap — and to ask
 *     the admin.
 *
 * Every version but the last says what the calculator DOES, and links the guide (.claude/rules/staff-copy.md): the
 * page's own guide link is hidden on the refusal (paycalc-fields.css → role-unsupported).
 *
 * It also holds the page's SIGN-IN card's explanation (`PAYCALC_SIGN_IN_ABOUT`).
 */

/** A guide needs no sign-in (auth-policy.js → `guides`), so this link works for every reader of these cards. */
export const PAYCALC_GUIDE_URL = './paycalc-guide.html';

/** What the calculator does — both grades named in full on first sight (CLAUDE.md → "Plain English that TEACHES").
 *  Third person: its reader is somebody it does NOT serve. */
const WHAT_IT_DOES =
    "It works out a Customer Experience Ambassador’s or Supervisor’s (CEA or CES) take-home pay from " +
    'the hours they work — Saturdays, Sundays, bank holidays, rest days worked and overtime — after ' +
    'tax, National Insurance and pension.';

/**
 * The refusal card's words. `what` is null where the card should not explain the calculator.
 * @param {string|null|undefined} role  the member's roster `role`; absent for a name the roster lacks
 * @returns {{ title: string, what: string|null, why: string, help?: string }}  `help`: the footer line, when not the general one
 */
export function unsupportedRoleCopy(role) {
    if (!role) {
        return {
            title: "Your name isn’t on the current roster",
            what: null,
            why: "The Pay Calculator needs your roster entry to know your grade and to keep your pay data apart from anyone else’s on this device. Ask the admin to check your name.",
        };
    }
    if (role === 'Dispatcher') {
        return {
            title: "The Pay Calculator doesn’t cover Dispatcher pay yet",
            what: WHAT_IT_DOES,
            why: 'Dispatcher pay will be added once Dispatcher rates are confirmed. Until then any figure it gave you would be guessed — one that looks right and isn’t.',
        };
    }
    if (role === 'Management') {
        return {
            title: 'The Pay Calculator is for CEAs and CESs',
            what: WHAT_IT_DOES,
            why: 'If someone in your team asks how their pay is worked out, this is where they can check it.',
        };
    }
    // An "Other Staff" login: its drawer has no Pay pill, but the Calendar's 💷 Pay button leads here (calendar.md).
    if (role === 'Other Staff') {
        return {
            title: 'The Pay Calculator is for CEAs and CESs',
            what: WHAT_IT_DOES,
            why: 'It works out pay from a roster line and a grade’s rates, so it has nothing to work from for your sign-in.',
            // Admin refuses this login too, so "everything else" would be untrue.
            help: 'The Calendar and Settings work as normal.',
        };
    }
    return {
        title: "The Pay Calculator isn’t available for your role yet",
        what: WHAT_IT_DOES,
        why: "It only has confirmed rates for CEA and CES pay, and guessing others would give you a figure that looks right and isn’t. If you’d like yours added, ask the admin.",
    };
}

/**
 * Write the refusal card's words (`#unsupportedGradeBanner`, paycalc.html). The coordinator shows it. Where `what` is
 * null the WHOLE "What it does" box goes, or a heading is left over nothing.
 * @param {{ role?: string|null }|null|undefined} member
 * @param {Document} [doc]
 */
export function paintRoleCard(member, doc = document) {
    const copy = unsupportedRoleCopy(member?.role);
    const title = doc.getElementById('unsupportedGradeTitle');
    const what  = doc.getElementById('unsupportedGradeWhat');
    const why   = doc.getElementById('unsupportedGradeWhy');
    const about = doc.getElementById('unsupportedGradeAbout');
    if (title) title.textContent = copy.title;
    if (what) what.textContent = copy.what ?? '';
    if (about) about.hidden = !copy.what;
    if (why) why.textContent = copy.why;
    const help = doc.getElementById('unsupportedGradeHelp');
    if (help) help.textContent = copy.help ?? 'Everything else in the app works as normal.';
}

/**
 * The explanation on the page's sign-in card (login-overlay.js → `about`): what it does, who for, why it needs the
 * reader's own sign-in, the guide, and the advice for a shared screen.
 * @type {Readonly<{ lines: readonly string[], link: Readonly<{ href: string, label: string }>, footnote: string }>}
 */
export const PAYCALC_SIGN_IN_ABOUT = Object.freeze({
    lines: Object.freeze([
        'Works out your take-home pay from the hours you work, for Customer Experience Ambassadors and Supervisors (CEA and CES).',
        // "you sign in", the verb: the noun "sign-in" breaks across two lines at the card's width.
        'It keeps your figures under your own name, so you sign in as yourself.',
    ]),
    link: Object.freeze({ href: PAYCALC_GUIDE_URL, label: 'Read the Pay Calculator Guide →' }),
    footnote: 'On a shared screen, use your own phone instead — your figures stay in the browser you type them into.',
});
