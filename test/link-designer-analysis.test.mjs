// @lane hygiene
// Tests for link-designer-analysis.js — the read-only analysis panels (Coverage heat map + Design checks)
// extracted from link-designer-app.js. Fake DOM, no module mocks → runs in `npm run test:hygiene`.
// The pure maths is covered by link-designer-design.test.mjs; here we prove the RENDER + the getDesign seam.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { ROTATING_LINES, SPARE_WORKED_DAYS } from '../link-designer-design.js';
import { POLICY_SOURCE_CONFIRMED, assessHardLimits } from '../link-designer-limits.js';
import { assessFatigue } from '../link-designer-fatigue.js';

// Tests live in test/ but address files from the repository root (moved 24 Nov 2026).
const REPO_ROOT_URL = new URL('../', import.meta.url);

// Minimal DOM: getElementById returns a per-id stub element with { innerHTML, style, hidden }. `hidden` starts
// null, so a strict true/false below proves the render set it.
const els = /** @type {Record<string, any>} */ ({});
const el = () => ({ innerHTML: '', style: {}, hidden: null });
function resetDom() { for (const id of ['coverageHeatmap', 'coverageEmptyMsg', 'checksContent', 'linksSummary']) els[id] = el(); }
resetDom();
global.document = /** @type {any} */ ({ getElementById: (/** @type {string} */ id) => els[id] || null });

const { initLinksAnalysis } = await import('../link-designer-analysis.js');

/**
 * A fully-designed rotation (every line worked Mon–Fri, rest Sat/Sun).
 *
 * Sized from ROTATING_LINES, not a literal. The panel reads the same constant, so a fixture with
 * its own number would drift the moment the rotation changed — and it would drift QUIETLY in the
 * safe direction: a 28-line fixture against a 22-line panel still reports "all lines designed",
 * because 22 of the 28 are filled. It read 28 against 22 for exactly one release (v19.98).
 */
function fullPatterns() {
    const p = /** @type {Record<string, any>} */ ({});
    for (let i = 1; i <= ROTATING_LINES; i++) {
        p[String(i)] = { sun: 'RD', mon: '06:00-14:00', tue: '06:00-14:00', wed: '06:00-14:00', thu: '06:00-14:00', fri: '06:00-14:00', sat: 'RD' };
    }
    return p;
}

/**
 * A design whose longest worked run sits BETWEEN the owner's design target (`DEFAULT_MAX_RUN`) and Chiltern's
 * company limit (13) — the band where the panel reports the same figure amber in one section and
 * green in the other. Nine consecutive worked days, then two rest days.
 *
 * The run is measured across the rotation's wrap, so this only needs one continuous block: line 1
 * Mon–Sat plus line 2 Sun–Tue is nine, with Wed/Thu rest to close it.
 */
function longRunPatterns() {
    const p = fullPatterns();
    const W = '06:00-14:00';
    p['1'] = { sun: 'RD',  mon: W, tue: W, wed: W, thu: W, fri: W, sat: W };
    p['2'] = { sun: W,     mon: W, tue: W, wed: 'RD', thu: 'RD', fri: 'RD', sat: 'RD' };
    for (let i = 3; i <= ROTATING_LINES; i++) {
        p[String(i)] = { sun: 'RD', mon: W, tue: W, wed: 'RD', thu: 'RD', fri: 'RD', sat: 'RD' };
    }
    return p;
}

/** A fully drawn design OVER the 13-day limit: lines 1 and 2 worked every day, fourteen in a row. */
function breachPatterns() {
    const p = fullPatterns();
    for (const w of ['1', '2']) {
        for (const d of ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat']) p[w][d] = '06:00-14:00';
    }
    return p;
}

test('empty state (getDesign → null) shows the empty messages and hides the heatmap', () => {
    resetDom();
    const a = initLinksAnalysis({ getDesign: () => null });
    a.renderCoverageChart();
    assert.equal(els.coverageHeatmap.hidden, true);
    assert.equal(els.coverageEmptyMsg.hidden, false);   // shown
    a.renderDesignChecks();
    // Asserted on the STRUCTURE, not the sentence (v19.66). Pinning the copy made a wording change
    // fail a test whose subject is "does the empty branch render at all" — and `link-designer-empty-panel`
    // is the load-bearing part anyway: it is what the stylesheet and the class-exists guard key on,
    // so a render that lost it would be the actual regression.
    assert.match(els.checksContent.innerHTML, /class="link-designer-empty-panel"/);
});

test('designed state renders the coverage heat map + the checks panel', () => {
    resetDom();
    const design = { patterns: fullPatterns() };
    const a = initLinksAnalysis({ getDesign: () => design });

    a.renderCoverageChart();
    assert.equal(els.coverageHeatmap.hidden, false);       // visible
    assert.equal(els.coverageEmptyMsg.hidden, true);
    assert.match(els.coverageHeatmap.innerHTML, /cov-heat/);   // the table rendered
    assert.match(els.coverageHeatmap.innerHTML, /Peak this week/);

    a.renderDesignChecks();
    assert.match(els.checksContent.innerHTML, /check-rows/);
    assert.match(els.checksContent.innerHTML, /All lines designed/); // every line filled
    assert.match(els.checksContent.innerHTML, /Shift balance/);
});

test('the heat map shades each hour against the week\'s busiest, says that peak, and names the two weekday peaks of the service', () => {
    // 16 lines of earlies and 8 of lates, Monday to Friday: 16 on through the morning, 8 through the evening. No lane read
    // a shade, the peak or the sentence: a peak that never rose from 0 (every shade then "heat-bInfinity") and the sentence
    // put out as the word "false" each passed every test (gap check, 22 Dec 2026).
    resetDom();
    const p = /** @type {Record<string, any>} */ ({});
    for (let i = 1; i <= ROTATING_LINES; i++) {
        const t = i <= 16 ? '06:00-14:00' : i <= 24 ? '14:00-22:00' : 'RD';
        p[String(i)] = { sun: 'RD', mon: t, tue: t, wed: t, thu: t, fri: t, sat: 'RD' };
    }
    initLinksAnalysis({ getDesign: () => ({ patterns: p }) }).renderCoverageChart();
    const html = els.coverageHeatmap.innerHTML;
    const monday = /<tr><th class="cov-heat-day">Mon<\/th>([\s\S]*?)<\/tr>/.exec(html)?.[1] ?? '';
    const shades = [...monday.matchAll(/<td class="cov-heat-cell heat-b(\w+)[^"]*">(\d*)<\/td>/g)].map(m => `${m[2] || '-'}:b${m[1]}`);
    assert.deepEqual([...new Set(shades)].sort(), ['0:b0', '16:b5', '8:b3'],
        'the busiest hours the darkest of five, half as many the third, and an open hour with nobody on none');
    assert.deepEqual([shades.filter(x => x === '16:b5').length, shades.filter(x => x === '8:b3').length], [8, 8], 'eight hours of each');
    assert.match(html, /Peak this week: 16\./);
    assert.ok(html.includes('Mon–Fri is busiest at 08:00 by number of trains but 17:00 by train length — the evening carries more people over fewer movements. '),
        'the timetable\'s two weekday peaks, which link-designer-demand.test.mjs pins as 8 and 17');
});

test('the panel says what a cover week does to its hours figures — when there is a cover week', () => {
    // `assessFatigue` has returned `hoursAreFloor` since v19.46 with a comment saying it exists "so
    // the UI can say so" — and for thirteen versions the UI did not. A spare line carries no times,
    // and under-reporting hours is the FLATTERING direction, which is the one thing this panel exists
    // not to do quietly.
    //
    // …and only then (whole-app review, Nov 2026). The flag was the constant `true`, so a design
    // with no spare day was told its "real totals are higher" when they are exact.
    //
    // …and the 55-hour row is no longer a floor (17 Nov 2026): it takes a cover week at its worst,
    // and says both figures. The caveat says so rather than calling every hours figure a floor.
    const withSpare = fullPatterns();
    withSpare['4'] = { sun: 'SPARE', mon: 'SPARE', tue: 'SPARE', wed: 'SPARE', thu: 'SPARE', fri: 'SPARE', sat: 'SPARE' };
    for (const [label, patterns, floor] of /** @type {[string, any, boolean][]} */ ([
        ['a design with a spare week', withSpare, true],
        ['a design with no spare day', fullPatterns(), false],
    ])) {
        resetDom();
        initLinksAnalysis({ getDesign: () => ({ patterns }) }).renderDesignChecks();
        const html = els.checksContent.innerHTML;
        assert.equal(/A cover week carries <strong>no times<\/strong>/.test(html), floor, `${label}: the panel's caveat`);
        assert.equal(/the 55-hour row counts each as a quarter of the contracted week \(8h 45m\)/.test(html), floor,
            `${label}: the caveat names what the 55-hour row counts a cover day as`);
        assert.doesNotMatch(html, /Every hours figure here is a/, `${label}: the 55-hour figure is not a floor any more`);
        assert.equal(/51\.8 hours in the worst case, and 40 on the duties the link fixes/.test(html), floor,
            `${label}: the 55-hour row gives the worst case and the floor`);
        assert.equal(assessFatigue(patterns, ROTATING_LINES).hoursAreFloor, floor, `${label}: the flag itself`);
    }
});

test('getDesign is read lazily — a later design change is reflected on the next render', () => {
    resetDom();
    let current = /** @type {any} */ (null);
    const a = initLinksAnalysis({ getDesign: () => current });

    a.renderDesignChecks();
    assert.match(els.checksContent.innerHTML, /class="link-designer-empty-panel"/);   // null → empty panel
    current = { patterns: fullPatterns() };
    a.renderDesignChecks();
    assert.match(els.checksContent.innerHTML, /All lines designed/);   // now designed
});

test('an unfilled (all-rest) line is reported by the checks panel', () => {
    resetDom();
    const patterns = fullPatterns();
    patterns['7'] = { sun: 'RD', mon: 'RD', tue: 'RD', wed: 'RD', thu: 'RD', fri: 'RD', sat: 'RD' };
    const a = initLinksAnalysis({ getDesign: () => ({ patterns }) });
    a.renderDesignChecks();
    assert.match(els.checksContent.innerHTML, /Lines not yet designed/);
});

// ─────────────────────────────────────────────────────────────────────────────
// Every row class this panel emits must actually EXIST in link-designer.css (v19.48).
//
// This is the one static guard worth having here, because the failure it catches is silent in
// exactly the way the repo keeps re-learning: v19.46 shipped ~15 rows carrying `check-info`, a class
// no stylesheet defines. Nothing threw, every behavioural test passed (they assert text), and the
// rows simply rendered with no surface at all while every neighbour had one — visible only to
// someone looking at the page, or to computed styles.
//
// A pixel baseline would also catch it, but a class-name typo is a STRING problem and this checks
// the string directly: cheap, deterministic, and immune to the rendering-environment sensitivity
// that keeps the visual suite opt-in.
// ─────────────────────────────────────────────────────────────────────────────
import { readFileSync } from 'node:fs';
import { sheetFiles } from '../scripts/app-pages.mjs';
/** The Link Designer's whole stylesheet: its five parts, in cascade order (STYLESHEET_PARTS, split 19 Dec 2026). */
const linkDesignerCss = () => sheetFiles('link-designer.css').map(f => readFileSync(new URL('./' + f, REPO_ROOT_URL), 'utf8')).join('\n');

/**
 * The class-name families this panel is allowed to emit. A PREFIX list, not a class list — and it is
 * the second test below that keeps it honest, by failing when the module starts emitting a family
 * that is not named here.
 *
 * The v19.49 pass made the scan generic within `check-*` for exactly the right reason: an enumerated
 * list stops covering whatever arrives next. v19.56 then added the demand rows under `dem-*` and
 * `cov-demand`, and the guard — generic within its one prefix — did not see a single one of them.
 * Same failure mode, one level up. So the prefix set is checked too.
 */
const CLASS_PREFIXES = ['check-', 'dem-', 'cov-', 'heat-', 'link-designer-', 'sum-', 'btn-'];

/** Sentinel for a `${…}` interpolation, so a token that touches one is recognisably incomplete. */
// Written as an ESCAPE, not a literal NUL byte: a literal one makes this file `binary` to
// git, so its diffs render as "Bin 11394 -> 16766 bytes" and the file cannot be reviewed at
// all. Same value at runtime (found during the v19.97 regression pass; it predates it).
const DYN = '\u0000';

/** Every class-shaped token `link-designer-analysis.js` can put on an element. */
function emittedClasses(js) {
    /** @type {Set<string>} */
    const clean = new Set();     // whole tokens straight out of a class attribute
    /** @type {Set<string>} */
    const all = new Set();       // those plus ones assembled inside an interpolation

    for (const m of js.matchAll(/class="([^"]*)"/g)) {
        const masked = m[1].replace(/\$\{[^}]*\}/g, DYN);
        for (const c of masked.split(/\s+/)) {
            if (!c) continue;
            if (c.includes(DYN)) continue;     // `heat-b${bucket}` — a stem, not a class
            clean.add(c);
        }
    }
    // Classes built inside an interpolation (`${shut ? ' dem-shut' : ''}`, the status→class map).
    // A string literal made only of class-shaped words; prose is excluded by the prefix filter, not
    // by trying to recognise English.
    for (const m of js.matchAll(/'(\s*[a-z][\w-]*(?:\s+[a-z][\w-]*)*\s*)'/g)) {
        for (const c of m[1].trim().split(/\s+/)) if (c) all.add(c);
    }
    for (const c of clean) all.add(c);
    return { clean, all };
}

