// @ts-check
// @lane hygiene
/**
 * newlink-config.test.mjs — the new link page's settings: the chosen design, the start, the contact, and the gate.
 * Run: node scripts/run-tests.mjs test/newlink-config.test.mjs   (part of `npm run test:hygiene`)
 *
 * The page is open to everyone on a CEA contract and the managers (owner decision), and decided since the vote (CHOSEN). The
 * gate is auth-policy.js's `newlink` policy; since its audience is written there (auth-policy.js may not import this file),
 * the failure held here is the two copies of who the page is for drifting apart — and a CHOSEN that names no design on the
 * shortlist.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { matchesGlob } from 'node:path/posix';
import { repoFiles } from '../scripts/repo-files.mjs';
import { PACK } from '../newlink-data.js';
import { canOpenOutside } from '../pdf-viewer-core.js';
import * as config from '../newlink-config.js';
import { weekToStart, weeksDecided, CHOSEN, STARTS, START_DAY, START_DAY_CONFIRMED, startQualifier, TIMETABLE_STARTS, CONTACT, CONTACT_ROLE, PACK_BASE, FILM, chosenProposal } from '../newlink-config.js';
import { startsWords, designName } from '../newlink-render.js';
import { PROPOSALS } from '../newlink-proposals.js';
import { PAGE_POLICIES, requirePage, canOpenNewlink, rolesFor } from '../auth-policy.js';
import { teamMembers, CONFIG, cea2027Roster, getBaseShift, validateRosterPatterns } from '../roster-data.js';
import { dayOn, startDate } from '../links-selector-core.js';
import { isChristmasLeaveDay } from '../christmas-leave.js';
import { formatISO } from '../date-format.js';
import { inventedRow } from '../test-fixtures/invented-members.mjs';
import { NAV_PAGES } from '../nav-destinations.js';

const REPO_ROOT_URL = new URL('../', import.meta.url);
/** The CSP's connect-src, from firebase.json's header. */
const cspConnect = /connect-src ([^;]+)/.exec(JSON.parse(readFileSync(new URL('firebase.json', REPO_ROOT_URL), 'utf8')).hosting.headers
    .flatMap((/** @type {any} */ h) => h.headers).find((/** @type {any} */ h) => h.key === 'Content-Security-Policy').value)?.[1].split(' ') ?? [];

/** The contact, as the roster spells them: an initial and the surname. */
const ROSTERED_CONTACT = CONTACT.replace(/^(\p{Lu})\p{Ll}+ /u, '$1. ');

test('the page is open — the policy and the pill agree', () => {
    assert.deepEqual(PAGE_POLICIES.newlink.role, ['admin', 'newlinkPreview', 'newlinkAudience']);
    assert.equal(PAGE_POLICIES.newlink.requireNamed, true, 'signed-in only (owner decision)');
    assert.equal(NAV_PAGES.find(p => p.id === 'newlink')?.newlinkAudienceOnly, true, 'the pill has its own gate, read through canOpenNewlink');

    // The decision itself, through the REAL lists and the real roster (requirePage reads both), not roles made up for the
    // test. The examples are found on the roster rather than named, so a leaver cannot break the test, and each is asserted
    // to exist, so a missing one cannot quietly pass it.
    const decide = (/** @type {string} */ member) => requirePage({ status: 'named', member }, 'newlink').decision;
    const someone = (/** @type {string} */ what, /** @type {(m: any) => boolean} */ f) => {
        const m = teamMembers.find(x => !x.hidden && !CONFIG.ADMIN_NAMES.includes(x.name) && !CONFIG.NEWLINK_PREVIEW.includes(x.name) && f(x));
        assert.ok(m, `the roster has ${what}`); return /** @type {string} */ (m.name); };
    assert.equal(decide(CONFIG.ADMIN_NAMES[0]), 'allow', 'the admin');
    assert.equal(decide(ROSTERED_CONTACT), 'allow', 'the new link\'s contact (owner decision)');
    assert.equal(decide(someone('a normal CEA contract', m => m.role === 'CEA' && !m.bilingualContract)), 'allow', 'everyone with a CEA contract');
    assert.equal(decide(CONFIG.MANAGER_NAMES[0]), 'allow', 'and the managers');
    assert.equal(decide(someone('a CEA bilingual contract', m => m.role === 'CEA' && m.bilingualContract)), 'forbidden',
        'a CEA bilingual contract keeps its own links (owner decision)');
    assert.equal(decide(someone('a CES', m => m.role === 'CES')), 'forbidden', 'not a CES');
    assert.equal(decide(someone('a Dispatcher', m => m.role === 'Dispatcher')), 'forbidden', 'nor a Dispatcher');
    const hidden = teamMembers.find(m => m.hidden && !m.managerOnly && m.role === 'CEA' && !m.bilingualContract);
    if (hidden) assert.equal(decide(hidden.name), 'forbidden', 'a CEA hidden from the roster is not on the new link');
    assert.equal(requirePage({ status: 'signedOut', member: null }, 'newlink').decision, 'login');
});

