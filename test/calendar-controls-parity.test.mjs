// @ts-check
// @lane hygiene
// calendar-controls-parity.test.mjs — the calendar's control rows have lost a rule to SOURCE ORDER
// three releases running (v22.83, v22.84 twice), and each time the file's own comment warning
// about it was the thing being ignored. The mechanism is always the same: a later rule at equal
// specificity, usually in a media block, silently beats an earlier modifier, and nothing throws.
// No behavioural test can see it — the row renders, every control is present, only the pixels
// move — and a screenshot only catches the widths it happens to be taken at.
//
// So the rules that make the trap impossible are pinned STATICALLY, on the stylesheet's text:
//   1. a control-group modifier is always written `.controls .control-group--…` (specificity 0,2,0,
//      with any further prefix such as `body.roster-page` welcome in FRONT of it), so no bare
//      `.control-group` rule can outrank it;
//   2. no rule declares `gap` on a control group at all — the base rule reads `--cg-gap` and every
//      breakpoint and modifier SETS the variable, which cascades per property and so cannot be
//      lost to a later rule for a different selector;
//   3. the member select never carries a `max-width` under its group: `max-width: 100%` against a
//      shrink-to-fit parent is the cyclic case, Chromium resolves it as `none`, and the select grew
//      past its 200px cap on the desktop (v22.84's first cut);
//   4. the month heading is a grid of arrow, month, arrow: the arrows stay whole and the month wraps between them;
//   5. the logo, on the navy masthead, names the gold or light focus ring, never leaving the navy
//      fallback to draw on navy;
//   6. no keyframe animates a custom property, which Safari does not pass on.
//
// And, beyond the control rows, the scales css-tokens.md states, each found off them in index.css by
// the whole-app review (10 Nov 2026) — this is the stylesheet's only static test, so they live here:
//   7. every transition takes its times and curves from the motion tokens;
//   8. every overlay panel wears a glass sheet's corner, never the card's;
//   9. Team View's arrows are the month view's: their corner, fill, colour and weight;
//  10. no literal z-index reaches the overlay bands — those are the --z-* scale;
//  11. every screen breakpoint that restates the body's padding keeps the safe-area insets;
//  12. the Huddle's pinned column is the viewer's own white;
//  13. the leave panel's two links and Team View's grade tabs wear a button's corner, not a pill's;
//  14. the month heading's mark is the app's chevron, and no generated content draws a picker glyph;
//  15. the leave panel's links wear the day panel's leave button.
//
// Comments are stripped before matching, so a rule can't hide inside one — or be invented by one.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { sheetFiles } from '../scripts/app-pages.mjs';

// Tests live in test/ but address files from the repository root (moved 24 Nov 2026).
const REPO_ROOT_URL = new URL('../', import.meta.url);