test('every class the panel emits is defined in link-designer.css', () => {
    const js  = readFileSync(new URL('./link-designer-analysis.js', REPO_ROOT_URL), 'utf8');
    const css = linkDesignerCss();

    const used = new Set(
        [...emittedClasses(js).all].filter(c => CLASS_PREFIXES.some(p => c.startsWith(p))),
    );

    assert.ok(used.size >= 12, `expected to find the row classes, found ${used.size}: ${[...used]}`);
    for (const expected of ['check-code', 'check-family', 'check-section-meta', 'dem-shut', 'cov-demand',
        'check-quiet', 'sum-chip', 'btn-text-link']) {
        assert.ok(used.has(expected), `the scan must reach ${expected}`);
    }
    assert.ok(used.has('check-neutral'), 'the neutral/info surface must be among them');

    // `(?![\w-])`, NOT `\b`. A hyphen is a word boundary, so `\.check-info\b` happily matches inside
    // `.check-info-icon` — which is precisely the pair in this stylesheet, so the first version of
    // this guard passed against the exact bug it was written for. A class name only ends where a
    // character that cannot be part of one begins.
    const missing = [...used].filter(c => !new RegExp(`\\.${c}(?![\\w-])`).test(css));
    assert.deepEqual(missing, [], `class(es) emitted by link-designer-analysis.js with no rule in link-designer.css: ${missing.join(', ')}`);
});

test('the panel emits no class family the guard above does not police', () => {
    // Without this, the check above is only as complete as CLASS_PREFIXES — and a hand-maintained
    // list quietly stops covering what arrives after it, which is the whole failure this pair of
    // tests exists to prevent. A new family must be a loud failure here, not an invisible gap there.
    const js = readFileSync(new URL('./link-designer-analysis.js', REPO_ROOT_URL), 'utf8');
    const stray = [...emittedClasses(js).clean]
        .filter(c => !CLASS_PREFIXES.some(p => c.startsWith(p)));
    assert.deepEqual(stray, [], `class family not covered by CLASS_PREFIXES: ${stray.join(', ')}`);
});

// The rollup reads the factors' family by `NIGHT_FAMILY`, the one name link-designer-fatigue.js both stamps and exports
// (18 Dec 2026; two spellings once stopped the rollup silently — v19.52). What is left to prove is the rendering: one
// row while no night is drawn, and every factor on its own once one is.
test('the night-shift factors roll up to one row, and lose the rollup when a night appears', () => {
    const nightless = fullPatterns();
    resetDom();
    initLinksAnalysis({ getDesign: () => ({ patterns: nightless }) }).renderDesignChecks();
    const html = els.checksContent.innerHTML;
    assert.match(html, /Night-shift factors do not apply/, 'the rollup row must render');
    assert.equal((html.match(/FF6/g) || []).length, 1, 'FF6 appears once — in the rollup, not as its own row');
    assert.doesNotMatch(html, /not applicable<\/div>/i, 'no heading may assert a verdict');

    // Give one line a night duty: the rollup must disappear and the factors report individually.
    const withNight = JSON.parse(JSON.stringify(nightless));
    withNight['1'].mon = '22:00-06:00';
    resetDom();
    initLinksAnalysis({ getDesign: () => ({ patterns: withNight }) }).renderDesignChecks();
    const html2 = els.checksContent.innerHTML;
    assert.doesNotMatch(html2, /Night-shift factors do not apply/, 'a night duty must end the rollup');
    assert.ok((html2.match(/FF6/g) || []).length >= 1, 'FF6 must still be reported');
    assert.doesNotMatch(html2, /Night \(not applicable\)/, 'the heading must not claim not-applicable over present rows');
});

// ── THE HARD-LIMIT HEADING IS ITS OWN CLAIM, AND NOTHING TIED IT TO THE MODULE (v19.96) ─────────
// `link-designer-limits.js` returns the row's `basis`; this file writes the SECTION HEADING as a separate
// hardcoded string. So the two can say different things, and from v19.90 to v19.95 they did — the
// heading read "Industry limits · Hidden report — must be met" while the module's own tests were
// busy pinning the basis. The heading is the more prominent of the two and makes the stronger
// claim, and it had no test at all.
//
// The Hidden working-hours limits were carried by a group standard withdrawn in 2007; the ORR now
// expects a risk-based fatigue management system. So this heading may say the limit must be met —
// it is Chiltern's policy — but it may not say the industry currently requires it.
test('the hard-limit section heading names a company limit, not a current industry one', () => {
    resetDom();
    initLinksAnalysis({ getDesign: () => ({ patterns: fullPatterns() }) }).renderDesignChecks();
    const html = els.checksContent.innerHTML;

    // SELECTED BY ITS `data-claim`, NOT BY ITS POSITION AND NOT BY ITS WORDING (v20.08). It was
    // position until v20.04 (broke the moment a section was added above), then the phrase "must be
    // met" — which stopped existing at v20.08 when that phrase turned out to be the finding. Both
    // anchors shared a fault: they were the thing under test. The renderer now DECLARES which
    // section asserts a limit, so this test can police what it says without depending on it.
    const heads = [...html.matchAll(/<div class="check-section-head"([^>]*)><span>([^<]*)<span class="check-note">([^<]*)</g)]
        .map(m => ({ attrs: m[1], title: m[2], note: m[3] }));
    assert.ok(heads.length, 'no section headings rendered at all');
    const head = heads.find(h => /data-claim="limit"/.test(h.attrs));
    // Fails LOUD rather than vacuously: a panel that stopped asserting a hard limit anywhere would
    // otherwise make every assertion below unreachable and this test silently meaningless.
    assert.ok(head, `no section declares data-claim="limit" — the hard-limit section is the point ` +
        `of this test, so its absence is a failure, not a pass. Headings found: ` +
        heads.map(h => `"${h.title}${h.note}"`).join(', '));
    const { title, note } = head;

    assert.doesNotMatch(`${title} ${note}`, /\bindustry\b/i,
        `the heading claims the limit is industry-wide: "${title}${note}". It is Chiltern's policy; ` +
        'the standard the number came from was withdrawn in 2007');
    assert.match(`${title} ${note}`, /chiltern|company|policy/i,
        `the heading states a hard limit without saying whose it is: "${title}${note}"`);
});

// ── THE CLAIM MAY ONLY BE AS STRONG AS THE EVIDENCE, IN BOTH DIRECTIONS (v20.08, review P1) ──────
// ROADMAP.md's gate: anything rendered to a manager as *must be met* needs class A or B evidence.
// This limit has class C — the owner's account of Chiltern practice — and the panel said "must be
// met" anyway, over a row printing "It cannot be run as drawn." in red. The app was breaking its own
// rule in the loudest place it has.
//
// The wording is now derived from `POLICY_SOURCE_CONFIRMED`, and this test reads the SAME flag, so
// it fails in BOTH directions and that is the point of it existing at all:
//
//   flag false, heading says "must be met"     → the v20.07 violation, back again
//   flag true,  heading still hedges           → the citation arrived and the sheet never said so
//
// A test that only checked the current wording would have to be edited on the day the citation
// lands, which is precisely the edit that has been forgotten four times in this file's history.
test('the strength of the limit claim matches whether its source is confirmed', () => {
    resetDom();
    initLinksAnalysis({ getDesign: () => ({ patterns: fullPatterns() }) }).renderDesignChecks();
    const html = els.checksContent.innerHTML;
    const section = html.split(/<div class="check-section-head"[^>]*data-claim="limit"/)[1];
    assert.ok(section, 'the limit section did not render');
    const head = section.slice(0, section.indexOf('</div>'));

    if (POLICY_SOURCE_CONFIRMED) {
        assert.match(head, /must be met/i,
            'the policy source is confirmed, so the sheet must say the limit has to be met: ' + head);
        assert.doesNotMatch(head, /outstanding|unconfirmed|to be confirmed/i,
            'the source is confirmed but the heading still hedges: ' + head);
    } else {
        assert.doesNotMatch(head, /must be met|mandatory|cannot be run/i,
            `the heading asserts the limit must be met, but POLICY_SOURCE_CONFIRMED is false — the ` +
            `evidence is the owner's account of practice (class C), and ROADMAP.md requires A or B ` +
            `for that phrase: ${head}`);
        assert.match(head, /outstanding|unconfirmed|not confirmed|to be confirmed/i,
            `the heading neither claims nor disclaims: with the source unconfirmed it must say so, ` +
            `or a reader takes a bare "Company limits" as settled: ${head}`);
    }
});

