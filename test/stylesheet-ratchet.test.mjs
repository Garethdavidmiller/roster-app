// @lane hygiene
/**
 * stylesheet-ratchet.test.mjs — an already-large stylesheet may not get larger (v25.23): growing one is a decision.
 *
 * A RATCHET, not a limit; coordinator-ratchet.test.mjs, its twin for the modules, argues each rule. A cap is SET at the
 * measured size + 50, rounded up to the next 50: room for a fix, not for a new surface. Caps only go DOWN: when rules leave
 * a sheet its cap comes down in the same commit, or the saving is banked as headroom (`npm run ratchets:update` writes them,
 * and never raises one). A sheet crossing LARGE_THRESHOLD without a line here fails.
 *
 * WHEN THIS FAILS, in this order:
 *   DELETE — look here first: a rule for a class nothing emits, a block left beside its replacement, a comment that has
 *            become a changelog.
 *   MOVE   — a rule in the wrong sheet: one every page needs belongs in shared.css (whose cap goes up by what this one's
 *            comes down), one page's rules in that page's.
 *   RAISE  — the surface is genuinely new and genuinely this sheet's. Say why beside the number.
 */

import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync } from 'node:fs';
import { REPO_ROOT_URL, readRepoFile, countLines, LARGE_THRESHOLD, stylesheets } from '../scripts/ratchet-rules.mjs';

// Tests live in test/ but address files from the repository root (moved 24 Nov 2026). How a sheet is
// measured and LARGE_THRESHOLD (below it a stylesheet is free to grow — the same figure as the module
// ratchet's) are scripts/ratchet-rules.mjs's, shared with `npm run ratchets:update`.
/** Newline count — what `wc -l` reports, and what the caps below were measured with. */
const lines = (/** @type {string} */ f) => countLines(readRepoFile(f, REPO_ROOT_URL));

/**
 * Each sheet's cap, and what the sheet holds. ⚠️ THESE MAY ONLY GO DOWN. A cap's history — every split, move and
 * raise, with its date — is the git log of this file, not a comment here (CLAUDE.md: release history lives in git).
 * A deliberate RAISE still says why beside the number, in one line, until the next cut.
 */