// The Calendar's WHOLE sheet: index.css and its parts, in cascade order (STYLESHEET_PARTS, scripts/app-pages.mjs).
const css = sheetFiles('index.css').map(f => readFileSync(new URL(`./${f}`, REPO_ROOT_URL), 'utf8')).join('\n')
    .replace(/\/\*[\s\S]*?\*\//g, '');

/**
 * Every style rule with the at-rules it sits inside, outermost first, its selector list whole: the member
 * select's own rule is one of a list written over two lines.
 */
function nestedRules(/** @type {string} */ text) {
    /** @type {{ selector: string, body: string, at: string[] }[]} */ const out = [];
    /** @type {string[]} */ const open = [];
    let start = 0;
    for (let i = 0; i < text.length; i++) {
        if (text[i] === '}') { open.pop(); start = i + 1; continue; }
        if (text[i] !== '{') continue;
        const prelude = text.slice(start, i).trim();
        start = i + 1;
        if (prelude.startsWith('@')) { open.push(prelude); continue; }
        const end = text.indexOf('}', i);
        out.push({ selector: prelude.replace(/\s+/g, ' '), body: text.slice(i + 1, end), at: [...open] });
        i = end;
        start = end + 1;
    }
    return out;
}
const NESTED = nestedRules(css).filter(r => !r.at.some(a => a.startsWith('@keyframes')));
/** The selectors a rule lists, one by one. */
const selectorsOf = (/** @type {{ selector: string }} */ r) => r.selector.split(',').map(s => s.trim());

test('1. every control-group MODIFIER is written under `.controls`, so no bare rule can outrank it', () => {
    const modifiers = NESTED.flatMap(selectorsOf).filter(s => /\.control-group--/.test(s));
    assert.ok(modifiers.length >= 1, 'premise: the sheet has a modifier');
    const offenders = modifiers.filter(s => !/(^|\s)\.controls \.control-group--/.test(s));
    assert.deepEqual(offenders, [], `unprefixed modifier rule(s): ${offenders.join(' | ')}`);
});

test('2. no rule declares `gap` on a control group — it is `--cg-gap`, set, never `gap`, declared', () => {
    const groupRules = NESTED.filter(r => selectorsOf(r).some(s => /(^|[\s>])\.control-group(--[\w-]+)?$/.test(s)));
    assert.ok(groupRules.length >= 3, 'the base rule and the modifiers are all present');
    const base = groupRules.find(r => r.selector === '.control-group');
    assert.ok(base, 'the base .control-group rule exists');
    assert.match(base.body, /gap:\s*var\(--cg-gap\)/, 'the base rule reads the variable');
    const declared = groupRules.filter(r => /(^|[\s;])gap\s*:/.test(r.body) && !/gap:\s*var\(--cg-gap\)/.test(r.body));
    assert.deepEqual(declared.map(r => r.selector), [],
        'a rule declared `gap` on a control group — set `--cg-gap` instead');
});

test('3. the member select carries no max-width under its group (the cyclic-percentage case)', () => {
    const rules = NESTED.filter(r => selectorsOf(r).some(s => /control-group--stacked\s+select/.test(s)));
    assert.ok(rules.length >= 1, 'premise: the select is styled under its group');
    assert.deepEqual(rules.filter(r => /max-width/.test(r.body)).map(r => r.selector), []);
});

// A grid since Satin, so nothing wraps out of it: the title's own column takes the width the two arrows leave, and may
// shrink under its words, which wrap inside it.
test('4. the month heading keeps its arrows whole, and the month wraps between them', () => {
    assert.match(css, /\n\s*\.calendar-header \{[^}]*grid-template-columns:\s*36px 1fr 36px/);
    assert.match(css, /\.calendar-header > \.sp-title > \.week-info \{[^}]*min-width:\s*0/);
});

// The app-wide fallback ring is NAVY, so a control on navy with no rule of its own is a Tab stop with no visible
// indicator. The masthead's logo is the one left on this page: its pop-ups and panels are white paper now, and wear the
// navy ring. shared.css's navy controls are focus-ring-parity.test.mjs's. This names the rule;
// e2e/calendar-desktop.spec.js proves the cascade lets it win.
test('5. the control on the Calendar\'s navy masthead names a ring drawn for a dark ground', () => {
    const outline = [...css.matchAll(/([^{}]*)\{([^}]*)\}/g)].filter(m => m[1].split(',').map(s => s.trim()).includes('.title-icon:focus-visible'))
        .map(m => /(?:^|[\s;])outline:\s*([^;]+)/.exec(m[2])?.[1].trim()).filter(Boolean).pop();
    assert.match(outline ?? 'no rule: the navy fallback', /^var\(--focus-outline-(?:gold|light)\)$/);
});

