// @ts-check
// @lane hygiene
/**
 * newlink-config.test.mjs — the new link page's settings: the chosen design, the start, the contact, and the gate.
 * Run: node scripts/run-tests.mjs test/newlink-config.test.mjs   (part of `npm run test:hygiene`)
 *
 * The page has been open since v25.60 (owner, 9 Nov 2026: "send the new links section live for everyone with a cea
 * contract and the managers") and decided since the vote (8 Dec 2026, CHOSEN). The gate is auth-policy.js's `newlink`
 * policy; since its audience is written there (auth-policy.js may not import this file), the failure held here is the
 * two copies of who the page is for drifting apart — and a CHOSEN that names no design on the shortlist.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';
import { PACK } from '../newlink-data.js';
import { canOpenOutside } from '../pdf-viewer-core.js';
import * as config from '../newlink-config.js';
import { CHOSEN, STARTS, START_DAY, START_DAY_CONFIRMED, startQualifier, TIMETABLE_STARTS, CONTACT, CONTACT_ROLE, AUDIENCE, audienceNames, PACK_BASE, chosenProposal } from '../newlink-config.js';
import { startsWords, designName } from '../newlink-render.js';
import { PROPOSALS } from '../link-designer-proposals.js';
import { PAGE_POLICIES, requirePage, canOpenNewlink, rolesFor } from '../auth-policy.js';
import { teamMembers, CONFIG } from '../roster-data.js';
import { NAV_PAGES } from '../nav-destinations.js';

// Tests live in test/ but address files from the repository root (moved 24 Nov 2026).
const REPO_ROOT_URL = new URL('../', import.meta.url);
/** The CSP's connect-src, from firebase.json's header. */
const cspConnect = /connect-src ([^;]+)/.exec(JSON.parse(readFileSync(new URL('firebase.json', REPO_ROOT_URL), 'utf8')).hosting.headers
    .flatMap((/** @type {any} */ h) => h.headers).find((/** @type {any} */ h) => h.key === 'Content-Security-Policy').value)?.[1].split(' ') ?? [];

test('the page is open — the policy and the pill agree', () => {
    assert.deepEqual(PAGE_POLICIES.newlink.role, ['admin', 'newlinkPreview', 'newlinkAudience']);
    assert.equal(PAGE_POLICIES.newlink.requireNamed, true, 'signed-in only (owner, 2 Nov 2026: "No, signed-in only")');
    assert.equal(NAV_PAGES.find(p => p.id === 'newlink')?.newlinkAudienceOnly, true, 'the pill has its own gate, read through canOpenNewlink');

    // The decision itself, through the REAL lists and the real roster (requirePage reads both), not roles made up for the
    // test. The examples are found on the roster rather than named, so a leaver cannot break the test, and each is asserted
    // to exist, so a missing one cannot quietly pass it.
    const decide = (/** @type {string} */ member) => requirePage({ status: 'named', member }, 'newlink').decision;
    const someone = (/** @type {string} */ what, /** @type {(m: any) => boolean} */ f) => {
        const m = teamMembers.find(x => !x.hidden && !CONFIG.ADMIN_NAMES.includes(x.name) && !CONFIG.NEWLINK_PREVIEW.includes(x.name) && f(x));
        assert.ok(m, `the roster has ${what}`); return /** @type {string} */ (m.name); };
    assert.equal(decide('G. Miller'), 'allow', 'the admin');
    assert.equal(decide('S. Silva'), 'allow', 'the new link\'s contact (owner, 4 Nov 2026: "open up the new links page to S. Silva")');
    assert.equal(decide(someone('a normal CEA contract', m => m.role === 'CEA' && !m.bilingualContract)), 'allow', 'everyone with a CEA contract');
    assert.equal(decide(CONFIG.MANAGER_NAMES[0]), 'allow', 'and the managers (owner, 9 Nov 2026)');
    assert.equal(decide(someone('a CEA bilingual contract', m => m.role === 'CEA' && m.bilingualContract)), 'forbidden',
        'a CEA bilingual contract keeps its own links (owner, 8 Nov 2026)');
    assert.equal(decide(someone('a CES', m => m.role === 'CES')), 'forbidden', 'not a CES');
    assert.equal(decide(someone('a Dispatcher', m => m.role === 'Dispatcher')), 'forbidden', 'nor a Dispatcher');
    const leaver = teamMembers.find(m => m.hidden && !m.managerOnly && m.role === 'CEA' && !m.bilingualContract);
    if (leaver) assert.equal(decide(leaver.name), 'forbidden', `${leaver.name}, a leaver, is not on the new link`);
    assert.equal(requirePage({ status: 'signedOut', member: null }, 'newlink').decision, 'login');
});