const CAPS = {
    // The Calendar: one sheet split in seven at its component borders (3 Dec 2026), every page linking all seven in order.
    // Raised 27 Dec 2026, index-loading.css halved: Satin's rules moved from its end to the part each one dresses.
    'index.css':          750,   // the Calendar's chrome, controls, prompt strips, month grid and legend
    'index-layouts.css':  300,   // desktop, tablet, short-window and phone-on-its-side layouts, and the dock's; the Links Selector wears them too
    'index-team.css':     600,   // Team Week View and its "On with" card
    'index-print.css':    450,   // paper: the month and Team View
    'index-panels.css':   700,   // the splash, About's Tips, the day panel and the leave panel (the Travel sheet moved to shared-nav.css, 21 Dec 2026)
    'index-viewers.css':  250,   // the Huddle viewer, the Circular/Newsletter viewer and the month jump
    'index-loading.css':  450,   // loading, withheld and stored-copy states, lock cards, boot skeleton, workspace gate; Windows High Contrast
    // The shared layer: one sheet split in seven (3 Dec 2026). Six were raised on 28 Dec 2026, shared-cards.css nearly
    // halved: the second layer at its end went to the part each rule dresses (one-layer-parity.test.mjs keeps it so).
    'shared.css':          500,   // the tokens: every page's colours, type, corners, motion, sizes, layers
    'shared-base.css':     600,   // the reset, the app-drawn controls and OS surfaces, December's background (temporary), utilities, a press, the loading sheet
    'shared-overlays.css': 1050,   // lightbox base, the pop-ups' one look, bottom sheets, dialog, About, pickers, date picker, notices
    'shared-header.css':   300,   // the masthead, the shift-type badges and the kinds of day
    'shared-nav.css':      650,   // the nav drawer and the rail, App Notices, and the Travel sheet
    'shared-login.css':    550,   // the sign-in card, the boot placeholder and the page behind a full-page door
    'shared-cards.css':    700,   // the card components: header system, buttons, fields, Tips, notes, the status strip, the receipt; the paper masthead
    // Admin, in seven (4 Dec 2026). admin.css's block of Satin rules went to the parts they restyled on 28 Dec 2026.
    'admin.css':          350,   // the frame: layout, cards, member bar, "Recording for", leave banner, week navigation
    'admin-bulk.css':     200,   // the bulk bar
    'admin-grid.css':     450,   // the week grid, the change preview, feedback, the over-allowance question, the toast
    'admin-saved.css':    250,   // Saved Changes
    'admin-leave.css':    400,   // the leave and absence cards: range picker, year chips, recorded dates, leave year
    'admin-layouts.css':  300,   // touch sizes, the widths, paper, the page colour
    'admin-staged.css':   250,   // the header leave chip, the Unsaved bar, All staff, Other day controls, the receipt
    // Operations: split in six (4 Dec 2026); operations.css raised 28 Dec 2026, operations-reports.css halved, the same way.
    'operations.css':          350,   // the frame, the needs-attention strip, the Huddle upload card, the buttons and feedback every card wears
    'operations-roster.css':   400,   // the roster upload card
    'operations-review.css':   250,   // the roster review's rows, the form inputs, the widths
    'operations-accounts.css': 450,   // work email, account status, account setup, error log, reset requests
    'operations-leave.css':    250,   // the Annual Leave sheet card
    'operations-reports.css':   450,  // Usage and App Speed
    // The Pay Calculator, in eight. Four raised 28 Dec 2026: the ninth file, Satin's rules laid over the others, was joined to the
    // parts it restyled, 170 lines fewer in all.
    'paycalc.css':             250,   // the page's tokens, the shared recipes it leans on, the period selector
    'paycalc-result.css':      350,   // the result card, the content cards, the ? panels, Show more
    'paycalc-cards.css':       150,   // the money cards' own parts: premium, back pay, what Year to Date changed, Coming up
    'paycalc-hours.css':       600,   // the hours rows, the refusal card, the no-storage state, About
    'paycalc-layouts.css':     140,   // the widths, the Year to Date notice, reduced motion
    'paycalc-panels.css':      400,   // converter, collapsibles, tax-year tabs, ticks, take-home bar, roster suggestion
    'paycalc-fields.css':      315,   // field utilities, Back up, refusals, Fill the year, the comparison
    'paycalc-paper.css':       345,   // what prints, then how the sheet looks
    'newlink.css':    650,    // New CEA Link, its Satin rules (2.3)
};

describe('an already-large stylesheet may not get larger', () => {
    for (const [file, cap] of Object.entries(CAPS)) {
        test(`${file} stays within ${cap} lines`, () => {
            const n = lines(file);
            assert.ok(n <= cap,
                `${file} is ${n} lines, over its ${cap}-line cap.\n\n`
                + 'Look first for rules nothing emits any more, then for rules in the wrong sheet. If the\n'
                + 'growth is a genuinely new surface that belongs here, raise the cap deliberately and\n'
                + 'say why beside it. (This file\'s header has the three responses.)');
        });
    }

    test('every large stylesheet is IN the table — a new one is a decision, not an accident', () => {
        // Guard the guard (test audit, 22 Dec 2026): a scan that finds no stylesheet finds no large one.
        const scanned = stylesheets();
        assert.deepEqual(Object.keys(CAPS).filter(f => !scanned.includes(f)), [],
            'premise: the scan lists every capped stylesheet — one it misses is one this test has stopped watching');
        const untracked = scanned
            .filter(f => !(f in CAPS) && lines(f) > LARGE_THRESHOLD);
        assert.deepEqual(untracked, [],
            `these stylesheets have crossed ${LARGE_THRESHOLD} lines and are not capped:\n  `
            + untracked.map(f => `${f} (${lines(f)})`).join('\n  '));
    });

    test('and the caps are not quietly generous', () => {
        // GUARD THE GUARD — a cap far above its sheet enforces nothing. 200 lines is well past the
        // next-50 rounding, so it can only mean rules left and the cap did not come down with them.
        const slack = Object.entries(CAPS)
            .map(([f, cap]) => [f, cap - lines(f)])
            .filter(([, gap]) => Number(gap) > 200)
            .map(([f, gap]) => `${f} has ${gap} lines of slack — lower its cap`);
        assert.deepEqual(slack, [], 'a cap has drifted above its sheet:\n  ' + slack.join('\n  '));
    });

    test('every capped sheet exists', () => {
        for (const f of Object.keys(CAPS)) assert.ok(lines(f) > 0, `${f} is capped but missing or empty`);
    });
});

