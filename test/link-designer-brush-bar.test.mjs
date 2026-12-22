// @ts-check
// @lane hygiene
/**
 * link-designer-brush-bar.test.mjs — which times the Link Designer paint bar offers (link-designer-brush-bar.js).
 * Run: node scripts/run-tests.mjs test/link-designer-brush-bar.test.mjs   (part of `npm run test:hygiene`)
 *
 * The bar itself — arming, the Custom… chip, focus — is driven end to end in e2e/link-designer.spec.js
 * ("every paint chip is a shift the design actually contains"). What is pinned here is the rule the
 * chips are drawn from: the design's OWN times, never a fixed list, with the armed brush unioned in.
 */
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { brushTimes, brushSig } from '../link-designer-brush-bar.js';
import { classifyShift } from '../link-designer-design.js';
import { DEFAULT_SHIFT_TIMES } from '../link-designer-default-targets.js';

/** A design of `lines`, each line a `{ day: shift }` map. @param {Array<Record<string, string>>} lines */
const patternsOf = (lines) => Object.fromEntries(lines.map((l, i) => [String(i + 1), l]));

describe('the chips are the times this design is made of (rule 1)', () => {
    test('only the times the design holds, early and late apart, each in time order', () => {
        const p = patternsOf([
            { mon: '14:30-22:30', tue: '06:20-14:20', wed: 'RD' },
            { mon: '07:15-15:15', tue: '14:30-22:30', sat: 'SPARE', sun: 'OFF' },
        ]);
        const { early, late } = brushTimes(p, null);
        assert.deepEqual(early, ['06:20-14:20', '07:15-15:15']);
        assert.deepEqual(late, ['14:30-22:30']);
        for (const s of early) assert.notEqual(classifyShift(s), 'late');
        for (const s of late) assert.equal(classifyShift(s), 'late');
    });

    test('a night or a past-midnight duty is never offered', () => {
        const { early, late } = brushTimes(patternsOf([{ mon: '22:00-06:00', tue: '15:00-00:30', wed: '06:20-14:20' }]), null);
        assert.deepEqual([...early, ...late], ['06:20-14:20']);
    });

    test('a design with no time falls back to the default table, and so does no design at all', () => {
        const all = (/** @type {any} */ t) => [...t.early, ...t.late].sort();
        assert.deepEqual(all(brushTimes(patternsOf([{ mon: 'RD' }]), null)), [...DEFAULT_SHIFT_TIMES].sort());
        assert.deepEqual(all(brushTimes(null, null)), [...DEFAULT_SHIFT_TIMES].sort());
    });
});

describe('the armed brush is unioned in (rule 2)', () => {
    test('an armed time the design does not hold stays on the bar', () => {
        const { early } = brushTimes(patternsOf([{ mon: '06:20-14:20' }]), '05:45-13:45');
        assert.deepEqual(early, ['05:45-13:45', '06:20-14:20']);
    });

    test('an armed rest or spare adds no chip — they have their own', () => {
        const p = patternsOf([{ mon: '06:20-14:20' }]);
        assert.deepEqual(brushTimes(p, 'RD'), brushTimes(p, null));
        assert.deepEqual(brushTimes(p, 'SPARE'), brushTimes(p, null));
    });
});

describe('the signature (rule 3)', () => {
    test('two readings that show the same bar have the same signature, and a new time changes it', () => {
        const p = patternsOf([{ mon: '06:20-14:20', tue: '14:30-22:30' }]);
        const before = brushSig(brushTimes(p, null));
        assert.equal(before, '06:20-14:20|14:30-22:30');
        p['1'].wed = '06:20-14:20';   // a paint that adds no new time
        assert.equal(brushSig(brushTimes(p, null)), before, 'a drag over known times must not redraw the bar');
        p['1'].thu = '07:15-15:15';
        assert.notEqual(brushSig(brushTimes(p, null)), before);
    });
});