test('the gate lets in everyone on a normal CEA contract, and the managers — for every name on the roster', () => {
    // The CONTRACT, as the leave allowance reads it, not the line (owner decision). Written out here from the roster's own
    // fields, so a change to the role in auth-policy.js, a contract or a manager is a change somebody has to mean.
    const normalCea = teamMembers.filter(m => m.role === 'CEA' && !m.bilingualContract && !m.hidden && !m.managerOnly);
    const audience = new Set([...normalCea.map(m => m.name), ...CONFIG.MANAGER_NAMES]);
    // "Keep her on the new link": a normal contract on the bilingual LINE is still in.
    for (const m of teamMembers.filter(m => m.role === 'CEA' && !m.hidden && !m.bilingualContract
        && (m.rosterType === 'bilingual' || (m.rosterChanges ?? []).some(c => c.rosterType === 'bilingual')))) assert.ok(audience.has(m.name));
    assert.ok(teamMembers.some(m => m.role === 'CEA' && m.bilingualContract && !m.hidden), 'premise: a CEA bilingual contract for the rule to leave out');
    const names = [...new Set([...teamMembers.map(m => m.name), ...CONFIG.ADMIN_NAMES, ...CONFIG.MANAGER_NAMES, ...CONFIG.NEWLINK_PREVIEW])];
    const disagree = names.filter(n => rolesFor(n).newlinkAudience !== audience.has(n));
    assert.deepEqual(disagree, [], 'auth-policy.js `newlinkAudience` is not everyone on a normal CEA contract, and the managers');
    assert.ok(audience.size >= 20, `the audience reads as ${audience.size} people`);
});

test('the pill is offered to exactly the people the page admits — every name on the roster', () => {
    // A pill without the page bounces somebody, and a page without the pill is reachable only by typing its address.
    const names = [...new Set([...teamMembers.map(m => m.name), ...CONFIG.ADMIN_NAMES, ...CONFIG.NEWLINK_PREVIEW])];
    const disagree = names.filter(n => canOpenNewlink(n) !== (requirePage({ status: 'named', member: n }, 'newlink').decision === 'allow'));
    assert.deepEqual(disagree, []);
    // A name spelt differently from teamMembers would grant nobody, silently.
    for (const n of CONFIG.NEWLINK_PREVIEW) {
        assert.ok(teamMembers.some(m => m.name === n && !m.hidden), `${n} is not an active name on the roster — spell it as teamMembers does`);
    }
});

// Both pages read it through `chosenProposal`, which throws on a name off the shortlist: a typo fails here, before it ships.
test('the chosen design is one of the shortlist, by its name on the page — and anything else is refused loudly', () => {
    const names = PROPOSALS.map(designName);
    assert.deepEqual([...names].sort(), ['Balanced V6', 'Level Crossing', 'Middle Ground'], 'premise: the shortlist the setting names from');
    assert.ok(names.includes(CHOSEN), `CHOSEN is "${CHOSEN}", which is not one of the shortlist — spell it as the page does: ${names.join(', ')}`);
    assert.equal(designName(chosenProposal()), CHOSEN);
    for (const typo of ['Short Run', 'balanced v6', 'Balanced V6 — Dec 2026', 'MB-26-V6', ' Balanced V6', '']) {
        assert.throws(() => chosenProposal(typo), /not one of the shortlist/, JSON.stringify(typo));
    }
});