test('the gate\'s audience is the page\'s own, and the managers — for every name on the roster', () => {
    // auth-policy.js spells the audience out, because newlink-boundary.test.mjs keeps this page's modules out of the one every
    // roster page loads. Two copies of one answer, held together here: AUDIENCE narrowed to the 26, a contract changed on the
    // roster, or a manager added, and either both move or this fails
    const audience = new Set([...audienceNames(), ...CONFIG.MANAGER_NAMES]);
    const names = [...new Set([...teamMembers.map(m => m.name), ...CONFIG.ADMIN_NAMES, ...CONFIG.MANAGER_NAMES, ...CONFIG.NEWLINK_PREVIEW])];
    const disagree = names.filter(n => rolesFor(n).newlinkAudience !== audience.has(n));
    assert.deepEqual(disagree, [], 'auth-policy.js `newlinkAudience` and newlink-config.js `audienceNames()` with the managers disagree');
    assert.ok(audience.size >= 20, `the audience reads as ${audience.size} people`);
});

test('the pill is offered to exactly the people the page admits — every name on the roster', () => {
    // Two answers to one question (canOpenNewlink draws the pill on all nine pages; the policy decides who may stay), so
    // they are compared for every name rather than for the few above: a pill without the page bounces somebody, and a
    // page without the pill is reachable only by typing its address.
    const names = [...new Set([...teamMembers.map(m => m.name), ...CONFIG.ADMIN_NAMES, ...CONFIG.NEWLINK_PREVIEW])];
    const disagree = names.filter(n => canOpenNewlink(n) !== (requirePage({ status: 'named', member: n }, 'newlink').decision === 'allow'));
    assert.deepEqual(disagree, []);
    // A name spelt differently from teamMembers would grant nobody, silently.
    for (const n of CONFIG.NEWLINK_PREVIEW) {
        assert.ok(teamMembers.some(m => m.name === n && !m.hidden), `${n} is not an active name on the roster — spell it as teamMembers does`);
    }
});

// THE CHOSEN DESIGN IS ONE LINE (the vote, 8 Dec 2026), and the line can be mistyped. Both pages read it through
// `chosenProposal`, which throws on a name off the shortlist — so a typo fails here, before it ships, rather than
// breaking both pages for every colleague.
test('the chosen design is one of the shortlist, by its name on the page — and anything else is refused loudly', () => {
    const names = PROPOSALS.map(designName);
    assert.deepEqual([...names].sort(), ['Balanced V6', 'Level Crossing', 'Middle Ground'], 'premise: the shortlist the setting names from');
    assert.ok(names.includes(CHOSEN), `CHOSEN is "${CHOSEN}", which is not one of the shortlist — spell it as the page does: ${names.join(', ')}`);
    assert.equal(designName(chosenProposal()), CHOSEN);
    for (const typo of ['Short Run', 'balanced v6', 'Balanced V6 — Dec 2026', 'MB-26-V6', ' Balanced V6', '']) {
        assert.throws(() => chosenProposal(typo), /not one of the shortlist/, JSON.stringify(typo));
    }
});

