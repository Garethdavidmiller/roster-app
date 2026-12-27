// @ts-check
// @lane hygiene
/**
 * newlink-render.test.mjs — every surface the new link page can show, built in Node.
 * Run: node scripts/run-tests.mjs test/newlink-render.test.mjs   (part of `npm run test:hygiene`)
 *
 * The page's three rules (newlink-render.js header) are properties of its HTML, so they are tested on the HTML the real
 * builders produce from the real data: A GUIDE TO ONE, THE RECORD OF THREE (a cost beside every gain, the record A to Z,
 * no recommendation in any state), NOT YOUR ROSTER (each proposal's weeks flagged, numbered and never dated) and TEACH IN PLACE (a sentence before every table, every figure
 * tied to its label for a screen reader). e2e/newlink.spec.js drives the same builders through the real page.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
    dutyKind, designName, ifYou, renderStatus, renderList, renderChanges, renderDiffers, renderFigures,
    renderPersonas, renderPersonaChips, renderWeeks, renderAllWeeks, renderWeeksKey, renderWeeksTabs, renderPack, fileRow, figuresKey,
    glanceFile, personaStatus, weeksStatus, weeksTitle, aToZ, renderSheetNote,
    SELECTOR_URL, selectorHref,
} from '../newlink-render.js';
import { PROPOSALS } from '../newlink-proposals.js';
import { COLUMNS, DIFFERS, DIFFER_RULE, PERSONAS as ALL_PERSONAS, NOTES, PACK } from '../newlink-data.js';
import { CHANGES, TODAY_TIMES, guidePersonas, newShiftTimes } from '../newlink-guide.js';
import { FOR_WHOM, pageLine, chosenProposal, linkStarted } from '../newlink-config.js';
import { isCoverWeek } from '../newlink-proposals.js';
import { CARD_TIPS } from '../newlink-tips.js';

// Tests live in test/ but address files from the repository root (moved 24 Nov 2026).
const REPO_ROOT_URL = new URL('../', import.meta.url);

const count = (/** @type {string} */ s, /** @type {RegExp} */ re) => (s.match(re) || []).length;
/** The one-page comparison, as newlink-app.js finds it for "Where they differ" — its own helper, not a copy of it. */
const GLANCE = glanceFile(PACK);
/** The design the vote chose, as the page reads it. */
const WON = chosenProposal();
/** The six ways of working and their two columns, as the page passes them. */
const PERSONAS = guidePersonas(ALL_PERSONAS, COLUMNS), TWO = ['Today', designName(WON)];
const changes = () => renderChanges(CHANGES, newShiftTimes(WON, TODAY_TIMES));
/** The status card as the page draws it, with whatever a test changes. @param {Record<string, any>} [o] */
const status = (o = {}) => renderStatus({ chosen: WON, ...o });

test('the weeks card\'s title is counted from the proposals, never typed (the 22 Nov 2026 review)', () => {
    const html = readFileSync(new URL('./newlink.html', REPO_ROOT_URL), 'utf8');
    assert.doesNotMatch(html, /The \d+ weeks/, 'no number of weeks is written into the markup');
    assert.match(html, /<span id="nlWeeksTitle">The weeks<\/span>/, 'the title the coordinator stamps');
    const n = Object.keys(PROPOSALS[0].patterns).length;
    assert.equal(weeksTitle(PROPOSALS), `The ${n} weeks`);
    const longer = { ...PROPOSALS[0], patterns: { ...PROPOSALS[0].patterns, [n + 1]: PROPOSALS[0].patterns[1] } };
    assert.equal(weeksTitle([longer, ...PROPOSALS.slice(1)]), 'The weeks', 'three lengths: no number rather than a wrong one');
});

test('the comparison is found by its file, and is null once the pack no longer has it', () => {
    assert.ok(GLANCE && GLANCE.path.endsWith('at-a-glance.pdf'));
    assert.equal(glanceFile(PACK.filter(f => f !== GLANCE)), null);
});

test('the screen-reader lines for the two choices: one name for the six short answers, and a proposal\'s counted weeks', () => {
    assert.equal(personaStatus(PERSONAS, null), 'Showing the six short answers, below.');
    assert.match(renderPersonas(PERSONAS, TWO, PERSONAS[0].id), /Back to the six short answers/, 'the button names them the same way');
    assert.equal(personaStatus(PERSONAS, 'all'), 'Showing all six, with their figures, below.');
    assert.equal(personaStatus(PERSONAS, 'earlies'), 'Showing what it means if you prefer earlies, with its figures, below.');
    assert.equal(personaStatus(PERSONAS, 'nobody'), '');
    for (const p of PROPOSALS) assert.equal(weeksStatus(p), `Showing ${designName(p)}’s ${Object.keys(p.patterns).length} weeks, below.`);
});