// newlink-pack/ holds the files staff were handed at the vote, and the only PDFs the deploy carries.
test('the pack is served from newlink-pack/ on Firebase\'s second address: outside the installed app, so a phone opens it with Done', () => {
    assert.equal(PACK_BASE, 'https://myb-roster.firebaseapp.com/newlink-pack/');
    for (const f of PACK) {
        const url = PACK_BASE + f.path;
        assert.equal(canOpenOutside({ fileUrl: url, pageUrl: 'https://myb-roster.web.app/newlink.html', standalone: true }), true,
            `${f.path}: inside the app's scope an iPhone would open it with no way back`);
        assert.ok(cspConnect.includes(new URL(url).origin), `${f.path}: the CSP must let the viewer fetch it`);
    }
});

/** Every PDF outside docs/ (scripts/repo-files.mjs: git's index, or the files on disk in an unpacked ZIP). */
const pdfsOutsideDocs = () => repoFiles(fileURLToPath(REPO_ROOT_URL)).filter(f => f.endsWith('.pdf') && !f.startsWith('docs/'));

test('newlink-pack/ is the pack and nothing else', () => {   // each file's own bytes: newlink-data.test.mjs
    const served = pdfsOutsideDocs();
    assert.deepEqual(served.sort(), PACK.map(f => `newlink-pack/${f.path}`).sort(),
        'firebase.json no longer skips PDFs, so every tracked one outside docs/ is deployed: it must be a pack file');
});

test('the film: about the chosen design, its files served, its parts where its captions say, its voice credited', () => {
    assert.equal(FILM.design, CHOSEN, 'another design is chosen: the film speaks of the old one, so the page hides it');
    const at = (/** @type {string} */ f) => readFileSync(new URL(f, REPO_ROOT_URL));
    const film = at(`newlink-pack/${FILM.file}`), html = at('newlink.html').toString();
    // Its index comes first, or a phone downloads all of it before the first picture.
    assert.ok(film.indexOf('moov') > 0 && film.indexOf('moov') < film.indexOf('mdat'), 'not saved for streaming (ffmpeg -movflags +faststart)');
    // Its length, from the film itself: the movie header's time scale, then its duration.
    const mvhd = film.indexOf('mvhd') + 4; assert.equal(film[mvhd], 0, 'premise: a version 0 header');
    const secs = Math.round(film.readUInt32BE(mvhd + 16) / film.readUInt32BE(mvhd + 12)), length = `${Math.floor(secs / 60)} min ${secs % 60}`;
    assert.ok(FILM.meta.endsWith(`${length} sec`), `the files card says "${FILM.meta}"; the film is ${length} sec`);
    assert.ok(html.replace(/&nbsp;/g, ' ').includes(length), `the film card does not say ${length}`);
    assert.ok(html.includes(`13&nbsp;MB`) && Math.round(film.length / 1e6) === 13, 'the size the button says');
    const cues = [...at(`newlink-pack/${FILM.captions}`).toString().matchAll(/^(\d\d):(\d\d):(\d\d\.\d+) -->/gm)].map(m => +m[1] * 3600 + +m[2] * 60 + +m[3]);
    assert.ok(cues.length > 20);
    for (const p of FILM.parts) assert.ok(cues.some(c => c >= p.at && c - p.at < 1.3), `${p.label}: no words begin just after ${p.at}s`);
    assert.match(at('newlink-pack/CREDITS.md').toString(), /VCTK Corpus, University of Edinburgh/);
    assert.match(at('newlink-tips.js').toString(), /VCTK Corpus<\/a>, University of Edinburgh/, 'the licence asks for the credit where the film is shown');
});