test('the audience: null stands for everyone on a normal CEA contract, not a CEA bilingual contract; a list must name real people', () => {
    const names = audienceNames();
    assert.ok(names.length >= 20, `the audience reads as ${names.length} people`);
    const byName = new Map(teamMembers.map(m => [m.name, m]));
    for (const n of names) assert.ok(byName.has(n), `${n} is not on the roster — spell names as teamMembers does`);
    if (AUDIENCE === null) {
        assert.ok(names.every(n => byName.get(n)?.role === 'CEA'), 'the stand-in is CEAs only');
        // Owner, 8 Nov 2026: "This link will only apply to people with the normal CEA contract and NOT the bilingual
        // contract who will still have their own links." The CONTRACT, as the leave allowance reads it — not the line
        assert.ok(names.every(n => !byName.get(n)?.bilingualContract), 'and nobody on a CEA bilingual contract');
        const due = teamMembers.filter(m => m.role === 'CEA' && !m.bilingualContract && !m.hidden && !m.managerOnly).map(m => m.name);
        assert.deepEqual([...names].sort(), [...due].sort(), 'everyone on a normal CEA contract, and nobody else');
        // A NORMAL CONTRACT ON THE BILINGUAL LINK IS ON THE NEW LINK (owner, 8 Nov 2026, of M. Campbell: "Keep her on the
        // new link"): whoever's base line is bilingual but whose contract is not is still in the list
        const onBilingualLine = teamMembers.filter(m => m.role === 'CEA' && !m.hidden && !m.bilingualContract
            && (m.rosterType === 'bilingual' || (m.rosterChanges ?? []).some(c => c.rosterType === 'bilingual')));
        for (const m of onBilingualLine) assert.ok(names.includes(m.name), `${m.name}: a normal CEA contract on the bilingual link, so on the new link`);
        assert.ok(teamMembers.some(m => m.role === 'CEA' && m.bilingualContract && !m.hidden),
            'a CEA bilingual contract on the roster for the rule to leave out — if none is left, this line can go');
        assert.ok(names.every(n => !byName.get(n)?.hidden), 'and nobody who has left');
    } else {
        assert.equal(new Set(AUDIENCE).size, AUDIENCE.length, 'nobody twice');
    }
});

// ── THE PACK, ON FIREBASE'S SECOND ADDRESS (20 Dec 2026) ── off the retiring Pages mirror, into newlink-pack/: copies of
// the originals under docs/ (which Firebase never serves), held equal here, and the only PDFs the deploy now carries.
test('the pack is served from newlink-pack/ on Firebase\'s second address: outside the installed app, so a phone opens it with Done', () => {
    assert.equal(PACK_BASE, 'https://myb-roster.firebaseapp.com/newlink-pack/');
    for (const f of PACK) {
        const url = PACK_BASE + f.path;
        assert.equal(canOpenOutside({ fileUrl: url, pageUrl: 'https://myb-roster.web.app/newlink.html', standalone: true }), true,
            `${f.path}: inside the app's scope an iPhone would open it with no way back`);
        assert.ok(cspConnect.includes(new URL(url).origin), `${f.path}: the CSP must let the viewer fetch it`);
    }
});

/**
 * Every PDF outside docs/: git's index in a checkout; in a copy with no git index (an unpacked ZIP — an outside review of
 * v30.19, 20 Dec 2026, where `git ls-files` threw), the PDFs on disk outside what git never tracks, as doc-parity reads
 * the repository's files. CI always has the index, so the tracked reading still gates every change.
 * @returns {string[]}
 */