// The same rule applied to the PROSE, which is what actually gets read on the printed sheet. The
// heading and the row build separate strings in separate files, which is how "Chiltern company
// limit" once ended up in three places and stale in one.
test('no row states a consequence the evidence does not support', () => {
    // The breach is the state this is about — a confirmed source would let its row say "cannot be run". The fixture
    // called "over the limit" was the nine-day run, inside the 13, so no breach row was ever read here (test audit,
    // 7 Nov 2026); it keeps its own, truthful, label.
    for (const [label, patterns] of [['a clean design', fullPatterns()], ['a run past the design target, inside the limit', longRunPatterns()],
                                     ['a design over the limit', breachPatterns()]]) {
        resetDom();
        initLinksAnalysis({ getDesign: () => ({ patterns }) }).renderDesignChecks();
        const text = els.checksContent.innerHTML.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ');
        if (label === 'a design over the limit') assert.match(text, /\d+ breached/, 'premise: the over-limit fixture breaches');
        if (POLICY_SOURCE_CONFIRMED) continue;
        assert.doesNotMatch(text, /cannot be run|must not be run|is not permitted/i,
            `${label}: the panel states the design cannot be run, on a limit whose policy source is ` +
            'not confirmed. Report the measurement and what to check, not the verdict.');
    }
});

// ── A PARTIAL HOURS FIGURE MUST NOT WEAR THE TICK (v20.08, external review P2) ──────────────────
// A line whose worked cells are all unreadable leaves the average arithmetically untouched — see
// link-designer-design.test.mjs for why that is the worst shape this figure can fail in. The maths now
// reports it as `complete: false`; this is the half that matters to a reader, because a green tick
// beside "35h 00m" is what a designer actually takes away from the panel. Both places the figure
// appears are checked: the row, and the summary chip in the sticky save bar — which is the copy most
// edits ever see, and would otherwise have gone on saying ✓ while the row below it said "partial".
test('an unmeasurable working line downgrades the hours figure in BOTH places it appears', () => {
    const good = { sun: 'RD', mon: '09:00-16:00', tue: '09:00-16:00', wed: '09:00-16:00',
        thu: '09:00-16:00', fri: '09:00-16:00', sat: 'RD' };
    const opaque = { sun: 'RD', mon: 'gibberish', tue: 'gibberish', wed: 'RD', thu: 'RD', fri: 'RD', sat: 'RD' };
    const withOpaque = /** @type {Record<string, any>} */ ({});
    for (let i = 1; i <= ROTATING_LINES; i++) withOpaque[String(i)] = i === ROTATING_LINES ? opaque : good;

    // The premise, asserted rather than assumed: the readable lines land exactly on contract, so
    // without the `complete` gate this design earns a genuine green tick.
    const clean = /** @type {Record<string, any>} */ ({});
    for (let i = 1; i <= ROTATING_LINES; i++) clean[String(i)] = good;
    resetDom();
    const api = initLinksAnalysis({ getDesign: () => ({ patterns: clean }) });
    api.renderDesignChecks();
    assert.match(els.checksContent.innerHTML, /Hours a week/, 'the hours row did not render');
    const cleanRow = els.checksContent.innerHTML.split('Hours a week')[0];
    assert.match(cleanRow.slice(-260), /check-good/, 'premise: the clean design really does tick');

    resetDom();
    initLinksAnalysis({ getDesign: () => ({ patterns: withOpaque }) }).renderDesignChecks();
    const html = els.checksContent.innerHTML;
    const before = html.split('Hours a week')[0].slice(-260);
    assert.doesNotMatch(before, /check-good/,
        'a design with a whole unmeasured line still ticks "Hours a week" — the average was computed ' +
        'over fewer lines than the design has, and the tick was earned by the lines it could read');
    assert.match(html, /partial/i, 'the row does not say the figure is partial');
    assert.match(html, /whole line/i, 'the row does not say a whole line went unmeasured');

    // …and the chip in the sticky save bar, rendered by a separate code path into its own element.
    // `renderSummary` returns void, so reading a return value here would skip this half silently —
    // the vacuous-guard failure. It is read out of the element, and the clean case is asserted first
    // so a strip that stopped rendering the chip at all cannot pass as "not on-target".
    for (const [label, patterns, expectOk] of /** @type {[string, any, boolean][]} */ ([
        ['the clean design', clean, true],
        ['the design with an unmeasured line', withOpaque, false],
    ])) {
        resetDom();
        initLinksAnalysis({ getDesign: () => ({ patterns }) }).renderSummary();
        const strip = els.linksSummary.innerHTML;
        const idx = strip.indexOf('a week');
        assert.ok(idx > 0, `${label}: the hours chip did not render in the summary strip`);
        const chipHtml = strip.slice(0, idx);
        assert.equal(/sum-chip--ok(?![\w-])/.test(chipHtml.slice(chipHtml.lastIndexOf('<span class="sum-chip'))), expectOk,
            `${label}: the summary chip's on-target state is wrong — it is the copy most edits ever ` +
            'see, so a partial average wearing ✓ here outlives the row that says "partial"');
        // …and it says so in the row's own word (17 Nov 2026): a bare "*" pointed at a footnote the strip does not have.
        assert.equal(/a week \(partial\)/.test(strip), !expectOk, `${label}: the chip says "(partial)" exactly when the figure is`);
        assert.doesNotMatch(strip, /\*/, `${label}: no unexplained asterisk`);
    }
});

// ── RECOMMENDATION 5: ANYTHING RENDERED AS "MUST BE MET" CARRIES EVIDENCE (v19.96) ──────────────
// The external review's own wording: *anything rendered to managers as "must be met" must have a
// current identifiable source, not merely a numeric test*. `link-designer-limits.test.mjs` enforces that on
// the checks `assessHardLimits` returns — but the assertion is made on the PAGE, by a heading this
// file writes as a hardcoded string, and today there is exactly one such section.
//
// So the rule is applied to whatever the panel renders rather than to the one section that exists:
// EVERY heading claiming a limit must be met has to sit above rows that name where the limit comes
// from. A second compliance section added later (the candidates are in
// docs/LINK_DESIGNER_REFERENCE.md → Hard limits) then cannot arrive as an unsourced assertion in red.
//
// It is deliberately NOT keyed on the string "Company limits": a section that renamed itself would
// slip a hardcoded-list check while making exactly the same claim. Since v20.08 the trigger is the
// renderer's own `data-claim="limit"` marker OR any of the assertion phrases — either is enough, so
// a section that asserts a limit without declaring itself is still caught.
test('every section asserting a limit carries a source on its rows', () => {
    resetDom();
    initLinksAnalysis({ getDesign: () => ({ patterns: fullPatterns() }) }).renderDesignChecks();
    const html = els.checksContent.innerHTML;

    // Split the panel into sections at each heading, so each claim is judged against its OWN rows.
    const parts = html.split(/<div class="check-section-head"/).slice(1);
    assert.ok(parts.length >= 2, `expected at least the two sections, found ${parts.length}`);

    let asserted = 0;
    for (const part of parts) {
        const head = part.slice(0, part.indexOf('</div>'));
        if (!/data-claim="limit"|must be met|cannot be run|required|mandatory/i.test(head)) continue;
        asserted++;

        // The heading says whose requirement it is…
        assert.match(head, /chiltern|company|policy|agreement|regulation/i,
            `a section claims "must be met" without saying whose requirement it is: ${head}`);

        // …and every row under it names a source. `.check-note` is where `basis` renders; a row
        // asserting a limit with no note beside it is a bare number in red on a manager's sheet.
        const rows = part.split('<div class="check-row').slice(1);
        assert.ok(rows.length, 'a compliance section rendered no rows at all');
        for (const row of rows) {
            assert.match(row, /class="check-note"/,
                `a row in a "must be met" section carries no source: ${row.slice(0, 160)}`);
            const note = row.match(/class="check-note">([^<]*)</);
            assert.ok(note && note[1].trim().length >= 10,
                `a row's source is too short to identify anything: "${note?.[1] ?? ''}"`);
        }
    }
    assert.equal(asserted, 1,
        `expected exactly one compliance section today, found ${asserted} — if a second has been ` +
        'added, confirm it is sourced and update this count deliberately');
});

// ── THE CITATION RULE APPLIES TO THE WHOLE PANEL, NOT ONE SECTION (v20.00) ──────────────────────
// The v19.96 review corrected "Hidden report — must be met" in two places: the `basis` strings in
// `link-designer-limits.js` and this file's section heading. It missed a THIRD — a `.check-sub` on the
// "Longest run" row, in this very file, reading *"The Hidden limit is 13."*
//
// Neither existing guard could see it, and for a reason worth stating rather than patching around:
// both were scoped to where the claim was LAST found. `link-designer-limits.test.mjs` reads the objects
// `assessHardLimits` returns; the test above walks sections whose heading claims something must be
// met. The stray copy was a plain advisory row making no such claim, so it sat outside both.
//
// This one is scoped to the RENDERED PANEL instead. Anywhere the sheet says "Hidden" it must mark
// the standard historic, because it was withdrawn in 2007 and a manager who checks the citation
// finds that out — and the 13 must never be attributed to Hidden as though Hidden still imposed it.
// Chiltern's policy carries the number; Hidden is where it came from.
//
// Deliberately not keyed on the word "Longest": the failure was a SECOND COPY appearing somewhere
// nobody was looking, so a guard aimed at the place it appeared this time would repeat the mistake.
//
// WHAT IT DOES NOT CATCH, measured rather than assumed. The unit is a sentence, and one historic
// marker satisfies every mention inside it — so dropping "historic" from the hard-limit row's detail
// while its `basis` still says "legacy" passes here (verified). That is the right trade: the row
// still reads correctly to a human, and tightening to one-marker-per-mention would fail on prose
// that is perfectly honest. The failure this exists for is a mention with NO marker anywhere near
// it, which is what a stray second copy looks like, and both that and the all-markers-removed case
// are teeth-verified.
test('nothing the panel renders presents the Hidden standard as current', () => {
    // Both branches of the run row: within the design target, and over it (where the sub-line that
    // carried the stray citation is the one that renders).
    for (const [label, patterns] of [['a clean design', fullPatterns()], ['a design over the target', longRunPatterns()]]) {
        resetDom();
        initLinksAnalysis({ getDesign: () => ({ patterns }) }).renderDesignChecks();
        const html = els.checksContent.innerHTML;
        const text = html.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ');

        // PREMISE (gap check, 22 Dec 2026): the panel names the standard at all. Without it, the day the word leaves the
        // panel — or the sentence pattern stops matching — the loop below reads nothing and passes.
        const sentences = [...text.matchAll(/[^.]*\bHidden\b[^.]*\./g)].map(m => m[0].trim());
        assert.ok(sentences.length >= 1, `${label}: premise — the panel names the Hidden standard somewhere, or this guard reads nothing`);
        for (const sentence of sentences) {
            assert.match(sentence, /historic|legacy|withdrawn|origin|former/i,
                `${label}: "${sentence}" names the Hidden standard without marking it historic. It was ` +
                'withdrawn in 2007; a manager who checks the citation finds a superseded document and ' +
                'is entitled to discount everything else on the sheet.');
            assert.doesNotMatch(sentence, /\bthe Hidden limit\b/i,
                `${label}: "${sentence}" attributes the limit to Hidden. It is Chiltern's policy limit; ` +
                'Hidden is its origin.');
        }
    }
});