test('the film may be kept for a while, or an iPhone cannot play it', () => {
    // Hosting answers a request for PART of a file (206) only when the file is cacheable; a `no-cache` one comes whole (200),
    // and Safari will not play a video sent so. The last rule to match is the one sent.
    const { headers } = JSON.parse(readFileSync(new URL('firebase.json', REPO_ROOT_URL), 'utf8')).hosting;
    const rules = headers.filter((/** @type {any} */ h) => matchesGlob(`/newlink-pack/${FILM.file}`, h.source) && h.headers.some((/** @type {any} */ x) => x.key === 'Cache-Control'));
    assert.match(rules.at(-1).headers.find((/** @type {any} */ x) => x.key === 'Cache-Control').value, /^public, max-age=[1-9]/);
});

test('the new link starts on the pack\'s day — not with the timetable, which changes in December', () => {
    // When the day is agreed the setting changes (newlink-config.js → START_DAY), so the rule held is the pack's copy, not
    // today's value.
    assert.ok(TIMETABLE_STARTS < START_DAY, 'the new link follows the timetable');
    // ONE START, PAGE AND PACK: the sheets, the presentations and the film all say January 2027, and none can be redrawn here.
    // A day in that month agrees with them. Another month does not: tell the owner before changing this line.
    assert.match(String(startsWords(STARTS)), /\bJanuary 2027$/, 'the page says a start the pack does not');
});

// START_DAY and START_DAY_CONFIRMED are the setting; this page's month-or-day and the Selector's qualifier follow from them.
test('the start day is the one setting: this page shows its month while it is provisional, and the words follow the flag', async () => {
    assert.match(START_DAY, /^\d{4}-\d{2}-\d{2}$/, 'START_DAY is a whole date');
    assert.equal(STARTS, START_DAY_CONFIRMED ? START_DAY : START_DAY.slice(0, 7), 'this page names the day only once it is agreed');
    assert.equal(startQualifier(false, '2027-01-16'), ' (date not final)');
    assert.equal(startQualifier(false, START_DAY), ' (start day not agreed yet)', 'the day gone by unagreed: both pages say so (links audit, 27 Dec 2026)');
    assert.equal(startQualifier(true), '', 'an agreed day carries no qualifier');
    assert.equal(startQualifier(), startQualifier(START_DAY_CONFIRMED), 'the default follows the setting');
    // "date not final" is written in ONE served module, so a confirmed day cannot leave a stale copy behind.
    const { servedModules, read: readSrc } = await import('./lib/source-scan.mjs');
    const writers = servedModules().filter(f => /date not final/i.test(readSrc(f).replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '')));
    assert.deepEqual(writers, ['newlink-config.js'], 'only newlink-config.js may write "date not final" — the others ask startQualifier');
});

// Left to a second setting, a mover's Calendar drew the new link while both pages said its day was not final (2 Jan 2027).
test('a move in the app makes the start day agreed by itself, and the first move is on that day', async () => {
    const mover = inventedRow({ rosterChanges: [{ from: startDate(), rosterType: 'cea2027', currentWeek: 7 }] });
    const before = teamMembers.length;
    teamMembers.push(mover);
    try {
        const moved = await import(new URL('../newlink-config.js?moved', import.meta.url).href);
        assert.deepEqual([moved.START_DAY_CONFIRMED, moved.STARTS, moved.startQualifier()], [true, START_DAY, '']);
    } finally { teamMembers.length = before; }
    const first = teamMembers.flatMap(m => m.rosterChanges ?? []).filter(c => c.rosterType === 'cea2027').map(c => formatISO(c.from)).sort()[0];
    assert.ok(!first || (first === START_DAY && START_DAY_CONFIRMED), `the first move is on ${first}, and the pages say ${START_DAY}`);
});