function pdfsOutsideDocs() {
    const cwd = fileURLToPath(REPO_ROOT_URL);
    /** @type {string[]} */ let files;
    try {
        files = execFileSync('git', ['ls-files', '*.pdf'], { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).split('\n');
    } catch {
        const never = /^(?:node_modules|\.git|\.claude\/worktrees|test-results|playwright-report|functions\/node_modules)(?:\/|$)/;
        files = /** @type {string[]} */ (readdirSync(cwd, { recursive: true })).map(f => String(f).replaceAll('\\', '/'))
            .filter(f => f.endsWith('.pdf') && !never.test(f));
    }
    return files.filter(Boolean).filter(f => !f.startsWith('docs/'));
}

test('newlink-pack/ is the pack and nothing else, each file byte-for-byte its original under docs/links-26/', () => {
    const served = pdfsOutsideDocs();
    assert.deepEqual(served.sort(), PACK.map(f => `newlink-pack/${f.path}`).sort(),
        'firebase.json no longer skips PDFs, so every tracked one outside docs/ is deployed: it must be a pack file');
    for (const f of PACK) {
        const copy = readFileSync(new URL(`newlink-pack/${f.path}`, REPO_ROOT_URL));
        assert.ok(copy.equals(readFileSync(new URL(`docs/links-26/${f.path}`, REPO_ROOT_URL))),
            `newlink-pack/${f.path} differs from docs/links-26/${f.path}: copy the new one across`);
    }
});

test('the new link starts on the pack\'s day — not with the timetable, which changes in December', () => {
    // Owner, 2 Nov 2026: "Whilst the new timetable will start in December, the new cea link design will be from January 1st."
    // 8 Nov 2026: "Needs to be changed everywhere that the new link will start in January 2027." When the day is agreed
    // the setting changes (newlink-config.js → START_DAY), so the rule held is the pack's copy, not today's value.
    assert.ok(TIMETABLE_STARTS < START_DAY, 'the new link follows the timetable');
    // ONE START, PAGE AND PACK: the sheets, the read-me and the decks say docs/links-26/tooling/link.mjs → LINK_STARTS
    const pack = /^export const LINK_STARTS = '([^']+)';$/m.exec(readFileSync(new URL('./docs/links-26/tooling/link.mjs', REPO_ROOT_URL), 'utf8'))?.[1];
    assert.ok(pack, 'link.mjs states when the new link starts');
    assert.equal(startsWords(STARTS)?.replace(/^(in|on) /, ''), pack, 'the page says the start the pack says');
});

// ONE START, ITS WORDS DERIVED (an outside audit of v29.65, 17 Dec 2026). The start was in three places, and "date not
// final" was written by hand into two more: agreeing the day meant finding each. Now START_DAY and START_DAY_CONFIRMED
// are the setting; this page's month-or-day and the Selector's qualifier follow from them, and the words live here alone.
test('the start day is the one setting: this page shows its month while it is provisional, and the words follow the flag', async () => {
    assert.match(START_DAY, /^\d{4}-\d{2}-\d{2}$/, 'START_DAY is a whole date');
    assert.equal(STARTS, START_DAY_CONFIRMED ? START_DAY : START_DAY.slice(0, 7), 'this page names the day only once it is agreed');
    assert.equal(startQualifier(false), ' (date not final)');
    assert.equal(startQualifier(true), '', 'an agreed day carries no qualifier');
    assert.equal(startQualifier(), startQualifier(START_DAY_CONFIRMED), 'the default follows the setting');
    // "date not final" is written in ONE served module, so a confirmed day cannot leave a stale copy behind.
    const { servedModules, read: readSrc } = await import('./lib/source-scan.mjs');
    const writers = servedModules().filter(f => /date not final/i.test(readSrc(f).replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '')));
    assert.deepEqual(writers, ['newlink-config.js'], 'only newlink-config.js may write "date not final" — the others ask startQualifier');
});