// ── THE SAME NUMBER, TWO STATUSES — EACH ROW STATES ITS OWN THRESHOLD (v20.00) ──────────────────
// On a design over the design target and up to 13 consecutive days the panel reports the identical figure
// twice: amber on "Longest run" (against the owner's design target, `DEFAULT_MAX_RUN`) and green in the hard-limit section
// (against Chiltern's 13). That is correct and useful — they are different questions — but only
// while each row says which figure it was measured against. Unlabelled it reads as the panel
// contradicting itself, which is exactly the FF13 defect of v19.48 (a hardcoded green tick directly
// beneath the amber row it duplicated) arriving in a different form.
test('a run between the design target and the company limit labels both thresholds', () => {
    resetDom();
    initLinksAnalysis({ getDesign: () => ({ patterns: longRunPatterns() }) }).renderDesignChecks();
    const html = els.checksContent.innerHTML;
    const text = html.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ');

    // The premise: both rows really are reporting the same figure, or there is nothing to label.
    assert.match(text, /Longest run/, 'the run row did not render');
    assert.match(text, /consecutive days worked/, 'the hard-limit row did not render');

    assert.match(text, /design target/i,
        'the amber run row does not say the target is a design AIM rather than a limit, so it reads as a ' +
        'contradiction of the green row below it');
    assert.match(text, /limit of 13|13 consecutive/i,
        'the hard-limit row does not state the figure it was measured against');
});

// The row turns amber above DEFAULT_MAX_RUN, and its sub-line — the one saying the target is an
// aim, not a limit — was gated on a literal 7 left over from before v20.02. A run of exactly 7 was
// amber with nothing under it to say why.
test('a run one over the design target carries the sub-line that explains the amber', async () => {
    const { DEFAULT_MAX_RUN } = await import('../link-designer-design.js');
    const p = fullPatterns();
    const W = '06:00-14:00';
    p['1'] = { sun: 'RD', mon: W, tue: W, wed: W, thu: W, fri: W, sat: W };
    p['2'] = { sun: W, mon: 'RD', tue: W, wed: W, thu: W, fri: W, sat: 'RD' };
    resetDom();
    initLinksAnalysis({ getDesign: () => ({ patterns: p }) }).renderDesignChecks();
    const text = els.checksContent.innerHTML.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ');
    assert.match(text, new RegExp(`Longest run — ${DEFAULT_MAX_RUN + 1} consecutive`), 'premise: one over the target');
    assert.match(text, /This is an aim, not a limit/);
});

// ── THE CODE COLUMN IS FIXED-WIDTH, SO A LONGER CODE MUST FAIL LOUDLY (v20.00) ──────────────────
// `.check-code` is `width: 52px` rather than `min-width`, because the point is that every tag is
// the same size — that is what aligns the TITLES after them, not just the tags' own left edges. It
// was `min-width: 44px` until v20.00 and `MRSF`/`FF8b` overflowed it, so the second column wandered
// over 20px down a 30-row list.
//
// A fixed width buys alignment at the cost of a ceiling, and CSS enforces neither: a five-character
// code would simply overflow its box and quietly reintroduce the ragged edge it was meant to end.
// The code set is closed and comes from the ORR's own p3 list, so the ceiling is checkable here.
test('no fatigue code is wider than the fixed code column can hold', () => {
    resetDom();
    initLinksAnalysis({ getDesign: () => ({ patterns: fullPatterns() }) }).renderDesignChecks();
    const codes = [...els.checksContent.innerHTML.matchAll(/class="check-code">([^<]*)</g)].map(m => m[1]);
    // 17, not 24: the seven night factors roll up into one `\u00d77` row. The premise that matters is
    // not the count but that the WIDEST codes are among them — a test over a subset that happened to
    // exclude MRSF and FF8b would be checking nothing, since those are the two that overflowed 44px.
    assert.ok(codes.length >= 15, `expected the rendered ORR code set, found ${codes.length}`);
    for (const widest of ['MRSF', 'FF8b']) {
        assert.ok(codes.includes(widest), `${widest} did not render — it is one of the two codes this guards`);
    }

    // 52px at 11px/700 tabular-nums, less 10px of padding, holds 4 characters comfortably. Asserted
    // on character count rather than measured width because there is no layout engine here — the
    // number is the CONTRACT with the CSS, and the CSS carries the same note.
    const MAX = 4;
    const tooLong = codes.filter(c => c.length > MAX);
    assert.deepEqual(tooLong, [],
        `these codes exceed the ${MAX}-character width of .check-code and will overflow it, ` +
        `un-aligning every title in the column: ${tooLong.join(', ')}. Widen the CSS and this ` +
        'number together, or the fix is invisible until someone looks at the panel.');

    // …and the width must actually be FIXED. `min-width` looks equivalent and is the thing that was
    // wrong, so assert the declaration rather than trusting the comment above it.
    const css = linkDesignerCss();
    const rule = css.slice(css.indexOf('.check-code {'), css.indexOf('}', css.indexOf('.check-code {')));
    assert.match(rule, /\bwidth:\s*52px/, '.check-code must set a fixed width');
    assert.doesNotMatch(rule, /min-width/,
        '.check-code is back on min-width, which aligns the tags but not the titles beside them');
});

// ── A SUMMARY CHIP MAY NOT REPORT ONE OF TWO COUNTS (v22.56, external review) ───────────────────
//
// Two chips summarised a PAIR the domain module deliberately returns separately, and both kept the
// flattering half. `summariseDemand` splits `uncovered` (staffed hours with nobody on duty — a
// finding) from `outside` (trains running while the station is shut — a fact, because the window is
// a business decision). `assessFatigue` returns `present` beside `standing`. The strip read only the
// first of each and announced "All service covered" and "No fatigue factors".
//
// Neither module was wrong. This is the same failure the calendar's knowledge states exist to stop —
// an absent count is not proof of an absent thing — arriving in a one-line render instead.
//
// It is tested on the STRIP because that is where the claim is made: the detailed panel already
// distinguishes all four figures, which is precisely why nobody noticed the chip did not.
test('the summary never claims full cover — only that the STAFFED hours have none missing', () => {
    resetDom();
    initLinksAnalysis({ getDesign: () => ({ patterns: fullPatterns() }) }).renderSummary();
    const strip = els.linksSummary.innerHTML;
    // The design is Mon–Fri days only, so the Dec 2026 evening and Sunday service runs outside it.
    assert.doesNotMatch(strip, /service covered/i,
        'the strip claims all service is covered. It only knows about hours INSIDE the staffed '
        + 'window — `outside` movements are a separate figure it never reads, and under the '
        + 'December 2026 service that figure is large. Say what the number is: staffed hours.');
    assert.match(strip, /staffed hours?/i, 'the cover chip no longer says which hours it means');
});