// SAFARI DOES NOT PASS AN ANIMATED CUSTOM PROPERTY ON to a shadow that reads it: Today's pulse ran, and an iPhone showed
// nothing (22 Dec 2026; e2e/calendar-desktop.spec.js reads the drawn one). So a keyframe animates the property that is drawn.
test('6. no keyframe animates a custom property, in any stylesheet', () => {
    let frames = 0;
    /** @type {string[]} */ const found = [];
    for (const file of readdirSync(REPO_ROOT_URL).filter(f => f.endsWith('.css'))) {
        const css = readFileSync(new URL(`./${file}`, REPO_ROOT_URL), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
        for (const [, name, body] of css.matchAll(/@keyframes\s+([\w-]+)\s*\{((?:[^{}]*\{[^{}]*\})*)/g)) {
            frames++;
            if (/[{;]\s*--[\w-]+\s*:/.test(body)) found.push(`${file}: ${name}`);
        }
    }
    assert.ok(frames > 10, 'premise: the keyframes are found');
    assert.deepEqual(found, []);
});

// ── THE SCALES (whole-app review, 10 Nov 2026) ───────────────────────────────────────────────────────

/** One declared value, or undefined. */
const declared = (/** @type {string} */ body, /** @type {string} */ prop) =>
    new RegExp(`(?:^|[\\s;])${prop}\\s*:\\s*([^;]+)`).exec(body)?.[1].trim();

// "Use these tokens, not inline cubic-bezier(...) or a bare `ease`" (css-tokens.md). Seven transitions
// had a literal time or a written-out `ease`; the swipe hint's 0.4s was also restated in calendar-app.js.
// Leaving the curve out keeps the CSS default, which the app's other sheets do throughout, so that is
// allowed; writing one out is not. Keyframe animations are a different vocabulary and are not read.
test('7. every transition takes its times and curves from the motion tokens', () => {
    const offenders = NESTED.flatMap(r => [...r.body.matchAll(/transition(?:-duration|-delay|-timing-function)?\s*:\s*([^;]+)/g)]
        .map(d => d[1].trim())
        .filter(value => value !== 'none')
        .filter(value => {
            const bare = value.replace(/var\([^()]*\)/g, '');
            return /(?:^|[\s,])[\d.]+m?s\b/.test(bare) || /cubic-bezier|steps\(/.test(bare)
                || /\b(?:ease(?:-in|-out|-in-out)?|linear|step-start|step-end)\b/.test(bare);
        })
        .map(value => `${r.selector} → ${value}`));
    assert.ok(NESTED.filter(r => /transition\s*:/.test(r.body)).length >= 10, 'the transitions are found');
    assert.deepEqual(offenders, [], 'a literal time or a written-out curve: use --dur-* and --ease-*');
});

// "An overlay never wears the card radius" — the document viewer did, on --radius-lg, the corner of the
// cards beneath it. The panels are read from the markup, so a new one is held to this without being named.
test('8. every overlay panel wears a glass sheet\'s corner, never the card\'s', () => {
    const html = readFileSync(new URL('./index.html', REPO_ROOT_URL), 'utf8');
    const panels = [...html.matchAll(/<[a-z]+\b[^>]*\bclass="[^"]*\blb-content\b[^"]*"[^>]*>/g)]
        .map(m => /\bid="([^"]+)"/.exec(m[0])?.[1]).filter(Boolean).map(id => `#${id}`);
    const worn = NESTED.flatMap(r => r.selector.split(',').map(s => s.trim())
        .filter(s => panels.includes(s))
        .map(s => ({ s, radius: declared(r.body, 'border-radius') }))
        .filter(x => x.radius));
    // Two of the page's own; the month jump's and the document viewer's corner is the shared block's, held by
    // css-scale-parity.test.mjs → "the shared pop-ups wear Satin's panel corner".
    assert.ok(worn.length >= 2, `the page's own panels and their corners are found (${worn.map(x => x.s).join(' ')})`);
    const wrong = worn.filter(x => !/^var\(--radius-panel\)$/.test(x.radius ?? '')).map(x => `${x.s} → ${x.radius}`);
    assert.deepEqual(wrong, [], 'an overlay panel takes --radius-panel');
});

// One pair of arrows, one shape: Team View's Prev/Next kept a corner the month view's arrows had given up (v25.12).
// Read where both are drawn, their Satin rules: a navy disc.
test('9. Team View\'s arrows are the month view\'s arrows', () => {
    const drawn = (/** @type {string} */ sel, /** @type {string} */ prop) => NESTED
        .filter(r => r.selector.split(',').map(s => s.trim()).includes(sel) && !r.at.some(a => /print|forced-colors/.test(a)))
        .map(r => declared(r.body, prop)).filter(Boolean).pop();
    const month = '.calendar-header button#prevMonth', team = '.tv-week-nav';
    for (const prop of ['border-radius', 'background', 'color', 'font-weight']) {
        assert.ok(drawn(month, prop), `premise: the month view's arrows state their ${prop}`);
        assert.equal(drawn(team, prop), drawn(month, prop), prop);
    }
    const moves = NESTED.filter(r => /(?:#(?:prev|next)Month|\.tv-week-nav)[^,]*:(?:hover|active)/.test(r.selector) && declared(r.body, 'transform'));
    assert.deepEqual(moves.map(r => r.selector), [], 'one lifted and shrank under the pointer, and the other never did');
});

// "A TAB is a button" (css-tokens.md → Corners), and the owner's decision (10 Nov 2026) for the two the
// review found as pills: Team View's grade tabs and the leave panel's two links (rows of a list since: test 15). At
// about 30px tall a pill reads as a tag; every other tab in the app, and the month view's controls, wear the 12px button.
test('13. Team View\'s grade tabs wear the step inside the button corner', () => {
    const corner = (/** @type {string} */ sel) => NESTED.filter(r => r.selector.split(',').map(s => s.trim()).includes(sel))
        .map(r => declared(r.body, 'border-radius')).filter(Boolean).pop();
    assert.equal(corner('.grade-tabs'), 'var(--radius-button)', 'the track is a control, so it has a control\'s corner');
    assert.equal(corner('.grade-tab'), '10px', 'a tab sits inside the track, so its corner is the track\'s less the gap — never a pill');
});

// "The buttons aren't consistent" (owner, 30 Nov 2026): "Leave dates" was a solid teal button on the day panel
// and a white outline on the leave panel, one tap apart. Both panels' actions are now rows of the same white list: the
// list, the row and the tile are each said once, for both, so neither can drift.
test('15. the leave panel\'s actions and the day panel\'s are one list, one row and one tile', () => {
    const decl = (/** @type {string} */ sel, /** @type {string} */ prop) => NESTED
        .filter(r => !r.at.some(a => /print|forced-colors/.test(a)) && r.selector.split(/,(?![^(]*\))/).map(s => s.trim()).includes(sel))
        .map(r => declared(r.body, prop)).filter(Boolean).pop();
    const same = (/** @type {string} */ day, /** @type {string} */ leave, /** @type {string[]} */ props) => {
        for (const prop of props) {
            assert.ok(decl(day, prop), `premise: ${day} states its ${prop}`);
            assert.equal(decl(leave, prop), decl(day, prop), `${leave}: ${prop}`);
        }
    };
    same('.day-detail-actions', '.al-lb-actions', ['background', 'box-shadow', 'padding', 'border-radius', 'overflow']);
    same('.day-detail-actions > *', '.al-lb-actions > .al-lb-link', ['background', 'color', 'font-weight', 'font-size', 'min-height', 'padding', 'gap']);
    same('.day-detail-leave-btn', '.al-lb-link', ['--t']);
    assert.ok(decl(':is(.day-detail-actions, .al-lb-actions) .sp-tile', 'width'), 'one tile for both');
    const own = NESTED.filter(r => /\.(?:al-lb-actions|day-detail-actions)\b/.test(r.selector) && /sp-tile/.test(r.selector));
    assert.equal(own.length, 1, 'and neither restates it');
});

// The overlay bands are `--z-*` tokens in shared.css. A literal there is a guess about everybody else's
// layer: the month jump's 7000 sat under the drawer (7800) and the slow-save notice (7500). The small
// literals left are stacking WITHIN a cell, a header or a table, and stay well under the bands.
// The Calendar is held tighter (under 100) than the app: css-scale-parity block 6 refuses only a band
// literal (`--z-unsaved` and up) in every app stylesheet.
test('10. no literal z-index reaches the overlay bands — those are the --z-* scale', () => {
    const literal = NESTED.flatMap(r => [...r.body.matchAll(/z-index\s*:\s*(-?\d+)/g)].map(m => ({ s: r.selector, z: Number(m[1]) })));
    assert.ok(literal.length >= 3, 'the local stacking literals are found');
    assert.deepEqual(literal.filter(x => x.z >= 100).map(x => `${x.s} → ${x.z}`), []);
});

// The body's padding is where the notch and the home bar are kept clear. A screen breakpoint that restates
// it must restate the insets too: the desktop block's plain `padding: 16px` dropped all four. (From 600px the foot is the
// floating bar's own room, a fixed 24px or more: over any home bar on a screen that wide, which is 20 or 21px.)
test('11. every screen breakpoint that restates the body\'s padding keeps the safe-area insets', () => {
    const body = NESTED.filter(r => selectorsOf(r).some(s => /^(?:html )?body[^\s>+~]*$/.test(s)) && !r.at.some(a => /\bprint\b/.test(a)));
    const sides = ['top', 'right', 'bottom', 'left'];
    /** @type {string[]} */ const lost = [];
    for (const r of body) {
        const short = declared(r.body, 'padding');
        if (short) for (const side of sides) if (!short.includes(`env(safe-area-inset-${side})`)) lost.push(`${r.at.join(' ') || 'base'} → padding (${side})`);
        for (const side of sides) {
            const long = declared(r.body, `padding-${side}`);
            const room = side === 'bottom' && r.at.some(a => /min-width: (?:600|1024)px/.test(a)) && /^\d+px$/.test(long ?? '') && parseFloat(long ?? '') >= 24;
            if (long && !room && !long.includes(`env(safe-area-inset-${side})`)) lost.push(`${r.at.join(' ') || 'base'} → padding-${side}`);
        }
    }
    assert.ok(body.length >= 4, 'the base rule and the breakpoints are found');
    assert.deepEqual(lost, [], 'a breakpoint dropped a safe-area inset');
});

// The pinned first column must be opaque (the scrolled cells pass under it) and the same white as the
// viewer: the card off-white it wore is the tint-on-white this file's own Huddle notes call a defect.
test('12. the Huddle\'s pinned column is the viewer\'s own white', () => {
    const fill = (/** @type {string} */ sel) => NESTED.filter(r => r.selector.split(',').map(s => s.trim()).includes(sel))
        .map(r => declared(r.body, 'background')).filter(Boolean).pop();
    assert.equal(fill('body #huddleViewerBody'), 'var(--surface)', 'premise: the viewer is white');
    assert.equal(fill('#huddleViewerBody td.huddle-shift-col'), fill('body #huddleViewerBody'));
});

// "The picker chevrons are tokens" (css-tokens.md): the month heading opens the month jump, and its mark
// was "▾", a character Inter does not carry, so each device drew its own triangle from a fallback font
// beside a member picker wearing `--caret-chevron` (laptop polish, 13 Nov 2026). Measured in a browser:
// the glyph's width followed the fallback face, 24.1px under serif and 28.9px under monospace at 48px.
test('14. the month heading\'s mark is the app\'s chevron, and no generated content draws a picker glyph', () => {
    const mark = NESTED.filter(r => r.selector === '.month-year::after' && !r.at.some(a => /\bprint\b/.test(a)));
    assert.ok(mark.length >= 1, 'premise: the heading draws a mark');
    assert.ok(mark.some(r => (declared(r.body, 'background') || '').includes('var(--caret-chevron)')),
        'the heading\'s mark is --caret-chevron, the mark every picker wears');
    // THE THREE HEADINGS THAT OPEN A JUMP draw it alike (design review, Dec 2026: three sizes, two strengths and two gaps
    // until each was seen beside the others). The month's is a background, so its size is the third value.
    const size = (/** @type {string} */ sheet, /** @type {string} */ sel) => {
        const css = readFileSync(new URL(`./${sheet}`, REPO_ROOT_URL), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
        const body = css.slice(css.indexOf(`${sel}::after {`)).split('}')[0];
        return { mark: body.match(/width: ([\d.]+em)/)?.[1] ?? body.match(/center \/ ([\d.]+em)/)?.[1],
            gap: body.match(/margin-left: (\w+)/)?.[1] ?? body.match(/padding-left: calc\([\d.]+em \+ (\w+)\)/)?.[1], ink: body.match(/opacity: ([\d.]+)/)?.[1] };
    };
    const month = size('index.css', '.month-year');
    assert.deepEqual(month, { mark: '0.7em', gap: '5px', ink: '0.6' }, 'premise: the month’s mark was read');
    assert.deepEqual(size('index-team.css', '.team-week-text > span:last-child'), month, 'Team View’s week');
    assert.deepEqual(size('admin.css', '.week-nav-label'), month, 'Admin’s week');
    const glyphs = NESTED.filter(r => /content\s*:[^;]*[▾▼▿⌄⏷]/.test(r.body)).map(r => r.selector);
    assert.deepEqual(glyphs, [], 'a picker mark drawn as a character takes whatever font the device has');
});