test('the contact is Sara Silva, S. Silva on the roster — a real member, and the only person the page\'s words name', () => {
    // Owner, 2 Nov 2026: "Sara Silva (S. Silva) is the primary contact for it not me." 8 Nov 2026: "Where it says tell
    // S. Silva. Can you make that Sara Silva."
    assert.equal(CONTACT, 'Sara Silva');
    const rostered = CONTACT.replace(/^(\p{Lu})\p{Ll}+ /u, '$1. ');   // the roster's spelling: an initial and the surname
    assert.equal(rostered, 'S. Silva');
    assert.ok(teamMembers.some(m => m.name === rostered && !m.hidden), 'the person named is on the roster, as S. Silva');
    // Who leads the change is the RMT rep, never the admin (owner, 4 Nov 2026); the words are held where colleagues read
    // them (newlink-render.test.mjs, "S. SILVA LEADS").
    assert.equal(CONTACT_ROLE, 'the RMT rep');
});

test('nothing is written on the canvas under the last card — the footer line was not needed', () => {
    // Owner, 2 Nov 2026, of "S. Silva is the contact for the new link. The proposals were made with the rota-design tools in
    // this app.": "The wording at the very bottom is not needed." The contact is named where views are asked for (above),
    // so the line said nothing the page does not; it went with its setting, its markup and its style.
    assert.equal('CONTACT_LINE' in config, false, 'the setting for the line is gone');
    const html = readFileSync(new URL('./newlink.html', REPO_ROOT_URL), 'utf8');
    const main = html.slice(html.indexOf('<main'), html.indexOf('</main>'));
    assert.ok(main.length > 1000, 'the page\'s <main> was not found — this test is checking nothing');
    assert.doesNotMatch(main, /<p\b[^>]*>\s*<\/p>\s*$/, 'an empty paragraph filled by script sits after the last card');
    assert.match(main, /<\/div>\s*$/, 'the last thing in <main> is the last card, closing');
    const css = readFileSync(new URL('./newlink.css', REPO_ROOT_URL), 'utf8');
    assert.doesNotMatch(css, /\.nl-prepared\b/, 'and no style is left for it');
});

test('the timetable date is Chiltern\'s December 2026 change, on its Sunday', () => {
    // The Trains page held the other copy until it retired (20 Dec 2026); the date is history now, and stays put.
    assert.equal(TIMETABLE_STARTS, '2026-12-13');
    assert.equal(new Date(`${TIMETABLE_STARTS}T12:00:00Z`).getUTCDay(), 0, 'a timetable changes on a Sunday');
});


test('once a design is chosen, the Calendar no longer tells anyone the choice is still to come (the 22 Nov 2026 review)', () => {
    // The notice's words are fixed text the Calendar cannot work out for itself — it may not import this file
    // (newlink-boundary.test.mjs) — so the one line that decides the page is held to them here. The first notice said
    // "Nothing is decided yet"; the vote notice that replaced it (26 Nov 2026) says the choice "will be decided by a vote".
    // Read as the WORDS a member sees (29 Nov 2026): the notice's own element, comments and tags gone, and a FAMILY of
    // "still to come" phrasings rather than one sentence — the first version read two whole files, comments included, for
    // one exact phrase each, and broke when the notice was reworded although nothing had been decided.
    const html = readFileSync(new URL('./index.html', REPO_ROOT_URL), 'utf8').replace(/<!--[\s\S]*?-->/g, '');
    const start = html.indexOf('<div id="newlinkNoticeLb"');
    const end = start < 0 ? -1 : html.slice(start + 1).search(/<div id="[^"]+" class="lb-overlay"/);
    const notice = start < 0 ? '' : html.slice(start, end < 0 ? undefined : start + 1 + end)
        .replace(/<[^>]+>/g, ' ').replace(/&nbsp;|\u00a0/g, ' ').replace(/\s+/g, ' ');
    const says = /\bnothing is decided\b|\b(?:will|is still to|still to|to) be (?:decided|chosen)\b|\bvot(?:e|ing)\b/i.test(notice);
    assert.ok(!says, `CHOSEN is ${CHOSEN}, but the Calendar's New link notice still says the choice is to come: reword or retire it (/new-notice)`);
});