// The cover chip counts staffed hours WITH TRAINS and nobody on; the card's red 0s count every staffed
// hour with nobody on. Under the default windows the two are equal, because every default staffed
// hour has a train; they part when a window takes in a train-less hour — here Sunday from 06:20,
// where the first train is 07:42. The chip said "No gaps in staffed hours" over the card's red 0.
test('the cover chip says WITH TRAINS in both forms, so it cannot contradict a red 0 on the card', async () => {
    const { PROPOSALS } = await import('../link-designer-proposals.js');
    const sunFrom0620 = { monSat: { start: '06:20', end: '23:55' }, sun: { start: '06:20', end: '23:25' } };
    resetDom();
    const a = initLinksAnalysis({ getDesign: () => ({ patterns: PROPOSALS[1].patterns, window: sunFrom0620 }) });
    a.renderCoverageChart();
    assert.match(els.coverageHeatmap.innerHTML, /1 staffed hour with nobody on duty/, 'premise: the card shows a red 0');
    a.renderSummary();
    const chips = [...els.linksSummary.innerHTML.matchAll(/<span class="sum-chip[^"]*">.*?<\/strong>([^<]*)<\/span>/g)].map(m => m[1]);
    const cover = chips.find(c => /staffed/.test(c));
    assert.ok(cover, 'the cover chip did not render');
    assert.match(cover, /with trains/, `the cover chip claims more than its figure counts: "${cover}"`);
    assert.doesNotMatch(els.linksSummary.innerHTML, /gaps in staffed hours/i);
    assert.doesNotMatch(els.linksSummary.innerHTML, /Every<\/strong> staffed hour covered/,
        'the short clean form sat over a red 0 on the card');

    // …and the other form says the same thing about the same figure.
    resetDom();
    const bare = fullPatterns();   // nobody on at the weekend, so Saturday and Sunday trains meet nobody
    initLinksAnalysis({ getDesign: () => ({ patterns: bare }) }).renderSummary();
    assert.match(els.linksSummary.innerHTML, /sum-chip--bad"><span aria-hidden="true">⛔<\/span><strong>\d+<\/strong> staffed hours with trains and nobody on/);
});

// ── THE STRIP NAMES ITS DESIGN WHENEVER TWO GRIDS ARE ON SCREEN (whole-app review, Nov 2026) ────────
// A design fresh from the generator has no name until its first save, and generate-then-compare is
// the commonest way in. The chip needed a name, so the strip went unlabelled in exactly that case.
test('in compare mode the strip names its design, an unsaved one as its compare column does', async () => {
    const { COMPARE_ACTIVE_FALLBACK } = await import('../link-designer-compare.js');
    const chipFor = (/** @type {any} */ design, /** @type {boolean} */ comparing) => {
        resetDom();
        initLinksAnalysis({ getDesign: () => design, isComparing: () => comparing }).renderSummary();
        return (els.linksSummary.innerHTML.match(/<span class="sum-chip sum-chip--who">([^<]*)<\/span>/) || [])[1] ?? null;
    };
    assert.equal(chipFor({ name: 'Option A', patterns: fullPatterns() }, true), 'Option A');
    assert.equal(chipFor({ name: '', patterns: fullPatterns() }, true), COMPARE_ACTIVE_FALLBACK, 'an unsaved design is named too');
    assert.equal(chipFor({ patterns: fullPatterns() }, true), COMPARE_ACTIVE_FALLBACK);
    assert.equal(chipFor({ name: '', patterns: fullPatterns() }, false), null, 'and outside compare mode there is no chip');
});

test('the summary never says "no fatigue factors" while standing factors exist', () => {
    resetDom();
    const patterns = fullPatterns();          // 06:00 starts ⇒ at least one STANDING early factor
    const { standing, present } = assessFatigue(patterns, ROTATING_LINES);
    assert.ok(standing > 0,
        'fixture no longer produces a standing factor, so this test cannot see the defect — give it '
        + 'a design with early starts rather than deleting the assertion');
    initLinksAnalysis({ getDesign: () => ({ patterns }) }).renderSummary();
    const strip = els.linksSummary.innerHTML;
    // "No fatigue factors present · 2 standing" is allowed (Nov 2026): it carries both counts. The
    // bare "No fatigue factors" / "No fatigue findings" is what this forbids.
    assert.doesNotMatch(strip, /No<\/strong> fatigue (?!factors present · \d+ standing)/i,
        `the strip says "No fatigue factors" over ${standing} standing one(s). The fatigue model is `
        + 'right that standing characteristics are not design findings — but ordinary English does '
        + 'not carry that distinction, and the reader takes the chip at its word.');
    assert.match(strip, new RegExp(`${standing} standing`),
        'the strip does not state the standing count, so the two numbers are still one number');
    if (!present) {
        assert.match(strip, new RegExp(`No</strong> fatigue factors present · ${standing} standing`),
            'with nothing present the chip says so, and still carries the standing count');
    }
});

// ── ADVISORY ON SCREEN, NOT ONLY IN THE MODEL (invariant 2; test audit, 7 Nov 2026) ─────────────
// A PRESENT factor is amber (`check-warn-row`) and never the hard limit's `check-bad` red, and a
// STANDING row stays inline beside the findings rather than behind the "nothing to report"
// disclosure. Both could be broken with every unit test green: nothing read a fatigue row's class,
// and the e2e asserts only the limit row's.
describe('fatigue rows are advisory on screen', () => {
    /** Every rendered fatigue row: its class, and the code + title it opens with. A fatigue row always
     *  carries a `check-code` span and a limit row never does, which is how the two are told apart. */
    const fatigueRows = (/** @type {string} */ html) =>
        [...html.matchAll(/<div class="check-row ([^"]+)">(?:(?!<div class="check-row ).)*?<span class="check-code">([^<]*)<\/span>([^<—]*)/gs)]
            .map(m => ({ cls: m[1], code: m[2], title: m[3].trim() }));
    const render = () => {
        resetDom();
        const patterns = fullPatterns();   // FF15 present; FF2 and FF18 standing; most of the rest clear
        initLinksAnalysis({ getDesign: () => ({ patterns }) }).renderDesignChecks();
        return { html: els.checksContent.innerHTML, results: assessFatigue(patterns, ROTATING_LINES).results };
    };

    test('a PRESENT factor is amber — never the red a breached limit wears', () => {
        const { html, results } = render();
        const rows = fatigueRows(html);
        const present = results.filter(r => r.status === 'present');
        assert.ok(present.length > 0, 'fixture no longer produces a present factor, so this test cannot see the defect');
        for (const r of present) {
            const row = rows.find(x => x.code === r.code && x.title === r.title);
            assert.ok(row, `${r.code} "${r.title}" is not rendered`);
            assert.equal(row.cls, 'check-warn-row', `${r.code} is advisory: present means amber`);
        }
        assert.deepEqual(rows.filter(x => x.cls === 'check-bad').map(x => x.code), [], 'no fatigue row may wear check-bad');
    });

    // Three more renderings carry invariant 2 and had no test: each could be broken with every Link Designer
    // test green (contracts-b, whole-app review, Nov 2026).
    test('the ORR factors are worth discussing, never "needs fixing"', () => {
        const { html } = render();
        const fix = (html.match(/check-triage--fix[\s\S]*?<\/ul>/) || [''])[0];
        const discuss = (html.match(/check-triage--discuss[\s\S]*?<\/ul>/) || [''])[0];
        assert.match(discuss, /ORR fatigue factors? present in this design/, 'premise: the fixture has a present factor');
        assert.doesNotMatch(fix, /fatigue/i, 'a fatigue factor listed as something that has to be fixed reads as a pass/fail');
    });

    test('the fatigue section says, in words, that these are not pass/fail limits', () => {
        const { html } = render();
        const section = html.split(/<div class="check-section-head"><span>Fatigue factors/)[1] ?? '';
        assert.match(section, /These are <strong>not pass\/fail limits<\/strong>/);
    });

    test('a breached company limit wears the red a fatigue row never does, and a met one is green', () => {
        // Four days a week keeps the design inside the 219-day ceiling; lines 1 and 2 worked every
        // day put fourteen in a row over the 13-day limit. One breached, one met.
        const patterns = fullPatterns();
        for (const k of Object.keys(patterns)) patterns[k].fri = 'RD';
        for (const w of ['1', '2']) for (const d of ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat']) patterns[w][d] = '06:00-14:00';
        const { checks } = assessHardLimits(patterns, ROTATING_LINES);
        assert.ok(checks.some(c => c.status === 'breach') && checks.some(c => c.status === 'ok'),
            'premise: the fixture breaches one limit and meets another');
        resetDom();
        initLinksAnalysis({ getDesign: () => ({ patterns }) }).renderDesignChecks();
        const html = els.checksContent.innerHTML;
        const section = (html.split(/data-claim="limit"/)[1] ?? '').split('<div class="check-section-head"')[0];
        const rows = [...section.matchAll(/<div class="check-row ([^"]+)">/g)].map(m => m[1]);
        assert.deepEqual(rows, checks.map(c => (c.status === 'breach' ? 'check-bad' : c.status === 'ok' ? 'check-good' : 'check-neutral')));
        // …and the card's one cross, ✗, as every other failed row wears — never a close button's ✕ (whole-app review, 24 Nov 2026).
        assert.match(section, /<div class="check-row check-bad"><span class="check-icon check-cross" aria-hidden="true">✗<\/span>/);
        assert.ok(!section.includes('✕'), 'a breach wore the ✕ of a close button');
    });

    test('a STANDING factor renders inline — it is not "nothing to report"', () => {
        const { html, results } = render();
        const at = html.indexOf('<details class="check-quiet">');
        assert.ok(at > -1, 'fixture has clear rows, so the disclosure renders');
        const end = html.indexOf('</details>', at);
        const quiet = html.slice(at, end), inline = html.slice(0, at) + html.slice(end);
        const standing = results.filter(r => r.status === 'standing');
        assert.ok(standing.length > 0, 'fixture no longer produces a standing factor — give it early starts');
        for (const r of standing) {
            const mark = `<span class="check-code">${r.code}</span>${r.title}`;
            assert.ok(inline.includes(mark), `${r.code} is standing and must render inline`);
            assert.ok(!quiet.includes(mark), `${r.code} must not sit behind the "nothing to report" disclosure`);
        }
        // …and what the disclosure does hold is clear or not applicable, never a finding.
        assert.ok(fatigueRows(quiet).every(x => x.cls === 'check-good' || x.cls === 'check-neutral'));
    });
});