test('the contact is the owner\'s choice, a real member of the roster, and named by the role that leads the change', () => {
    // Owner decisions: who it is, spelt in full, and never the admin; the words are held where colleagues read them
    // (newlink-render.test.mjs, "THE CONTACT LEADS THE CHANGE").
    assert.equal(CONTACT, 'Sara Silva');
    assert.ok(teamMembers.some(m => m.name === ROSTERED_CONTACT && !m.hidden), 'the person named is on the roster');
    assert.equal(CONTACT_ROLE, 'the RMT rep');
});

test('nothing is written on the canvas under the last card — the footer line was not needed', () => {
    // Owner decision. The contact is named where views are asked for, so the line said nothing the page does not.
    assert.equal('CONTACT_LINE' in config, false, 'the setting for the line is gone');
    const html = readFileSync(new URL('./newlink.html', REPO_ROOT_URL), 'utf8');
    const main = html.slice(html.indexOf('<main'), html.indexOf('</main>'));
    assert.ok(main.length > 1000, 'the page\'s <main> was not found — this test is checking nothing');
    assert.doesNotMatch(main, /<p\b[^>]*>\s*<\/p>\s*$/, 'an empty paragraph filled by script sits after the last card');
    assert.match(main, /<\/div>\s*$/, 'the last thing in <main> is the last card, closing');
    const css = readFileSync(new URL('./newlink.css', REPO_ROOT_URL), 'utf8');
    assert.doesNotMatch(css, /\.nl-prepared\b/, 'and no style is left for it');
});

// THE ROSTER WAITING FOR THE LINK IS THE ONE COLLEAGUES CHOSE. `cea2027Roster` is a second copy of it, counted
// from a second copy of the start day; nobody is on it until docs/NEW_LINK_START.md → "The moves".
test('the new link in the roster is the chosen design, cell for cell, counted from the day the pages give', () => {
    assert.deepEqual(cea2027Roster, Object.fromEntries(Object.entries(chosenProposal().patterns).map(([week, days]) => [week, { ...days }])));
    assert.equal(formatISO(CONFIG.CEA2027_ROSTER_REFERENCE_DATE), START_DAY, 'move CONFIG.CEA2027_ROSTER_REFERENCE_DATE with START_DAY, or every line is weeks out');
    assert.equal(validateRosterPatterns({ cea2027Roster }), 0);
});
// THE REHEARSAL: from every starting line, a colleague moved as that page says keeps every day before the start, and gets
// after it exactly the days the Links Selector showed them — which counts its weeks by sums of its own.
test('moved onto the new link from any line: the days before are untouched, and every day after is the Selector\'s', () => {
    const shown = (/** @type {any} */ m, /** @type {Date} */ d) => isChristmasLeaveDay(m, d) ? 'AL' : getBaseShift(m, d);
    let kept = 0, moved = 0;
    for (let line = 1; line <= CONFIG.CEA2027_ROSTER_WEEKS; line++) {
        const today = inventedRow({ currentWeek: (line - 1) % CONFIG.MAIN_ROSTER_WEEKS + 1 });
        const mover = { ...today, rosterChanges: [{ from: startDate(), rosterType: 'cea2027', currentWeek: line }] };
        for (const d = new Date(2026, 0, 1, 12); d.getFullYear() < 2029; d.setDate(d.getDate() + 1)) {
            const sel = dayOn(chosenProposal(), line, d);
            assert.equal(shown(mover, d), sel.blank ? shown(today, d) : sel.shift, `line ${line}, ${formatISO(d)}`);
            if (sel.blank) kept++; else moved++;
        }
    }
    assert.ok(kept > 26 * 365 && moved > 26 * 700, `premise: ${kept} days before the move and ${moved} after it were read`);
});

test('the timetable date is Chiltern\'s December 2026 change, on its Sunday', () => {
    assert.equal(TIMETABLE_STARTS, '2026-12-13');
    assert.equal(new Date(`${TIMETABLE_STARTS}T12:00:00Z`).getUTCDay(), 0, 'a timetable changes on a Sunday');
});