// THE PAGE'S HEAD IS ITS OWN MARKUP (docs/SATIN_ONLY_PLAN.md 2.3), and its line follows the vote (owner, 10 Dec 2026).
// newlink-app.js writes pageLine() over it as the page starts; the markup's copy is what shows before then. Moving STARTS
// (or CHOSEN) without the markup would draw the old line first.
test('the page head\'s line in newlink.html is pageLine(), its last two words held together', () => {
    const html = readFileSync(new URL('newlink.html', REPO_ROOT_URL), 'utf8');
    const m = html.match(/<main[^>]*>\s*(?:<!--[^]*?-->\s*)*<div class="sp-door-head sp-page-head">[^]*?<div class="sp-door-line">([^<]*)<\/div><\/div>/);
    assert.ok(m, 'newlink.html opens its <main> with the page head, the line last in it');
    assert.equal(m[1].replace(/&nbsp;/g, ' '), config.pageLine().replace(/ (\S+)$/, ' $1'),
        'the head in the markup says what newlink-config.js → pageLine() says');
});

// THE LINE NAMES THE CHOSEN DESIGN AND THE MONTH IT STARTS, whichever is set — from a month or a whole day.
test('pageLine names the chosen design and the month it starts', () => {
    const lc = chosenProposal('Level Crossing');
    assert.equal(config.pageLine(lc, '2027-01'), 'Level Crossing is the new CEA link from January 2027.');
    assert.equal(config.pageLine(lc, '2027-01-17'), 'Level Crossing is the new CEA link from January 2027.');
    assert.equal(config.pageLine(lc, '2027-08-01'), 'Level Crossing is the new CEA link from August 2027.');
});

// THE OTHER STAFF REFUSAL NAMES THE PAGES THAT LOGIN CAN OPEN, by hand (newlink-app.js → showNotForYou). A tripwire, not a
// generator: a page joining or leaving the Other Staff list (auth-policy.js → PAGE_POLICIES) fails here, at the line to change.
test('the Other Staff refusal names exactly the pages an Other Staff login may open', async () => {
    const { PAGE_POLICIES } = await import('../auth-policy.js');
    const open = Object.entries(PAGE_POLICIES).filter(([, p]) => /** @type {any} */ (p).otherStaff).map(([k]) => k).sort();
    assert.deepEqual(open, ['calendar', 'settings'], 'the pages an Other Staff login may open changed: reword newlink-app.js → showNotForYou');
    assert.match(readFileSync(new URL('newlink-app.js', REPO_ROOT_URL), 'utf8'), /'The Calendar and Settings work as normal\.'/);
});

// ONE LAST DAY FOR A PREFERRED WEEK: the Links Selector's line and the Calendar's notice ask for the same thing, and the
// notice may not import the date (newlink-boundary.test.mjs) — moved once already, on 22 Dec 2026.
test('the Calendar\'s notice and the Links Selector ask for a preferred week by the same day', () => {
    const [y, m, d] = config.PREFERENCE_LAST_DAY.split('-').map(Number);
    const notices = readFileSync(new URL('calendar-notices.js', REPO_ROOT_URL), 'utf8');
    const last = /newlink_week_2026_done';[\s\S]*?LAST_DAY\s*=\s*'([^']+)'/.exec(notices)?.[1];
    assert.equal(last, `${d} ${['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][m - 1]} ${y}`);
    const words = new Date(y, m - 1, d).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' }).replace(',', '');
    const notice = /id="newlinkNoticeContent"[\s\S]*?notice-actions/.exec(readFileSync(new URL('index.html', REPO_ROOT_URL), 'utf8'))?.[0].replace(/&nbsp;/g, ' ') ?? '';
    assert.ok(notice.includes(`by ${words}`), `the notice's words name ${words}`);
});