// ── THE TRIAGE BLOCK SAYS WHAT TO DO, AND NEVER MORE THAN THE ROWS BELOW (v22.60) ───────────────
//
// The card is ~30 rows and treated them as peers, so "is this good enough to show somebody?" meant
// reading all of them. The block answers that first — and inherits this card's oldest rule, which
// is that a quiet panel must never read as an approval. Organised by what a wrong summary costs:
// claiming a clean bill it has not earned is silent and is the direction that matters; over-warning
// merely teaches the reader to skip it.
//
// It is deliberately ADDITIVE. The sections below stay grouped by SOURCE, because invariant 10
// requires a section claiming a limit to name whose requirement it is; a severity-sorted card would
// have lost that. So each triage line names its own source instead.
describe('the design-checks triage block', () => {
    test('a clean design gets no tick and no approval — it says what was checked', () => {
        resetDom();
        // Four days a week, not fullPatterns' five: five on every line is 260 contracted days a year,
        // a breach of the 219 ceiling (v24.47), so that fixture is no longer a clean design.
        const clean = fullPatterns();
        for (const k of Object.keys(clean)) clean[k].fri = 'RD';
        initLinksAnalysis({ getDesign: () => ({ patterns: clean }) }).renderDesignChecks();
        const html = els.checksContent.innerHTML;
        const block = html.slice(0, html.indexOf('check-rows') + 4000).split('check-section-head')[0];
        assert.doesNotMatch(block, /check-tick|✓/,
            'the triage block wears a tick on a clean design. This card exists because a design '
            + 'showing nothing gets read as approved — that is the false-assurance failure the '
            + 'fatigue model is built around, arriving in the summary instead of the rows.');
        assert.match(block, /[Tt]hese checks found nothing that has to be fixed/,
            'a design with no blocking findings says nothing at all, so the reader cannot tell the '
            + 'difference between "checked, all clear" and "the block failed to render"');
    });

    test('a broken design names what to fix, and never merges standing into the findings', () => {
        resetDom();
        // One line left entirely as rest days: unfilled, and the fixture's early starts still give
        // at least one STANDING factor — the pair this block must keep apart.
        const patterns = fullPatterns();
        patterns['3'] = { sun: 'RD', mon: 'RD', tue: 'RD', wed: 'RD', thu: 'RD', fri: 'RD', sat: 'RD' };
        const { standing } = assessFatigue(patterns, ROTATING_LINES);
        assert.ok(standing > 0, 'fixture no longer produces a standing factor — give it early starts');
        initLinksAnalysis({ getDesign: () => ({ patterns }) }).renderDesignChecks();
        const html = els.checksContent.innerHTML;
        const block = html.split('check-section-head')[0];
        assert.match(block, /Needs fixing before review/, 'an unfilled line is not listed as needing fixing');
        assert.match(block, /not yet designed/);
        assert.match(block, new RegExp(`${standing} standing`),
            'the standing factors are not stated, so they are either invisible or folded into the '
            + 'findings count — the distinction assessFatigue keeps deliberately');
        assert.match(block, /not from this design/,
            'the standing line does not say where those factors come from, which is the whole '
            + 'reason they are counted separately');
    });

    test('an AMBER-only design still gets a triage line — the block reads warnings, not just errors', () => {
        // THE FIRST CUT READ ONLY THE RED ROWS and the fatigue counts. So a design short of contract,
        // or with a third of its weekends worked, rendered "Nothing found that has to be fixed" and
        // NO "Worth discussing" group at all — while the amber rows sat below saying otherwise.
        //
        // Short of contract is the one that matters: `link-designer-contract.test.mjs` exists because the
        // generator must never produce a link that underpays, and a hand-edited design can still be
        // short. A summary that stays silent about it is worse than no summary, because the reader
        // has been told where to look.
        resetDom();
        const patterns = /** @type {Record<string, any>} */ ({});
        for (let i = 1; i <= ROTATING_LINES; i++) {
            // Mon-Thu 8h = 32h a week: 3h short of the 35-hour contract, and nothing else wrong —
            // every line filled, 16h rest between duties, weekends off, no limit breached.
            patterns[String(i)] = { sun: 'RD', mon: '06:00-14:00', tue: '06:00-14:00',
                wed: '06:00-14:00', thu: '06:00-14:00', fri: 'RD', sat: 'RD' };
        }
        initLinksAnalysis({ getDesign: () => ({ patterns }) }).renderDesignChecks();
        const html = els.checksContent.innerHTML;
        const block = html.split('check-section-head')[0];
        assert.match(block, /[Tt]hese checks found nothing that has to be fixed/,
            'fixture is no longer amber-only — something is now RED, so this test is not testing '
            + 'what it claims');
        assert.match(block, /Worth discussing/,
            'a design 3 hours a week short of contract produces no "Worth discussing" group. The '
            + 'triage is reading only the red rows, so every amber finding the card raises is '
            + 'missing from the summary that is supposed to rank them.');
        assert.match(block, /short of the 35-hour contract/,
            'the shortfall is not named in the triage');
        // And the summary must agree with the row it summarises, not restate the arithmetic.
        assert.match(html, /3h 00m a week short of contract/,
            'the row itself no longer states the shortfall — the fixture or the row has changed');
    });

    test('with points to discuss below it, the nothing-to-fix line says how many — alone it read as a pass', () => {
        // External review, 14 Nov 2026: "Nothing found that has to be fixed" sat above three warnings
        // and read to a reviewer as approval. The count is read off the rendered "Worth discussing"
        // list, so the line and the list beneath it cannot disagree.
        resetDom();
        const patterns = /** @type {Record<string, any>} */ ({});
        for (let i = 1; i <= ROTATING_LINES; i++) {
            patterns[String(i)] = { sun: 'RD', mon: '06:00-14:00', tue: '06:00-14:00',
                wed: '06:00-14:00', thu: '06:00-14:00', fri: 'RD', sat: 'RD' };
        }
        initLinksAnalysis({ getDesign: () => ({ patterns }) }).renderDesignChecks();
        const block = els.checksContent.innerHTML.split('check-section-head')[0];
        const discussed = (/check-triage--discuss[\s\S]*?<\/ul>/.exec(block)?.[0].match(/<li>/g) || []).length;
        assert.ok(discussed >= 2, `premise: the fixture leaves several points to discuss (found ${discussed})`);
        const head = /check-triage--none"><span class="check-triage-head">([^<]*)</.exec(block)?.[1];
        // The count LEADS (review, 18 Nov 2026): what needs a reader's attention comes first.
        assert.equal(head, `${discussed} points below are worth discussing — these checks found nothing that has to be fixed`,
            'the nothing-to-fix line does not open on how many points follow it, so above the warnings it reads as a pass');
    });

    test('the nothing-to-fix line says the company limits\' policy source is outstanding, under it (review, 18 Nov 2026)', () => {
        // "Nothing that has to be fixed" covers the company limits, whose source is still to be cited;
        // the reader met that only further down, beside the Company limits heading. Read from the same
        // switch, so the line cannot outlive the citation.
        assert.equal(POLICY_SOURCE_CONFIRMED, false, 'premise: the policy source is still outstanding');
        resetDom();
        const clean = fullPatterns();
        for (const k of Object.keys(clean)) clean[k].fri = 'RD';
        initLinksAnalysis({ getDesign: () => ({ patterns: clean }) }).renderDesignChecks();
        const block = els.checksContent.innerHTML.split('check-section-head')[0];
        const none = /<div class="check-triage-group check-triage--none">[\s\S]*?<\/div><\/div>/.exec(block)?.[0] ?? '';
        assert.match(none, /found nothing that has to be fixed<\/span><div class="check-sub">Company limits are checked as configured here; their policy source is still outstanding \(Company limits, below\)\.<\/div>/,
            'the line that says nothing has to be fixed no longer says, beside it, that the company limits it covers have no cited source');
    });

    test('a worked-weekend design reaches the triage too', () => {
        resetDom();
        const patterns = /** @type {Record<string, any>} */ ({});
        for (let i = 1; i <= ROTATING_LINES; i++) {
            patterns[String(i)] = { sun: 'RD', mon: '06:00-14:00', tue: '06:00-14:00',
                wed: '06:00-14:00', thu: '06:00-14:00', fri: '06:00-14:00', sat: '06:00-14:00' };
        }
        initLinksAnalysis({ getDesign: () => ({ patterns }) }).renderDesignChecks();
        const block = els.checksContent.innerHTML.split('check-section-head')[0];
        assert.match(block, /full weekend off/,
            'no line has a full weekend off and the triage does not mention it. The card raises an '
            + 'amber row for it; the summary above must not be quieter than the evidence below.');
    });

    test('a run over the design target reaches the triage — the one amber row it used to skip', () => {
        // Whole-app review, Oct 2026. Lines alternate: Monday to Saturday worked, then a line
        // working only Sunday and Monday — eight days in a row across the boundary. Over the 6-day
        // target, under the company's 13, and inside the 219-day ceiling.
        resetDom();
        const W = '06:00-14:00';
        const patterns = /** @type {Record<string, any>} */ ({});
        for (let i = 1; i <= ROTATING_LINES; i++) {
            patterns[String(i)] = i % 2
                ? { sun: 'RD', mon: W, tue: W, wed: W, thu: W, fri: W, sat: W }
                : { sun: W, mon: W, tue: 'RD', wed: 'RD', thu: 'RD', fri: 'RD', sat: 'RD' };
        }
        initLinksAnalysis({ getDesign: () => ({ patterns }) }).renderDesignChecks();
        const html = els.checksContent.innerHTML;
        assert.match(html, /Over the \d+-day design target/, 'premise: the Longest run row is amber');
        const block = html.split('check-section-head')[0];
        assert.match(block, /working days in a row, over the \d+-day design target/,
            'the Longest run row is amber and the triage does not mention it');
    });

    test('every triage line names its own source, because the sections below are grouped by source', () => {
        resetDom();
        const patterns = fullPatterns();
        patterns['3'] = { sun: 'RD', mon: 'RD', tue: 'RD', wed: 'RD', thu: 'RD', fri: 'RD', sat: 'RD' };
        initLinksAnalysis({ getDesign: () => ({ patterns }) }).renderDesignChecks();
        const block = els.checksContent.innerHTML.split('check-section-head')[0];
        // The ORR's factors are quoted guidance, not this app's opinion, and the block must say so.
        assert.match(block, /fatigue factor/, 'premise: this design puts a fatigue line in the triage, or there is nothing to check');
        assert.match(block, /ORR fatigue factor/,
            'a fatigue line in the triage does not attribute the factors to the ORR — the '
            + 'sections below carry that attribution and the summary above them must not drop it');
    });
});