test('the record\'s files stand under each design A to Z whatever order the data gives; one design\'s are one list, unheaded', () => {
    const theirs = PACK.filter(f => f.design && f.design !== designName(WON));
    const heads = [...renderPack([...theirs].reverse(), 'https://x/').matchAll(/<h5 class="nl-sub">([^<]+)<\/h5>/g)].map(m => m[1]);
    assert.deepEqual(heads, aToZ(PROPOSALS).map(designName).filter(n => n !== designName(WON)));
    const own = renderPack(PACK.filter(f => !theirs.includes(f)), 'https://x/');
    assert.doesNotMatch(own, /<h5/);
    assert.match(own, /The files open on this page, and need a connection\./);
});

test('a duty\'s kind follows the pack\'s line: an early starts before 11:00', () => {
    assert.equal(dutyKind('06:20-14:50'), 'early');
    assert.equal(dutyKind('10:59-19:00'), 'early');
    assert.equal(dutyKind('11:00-19:00'), 'late');
    assert.equal(dutyKind('15:45-23:55'), 'late');
    // the app's own classes (CLAUDE.md → Shift types): a night is never drawn as a late (the 22 Nov 2026 review)
    assert.equal(dutyKind('20:59-05:00'), 'late');
    assert.equal(dutyKind('21:00-05:00'), 'night');
    assert.equal(dutyKind('03:59-12:00'), 'night');
    assert.equal(dutyKind('04:00-12:00'), 'early');
    assert.equal(dutyKind('RD'), 'rest');
    assert.equal(dutyKind('SPARE'), 'cover');
    assert.equal(dutyKind('TRG'), 'unknown');
});