// newlink-app.js writes pageLine() over it as the page starts; the markup's copy is what shows before then. Moving STARTS
// (or CHOSEN) without the markup would draw the old line first.
test('the page head\'s line in newlink.html is pageLine(), its last two words held together', () => {
    const html = readFileSync(new URL('newlink.html', REPO_ROOT_URL), 'utf8');
    const m = html.match(/<main[^>]*>\s*(?:<!--[^]*?-->\s*)*<div class="sp-door-head sp-page-head">[^]*?<div class="sp-door-line">([^<]*)<\/div><\/div>/);
    assert.ok(m, 'newlink.html opens its <main> with the page head, the line last in it');
    assert.equal(m[1].replace(/&nbsp;/g, ' '), config.pageLine(undefined, undefined, START_DAY).replace(/ (\S+)$/, ' $1'),
        'the head in the markup says what newlink-config.js → pageLine() says');
    // The Staff Guide names the month too, by hand.
    assert.ok(readFileSync(new URL('staff-guide.html', REPO_ROOT_URL), 'utf8').includes(`the guide to the new link ${config.pageLine(undefined, undefined, START_DAY).match(/from \w+ \d+/)?.[0]}`),
        'staff-guide.html\'s New CEA Link line names another month than newlink-config.js → STARTS');
});

// THE LINE NAMES THE CHOSEN DESIGN AND THE MONTH IT STARTS, whichever is set — from a month or a whole day.
test('pageLine names the chosen design and the month it starts', () => {
    const lc = chosenProposal('Level Crossing');
    assert.equal(config.pageLine(lc, '2027-01', '2027-01-31'), 'Level Crossing is the new link from January 2027.');
    assert.equal(config.pageLine(lc, '2027-01', '2027-02-01'), 'Level Crossing is the new link. Its start day is not agreed yet.');
    assert.equal(config.pageLine(lc, '2027-01-17', '2027-06-01'), 'Level Crossing is the new link from January 2027.');
    assert.equal(config.pageLine(lc, '2027-08-01'), 'Level Crossing is the new link from August 2027.');
});

// THE OTHER STAFF REFUSAL NAMES THE PAGES THAT LOGIN CAN OPEN, by hand (newlink-config.js → refusalWords). A tripwire, not a
// generator: a page joining or leaving the Other Staff list (auth-policy.js → PAGE_POLICIES) fails here, at the line to change.
test('the Other Staff refusal names exactly the pages an Other Staff login may open', () => {
    const open = Object.entries(PAGE_POLICIES).filter(([, p]) => /** @type {any} */ (p).otherStaff).map(([k]) => k).sort();
    assert.deepEqual(open, ['calendar', 'settings'], 'the pages an Other Staff login may open changed: reword newlink-config.js → refusalWords');
    assert.equal(config.refusalWords({ page: 'x', does: 'It is', otherStaff: true }).help, 'The Calendar and Settings work as normal.');
});

// THE MOVES ARE RELEASED BEFORE THE START: a mover's Calendar already draws the new link from that day, and both pages went on saying "not on your roster yet".
test('a colleague whose move is in the app has a week to start on, until the day it begins; nobody moved, nothing is decided', () => {
    const START = new Date(2027, 0, 17, 12), mover = { name: 'Q. Moverexample', rosterChanges: [{ from: new Date(2026, 5, 7, 12), currentWeek: 3 }, { from: START, rosterType: 'cea2027', currentWeek: 7 }] };
    assert.deepEqual(['2027-01-08', '2027-01-16', '2027-01-17', '2027-02-01'].map(day => weekToStart(mover, day)), [7, 7, null, null]);
    for (const nobody of [null, undefined, {}, { rosterChanges: [{ from: START, rosterType: 'bilingual', currentWeek: 2 }] }]) assert.equal(weekToStart(nobody, '2027-01-08'), null);
    assert.deepEqual([weeksDecided([{}, mover]), weeksDecided([{}, { rosterChanges: [{ from: START, currentWeek: 2 }] }])], [true, false]);
});