// ── THE HARD-LIMIT SUMMARIES SAY WHAT THE ROWS BELOW THEM SAY (test audit, 7 Nov 2026) ───────────
// Two summaries sit above the limit rows: the triage block ("has to be fixed") and the section
// heading's count. Neither was rendered against a breach or a part-built design, so leaving the
// breach out of the triage printed "Nothing found that has to be fixed" over a design with 14 days in
// a row, and forcing the heading to "within limits" labelled a half-drawn design as passing. The red
// row underneath still showed both times — which is exactly what a summary must not contradict.
describe('the hard-limit summaries', () => {
    /** The limit section's heading, as rendered. */
    const limitHead = () => (els.checksContent.innerHTML.match(/data-claim="limit"[\s\S]*?<\/div>/) || [''])[0];

    test('a fully drawn design over a limit is named in the triage, and the heading counts it', () => {
        resetDom();
        const patterns = breachPatterns();
        initLinksAnalysis({ getDesign: () => ({ patterns }) }).renderDesignChecks();
        const html = els.checksContent.innerHTML;
        assert.match(limitHead(), /\d+ breached/, 'the heading must count the breach');
        assert.match(html, POLICY_SOURCE_CONFIRMED ? /company limits? breached/ : /configured limits? breached/,
            'the triage must list the breach among the things that have to be fixed');
        assert.doesNotMatch(html, /found nothing that has to be fixed/);
    });

    test('a part-built design is "not yet assessable" — never "within limits"', () => {
        resetDom();
        const patterns = fullPatterns();
        for (const d of ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat']) patterns['3'][d] = 'RD';
        initLinksAnalysis({ getDesign: () => ({ patterns }) }).renderDesignChecks();
        assert.match(limitHead(), /not yet assessable/);
        assert.doesNotMatch(limitHead(), /within limits/, 'a half-drawn design must never read as passing');
    });
});

// ── A GAP INSIDE AN HOUR REACHES THE CARD AND THE STRIP (whole-app review, Nov 2026) ─────────────
// Earlies to 14:20 and lates from 15:25: 65 minutes a day with nobody on, and every cell either side
// shows people on duty, because a cell counts anyone on at any point in its hour. Asked by the hour,
// the card said every staffed hour had someone on duty and the strip said there were no gaps. The
// question is asked train by train now (link-designer-demand.test.mjs); this pins that both renderers ask it.
test('a gap inside the hour is named on the card and counted on the strip', () => {
    const p = /** @type {Record<string, any>} */ ({});
    for (let i = 1; i <= ROTATING_LINES; i++) {
        const t = i <= ROTATING_LINES / 2 ? '06:20-14:20' : '15:25-23:55';
        p[String(i)] = { sun: t, mon: t, tue: t, wed: t, thu: t, fri: t, sat: t };
    }
    resetDom();
    const a = initLinksAnalysis({ getDesign: () => ({ patterns: p }) });
    a.renderCoverageChart();
    const card = els.coverageHeatmap.innerHTML.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ');
    assert.match(card, /Trains run with nobody on duty in 14 staffed hours/, 'the card does not name the gap');
    assert.match(card, /98 train movements a week/);
    assert.match(card, /Those hours show people on duty in the table above: the gap is inside the hour/,
        'the card does not say why the cells above it show people on duty');
    assert.doesNotMatch(card, /Every train inside the staffed window has someone on duty/);
    a.renderSummary();
    assert.match(els.linksSummary.innerHTML, /sum-chip--bad"><span aria-hidden="true">⛔<\/span><strong>14<\/strong>/,
        'the strip does not count the hours with trains and nobody on');
});

// ── THE FATIGUE HEADING COUNTS EACH STATUS AS ITSELF (whole-app review, Nov 2026) ─────────────────
// It read "23 clear" over thirteen clear factors and ten not applicable — on the always-visible,
// printed line an assessing manager reads first, against the panel's own NOT-APPLICABLE ≠ CLEAR.
test('the fatigue heading counts clear and not-applicable apart, and every status it names', async () => {
    const { PROPOSALS } = await import('../link-designer-proposals.js');
    for (const patterns of [fullPatterns(), ...PROPOSALS.map(p => p.patterns)]) {
        resetDom();
        initLinksAnalysis({ getDesign: () => ({ patterns }) }).renderDesignChecks();
        const head = (els.checksContent.innerHTML.match(/Fatigue factors <span[^>]*>[^<]*<\/span><\/span><span class="check-section-meta">([^<]*)</) || [])[1];
        assert.ok(head, 'the fatigue heading did not render');
        const by = (/** @type {string} */ s) => assessFatigue(patterns, ROTATING_LINES).results.filter(r => r.status === s).length;
        const count = (/** @type {string} */ word) => Number((head.match(new RegExp(`(\\d+) ${word}`)) || [])[1] ?? 0);
        assert.equal(count('present'), by('present'), head);
        assert.equal(count('standing'), by('standing'), head);
        assert.equal(count('clear'), by('clear'), head);
        assert.equal(count('not applicable'), by('n/a'), head);
        assert.ok(by('n/a') > 0, 'premise: the night family is not applicable here, so the split is exercised');
    }
});

// ── SENTENCES THAT READ WRONGLY AT THE EDGES (whole-app review, Nov 2026) ─────────────────────────
describe('sentences at the edges', () => {
    const text = (/** @type {string} */ html) => html.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ');
    const demandNote = (/** @type {any} */ window) => {
        resetDom();
        initLinksAnalysis({ getDesign: () => ({ patterns: fullPatterns(), window }) }).renderCoverageChart();
        return text(els.coverageHeatmap.innerHTML.split('dem-note')[1] ?? '');
    };

    test('each service-outside clause has a subject, and "Both" is said only of two', () => {
        const both = demandNote(undefined);
        assert.match(both, /\d+ train movements run after the day's finish .* \d+ run before the day's start .* Both are stated, not scored/,
            'the default window has movements on both sides');
        const noAfter = demandNote({ monSat: { start: '06:20', end: '23:59' }, sun: { start: '07:15', end: '23:59' } });
        assert.match(noAfter, /\b12 train movements run before the day's start/, 'with nothing after, the clause names its own subject');
        assert.match(noAfter, /They are stated, not scored/);
        assert.doesNotMatch(noAfter, /Both are/);
        const noBefore = demandNote({ monSat: { start: '00:00', end: '23:55' }, sun: { start: '00:00', end: '23:25' } });
        assert.match(noBefore, /train movements run after the day's finish/);
        assert.doesNotMatch(noBefore, /before the day's start/);
        assert.doesNotMatch(noBefore, /Both are/);
    });

    test('one Sunday duty is one duty', () => {
        const p = fullPatterns();
        p['1'].sun = '06:00-14:00';
        resetDom();
        initLinksAnalysis({ getDesign: () => ({ patterns: p }) }).renderDesignChecks();
        assert.match(text(els.checksContent.innerHTML), /— 1 Sunday duty, 8h 00m across the rotation/);
    });

    test('an overlap is said as an overlap, never as a negative rest', () => {
        // 18:00–02:30 on Monday into a 01:00 start on Tuesday: the second duty starts 1h 30m before
        // the first ends. As a signed figure it read "-2h -30m rest" — wrong in sign and in size.
        const p = fullPatterns();
        p['1'].mon = '18:00-02:30';
        p['1'].tue = '01:00-09:00';
        resetDom();
        initLinksAnalysis({ getDesign: () => ({ patterns: p }) }).renderDesignChecks();
        const t = text(els.checksContent.innerHTML);
        assert.match(t, /Line 1 Monday \(ends 02:30\) → Line 1 Tuesday \(starts 01:00\) — overlapping by 1h 30m/);
        assert.match(t, /Two consecutive duties overlap: the second starts 1h 30m before the first ends\./);
        assert.doesNotMatch(t, /-\d+h/);
    });

    test('a short turnaround names its days as a reader does, and its rest in the card\'s one minute shape', () => {
        // The row printed the stored keys — "Line 3 sat (ends 23:55) → Line 4 sun (starts 06:20)" — on screen and on
        // the sheet, where FF8b already named the day; and "11h 5m rest" beside the hours row's "34h 05m" (17 Nov 2026).
        const p = fullPatterns();
        p['1'].sat = '15:25-23:55';
        p['2'].sun = '06:20-14:20';            // across the week boundary: 6h 25m
        p['3'].mon = '15:25-23:55';
        p['3'].tue = '11:00-19:30';            // 11h 05m
        resetDom();
        initLinksAnalysis({ getDesign: () => ({ patterns: p }) }).renderDesignChecks();
        const t = text(els.checksContent.innerHTML);
        assert.match(t, /Line 1 Saturday \(ends 23:55\) → Line 2 Sunday \(starts 06:20\) — 6h 25m rest/);
        assert.match(t, /Line 3 Monday \(ends 23:55\) → Line 3 Tuesday \(starts 11:00\) — 11h 05m rest/);
        assert.doesNotMatch(t, /Line \d+ (sun|mon|tue|wed|thu|fri|sat)\b/, 'a stored day key in the sentence');
    });

    test('the shift balance says what the rest of a hundred is — the spare share — when there is one', () => {
        const withSpare = fullPatterns();
        withSpare['4'] = { sun: 'SPARE', mon: 'SPARE', tue: 'SPARE', wed: 'SPARE', thu: 'SPARE', fri: 'SPARE', sat: 'SPARE' };
        resetDom();
        initLinksAnalysis({ getDesign: () => ({ patterns: withSpare }) }).renderDesignChecks();
        const shares = /Shift balance[^(]*\((\d+)% early, (\d+)% late, (\d+)% spare\)/.exec(text(els.checksContent.innerHTML));
        assert.ok(shares, 'the spare share is stated');
        const sum = Number(shares[1]) + Number(shares[2]) + Number(shares[3]);
        assert.ok(Math.abs(sum - 100) <= 1, `the three shares come to a hundred, give or take rounding: ${shares.slice(1).join(' + ')}`);
        resetDom();
        initLinksAnalysis({ getDesign: () => ({ patterns: fullPatterns() }) }).renderDesignChecks();
        assert.match(text(els.checksContent.innerHTML), /Shift balance[^(]*\(\d+% early, \d+% late\)/, 'no spare day, no spare share');
    });

    test('the shift balance counts a cover week as the duties it works, and says so (whole-app check, Nov 2026)', () => {
        // The grid shows a cover week as seven SPARE cells, and the row counted all seven, where the runs, the hours
        // and the contracted-days ceiling each take SPARE_WORKED_DAYS.
        const withSpare = fullPatterns();
        withSpare['4'] = { sun: 'SPARE', mon: 'SPARE', tue: 'SPARE', wed: 'SPARE', thu: 'SPARE', fri: 'SPARE', sat: 'SPARE' };
        resetDom();
        initLinksAnalysis({ getDesign: () => ({ patterns: withSpare }) }).renderDesignChecks();
        const t = text(els.checksContent.innerHTML);
        const early = (ROTATING_LINES - 1) * 5;   // every other line works Monday to Friday
        assert.match(t, new RegExp(`Shift balance — ${early} early / 0 late / ${SPARE_WORKED_DAYS} spare `), 'the cover week is not counted as its duties');
        assert.match(t, new RegExp(`A cover week counts as the ${SPARE_WORKED_DAYS} duties it works`), 'the row does not say how it counts a cover week');
        resetDom();
        initLinksAnalysis({ getDesign: () => ({ patterns: fullPatterns() }) }).renderDesignChecks();
        assert.doesNotMatch(text(els.checksContent.innerHTML), /A cover week counts as the/, 'no cover week, no line about one');
    });
});

// ── A STORED CELL IS TEXT, NEVER MARKUP (whole-app review, Nov 2026) ─────────────────────────────
// The short-turnaround row quotes the two times it measured, cut from the stored cell. The time
// readers once anchored one END of the string each (`^HH:MM-`, `-HH:MM$`), so `15:25-<anything>-23:55`
// read as a duty, `normalisePatterns` kept it, and the rules check `patterns` only as a map. Its middle
// reached `innerHTML` raw: the one place on this card where a design's own text did. The readers now
// take only a whole HH:MM-HH:MM (link-designer-design.js `TIME_PAIR`, pinned in link-designer-design.test.mjs), so such
// a cell is no duty at all, and the card says it could not read it instead of quoting it. The row's
// own escape is a second wall that no stored cell can reach today, so this pins the end-to-end
// property — nothing of the cell as markup, and nothing of it read as a time — not the escape.
test('a stored cell with markup in it is counted as unreadable, and none of it reaches the card as markup', () => {
    resetDom();
    const patterns = fullPatterns();
    patterns['1'].sat = '15:25-<img src=x onerror=alert(1)>-23:55';
    patterns['2'].sun = '06:20-14:20';   // 6h 25m after a 23:55 finish, were the cell a duty
    initLinksAnalysis({ getDesign: () => ({ patterns }) }).renderDesignChecks();
    const html = els.checksContent.innerHTML;
    const words = html.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ');
    assert.doesNotMatch(html, /<img/i, 'a fragment of a stored cell was written into the page as markup');
    assert.doesNotMatch(html, /Short turnarounds/, 'a cell that is not a whole time was read as a duty');
    assert.match(words, /1 worked cell from Monday to Saturday could not be read as a time/, 'the unreadable cell is said, never dropped in silence');
});


// ── A LONE SPARE DAY IS A WORKED DAY OF UNKNOWN TIME (Nov 2026, review bug 3) ───────────────────
// Run through the real renderers, not only `weeklyHours`: the row and the strip are where a figure
// counted as zero hours went on wearing its tick.
test('a lone SPARE day marks the hours row and the strip partial, and says why', () => {
    const patterns = fullPatterns();
    patterns['3'].sat = 'SPARE';
    resetDom();
    const a = initLinksAnalysis({ getDesign: () => ({ patterns }) });
    a.renderDesignChecks();
    const text = els.checksContent.innerHTML;
    assert.match(text, /Hours a week<\/strong> — [^<]*<strong>\(partial\)<\/strong>/, 'the hours row does not say it is partial');
    assert.match(text, /1 spare day on a working week has no time yet/, 'the row does not say why it is partial');
    a.renderSummary();
    assert.match(els.linksSummary.innerHTML, /a week \(partial\)/, 'the strip does not say the figure is partial');
});

// ── ONE UNREADABLE CELL ON A READABLE LINE (Dec 2026) ───────────────────────────────────────────
// `complete` counted only whole unreadable lines, so one bad cell beside readable times left the row ticking green
// over its own line "the real figure is higher". Through the real renderers, as the lone spare day above.
// …AND A PARTIAL FIGURE ON THE CONTRACT IS NOT A SURPLUS (4 Dec 2026), on the same design: within the half-hour
// tolerance the tick is withheld because the figure is PARTIAL, not because of the gap. The row took the `off < 0`
// test anyway, so exactly 35h read "0h 00m a week over contract … remove or shorten duties", and the triage block
// listed "0h 00m a week over the 35-hour contract" under Worth discussing.
test('one unreadable cell on a readable line takes the tick away, says why, and never calls the 35h a surplus', () => {
    const good = { sun: 'RD', mon: '09:00-16:00', tue: '09:00-16:00', wed: '09:00-16:00', thu: '09:00-16:00', fri: '09:00-16:00', sat: 'RD' };
    const patterns = /** @type {Record<string, any>} */ ({});
    for (let i = 1; i <= ROTATING_LINES; i++) patterns[String(i)] = good;
    patterns['1'] = { ...good, sat: '7am-3pm' };   // readable times all week, and one Saturday nobody can read
    resetDom();
    const a = initLinksAnalysis({ getDesign: () => ({ patterns }) });
    a.renderDesignChecks();
    const html = els.checksContent.innerHTML;
    assert.match(html, /Hours a week<\/strong> — 35h 00m [^<]*<strong>\(partial\)<\/strong>/, 'premise: the readable duties land on the contract');
    assert.doesNotMatch(html.split('Hours a week')[0].slice(-260), /check-good/, 'the row still ticks over a figure it calls too low');
    assert.match(html, /1 worked cell from Monday to Saturday could not be read as a time and added no hours — the real figure is higher/);
    const words = html.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ');
    assert.doesNotMatch(words, /over contract|over the 35-hour contract|remove or shorten/, 'a zero gap is stated as a surplus');
    assert.doesNotMatch(words, /short of contract|short of the 35-hour contract/, 'a zero gap is stated as a shortfall');
    assert.match(words, /On contract as far as it can be measured, but the figure is partial\./, 'the row does not say why the tick is withheld');
    assert.match(words, /Hours a week is partial — some Monday to Saturday days added no hours yet/, 'the triage block lost the partial hours line');
    a.renderSummary();
    assert.match(els.linksSummary.innerHTML, /a week \(partial\)/, 'the strip does not say the figure is partial');
    // The chip's own gate, on the one fixture that can tell it apart: the average is ON the contract, so only
    // `complete` withholds the tick. (The unmeasured-line fixture above is off the half hour too, so it was amber
    // either way and the gate went untested — generator audit, 16 Dec 2026.)
    const strip = els.linksSummary.innerHTML;
    const chip = strip.slice(0, strip.indexOf('a week'));
    const own = chip.slice(chip.lastIndexOf('<span class="sum-chip'));
    assert.match(own, /sum-chip--warn/, `the hours chip ticks a partial figure: ${own}`);
});

// ── AN UNREADABLE SUNDAY IS OUTSIDE THE FIGURE (4 Dec 2026) ─────────────────────────────────────
// Sundays are not in the hours figure, so a Sunday nobody can read leaves it exact. A line whose only work was
// such a Sunday was counted as a "whole line with no readable time", and the row said "this figure is
// partial" and "the real figure is higher" under its own green tick.
test('an unreadable Sunday keeps the tick, and the row says the figure is unaffected, not partial', () => {
    const good = { sun: 'RD', mon: '09:00-16:00', tue: '09:00-16:00', wed: '09:00-16:00', thu: '09:00-16:00', fri: '09:00-16:00', sat: 'RD' };
    const patterns = /** @type {Record<string, any>} */ ({});
    for (let i = 1; i <= ROTATING_LINES; i++) patterns[String(i)] = good;
    patterns['1'] = { sun: '24:00-08:00', mon: 'RD', tue: 'RD', wed: 'RD', thu: 'RD', fri: 'RD', sat: 'RD' };   // its one duty an unreadable Sunday
    patterns['2'] = { ...good, mon: '09:00-23:00', tue: '09:00-23:00', wed: '09:00-23:00', thu: '09:00-23:00', fri: '09:00-23:00' };   // 70h: line 1's 35 too, so the average lands on 35
    resetDom();
    const a = initLinksAnalysis({ getDesign: () => ({ patterns }) });
    a.renderDesignChecks();
    const html = els.checksContent.innerHTML;
    const row = html.slice(html.lastIndexOf('<div class="check-row', html.indexOf('Hours a week')));
    assert.match(row, /^<div class="check-row check-good"/, 'the row lost its tick over a cell outside its figure');
    assert.doesNotMatch(row.split('</div></div>')[0], /partial|real figure is higher|whole line/, 'the row calls an exact figure partial');
    assert.match(row, /1 Sunday cell could not be read as a time\. Sundays are not in this figure, so it is unaffected\./);
});

// ── THE SHORT CLEAN COVER CHIP (owner, Nov 2026) ────────────────────────────────────────────────
// "No staffed hours with trains and nobody on" wrapped the phone save bar to four rows. The short
// "Every staffed hour covered" is used only when it is true of BOTH counts: no staffed hour with
// trains and nobody on, and no red 0 on the card (the test above has the red-0 case).
test('a fully covered design gets the short clean chip; a red 0 keeps the long one', async () => {
    const { PROPOSALS } = await import('../link-designer-proposals.js');
    resetDom();
    const a = initLinksAnalysis({ getDesign: () => ({ patterns: PROPOSALS[0].patterns }) });
    a.renderCoverageChart();
    assert.doesNotMatch(els.coverageHeatmap.innerHTML, /staffed hours? with nobody on duty/, 'premise: no red 0 on the card');
    a.renderSummary();
    assert.match(els.linksSummary.innerHTML, /sum-chip--ok"><span aria-hidden="true">✓<\/span><strong>Every<\/strong> staffed hour covered/);
});

test('the fatigue chip says "present", singular and plural, never "to act on"', async () => {
    // One design with ONE factor and one with several, each held to its exact words (test audit, 22 Dec 2026): the pattern
    // was `factors?`, drawn for one design, so "1 fatigue factors present" passed a test named for the singular.
    const { PROPOSALS } = await import('../link-designer-proposals.js');
    const counts = [];
    for (const patterns of [fullPatterns(), ...PROPOSALS.map(p => p.patterns)]) {
        resetDom();
        const { present, standing } = assessFatigue(patterns, ROTATING_LINES);
        initLinksAnalysis({ getDesign: () => ({ patterns }) }).renderSummary();
        const strip = els.linksSummary.innerHTML;
        assert.doesNotMatch(strip, /to act on/);
        assert.ok(strip.includes(`<strong>${present || 'No'}</strong> fatigue factor${present === 1 ? '' : 's'} present${standing ? ` · ${standing} standing` : ''}<`), `${present} present: ${strip}`);
        counts.push(present);
    }
    assert.ok(counts.includes(1) && counts.some(n => n > 1), `premise: a design with one factor and one with several (found ${counts})`);
});

// ── FF2 NAMES THE DESIGN'S OWN OPENING (Nov 2026) ───────────────────────────────────────────────
// The row said "the day starts at 06:20" whatever window the design was drawn against. Run through
// the real renderer, because the window reaches `assessFatigue` only from here.
test('FF2 states the opening from the design\'s window, and claims "unavoidable" only for an early one', () => {
    const patterns = fullPatterns();     // 06:00 starts, so FF2 is standing
    const render = (/** @type {any} */ window) => {
        resetDom();
        initLinksAnalysis({ getDesign: () => ({ patterns, window }) }).renderDesignChecks();
        return els.checksContent.innerHTML;
    };
    assert.match(render(undefined), /Unavoidable on this link — the station opens at 06:20 Monday to Saturday/);
    const late = render({ monSat: { start: '07:30', end: '23:55' }, sun: { start: '07:15', end: '23:25' } });
    assert.match(late, /The staffed window opens at 07:30 Monday to Saturday, so these starts come before the opening/);
    assert.doesNotMatch(late, /Unavoidable on this link/);
    assert.match(render({ monSat: { start: '06:00', end: '23:55' }, sun: { start: '07:15', end: '23:25' } }), /opens at 06:00 Monday/);
});

// ── A PARTIAL FIGURE BELOW THE CONTRACT IS A FLOOR, NOT A SHORTFALL (5 Dec 2026) ────────────────
// Below the half-hour tolerance a partial figure still took the `off < 0` branch: "a week short of contract. Add
// duties or lengthen them", directly above the line saying the spare days with no time added no hours. Those days
// carry the missing hours, so following the advice would put the design OVER contract once they had times. Through
// the real renderer: readable duties that land on 35h, and enough lone spare days to take the floor past the slack.
test('a partial figure below the tolerance says it is partial — never "add duties", in the row or the triage', () => {
    const good = { sun: 'RD', mon: '09:00-16:00', tue: '09:00-16:00', wed: '09:00-16:00', thu: '09:00-16:00', fri: '09:00-16:00', sat: 'RD' };
    const patterns = /** @type {Record<string, any>} */ ({});
    for (let i = 1; i <= ROTATING_LINES; i++) patterns[String(i)] = good;
    // Two 7-hour days per line, on enough lines that the floor sits more than half an hour under 35, whatever the length.
    const spareLines = Math.ceil(ROTATING_LINES / 28) + 1;
    for (let i = 1; i <= spareLines; i++) patterns[String(i)] = { ...good, mon: 'SPARE', wed: 'SPARE' };
    resetDom();
    initLinksAnalysis({ getDesign: () => ({ patterns }) }).renderDesignChecks();
    const html = els.checksContent.innerHTML;
    assert.match(html, /Hours a week<\/strong> — (?:3[0-4]|[12]\d)h \d+m [^<]*<strong>\(partial\)<\/strong>/, 'premise: the floor is partial and below 35h');
    const words = html.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ');
    assert.match(words, /\d+ spare days on a working week have no time yet/, 'premise: the row says which days are missing');
    assert.doesNotMatch(words, /Add duties or lengthen them/, 'a floor is told to add duties the missing days may already carry');
    assert.doesNotMatch(words, /(?<!Up to )\d+h \d+m a week short of contract|short of the 35-hour contract/, 'a floor is stated as a definite shortfall');
    assert.match(words, /Up to \d+h \d+m a week short of contract, but the figure is partial\./, 'the row does not say the figure is partial');
    assert.match(words, /Hours a week is partial — some Monday to Saturday days added no hours yet/, 'the triage block lost the partial hours line');
});