test('the status card says when the link starts and what it is: its length, its set weeks and its cover weeks, counted from the rota', () => {
    for (const p of PROPOSALS) {
        const weeks = Object.values(p.patterns), cover = weeks.filter(isCoverWeek).length;
        const counts = [...status({ chosen: p }).matchAll(/<li class="nl-count[^"]*"><b>(\d+)<\/b> <span>([^<]+)<\/span>/g)].map(m => [+m[1], m[2]]);
        assert.deepEqual(counts, [[weeks.length, 'weeks in all'], [weeks.length - cover, 'of set shifts'], [cover, 'cover weeks']], designName(p));
    }
});

test('what changes: a cost card beside the gain card, every row with today\'s figure and the new one, said to a screen reader', () => {
    const html = changes();
    const cards = [...html.matchAll(/<section class="nl-side nl-side--(\w+)" aria-labelledby="(\w+)"><h4 class="nl-side-h" id="(\w+)">/g)];
    assert.deepEqual(cards.map(m => m[1]), ['gain', 'cost', 'same'], 'what it gives, what it costs, and what stays');
    for (const [, , by, id] of cards) assert.equal(by, id, 'each named by its own heading');
    const rows = [...html.matchAll(/<li class="nl-change">([\s\S]*?)<\/li>/g)].map(m => m[1].replace(/<span class="nl-times">[\s\S]*$/, ''));
    assert.equal(rows.length, CHANGES.better.length + CHANGES.harder.length + 1, 'every change, and the new shift times');
    [...CHANGES.better, ...CHANGES.harder].forEach((x, i) => {
        const said = rows[i].replace(/<span aria-hidden="true">[^<]*<\/span>/g, '').replace(/<[^>]+>/g, '').replace(/\s+/g, ' ');
        assert.ok(said.startsWith(`${x.label}today ${x.today} , the new link ${x.now}`), said);
        assert.equal(rows[i].includes('nl-change-note'), !!x.note, `${x.label}: its note`);
    });
    const times = newShiftTimes(WON, TODAY_TIMES);
    assert.deepEqual([...html.matchAll(/<span class="nl-time">([^<]+)<\/span>/g)].map(m => m[1]), times.map(t => t.replace('-', '–')));
    assert.match(html, new RegExp(`New shift times to learn</span><span class="nl-change-fig"><b>${times.length}</b>`));
    assert.doesNotMatch(renderChanges(CHANGES, []), /New shift times/, 'none new, none said');
    assert.match(html, /Fatigue warnings<\/strong> come from the Office of Rail and Road/, 'the one term here nobody says aloud is explained');
});

/** Every state a COLLEAGUE can be shown, from the real builders and the real data — and the page's own static markup,
 *  comments stripped. Every surface is in it: the preview banner, the one surface once left out because it named the
 *  admin to S. Silva by design, went on 8 Nov 2026 (owner: "Remove the preview banner as it will be going live soon"). */
const colleagueStates = () => {
    const html = readFileSync(new URL('./newlink.html', REPO_ROOT_URL), 'utf8');
    return [
        status(),
        // before, on and after the start
        ...['2026-12-20', '2027-01-01', '2027-02-01'].map(today => status({ starts: '2027-01', timetable: '2026-12-13', today })),
        changes(), renderList(NOTES), renderSheetNote(),
        renderDiffers({ differs: DIFFERS, rule: DIFFER_RULE, glance: GLANCE, base: 'https://x/' }),
        renderPersonas(PERSONAS, TWO, null), renderPersonas(PERSONAS, TWO, 'all'),
        ...PERSONAS.map(p => renderPersonas(PERSONAS, TWO, p.id)),
        renderPersonaChips(PERSONAS, null), renderWeeksTabs(PROPOSALS, PROPOSALS[0].id), renderPack(PACK, 'https://x/'),
        ...PROPOSALS.map(renderWeeks), ...PROPOSALS.map(p => renderAllWeeks(PROPOSALS, p.id)), renderWeeksKey(),
        html.slice(html.indexOf('<main'), html.indexOf('</main>')).replace(/<!--[\s\S]*?-->/g, ''),
        // and what lives outside <main>: the ? panels, and the page's own lines on the sign-in card and the card a colleague
        // it is not for sees (15 Dec 2026: neither was read, so "The admin chose…" in a tip passed every lane)
        JSON.stringify(CARD_TIPS), pageLine(), ...FOR_WHOM,
        ...PROPOSALS.map(p => renderWeeks(p, { winner: p.id, started: true, calendar: true })),
    ].join('\n');
};

test('no state of the page names a recommendation', () => {
    assert.doesNotMatch(colleagueStates(), /recommend/i);
});

test('S. SILVA LEADS: no state a colleague sees says the admin, or the managers, choose (test audit, 7 Nov 2026)', () => {
    // Owner, 4 Nov 2026: S. Silva, as the RMT rep, leads the change, and the admin is in charge of neither the change nor
    // the choice (newlink-config.js header). newlink-config.test.mjs holds the Have-your-say words to that, and only those:
    // "The admin will choose one of the three." added to the status card passed every unit suite. The same two
    // patterns, over everything else.
    const words = colleagueStates();
    assert.ok(words.includes('It starts in January'), 'the status card was not rendered — this would check nothing');
    assert.doesNotMatch(words, /\badmin\b|G\. Miller|managers decide/i);
    assert.doesNotMatch(words.replaceAll('This page decides nothing', ''), /final call|\bdecides?\b|decided by|goes to the managers/i);
    // How the vote was run is deliberately unsaid (owner: "It is deliberately vague").
    assert.doesNotMatch(words, /ballot|polling|how to vote|\bvot(?:e|ed|ing)\b/i, 'nothing about the vote itself');
});

// "NOT YOUR ROSTER YET" ONLY WHILE IT IS TRUE (15 Dec 2026): the chosen one's flag had no date, so from
// February the top card said the link "started in January" above weeks still saying "not on your roster yet". It turns on the
// status card's own "started" (an agreed day, reached), and never claims to BE anybody's roster.
test('the chosen weeks say "not on your roster yet" until the link has started, and then only that it is the new link', () => {
    // Audit, 24 Dec 2026: from the month after, a start nobody had agreed was called started by the calendar alone, to
    // colleagues still working today's link.
    for (const today of ['2026-12-20', '2027-01-31', '2027-02-01', '2027-06-01']) assert.equal(linkStarted('2027-01', today), false, `${today}: no day agreed`);
    assert.equal(linkStarted('2027-01-17', '2027-01-16'), false);
    assert.equal(linkStarted('2027-01-17', '2027-01-17'), true, 'an agreed day has started on that day');
    assert.equal(linkStarted('soon', '2027-06-01'), false, 'a start the page cannot read has not started');
    assert.equal(linkStarted('2027-01', null), false, 'no today, nothing has come');
    const won = PROPOSALS[0];
    assert.match(renderWeeks(won, { winner: won.id }), /The new link — not on your roster yet/);
    const after = renderWeeks(won, { winner: won.id, started: true });
    assert.match(after, /<p class="nl-flag">[^]*The new link<\/p>/);
    assert.doesNotMatch(after, /not on your roster|your roster/, 'started: the flag neither says "not yet" nor claims to be a roster');
    assert.match(renderWeeks(PROPOSALS[1], { winner: won.id, started: true }), /A proposal — not your roster/, 'the other two stay proposals');
});

test('NOT YOUR ROSTER: each proposal\'s weeks are flagged, numbered 1 to 26, and never dated', () => {
    for (const p of PROPOSALS) {
        const html = renderWeeks(p);
        assert.match(html, /A proposal — not your roster/, `${designName(p)}: the flag`);
        const body = html.slice(html.indexOf('<tbody>'), html.indexOf('</tbody>'));
        assert.equal(count(body, /<tr[ >]/g), 26, `${designName(p)}: 26 weeks`);
        const weeks = [...body.matchAll(/<th scope="row">(\d+)<\/th>/g)].map(m => +m[1]);
        assert.deepEqual(weeks, Array.from({ length: 26 }, (_, i) => i + 1), 'numbered in order');
        assert.equal(count(body, /class="nl-wk-cover"/g), 5, `${designName(p)}: five cover weeks`);
        assert.doesNotMatch(html, /\b\d{1,2} (Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)|\b20\d\d\b/, 'no date anywhere');
        assert.doesNotMatch(html, /\btitle="/, 'no tooltip — invisible on a phone');
        assert.ok(html.includes(p.ref), 'the code that matches the printed sheet');
        // every timed cell wears the kind the pack counts it as — and EVERY timed cell of the rota is among them (test audit,
        // 22 Dec 2026: the loop had no premise, so earlies drawn with no kind, and "RD to undefined", passed on the lates alone)
        const drawn = [...body.matchAll(/<td class="nl-d nl-d--(early|late|night)"><span>(\d\d:\d\d)<\/span><span class="visually-hidden"> to <\/span><span>(\d\d:\d\d)<\/span>/g)];
        for (const m of drawn) assert.equal(dutyKind(`${m[2]}-${m[3]}`), m[1]);
        assert.equal(drawn.length, Object.values(p.patterns).flatMap(w => Object.values(w)).filter(v => /^\d\d:\d\d-\d\d:\d\d$/.test(v)).length, `${designName(p)}: a timed cell is not drawn as one`);
        assert.doesNotMatch(body, /undefined/);
    }
    assert.match(renderWeeksKey(), /starts before 11:00/);
});

// A COVER WEEK IS SPARE MONDAY TO SATURDAY; ITS SUNDAY IS NOT ASKED ABOUT (25 Nov 2026). This page counted one only when all
// SEVEN days were SPARE, while `isCoverWeek` (link-designer-design.js) — the hours, the contracted-days ceiling, the spare spread —
// ignores Sunday on purpose. So a cover week written with a rest-day Sunday was drawn as six loose "Cover" cells and left
// out of the count at the top of the page. The shortlist writes every cover Sunday SPARE, so it is rewritten here.
test('a cover week with a rest-day Sunday is drawn as a cover week, and counted', () => {
    const restSunday = PROPOSALS.map(p => ({
        ...p,
        patterns: Object.fromEntries(Object.entries(p.patterns).map(([w, row]) =>
            [w, Object.values(row).every(v => v === 'SPARE') ? { ...row, sun: 'RD' } : row])),
    }));
    const covers = (/** @type {any} */ p) => /nl-count--cover"><b>(\d+)</.exec(status({ chosen: p }))?.[1];
    for (const p of restSunday) {
        const body = renderWeeks(p);
        assert.equal(count(body, /class="nl-wk-cover"/g), 5, `${designName(p)}: five cover weeks, their Sundays rest days`);
        assert.equal(count(body, /<tr class="nl-wk-cover"><th scope="row">\d+<\/th><td class="nl-d nl-d--rest">/g), 5,
            `${designName(p)}: the rest-day Sunday keeps its own cell`);
        assert.equal(count(body, /<td colspan="6" class="nl-d nl-d--cover">Cover week<\/td>/g), 5, 'and the cover spans Monday to Saturday');
    }
    restSunday.forEach((p, i) => { assert.equal(covers(p), '5'); assert.equal(covers(p), covers(PROPOSALS[i]), 'the same cover weeks, counted the same'); });
});

test('the review\'s fixes stay fixed (2 Nov 2026)', () => {
    for (const p of PERSONAS) assert.equal(/up to/i.test(figuresKey(p)), p.rows.some(r => r.cells.some(c => /up to/.test(c.text))), `${p.id}: the "up to" key exactly where a figure says it`);
    assert.ok(PERSONAS.some(p => figuresKey(p)), 'premise: one table says "up to"');
    // every pack link has a name of its own, not three "The presentation"s (WCAG 2.4.4)
    const names = [...renderPack(PACK, 'https://x/').matchAll(/<span class="nl-file-name">([\s\S]*?)<\/span><span class="nl-file-meta">/g)]
        .map(m => m[1].replace(/<[^>]+>/g, '').trim());
    assert.equal(names.length, PACK.length);
    assert.equal(new Set(names).size, names.length, `pack links share a name: ${names.join(' | ')}`);
    // the canonical term: absence, never sickness
    assert.doesNotMatch(renderWeeksKey() + changes(), /\bsick/i);
});

test('the improvements review stays applied (2 Nov 2026)', () => {
    // a way back from a chosen answer, which says where it goes — and none when the six are already showing
    assert.doesNotMatch(renderPersonas(PERSONAS, TWO, null), /data-persona-reset/);
    for (const chosen of [PERSONAS[0].id, 'all']) assert.equal(count(renderPersonas(PERSONAS, TWO, chosen), /data-persona-reset/g), 1, `${chosen}: one way back`);
    // the key says Sunday is overtime, where the weeks show Sunday shifts
    assert.match(renderWeeksKey(), /Sunday shifts are overtime[^<]* Who starts on which week is decided later\./);
    assert.doesNotMatch(renderWeeksKey(PROPOSALS, { started: true }), /decided later/, 'once it has started, it was');
});

test('EVENLY, again: every proposal\'s weeks are drawn, A to Z, the chosen one marked and each one flagged', () => {
    for (const chosen of PROPOSALS) {
        const html = renderAllWeeks(PROPOSALS, chosen.id);
        assert.deepEqual([...html.matchAll(/data-weeks="([^"]+)"/g)].map(m => m[1]), ['proposal:MB-26-V6', 'proposal:LC-26-T10', 'proposal:MG-26-T8'], 'all three, A to Z');
        assert.deepEqual([...html.matchAll(/class="nl-weeks-one is-chosen" data-weeks="([^"]+)"/g)].map(m => m[1]), [chosen.id], 'exactly the chosen one marked');
        assert.equal(count(html, /A proposal — not your roster/g), PROPOSALS.length, 'a flag on each, so any one cropped still says what it is');
    }
});

test('TEACH IN PLACE: a figures table is a plain one — each row headed by its measure, its two columns by today and the new link', () => {
    for (const p of PERSONAS) {
        const html = renderFigures(p, TWO);
        // TODAY'S COLUMN IS THE QUIET ONE, and only today's (`nl-today`, newlink.css): no lane named the class, so marking
        // the new link's column instead — its figures greyed, today's bold — passed every test (gap check, 22 Dec 2026).
        assert.deepEqual([...html.matchAll(/<th scope="col"([^>]*)>([^<]+)<\/th>/g)].map(m => [m[2], m[1]]), [[TWO[0], ' class="nl-today"'], [TWO[1], '']],
            `${p.id}: the two headings, today's the quiet one`);
        const rows = [...html.matchAll(/<tr><th scope="row">([^<]+)<\/th>([\s\S]*?)<\/tr>/g)];
        assert.deepEqual(rows.map(m => m[1]), p.rows.map(r => r.label.replace(/&/g, '&amp;')), `${p.id}: every measure heads its row`);
        for (const [, label, cells] of rows) {
            assert.deepEqual([...cells.matchAll(/<td([^>]*)>/g)].map(m => m[1]), [' class="nl-today"', ''], `${label}: today's figure, quiet, then the new link's`);
        }
    }
});

test('the sentence comes before the figures, in every state of the choice', () => {
    const none = renderPersonas(PERSONAS, TWO, null);
    assert.equal(count(none, /<li>/g), 6, 'nothing chosen: the six one-line answers');
    assert.doesNotMatch(none, /<table/, 'and no table until one is chosen');
    for (const p of PERSONAS) {
        const one = renderPersonas(PERSONAS, TWO, p.id);
        assert.equal(count(one, /<table/g), 1, `${p.id}: its own table`);
        assert.ok(one.indexOf('nl-gist') < one.indexOf('<table'), `${p.id}: the sentence first`);
        assert.ok(one.includes(ifYou(p.who)), `${p.id}: headed "If you …"`);
    }
    assert.equal(count(renderPersonas(PERSONAS, TWO, 'all'), /<table/g), 6, 'Everything: all six');
});

test('the tiles: one per way of working and Everything, exactly one pressed', () => {
    const none = renderPersonaChips(PERSONAS, null);
    assert.equal(count(none, /<button /g), 7);
    assert.equal(count(none, /aria-pressed="true"/g), 0);
    const one = renderPersonaChips(PERSONAS, 'lates');
    assert.equal(count(one, /aria-pressed="true"/g), 1);
    assert.match(one, /data-persona="lates" aria-pressed="true"/);
    const tabs = renderWeeksTabs(PROPOSALS, PROPOSALS[1].id);
    assert.deepEqual([...tabs.matchAll(/data-design="([^"]+)"/g)].map(m => m[1]), ['proposal:MB-26-V6', 'proposal:LC-26-T10', 'proposal:MG-26-T8'], 'the tabs A to Z too');
    assert.equal(count(tabs, /aria-pressed="true"/g), 1);
    assert.match(tabs, new RegExp(`data-design="${PROPOSALS[1].id}" aria-pressed="true"`));
});

test('the pack: every file is a real link under the base that names its file, and opens in the viewer on this page', () => {
    const html = renderPack(PACK, 'https://example.test/docs/links-26/');
    const links = [...html.matchAll(/<a class="nl-file" href="([^"]+)" data-file="([^"]+)" aria-haspopup="dialog" target="_blank" rel="noopener noreferrer">/g)];
    assert.equal(links.length, PACK.length, 'one link per file, each still a real link (a Ctrl-click still gives a tab)');
    for (const [, href, file] of links) {
        assert.match(href, /^https:\/\/example\.test\/docs\/links-26\/.+\.pdf$/);
        assert.equal(href, `https://example.test/docs/links-26/${file}`, 'data-file is the path the viewer looks the file up by');
    }
    assert.deepEqual(links.map(m => m[2]).sort(), PACK.map(f => f.path).sort(), 'every file in the pack, once');
    // It no longer opens a new tab, so it must not SAY so — to the eye or to a screen reader (owner, 10 Nov 2026).
    assert.doesNotMatch(html, /new tab/);
});

test('everything it prints is escaped', () => {
    assert.equal(renderList(['<img onerror=x>']), '<ul class="nl-list"><li>&lt;img onerror=x&gt;</li></ul>');
    const differ = renderDiffers({ differs: [{ design: '<b>X</b>', better: ['<i>a</i>'], worse: ['"b" & c'] }], rule: '<u>r</u>', glance: null, base: '' });
    assert.ok(!/<b>X|<i>a|<u>r/.test(differ), 'a design, a point and the rule are all escaped');
    assert.match(differ, /&lt;b&gt;X&lt;\/b&gt;/);
    const row = fileRow({ design: '<s>', label: '<x>', path: 'a"b.pdf', pages: 1 }, 'https://x/');
    assert.ok(!/<s>|<x>|a"b/.test(row), 'a file row escapes its design, label and path');
});

test('THE RECORD, EVENLY: each of the three A to Z, a "better" and a "worse" panel each, in that order (12 Nov 2026)', () => {
    // backwards in, A to Z out: the order is the page's rule, never the data's
    const html = renderDiffers({ differs: [...DIFFERS].reverse(), rule: DIFFER_RULE, glance: GLANCE, base: 'https://x/' });
    const names = [...html.matchAll(/<h5 class="nl-sub" id="nlDiffer-[a-z0-9-]+">([^<]+)<\/h5>/g)].map(m => m[1]);
    assert.deepEqual(names, COLUMNS.slice(1), 'the shortlist A to Z, each once');
    // the same two panels for every one — the shape favours none — and drawn as the guide draws a gain and a cost
    const panels = [...html.matchAll(/<div class="nl-side nl-side--(gain|cost)">\s*<h6 class="nl-side-h"><span aria-hidden="true">(✅|➖)<\/span> (Better|Worse) than the other two<\/h6>/g)];
    assert.deepEqual(panels.map(m => m[1]), names.flatMap(() => ['gain', 'cost']), 'better, then worse, for each');
    assert.ok(panels.every(m => (m[1] === 'gain') === (m[2] === '✅' && m[3] === 'Better')), 'the tick and the word go with the colour');
    // every point is printed, under its own design
    for (const d of DIFFERS) {
        const own = html.slice(html.indexOf(`>${d.design}</h5>`), html.indexOf('</section>', html.indexOf(`>${d.design}</h5>`)));
        for (const s of [...d.better, ...d.worse]) assert.ok(own.includes(s.replace(/&/g, '&amp;')), `${d.design}: "${s}" is under its name`);
    }
    // each section is named by its heading, and the ids are unique
    const ids = [...html.matchAll(/aria-labelledby="(nlDiffer-[a-z0-9-]+)"/g)].map(m => m[1]);
    assert.equal(new Set(ids).size, DIFFERS.length);
    for (const id of ids) assert.match(html, new RegExp(`<h5 class="nl-sub" id="${id}">`));
});

test('WHERE THEY DIFFER says its rule beneath the points, and offers the comparison as the pack offers a file', () => {
    const html = renderDiffers({ differs: DIFFERS, rule: DIFFER_RULE, glance: GLANCE, base: 'https://example.test/docs/links-26/' });
    assert.ok(html.indexOf('nl-differ-one') < html.indexOf('nl-note'), 'the rule comes after the points it explains');
    assert.ok(html.includes(`<p class="nl-note">${DIFFER_RULE}</p>`));
    assert.ok(GLANCE, 'premise: the pack holds the one-page comparison');
    // THE SAME ROW AS THE PACK CARD'S, so it opens in the viewer by its data-file (newlink-app.js) and looks the same
    assert.ok(html.includes(`<ul class="nl-files">${fileRow(GLANCE, 'https://example.test/docs/links-26/')}</ul>`));
    // no comparison in the pack: no row, rather than a link to nothing
    const none = renderDiffers({ differs: DIFFERS, rule: DIFFER_RULE, glance: null, base: 'https://x/' });
    assert.doesNotMatch(none, /nl-file/);
    assert.match(none, /nl-note/);
});

test('the status says when the new link starts, apart from the timetable, and who carries on until then', async () => {
    const { startsWords } = await import('../newlink-render.js');
    assert.equal(startsWords('2027-01'), 'in January 2027', 'a month, while the day is not known (owner, 8 Nov 2026)');
    assert.equal(startsWords('2027-01-18'), 'on 18 January 2027', 'a day, once one is set');
    for (const bad of [null, undefined, '', '2027-02-30', '1 Jan', '2027-1-1', '2027-1', '2027-13', '2027-00']) assert.equal(startsWords(bad), null, String(bad));
    const html = status({ starts: '2027-01' });
    assert.match(html, /<strong>It starts in January\u00a02027\.<\/strong> Today’s link carries on until then\. The new timetable comes first, in December\./, 'the month and the year held together');
    // "until then" closes the LINK's sentence (the bug check, 9 Nov 2026): after the timetable's December it read as today's
    // link ending with the timetable
    assert.doesNotMatch(html, /December, and today’s link carries on until then/, 'until then is the link’s start, not the timetable’s');
    assert.match(status({ starts: '2027-01-18' }), /It starts on 18\u00a0January 2027\.<\/strong> Today’s link carries on until then\./, 'and a day held to its month');
    assert.doesNotMatch(html, /link changes in December/, 'the link does not change with the timetable');
    // An unreadable date says nothing rather than something untrue.
    assert.doesNotMatch(status({ starts: 'soon' }), /starts (on|in)/);
});

// THE LINE FOLLOWS THE DATE (test audit, 7 Nov 2026). It had no date logic, so once the link's start had come it would still
// have said the link "starts on" it and that the timetable "comes first, in December".
test('the status line keeps its tense as the dates pass, and drops "until then" once the link may have started', () => {
    const at = (/** @type {string} */ today, starts = '2027-01') => status({ starts, timetable: '2026-12-13', today });
    assert.match(at('2026-11-07'), /Today’s link carries on until then\. The new timetable comes first, in December\./);
    assert.match(at('2026-12-12'), /comes first, in December/, 'the day before the timetable change');
    assert.match(at('2026-12-13'), /It starts in January\u00a02027\.<\/strong> Today’s link carries on until then\. The new timetable started in December\./);
    assert.equal(at('2026-12-13').split('<strong>It ').length, 2, 'and the start is said once (test audit, 22 Dec 2026)');
    assert.match(at('2026-12-31'), /started in December/);
    // A MONTH IS REACHED ON ITS FIRST DAY: the day is not known, so from 1 January the line could already be untrue
    for (const today of ['2027-01-01', '2027-01-20', '2027-03-15']) {
        assert.doesNotMatch(at(today), /carries on until then|comes first|started in December/,
            `on ${today} the line still speaks of a start that may have come`);
    }
    // A DAY, once one is set, is reached on that day and not before
    assert.match(at('2027-01-17', '2027-01-18'), /It starts on 18\u00a0January 2027\./);
    assert.doesNotMatch(at('2027-01-18', '2027-01-18'), /starts on/);
});

// "STARTS", THEN "STARTED" on an agreed day; through a month whose day is not known it still starts, and after it no day is claimed.
test('the start, once it has come, is said as it now stands', () => {
    const state = (/** @type {string} */ starts, /** @type {string} */ today) => status({ starts, today, timetable: '2026-12-13' });
    for (const [starts, today, said] of /** @type {const} */ ([
        ['2027-01', '2027-01-01', 'It starts in January\u00a02027.'], ['2027-01', '2027-01-31', 'It starts in January\u00a02027.'],
        ['2027-01', '2027-02-01', 'The start day is not agreed yet.'], ['2027-01-18', '2027-01-18', 'It started on 18\u00a0January 2027.'],
        ['2027-12', '2027-12-01', 'It starts in December\u00a02027.'], ['2027-12', '2028-01-01', 'The start day is not agreed yet.'],
    ])) {
        const html = state(starts, today);
        assert.ok(html.includes(`<strong>${said}</strong>`), `${starts} read on ${today}`);
        assert.match(html, /Nothing on this page changes your roster\.<\/p>/, 'and the note ends cleanly');
    }
    // …and until it has, whoever reads it in January is still on today's (links audit, 27 Dec 2026).
    assert.match(state('2027-01', '2027-01-20'), /It starts in January\u00a02027\.<\/strong> Today’s link carries on until it does\. Nothing on/);
    assert.doesNotMatch(state('2027-01-18', '2027-01-18'), /carries on/, 'started, it no longer does');
    assert.match(state('2027-01', '2027-02-01'), /not agreed yet\.<\/strong> Today’s link carries on until it is\. Nothing on/);
    assert.doesNotMatch(state('soon', '2027-06-01'), /It start|not agreed/, 'an unreadable start says nothing');
});

test('the weeks key explains a night only where a proposal has one, and the note under the grid names the printed sheets\' "line" and "SP"', () => {
    assert.doesNotMatch(renderWeeksKey(PROPOSALS), /Night/, 'none of the three has a night');
    assert.match(renderWeeksKey(PROPOSALS), /Late — starts at 11:00 or after/);
    const withNight = { ...PROPOSALS[0], patterns: { ...PROPOSALS[0].patterns, 2: { ...PROPOSALS[0].patterns[2], mon: '21:30-05:30' } } };
    const key = renderWeeksKey([withNight]);
    assert.match(key, /nl-d--night[\s\S]*Night — starts at 21:00 or after, or before 04:00/);
    assert.match(key, /Late — starts from 11:00 to 20:59/, 'the late line no longer claims every start from 11:00');
    assert.match(renderWeeks(withNight), /<td class="nl-d nl-d--night">/, 'the cell is drawn as a night');
    assert.match(renderSheetNote(), /called a <strong>line<\/strong>[\s\S]*marked <strong>SP<\/strong>/);
});

test('a cover week falling badly includes its Sunday, and a link is explained, where the phrase is first met', () => {
    const html = status();
    assert.match(html, /A <strong>link<\/strong> is the set of weeks everyone works through in turn/);
    assert.match(html, /those four shifts land in the worst place, and its\s+Sunday is worked as overtime too/);
    assert.match(NOTES.join(' '), /with its Sunday worked as overtime too/);
});

// THE WAY TO THE LINKS SELECTOR (owner, 28 Nov 2026): offered only to a reader the Links Selector admits (`calendar`, which
// newlink-app.js reads from canOpenSelector), under the new link's weeks. Not under the other two: the Selector shows the new
// link alone, so a row there opened a page drawing a different design (18 Dec 2026).
test('the way to the Links Selector: under the new link\'s weeks alone, only when the reader may open it', () => {
    assert.doesNotMatch(renderWeeks(WON, { winner: WON.id, halves: true }), /links-selector\.html/, 'nobody is offered a page that would refuse them');
    for (const p of PROPOSALS) {
        const html = renderWeeks(p, { calendar: true, winner: WON.id });
        assert.equal(count(html, /nl-onward/g), p === WON ? 1 : 0, designName(p));
        if (p !== WON) continue;
        assert.ok(html.includes(`href="${selectorHref(WON).replace(/&/g, '&amp;')}"`) && selectorHref(WON).startsWith(SELECTOR_URL));
        assert.ok(html.includes(`<span class="visually-hidden">: ${designName(WON)}</span>`), 'a screen reader hears whose');
    }
});

// IN TWO HALVES (22 Dec 2026): side by side on a computer, one above the other on a phone. The same 26 weeks, in order, each half with
// its own headings and a name a screen reader can tell from the other's.
test('the guide\'s grid is the same weeks in two halves, each a table of its own', () => {
    const html = renderWeeks(WON, { winner: WON.id, halves: true });
    const tables = html.split('<table').slice(1);
    assert.equal(tables.length, 2);
    const weeks = tables.map(t => [...t.matchAll(/<th scope="row">(\d+)<\/th>/g)].map(m => +m[1]));
    assert.deepEqual(weeks.flat(), Object.keys(WON.patterns).map(Number).sort((a, b) => a - b));
    assert.equal(weeks[0].length, weeks[1].length);
    for (const t of tables) assert.equal(count(t, /<th scope="col">/g), 8, 'the week and its seven days head each half');
    assert.match(tables[1], new RegExp(`<caption[^>]*><span>Weeks ${weeks[1][0]} to ${weeks[1].at(-1)}</span></caption>`));
    const cells = (/** @type {string} */ h) => [...h.matchAll(/<tr[^>]*><th scope="row">[\s\S]*?<\/tr>/g)].map(m => m[0]);
    assert.deepEqual(cells(html), cells(renderWeeks(WON, { winner: WON.id })), 'not a shift different from the whole grid');
});

// ── THE CHOSEN ONE'S WEEKS SAY SO (owner, 6 Dec 2026: "Winner leads") ─────────────────────────────────────────────────
test('the chosen one\'s weeks say they are the new link, and the other two\'s stay proposals', () => {
    for (const won of PROPOSALS) for (const p of PROPOSALS) {
        assert.match(renderWeeks(p, { winner: won.id }), p === won ? /The new link — not on your roster yet/ : /A proposal — not your roster/, `${designName(p)} beside ${designName(won)}`);
    }
});