// ── THE BAR, THROUGH ITS OWN LISTENERS ──────────────────────────────────────────────────────────
// A fake `#brushBar` whose chips are made from the markup the bar writes, so a test presses what the bar drew.
describe('a Custom… time ARMS, never toggles (rule 6)', () => {
    /** Wire a bar over one design; `typed` is what the Custom… question answers. @param {string|null} typed */
    async function wireBar(typed) {
        const { createBrushBar } = await import('../link-designer-brush-bar.js');
        /** @type {any[]} */ let chips = [];
        const mkChip = (/** @type {string} */ shift) => {
            /** @type {Function[]} */ const clicks = [];
            return { dataset: { shift }, classList: { toggle() {}, remove() {} }, setAttribute() {}, focus() {},
                addEventListener: (/** @type {string} */ t, /** @type {Function} */ f) => { if (t === 'click') clicks.push(f); },
                click: () => Promise.all(clicks.map(f => f())) };
        };
        const bar = { style: {},
            set innerHTML(/** @type {string} */ h) { chips = [...h.matchAll(/data-shift="([^"]*)"/g)].map(m => mkChip(m[1])); },
            querySelectorAll: () => chips, querySelector: () => null };
        /** @type {any} */ (globalThis).document = { getElementById: (/** @type {string} */ id) => (id === 'brushBar' ? bar : null) };
        /** @type {any} */ (globalThis).CSS ??= { escape: (/** @type {string} */ s) => s };
        const b = createBrushBar({ getDesign: () => ({ patterns: { 1: { mon: '06:20-14:20' } } }), isComparing: () => false,
            askCustomShift: async () => typed, customPrompt: '' });
        b.render();
        const chip = (/** @type {string} */ s) => chips.find(c => c.dataset.shift === s);
        return { b, chip };
    }

    test('typing the time already armed keeps it armed', async () => {
        const { b, chip } = await wireBar('06:20-14:20');
        await chip('06:20-14:20').click();
        assert.equal(b.armed(), '06:20-14:20');
        await chip('__custom__').click();
        assert.equal(b.armed(), '06:20-14:20', 'the designer asked for this time and ended with no brush');
    });

    test('a chip press still toggles', async () => {
        const { b, chip } = await wireBar(null);
        await chip('06:20-14:20').click();
        await chip('06:20-14:20').click();
        assert.equal(b.armed(), null);
    });
});

// ── WHEN THE BAR IS ON SCREEN, AND WHAT IT SAYS OF ITSELF AS DRAWN (gap check, 22 Dec 2026) ─────────────────────────
// No lane read either: the bar left up beside a comparison (where a painted cell would be an edit nobody can see land),
// and the Custom… chip drawn as pressed with nothing armed, each passed every test, the browser's included.
describe('the bar is on screen only over a design being edited, and is drawn with no chip pressed', () => {
    /** Wire a bar that keeps what it is told. @param {{ design: any, comparing: boolean }} o */
    async function wireShown({ design, comparing }) {
        const { createBrushBar } = await import('../link-designer-brush-bar.js');
        const bar = { hidden: false, html: '', style: {},
            set innerHTML(/** @type {string} */ h) { this.html = h; },
            querySelectorAll: () => [], querySelector: () => null };
        /** @type {any} */ (globalThis).document = { getElementById: (/** @type {string} */ id) => (id === 'brushBar' ? bar : null) };
        createBrushBar({ getDesign: () => design, isComparing: () => comparing, askCustomShift: async () => null, customPrompt: '' }).render();
        return bar;
    }
    const DESIGN = { patterns: { 1: { mon: '06:20-14:20' } } };

    test('over a design: shown, a chip for rest, spare, each of its times and Custom…, none of them pressed', async () => {
        const bar = await wireShown({ design: DESIGN, comparing: false });
        assert.equal(bar.hidden, false);
        const chips = [...bar.html.matchAll(/<button class="brush-chip[^>]*>/g)].map(m => m[0]);
        assert.deepEqual(chips.map(c => /data-shift="([^"]*)"/.exec(c)?.[1]), ['RD', 'SPARE', '06:20-14:20', '__custom__']);
        assert.deepEqual(chips.map(c => /aria-pressed="([^"]*)"/.exec(c)?.[1]), ['false', 'false', 'false', 'false']);
    });

    test('beside a comparison: hidden, and nothing drawn', async () => {
        const bar = await wireShown({ design: DESIGN, comparing: true });
        assert.deepEqual([bar.hidden, bar.html], [true, '']);
    });

    test('with no design open: hidden, and nothing drawn', async () => {
        const bar = await wireShown({ design: null, comparing: false });
        assert.deepEqual([bar.hidden, bar.html], [true, '']);
    });
});
