// @ts-check
// @lane hygiene
/**
 * newlink-config.test.mjs — the new link page's settings, and the one switch that must not be flipped alone.
 * Run: node scripts/run-tests.mjs test/newlink-config.test.mjs   (part of `npm run test:hygiene`)
 *
 * `PHASE` is the page's lifecycle switch: 'preview' until v25.59 (the admin and the named previewers, CONFIG.NEWLINK_PREVIEW,
 * S. Silva since v25.33), 'open' since v25.60 (owner, 9 Nov 2026: "send the new links section live for everyone with a cea
 * contract and the managers"), and 'decided' once CHOSEN names the design chosen (owner, 10 Nov 2026). Two failures are possible and both are silent in the app — the policy widened ahead of the
 * switch, or the switch flipped to a phase whose gate does not exist, so the page tells colleagues it is open while nobody
 * but the admin can reach it. And since the gate's audience is written in auth-policy.js (which may not import this file),
 * a third: the two copies of who the page is for drifting apart. This file holds the switch, the policy, the pill and the
 * two copies to one story.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as config from '../newlink-config.js';
import { PHASE, CHOSEN, CLOSES, STARTS, START_DAY, START_DAY_CONFIRMED, startQualifier, TIMETABLE_STARTS, CONTACT, CONTACT_ROLE, AUDIENCE, audienceNames, PACK_BASE, HAVE_YOUR_SAY } from '../newlink-config.js';
import { CHANGE_DATE } from '../trains-data.js';
import { closesWords, startsWords, designName } from '../newlink-render.js';
import { PROPOSALS } from '../link-designer-proposals.js';
import { PAGE_POLICIES, requirePage, canOpenNewlink, rolesFor } from '../auth-policy.js';
import { teamMembers, CONFIG } from '../roster-data.js';
import { NAV_PAGES } from '../nav-destinations.js';

// Tests live in test/ but address files from the repository root (moved 24 Nov 2026).
const REPO_ROOT_URL = new URL('../', import.meta.url);

test('the page is open — the switch, the policy and the pill agree', () => {
    // Past 'preview' exactly while the policy admits the audience: the switch and its gate move together or this fails.
    // 'decided' (owner, 10 Nov 2026) is open to the same people: it changes what the page says, never who may read it.
    assert.equal(PHASE, CHOSEN === null ? 'open' : 'decided', 'open since v25.60 (owner, 9 Nov 2026), decided once CHOSEN names the design');
    assert.equal(PAGE_POLICIES.newlink.role.includes('newlinkAudience'), PHASE !== 'preview', 'the switch and the gate have parted');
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

// THE DECIDED STATE IS ONE LINE (owner, 10 Nov 2026: "Add a 'decided' state"), and the line can be mistyped. The page refuses a
// name that is not on the shortlist — it goes on as though nothing were chosen (newlink-render.test.mjs) — so a typo would
// ship silently as "no decision"; this is where it fails instead, before it ships.
test('the chosen design is one of the shortlist by its name on the page, or null — and the phase follows it', () => {
    const names = PROPOSALS.map(designName);
    assert.deepEqual([...names].sort(), ['Balanced V6', 'Level Crossing', 'Middle Ground'], 'premise: the shortlist the setting names from');
    assert.ok(CHOSEN === null || names.includes(CHOSEN), `CHOSEN is "${CHOSEN}", which is not one of the shortlist — spell it as the page does: ${names.join(', ')}`);
    assert.equal(PHASE === 'decided', CHOSEN !== null, 'PHASE follows CHOSEN, so the two cannot disagree');
});

test('the closing date is a real day, or null — "a date to be agreed"', () => {
    // Both branches check something (test audit, 7 Nov 2026). This returned early while CLOSES is null — the setting as
    // it ships today — so it passed having checked nothing, not even that the page then says "a date to be agreed".
    if (CLOSES === null) {
        assert.equal(closesWords(CLOSES), 'a date to be agreed');
        return;
    }
    assert.match(CLOSES, /^\d{4}-\d{2}-\d{2}$/);
    const [y, mo, d] = CLOSES.split('-').map(Number);
    const day = new Date(y, mo - 1, d);
    assert.ok(day.getFullYear() === y && day.getMonth() === mo - 1 && day.getDate() === d, `${CLOSES} is not a day`);
    assert.notEqual(closesWords(CLOSES), 'a date to be agreed', 'a set date is said as a date');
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

test('the pack base is the served docs folder, over https', () => {
    assert.match(PACK_BASE, /^https:\/\/[^/]+\/.*docs\/links-26\/$/);
});

test('the drafted words promise nothing the page does not do, and name no recommendation', () => {
    const words = HAVE_YOUR_SAY.join(' ');
    assert.doesNotMatch(words, /recommend/i);
    // Who leads the change is said in the card where views are asked for — Sara Silva, as the RMT rep, never the admin
    // (owner, 4 Nov 2026) — and nothing more about how the choice is made: "It is deliberately vague."
    assert.equal(CONTACT_ROLE, 'the RMT rep');
    assert.match(words, /Sara Silva, the RMT rep, is leading the change\./);
    assert.doesNotMatch(words, /\badmin\b|G\. Miller|managers decide/i, 'nothing gives the impression that the admin, or the managers, choose among the three');
    // A vote decides it (owner, 28 Nov 2026, as the Calendar's notice says), and HOW the vote is run is not settled, so
    // nothing is said about that: the one "decided by" is the vote's.
    assert.match(words, /Which of the three proposals goes forward will be decided by a vote\./);
    assert.doesNotMatch(words.replace('decided by a vote', ''), /final call|\bdecides?\b|decided by|goes to the managers/i, 'and no more');
    assert.doesNotMatch(words, /ballot|online|in person|polling|how to vote/i, 'nothing about how the vote is run');
    assert.match(words, /does not collect/, 'and that the page itself collects nothing');
    // Every other state of the page is held to the same two patterns in newlink-render.test.mjs ("S. SILVA LEADS").
});

test('the new link starts in January 2027, the day not yet known — not with the timetable, which changes in December', () => {
    // Owner, 2 Nov 2026: "Whilst the new timetable will start in December, the new cea link design will be from January 1st."
    // 8 Nov 2026: "Needs to be changed everywhere that the new link will start in January 2027. We don't now know exactly
    // what day."
    assert.equal(STARTS, '2027-01');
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
    const words = HAVE_YOUR_SAY.join(' ');
    assert.match(HAVE_YOUR_SAY[0], /^Tell Sara Silva or your manager/, 'Have your say names the contact, in full');
    assert.match(HAVE_YOUR_SAY[1], /^Sara Silva, the RMT rep, is leading the change\.$/);
    // no member is named by the roster's own spelling: the contact is named in full, and nobody else is named at all
    const named = teamMembers.map(m => m.name)
        .filter(n => words.includes(n) || (n !== rostered && words.includes(n.split(' ').pop())));
    assert.deepEqual(named, [], 'no other member is named as the person to ask');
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

test('the timetable date here is the Trains page\'s own — one date, two copies, pinned together', () => {
    // A copy, so this page does not load the whole timetable to know one day of it (test audit, 7 Nov 2026).
    assert.equal(TIMETABLE_STARTS, CHANGE_DATE,
        'the New link page and the Trains page disagree about when the new timetable starts — change both, together');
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
    if (CHOSEN === null) assert.ok(says, 'premise: while nothing is chosen the notice says so — if it has been retired, this test can go with it');
    else assert.ok(!says, `CHOSEN is ${CHOSEN}, but the Calendar's New link notice still says the choice is to come: reword or retire it (/new-notice)`);
});

// THE PAGE'S HEAD IS ITS OWN MARKUP (docs/SATIN_ONLY_PLAN.md 2.3), and its line follows the vote (owner, 10 Dec 2026).
// newlink-app.js writes pageLine() over it as the page starts, so a page served another choice says so; the markup's copy
// is what shows before then. Naming a design in CHOSEN (or moving STARTS) without the markup would draw the old line first.
test('the page head\'s line in newlink.html is pageLine(), its last two words held together', () => {
    const html = readFileSync(new URL('newlink.html', REPO_ROOT_URL), 'utf8');
    const m = html.match(/<main[^>]*>\s*(?:<!--[^]*?-->\s*)*<div class="sp-door-head sp-page-head">[^]*?<div class="sp-door-line">([^<]*)<\/div><\/div>/);
    assert.ok(m, 'newlink.html opens its <main> with the page head, the line last in it');
    assert.equal(m[1].replace(/&nbsp;/g, ' '), config.pageLine().replace(/ (\S+)$/, ' $1'),
        'the head in the markup says what newlink-config.js → pageLine() says');
});

// THE LINE NAMES ONLY WHAT THE PAGE SHOWS (15 Dec 2026): it went straight from CHOSEN and STARTS, so a typo in CHOSEN named a
// design the status card (which refuses it) called undecided, and an unreadable STARTS read "from undefined NaN".
test('pageLine names a design and a month only when both are readable, as the status card does', () => {
    const open = 'The three shortlisted proposals for the new CEA link, to read and compare.';
    assert.equal(config.pageLine('Typo', '2027-01'), open, 'a name not on the shortlist');
    assert.equal(config.pageLine('Balanced V6', 'soon'), open, 'a start that is not a month');
    assert.equal(config.pageLine('Balanced V6', '2027-13'), open, 'a month that does not exist');
    assert.equal(config.pageLine(null, '2027-01'), open, 'nothing chosen');
    assert.equal(config.pageLine('Level Crossing', '2027-01'), 'Level Crossing is the new CEA link from January 2027. Read it beside the other two on the shortlist.');
    assert.equal(config.pageLine('Level Crossing', '2027-01-17'), 'Level Crossing is the new CEA link from January 2027. Read it beside the other two on the shortlist.');
    assert.equal(config.pageLine('Level Crossing', '2027-01', { invite: false }), 'Level Crossing is the new CEA link from January 2027.',
        'a colleague the page is not for is not asked to read it');
});

// THE OTHER STAFF REFUSAL NAMES THE PAGES THAT LOGIN CAN OPEN, by hand (newlink-app.js → showNotForYou). A tripwire, not a
// generator: a page joining or leaving the Other Staff list (auth-policy.js → PAGE_POLICIES) fails here, at the line to change.
test('the Other Staff refusal names exactly the pages an Other Staff login may open', async () => {
    const { PAGE_POLICIES } = await import('../auth-policy.js');
    const open = Object.entries(PAGE_POLICIES).filter(([, p]) => /** @type {any} */ (p).otherStaff).map(([k]) => k).sort();
    assert.deepEqual(open, ['calendar', 'settings', 'trains'], 'the pages an Other Staff login may open changed: reword newlink-app.js → showNotForYou');
    assert.match(readFileSync(new URL('newlink-app.js', REPO_ROOT_URL), 'utf8'), /'The Calendar, Trains and Settings work as normal\.'/);
});