/**
 * SETTINGS SAID TWICE. Where a page's sheets set one property of one selector in two rules, in the same @media, the
 * later quietly wins and the first misleads the next edit. ⚠️ THIS MAY ONLY GO DOWN: change the first rule, or give a
 * page's difference to the page that has it. What is left is a family and one member's difference, or a state.
 */
const SAID_TWICE = 48;

/** A sheet's rules outside paper: the at-rules round each (`@media screen` left out), its selectors, its properties. @param {string} css */
function screenRules(css) {
    /** @type {{ at: string, selectors: string[], props: string[] }[]} */ const out = [];
    /** @type {string[]} */ const open = [];
    for (const m of css.replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/([^{}]*)([{}])/g)) {
        if (m[2] === '}') {
            const rule = open.pop() ?? '';
            if (rule.startsWith('@') || open.some(a => /print|keyframes/.test(a))) continue;
            out.push({ at: open.filter(a => a !== '@media screen').join(' '),
                selectors: rule.split(/,(?![^()]*(?:\([^()]*\)[^()]*)*\))/).map(x => x.trim().replace(/^body(?:\[data-app-page="\w+"\]|\.[\w-]+)* /, '')),
                props: [...m[1].matchAll(/(?:^|;)\s*([\w-]+)\s*:/g)].map(p => p[1]) });
        } else open.push((m[1].split(';').pop() ?? '').trim().replace(/\s+/g, ' '));
    }
    return out;
}

/** Every setting a later rule says again, page by page. @param {string[][]} pages each page's sheets, as text, in order */
function saidTwice(pages) {
    /** @type {Set<string>} */ const again = new Set();
    for (const sheets of pages) {
        /** @type {Map<string, object>} */ const said = new Map();
        for (const rule of sheets.flatMap(screenRules)) for (const sel of rule.selectors) for (const prop of rule.props) {
            const key = `${rule.at} ${sel} { ${prop} }`.trim(), first = said.get(key);
            if (sel !== ':root' && first && first !== rule) again.add(key);
            said.set(key, rule);
        }
    }
    return again;
}

test('a setting is said once: fewer are said twice, never more', () => {
    const pages = readdirSync(REPO_ROOT_URL).filter(f => f.endsWith('.html')).map(f =>
        [...readRepoFile(f, REPO_ROOT_URL).matchAll(/<link rel="stylesheet" href="\.?\/?([\w-]+\.css)/g)].map(m => readRepoFile(m[1], REPO_ROOT_URL)));
    const again = [...saidTwice(pages)];
    assert.ok(again.length <= SAID_TWICE, `${again.length} settings are said twice, over ${SAID_TWICE}. The new one is among:\n  ${again.sort().join('\n  ')}`);
    assert.ok(again.length > SAID_TWICE - 5, `only ${again.length} are said twice: lower SAID_TWICE to it`);
    // Guard the guard: across sheets and inside one; never paper, another width, or the page's own words for a shared selector missed.
    const n = (/** @type {string[]} */ ...sheets) => saidTwice([sheets]).size;
    assert.equal(n('.a, .b:is(.c, .d) { color: red }', '@media screen { body.card-page .a { color: blue } }'), 1);
    assert.equal(n('.b:is(.c, .d), .a { color: red } .b:is(.c, .d) { color: blue; margin: 0 }'), 1);
    assert.equal(n('.a { color: red } @media print { .a { color: blue } } @media (max-width: 9px) { .a { color: blue } }'), 0);
});
