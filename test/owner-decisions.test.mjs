// @lane hygiene
// @ts-check
/**
 * owner-decisions.test.mjs — A DECISION THE OWNER TOOK IS CHANGED ONLY AFTER ASKING THE OWNER.
 *
 * On 22 December 2026 an accessibility audit put Team View's long names on two lines. The owner had refused exactly that on
 * 9 December, and the design guide said so in its "Decided against" list: the audit changed the app, the tests AND the list,
 * and nobody was asked. The owner, the next day: "Reverse that team view names decision and make sure the app specifically
 * asks me in future". A sentence in a document had not been enough, so this fails instead.
 *
 * IF THIS FAILS, STOP AND ASK GARETH, naming the decision and what you want instead (AskUserQuestion, or the end of your
 * message). An audit, a standard, a finding, another document or a test is not their answer. Change the row only once they
 * have said yes, with their words and the date. A new decision they take gets a row here if an edit could undo it quietly.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync } from 'node:fs';
import { read, servedModules, blockCommentsOut, ROOT } from './lib/source-scan.mjs';
import { APP_PAGES, appStylesheetFiles } from '../scripts/app-pages.mjs';
import { parseHTML } from '../test-fixtures/vendor/linkedom-0.18.15.mjs';

const ASK = 'THE OWNER DECIDED THIS. Ask Gareth before changing it — an audit or a standard is not their answer.';

/** @type {{ decision: string, words: string, file: string, holds: RegExp }[]} what they decided, in their words, and the line that keeps it */
const HELD = [
    { decision: 'Team View: every name on one line, a long one ending in "…" on a phone',
        words: '"Looks terrible on team view squished onto two lines" (9 Dec 2026; put back 23 Dec 2026)',
        file: 'index-team.css', holds: /\.team-table tbody th\.tv-name-col \{\s*white-space: nowrap;\s*overflow: hidden;\s*text-overflow: ellipsis;\s*\}/ },
    { decision: 'Absence is 🪑 Absent, never an illness emoji or a reason',
        words: '"Always ask Gareth before changing the absence icon" (CLAUDE.md)',
        file: 'roster-data.js', holds: /timeStr === 'SICK'\)\s*return \{ cls: 'badge-sick',\s*emoji: '🪑', word: 'Absent' \}/ },
    { decision: 'The page is called "Admin"', words: '"Admin" = administration. Intentional. Do not rename (CLAUDE.md)',
        file: 'nav-destinations.js', holds: /id: 'admin',\s*label: '📝 Admin'/ },
    { decision: 'Every session teaches: Gareth is not a coder, and every message explains as it goes',
        words: '"Educate me as a non coder as you go"; "The sessions stopped explaining at some point" (25 Dec 2026)',
        file: 'CLAUDE.md', holds: /is \*\*not a coder: teach as you go, in every message\*\*/ },
    { decision: 'A changed reference picture is reported, never blocking: neither picture lane can fail a pull request',
        words: '"No, leave pictures reported but not blocking" (25 Dec 2026)', file: '.github/workflows/e2e.yml',
        holds: /\n {2}visual-webkit:\n(?: {4}.*\n){1,8}? {4}continue-on-error: true\n[\s\S]*\n {2}visual:\n(?: {4}.*\n){1,12}? {4}continue-on-error: true\n/ },
    { decision: 'The upload buttons read "Choose file", not "Choose PDF"', words: 'intentional: a Huddle can be PDF or Word (CLAUDE.md)',
        file: 'operations.html', holds: /<label for="huddleFileInput"[^>]*>Choose file<\/label>/ },
    { decision: 'Pay: a suggestion the member emptied comes back gold on the next visit',
        words: '"Stay as is" (22 Dec 2026; undone by an audit in v31.35, put back 27 Dec 2026)', file: 'paycalc-roster-hint.js',
        holds: /const keep = new Set\(\[\.\.\.HM_PAIRS\.map\(hm => hm\.cat\)\.filter\(isTouched\), \.\.\.\(complete \? \[\] : _rowsToKeep\(fetchedPNum\)\)\]\);/ },
    { decision: 'Pay: a 0 typed over the calendar\'s hours stays 0, and is an entry; a row emptied is not',
        words: '"Should the 0 stay?" "Do 1 to 4" (2 Jan 2027)', file: 'paycalc-hours-rows.js',
        holds: /_put\(cat, String\(saved\[hId\] \|\| \(saved\[noneId\] \? '0' : ''\)\),/ },
    { decision: 'Pay: the card that keeps and moves a member\'s figures is "Move Your Pay Data", and its line leads with keeping a copy',
        words: 'a title starting "Back up" read as back pay data, beside "Pay Rise Back Pay" (paycalc-transfer-card.js → NAMING)', file: 'paycalc.html',
        holds: /id="payTransferCard">[\s\S]{0,300}?<\/span> Move Your Pay Data<\/h2>\s*(?:<div[^>]*>)?<span class="hint">Keep a copy\b/ },
    { decision: 'Pay: a button that only opens more of its card is 30px drawn and 44px to touch',
        words: '"Is show days quite padded?" (26 Dec 2026)', file: 'paycalc-result.css',
        holds: /:is\(([^)]*\.roster-days-toggle)\) \{[^}]*min-height: 30px;[^}]*\}\s*:is\(\1\)::before \{[^}]*inset: -7px -3px;/ },
    // ── Admin, leave and shift types ──
    { decision: 'Admin\'s card for an Other Staff login: its Staff Guide link carries no `?from=admin`, so the guide\'s ‹ goes to the Calendar',
        words: 'that reader is a login Admin has just turned away (16 Dec 2026, guide-pages.md)', file: 'admin.html',
        holds: /id="adminRoleCard">(?:(?!class="role-card-back")[\s\S])*? href="\.\/staff-guide\.html#sg-leave-absence"/ },
    { decision: 'Two kinds of folding card, never made one in a sweep: every page but Pay opens a card at once',
        words: '"Left as-is until somebody decides; never converged in a silent sweep" (DECISIONS.md → "Choices once filed as limitations")', file: 'shared-cards.css',
        holds: /\.card-collapsible-body\s*\{ display: none;[^}]*\}\s*\.card-collapsible-body\.open\s*\{ display: block; \}/ },
    { decision: 'Two kinds of folding card, never made one in a sweep: the Pay Calculator\'s slide open',
        words: '"Left as-is until somebody decides; never converged in a silent sweep" (DECISIONS.md → "Choices once filed as limitations")', file: 'paycalc-panels.css',
        holds: /\n {2}\.collapsible-body \{[^}]*\btransition: max-height / },
    { decision: 'Other days (Training, Meeting and the rest) are leaf green, told apart from an Early shift\'s orange by a colour-blind reader',
        words: 'confirmed Jul 2026, not the first bronze: "Reassess down the line" (OTHER_DAYS.md)', file: 'shared.css',
        holds: /\n\s*--other:\s*oklch\(46(?:\.0)?% 0\.1150? 136(?:\.0)?deg\);/ },
    // ── Accounts, Operations, releases, and how the work is done ──
    { decision: 'A refusal card\'s one way out is its strongest link', words: '(26 Nov 2026)', file: 'shared-login.css',
        holds: /\n\.login-back, \.role-card-back \{ color: var\(--primary-blue\); font-size: var\(--type-body\); font-weight: 600; \}/ },
    { decision: 'Settings and Operations say what is outstanding on one strip: its line at 14px, and one slim green line when there is nothing',
        words: '"why are the two messages at the top not consistent" (29 Nov 2026; the two sizes are marked theirs, undated)', file: 'shared-cards.css',
        holds: /\n\.status-strip-line \{ font-size: var\(--type-body\);[\s\S]*\n\.status-strip\[data-tone="all-set"\] \{ padding: 7px 12px;[^}]*var\(--green\)/ },
    { decision: 'Operations: a finished answer is a tinted box, as Admin\'s is; green, red, orange or neutral', words: 'one style with Admin\'s (29 Nov 2026)',
        file: 'operations.css', holds: new RegExp(String.raw`\.huddle-feedback--ok:not\(:empty\) \{[^}]*background: [^;]*--green[^\n]*
\s*\.huddle-feedback--err:not\(:empty\) \{[^}]*background: [^;]*--error-bg[^\n]*
\s*\.huddle-feedback--warn:not\(:empty\) \{[^}]*background: [^;]*--orange[^\n]*
\s*\.huddle-feedback--note:not\(:empty\) \{[^}]*background: [^;]*--surface-sunken`) },
    { decision: 'Operations: the roster\'s grade menu stands in the upload row, dressed as the date beside it', words: '"not consistent with the other upload cards" (24 Nov 2026)',
        file: 'operations-roster.css', holds: /\.huddle-row > \.roster-type-select \{\s*flex: 1 1 auto;\s*width: auto;[^}]*border: var\(--field-border\);\s*border-radius: var\(--radius-field\);/ },
    { decision: 'New CEA Link: what can be pressed looks it — a file\'s row ends in ›, and the chosen tile or tab is lifted', words: '(2 Nov 2026)', file: 'newlink.css',
        holds: /\n\.nl-tile\[aria-pressed="true"\], \.nl-tab\[aria-pressed="true"\] \{ background: white;[^}]*box-shadow: var\(--shadow-chosen\)[\s\S]*\n\.nl-file::after \{ content: '›';/ },
    { decision: '…and that lift, now every switch\'s, is a real shadow under the chosen one', words: '(2 Nov 2026)', file: 'shared.css',
        holds: /--shadow-1: 0 1px 2px [\s\S]*--shadow-chosen: var\(--shadow-1\), / },
    { decision: 'A tool\'s new release waits two weeks before the update bot offers it', words: '(24 Nov 2026)', file: '.github/dependabot.yml',
        holds: /ecosystem: npm\n(?: {4}.*\n)*? {4}cooldown:\n {6}default-days: 14\n[\s\S]*ecosystem: github-actions\n(?: {4}.*\n)*? {4}cooldown:\n {6}default-days: 14\n/ },
    { decision: 'Android and iPhone are served equally, and who uses which is asked of the owner, never guessed', words: '(8 Sep 2026)',
        file: 'CLAUDE.md', holds: /\*\*Mobile is primary — TWO platforms, served EQUALLY\*\* \(owner, 8 Sep 2026\)[\s\S]{0,200}\*\*Who runs what is an OWNER FACT/ },
    { decision: 'A decision of theirs is asked about before it is undone', words: '"make sure the app specifically asks me in future" (23 Dec 2026)',
        file: 'CLAUDE.md', holds: /\*\*Ask before undoing an owner decision\*\*/ },
    { decision: 'Words teach the colleague who has never heard the term, and a plain-English pass loses no fact and no railway word',
        words: '(3 Sep and 26 Dec 2026)', file: 'CLAUDE.md',
        holds: /\*\*Plain English that TEACHES — write for the colleague who has never heard the term\*\*[\s\S]*\*\*A plain-English pass never loses a FACT or a RAILWAY WORD\*\*[\s\S]{0,400}npm run wording:lost/ },
    { decision: 'A notice is photographed, looked at and sent to the owner before it ships', words: '(20 Dec 2026)', file: '.claude/rules/staff-copy.md',
        holds: /\*\*A NOTICE IS LOOKED AT BEFORE IT SHIPS \(owner, 20 Dec 2026\)\.\*\*/ },
    // ── The Calendar, the guides and the look of it ──
    { decision: 'The month grid takes no pinch-zoom', words: '10 Nov 2026 (DECISIONS.md)', file: 'index.css', holds: /touch-action: pan-y;[^}]*\}[\s\S]*touch-action: pan-y;/ },
    { decision: 'The Early badge is the brightest orange that white words can be read on', words: 'L57% (css-tokens.md)', file: 'shared.css', holds: /--early-badge:\s*oklch\(57\.0%/ },
    { decision: 'The launch screen is navy, and goes at once: no white flash and no fade', words: '8 Nov 2026 (index-panels.css)', file: 'index-panels.css', holds: /#splash \{(?![^}]*(?:transition|animation))[^}]*background: var\(--primary-blue\)/ },
    { decision: 'The day panel\'s sentences read left, in line with the rows they are about', words: '29 Nov 2026', file: 'index-panels.css', holds: /#dayDetailChristmas, #selectorCoverLine \{ text-align: left;/ },
    { decision: 'Below 1024px every page but the Calendar is one column, 720px at most', words: '1 Dec 2026 (css-tokens.md)', file: 'shared.css', holds: /--tablet-max-width:\s*720px;[\s\S]*--sub-page-max-width: var\(--tablet-max-width\);/ },
    { decision: 'On a card that turns somebody away, the way back is its strongest link', words: '26 Nov 2026', file: 'shared-login.css', holds: /@media screen \{\n {4}\.login-back, \.role-card-back \{\n[^}]*min-height: 44px;/ },
    { decision: 'Rest is outlined, with no fill', words: 'SATIN_DESIGN_LANGUAGE.md §3.2', file: 'index.css', holds: /\.calendar-day\.rest-day \{ background: transparent; border-color: var\(--border-mid\);/ },
    { decision: 'One set of pale shades on all five guides, the Railcard guide\'s', words: '22 Nov 2026 (guide-pages.md)', file: 'guide-shell.css', holds: /--navy-bg:\s*#eef1f6;/ },
    { decision: 'A guide\'s list of sentences is a list on screen, not a stack of boxes', words: '"a lot of white padding" (25 Dec 2026)', file: 'staff-guide.css', holds: /\.nav-rows \.nav-tip \{[^}]*padding: 0; background: none; box-shadow: none;/ },
    { decision: 'The FIP coupon and Card, side by side: the label is the break, no line between', words: '25 Dec 2026', file: 'fip-guide.css', holds: /\.two-up \.detail-row \+ \.detail-row \{ margin-top: 10px; \}/ },
    { decision: 'The FIP guide\'s lists are tight: 7px over and under', words: '25 Dec 2026', file: 'fip-guide.css', holds: /\n\.detail-list \{ padding: 7px 16px; \}/ },
    { decision: 'The FIP guide: an answer the sources disagree on is headed in red', words: 'guide-pages.md', file: 'fip-guide.css', holds: /\.fip-unresolved > strong:first-child \{ color: var\(--red-text\); \}/ },
    { decision: 'A guide\'s code chip is Inter, the app\'s only typeface', words: 'guide-doc.css', file: 'guide-doc.css', holds: /\ncode \{[^}]*font-family: inherit;/ },
    { decision: 'The Rangers guide\'s dates are Inter, the app\'s only typeface', words: 'Nov 2026', file: 'rangers-guide.css', holds: /\.gotcha code \{\s*font-family: inherit;/ },
    { decision: 'A guide\'s title, with its ⤓, scrolls away with the page', words: '16 Dec 2026 (guide-pages.md)', file: 'guide-shell.css', holds: /\n\.sp-gdoor \{(?![^}]*position: (?:sticky|fixed))/ },
    { decision: 'A guide card\'s colour is a tint over the card on screen', words: '16 Dec 2026 (guide-pages.md)', file: 'guide-shell.css', holds: /\.rc, \.qc-group, \.rr-card, \.rr-no-item \{[^}]*background: color-mix\(in oklab, var\(--t\) \d+%, white\)/ },
    { decision: 'The notifications offer is put away with the words "Not now", not a ✕', words: '26 Nov 2026 (calendar.md): it retires the offer for good', file: 'index.html', holds: /id="notifPromptDismiss">Not now<\/button>/ },
    { decision: 'Disruptions opens National Rail\'s page, which lists every operator, not Chiltern\'s', words: '20 Dec 2026: Chiltern\'s only if it covered the others', file: 'nav-destinations.js', holds: /label: 'Disruptions',.*url: 'https:\/\/www\.nationalrail\.co\.uk\/disruptions\/'/ },
    { decision: 'The Railcard guide starts with what a Railcard is', words: '26 Dec 2026: "Start here"', file: 'railcard-guide.html', holds: /data-target="rc-start">Start here<[\s\S]*id="rc-start">What is a Railcard\?/ },
    { decision: 'The FIP coupon and Card each say what it is, how you get it, where it works and where it does not', words: '25 Dec 2026', file: 'fip-guide.html', holds: /FIP coupon — free travel<\/h3>[\s\S]*?What it is<[\s\S]*?How you get one<[\s\S]*?Where it works<[\s\S]*?Where it does not<[\s\S]*?FIP Card — money off<\/h3>[\s\S]*?What it is<[\s\S]*?How you get it<[\s\S]*?Where it works<[\s\S]*?Where it does not</ },
    { decision: 'A changed day says "Changed from the base roster"', words: '"Base roster": never rename it (staff-copy.md)', file: 'index.html', holds: /Changed from the base roster/ },
    { decision: 'Long notes keep the width they were given, in characters', words: '14 Nov 2026 (DECISIONS.md)', file: 'index-viewers.css', holds: /\{ max-width: 68ch; \}/ },
    { decision: 'One tab holds the saved copy; a second tab has none', words: 'accepted, 4 Dec 2026 (KNOWN_LIMITATIONS.md)', file: 'firebase-client.js', holds: /localCache: persistentLocalCache\(\) \}/ },
    { decision: 'The FIP guide gives Eurostar Red\'s fares, never "a fixed fare"', words: '16 Dec 2026 (GUIDE_SOURCES.md)', file: 'fip-guide.html', holds: /data-guide-source="fip-eurostar-red-fares">(?:\s*<div class="fare-row">\s*<span class="fare-route">[^<]*<\/span>\s*<span class="fare-price">£\d+\.\d\d<\/span>\s*<\/div>){4}/ },
    { decision: 'A FIP ferry card prints alone, as a country\'s does', words: 'fip-guide.js', file: 'fip-guide.js', holds: /printableCards = [^;]*details\[id\^="ferry-"\]/ },
    { decision: 'Check Your Payslip: a line taken as the payslip’s (“Use £…”) and still more than pence out ends on the card that asks, never a tick',
        words: '"Yes, change that ending" (29 Dec 2026), to: the amber “Ask Resources or your manager” card and a note to copy, instead of the tick', file: 'paycalc-check-html.js',
        holds: /const toAskAbout = \(\{ disputes, out, owed: \{ owing \} \}\) => \[\.\.\.new Set\(\[\.\.\.disputes, \.\.\.out\.map\(o => o\.k\), \.\.\.owing\.map\(o => o\.cat\)\]\)\];/ },
    { decision: 'A day being changed wears the colour of what it becomes, never gold', words: 'gold is now (SATIN_DESIGN_LANGUAGE.md §12)', file: 'admin-grid.css', holds: /\.day-row\.has-override\.active \{ background: color-mix\(in oklab, var\(--k\)[^}]*inset 0 0 0 2px color-mix\(in oklab, var\(--k\)/ },
];

/** The design guide's §12, "Decided against": every idea they refused. A row leaves it only when they change their mind. */
const REFUSED = [
    'The Matt finish', 'Words that jump around a cell', 'Team\'s long names on two lines', 'The member\'s name in the masthead',
    'A Today button in the bar, or a pill floating over it', 'A date line under the app\'s name', 'Stretching the sheet down to the bar on a short month',
    'A hero figure, or a bar, for Remaining leave', 'A tile behind a card\'s emoji', 'An outlined ring for the ? and the open/close', 'Gold for "ready to save"',
    'OKLCH colour mixing', 'A page tile in the masthead', 'A page\'s colour mixed into navy', 'Coloured initials in the name picker',
    'Full-width navy pills for Pay\'s Earlier and Later', 'Solid navy arrow circles',
    'Admin\'s week as one joined card, or with fewer outlines inside a day',
];

/** Every decision docs/DECISIONS.md records as the owner's, by how its title begins. For many the record is all that keeps it. */
const RECORDED = [
    'Today / Next calendar strip', 'Pay Calculator — "More pay tools" grouping on phones', 'A text size choice in Settings — DECLINED', 'A login whose name has no visible roster row is asked for a name',
    'A member\'s own saved roster can show for a moment', 'No "sign out everywhere, keep the password" action', 'A short laptop window keeps the desktop\'s day cell',
    'The prose measures stay in `ch`', 'The Newsletter button follows its latest issue', 'The month grid takes no pinch-zoom', 'A payday counts as paid from 12:00',
    'Notifications after a sign-out are re-saved by the Calendar and Settings alone', 'A back-pay lump typed from the payslip carries no "fill in your hours" line',
    'Two workflow questions, both left as they are', 'A Spare week\'s leave costs at most four days', 'Leave over rest-day working is free',
    'The roster upload offers next week from Thursday', 'A roster import never pre-ticks 25 or 26 December', 'A card title\'s emoji gets a tile only where',
    'The App Speed card answers live questions only', 'The documents keep their stored permanent link as a FALLBACK',
    'Shared office PCs are not treated as a shared-browser risk', 'Year to Date figures that do not fit the tax code are NOT used',
    'The Pay Calculator\'s "other payslip adjustment" stays TAXED', 'One test run per change, the pull request\'s', 'The Hosting deploy\'s gate runs as parallel jobs',
    'Desktop Safari runs nightly, not on every change', 'A few Safari tests gate the release', 'The release gate may reuse a pull request\'s proof',
    'Pay-data transfer notice — DISMISSED as drafted', 'Admin task navigator — BUILT, THEN REMOVED', 'The provisional paint — RETIRED', 'The own-roster copy — APPROVED',
    'Comments are stripped as the site is published', 'Version bumping and merging', 'The oldest iOS supported is 16.4', 'The New link pack\'s PDFs open in the app',
    'The Calendar\'s state: one home per question', 'The 11 November 2026 external review', 'A grade has a date', 'The Calendar keeps a month somebody moved to for half an hour',
    'The Boxing Day day in lieu goes into the next year\'s allowance', 'A Dispatcher\'s allowance is the clerks\' sheet\'s figure', 'Allowances from the clerks\' sheet',
    'The Pay page\'s second notice', 'The guides read at the app\'s sizes', 'Christmas Day and Boxing Day are never spare days',
    'The payslip\'s back pay is kept while its box can\'t be read', 'Three audit questions answered', 'An "Other staff" login', 'The staff PIN retired',
    'Splitting `roster-data.js` is allowed', 'Freezing Calendar and Team View aesthetics — DECLINED', 'The new CEA link: what the December 2026 plan settled',
    'The annual leave uploader', 'The installed app stays signed in', 'No password check before admin actions', 'The Links Selector puts a proposal on dates',
    'The vote\'s result: Balanced V6 is the new CEA link', 'Leave on a rest day', 'The Calendar\'s offline cache survives a sign-out', 'The Trains page retired',
    'The Link Designer page removed', 'What it had saved', 'Releases stay as frequent as they are', 'The test audit: what it measured, and pictures stay report-only',
    '"Fill from calendar": five behaviours that stay', 'Two card-collapse systems — owner decision', 'Team View summary chips — declined',
    'Shift DURATION in the day panel — declined', 'The dropdowns that stay native',
    'The Pay Calculator Guide stays a page, and the Pay page has a ? of its own',
];

for (const { decision, words, file, holds } of HELD) {
    test(`the owner's decision stands: ${decision}`, () => {
        assert.match(read(`./${file}`), holds, `${ASK}\n  ${decision}\n  Their words: ${words}\n  Kept in: ${file}`);
    });
}

test('no idea the owner refused has left the design guide\'s "Decided against" list', () => {
    const guide = read('./design/satin/SATIN_DESIGN_LANGUAGE.md');
    const list = guide.slice(guide.indexOf('## 12. Decided against'), guide.indexOf('## 13.'));
    const rows = [...list.matchAll(/^\| (?!Idea \||-)(.+?) \| /gm)].map(m => m[1]);
    assert.deepEqual(REFUSED.filter(idea => !rows.includes(idea)), [], ASK);
    assert.deepEqual(rows.filter(idea => !REFUSED.includes(idea)), [], 'a newly refused idea joins REFUSED here too, so that it cannot be dropped quietly');
});

test('no decision the owner is recorded as taking has left docs/DECISIONS.md', () => {
    // An entry is a heading or a bold-led bullet with the words under it; the owner's are those that name the owner.
    const theirs = read('./docs/DECISIONS.md').split(/^(?=#{2,3} |- \*\*)/m).slice(1).filter(e => /\bowner\b/i.test(e))
        .map(e => e.replace(/^(?:#+ |- \*\*)/, '').replace(/\s+/g, ' '));
    assert.deepEqual(RECORDED.filter(title => !theirs.some(e => e.startsWith(title))), [], ASK);
    assert.deepEqual(theirs.filter(e => !RECORDED.some(title => e.startsWith(title))).map(e => e.slice(0, 90)), [],
        'a decision newly recorded as the owner\'s joins RECORDED here too, so that it cannot be dropped quietly');
});

// ── WHAT THE OWNER REFUSED, LOOKED FOR IN THE APP (27 Dec 2026) ── The list above keeps the words of a refusal; these keep the app
// to it. An idea is here where neither a unit nor a browser test would have noticed it come back.

/** Every rule of every app stylesheet, comments out. */
const RULES = appStylesheetFiles().flatMap(file => [...blockCommentsOut(read(`./${file}`)).matchAll(/([^{}]+)\{([^{}]*)\}/g)]
    .map(([, selector, draws]) => ({ selector: selector.trim(), draws, file })));
/** The rules for what a pattern names, one selector at a time: none is a fault in the pattern, never a pass. @param {RegExp} named */
const rulesFor = (named) => {
    const found = RULES.filter(({ selector }) => selector.split(/,(?![^(]*\))/).some(one => named.test(one.trim())));
    assert.ok(found.length, `premise: no rule matches ${named} any more — find where it went`);
    return found;
};
/** What each colour mixed in a space is made of. @param {string} draws @param {string} space @returns {string[]} */
const mixes = (draws, space) => [...draws.matchAll(new RegExp(`color-mix\\(in ${space},((?:[^()]|\\([^()]*\\))*)\\)`, 'g'))].map(m => m[1]);
const named = (/** @type {{ selector: string, file: string }[]} */ rules) => rules.map(({ selector, file }) => `${file}: ${selector}`);

/** What they refused → where the app has it: nowhere. @type {Record<string, () => string[]>} */
const NOT_IN_THE_APP = {
    'a dark look, on the app or a guide (css-tokens.md)': () => readdirSync(ROOT).filter(file => file.endsWith('.css')).filter(file => {
        const css = blockCommentsOut(read(`./${file}`));
        return /prefers-color-scheme/.test(css) || [...css.matchAll(/color-scheme:\s*([^;}]+)/g)].some(([, look]) => look.trim() !== 'only light');
    }),
    'the member\'s name, a date line or a page tile in the masthead (10 Dec 2026)': () => APP_PAGES.map(({ file }) => {
        const head = /<header\b[^>]*>([\s\S]*?)<\/header>/.exec(read(`./${file}`).replace(/<!--[\s\S]*?-->/g, ''))?.[1] ?? 'no header';
        const says = head.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
        return says === '☰ Marylebone Roster' && !/<span(?! class="sp-(?:brand|name|w1|w2)")/.test(head) ? '' : `${file}: "${says}", or a line its script fills`;
    }).filter(Boolean),
    'a strip over the month, of today and tomorrow or of the pay period (Sep 2026)': () => {
        const { document } = parseHTML(read('./index.html'));
        const over = String([...document.querySelectorAll('.container > *')].map(el => el.id || el.className)).split(',calendarDisplay')[0];
        return over === 'errorBanner,header,calendarControls,installPrompt,notifPrompt,swipeHint' ? [] : [over];
    },
    'the sheet stretched down to the bar on a short month': () => named(rulesFor(/^(?:body(?!\.team-view-active)\S*\s+)?(?:\.calendar-container|#calendarDisplay)$/)
        .filter(({ draws }) => /(?:^|[;\s])(?:flex(?:-grow)?:\s*[1-9]|min-height:[^;]*vh)/.test(draws))),
    'a hero figure for Remaining leave: the four are equal': () => named(rulesFor(/#alLb(?:Taken|Booked|Remaining|Entitlement)$/).filter(({ draws }) => /font-size|flex|width|scale/.test(draws))),
    'two colours mixed in OKLCH': () => named(RULES.filter(({ draws }) => mixes(draws, 'oklch').some(mix => !/,\s*(?:white|black|transparent)\s*$/.test(mix)))),
    'a page\'s colour mixed into navy, as a fill': () => named(RULES.filter(({ draws }) => [...draws.matchAll(/background(?:-color)?:\s*([^;]+)/g)].some(([, fill]) => mixes(fill, '\\w+').some(mix => /var\(--k\).*,\s*var\(--primary-blue\)/.test(mix))))),
    'a tile behind a section\'s emoji, but on the pages whose sections show a status (9 Dec 2026)': () => named(rulesFor(/\.card-header h2 > span\S*$/)
        .filter(({ selector, draws, file }) => /background|box-shadow|border/.test(draws) && !/data-app-page="(?:settings|operations|paycalc)"/.test(selector) && !/^(?:settings|operations|paycalc)/.test(file))),
    'the phone\'s saved copy of the rosters wiped at a sign-out (16 Dec 2026)': () => servedModules().filter(file => /clearIndexedDbPersistence|deleteDatabase\(/.test(read(`./${file}`))),
    'coloured initials in the name picker': () => servedModules().filter(file => !['roster-data.js', 'nav-panel-markup.js'].includes(file) && /\bavatar(?:Hue|Initials)\b/.test(read(`./${file}`))),
};
for (const [idea, where] of Object.entries(NOT_IN_THE_APP)) {
    test(`the owner refused it, and the app has none: ${idea}`, () => assert.deepEqual(where(), [], ASK));
}
