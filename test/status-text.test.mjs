// @lane hygiene
/**
 * status-text.test.mjs — the decorative-glyph rule, from both sides.
 *
 * Run: node scripts/run-tests.mjs test/status-text.test.mjs   (part of `npm run test:hygiene`)
 *
 * This is the ONLY thing that can see this module working. The change it makes is invisible to
 * every other kind of test in the repo by construction: rendering is unchanged so the visual
 * baselines are identical, `textContent` reads back the original string so the e2e assertions are
 * identical, and axe has no rule for "a decorative glyph that was not hidden" — that is a judgement
 * about meaning, which is exactly why the finding sat open in A11Y_BASELINE.md rather than being
 * caught by the gate.
 *
 * Organised by the two ways it can be wrong, which cost different things:
 *   · **Too EAGER** — hiding a glyph that was carrying the meaning, so a screen-reader user is told
 *     less than a sighted one. Silent, and the direction that actually removes information.
 *   · **Too TIMID** — leaving the glyph announced, i.e. the original defect, which is noise rather
 *     than loss.
 * And one block for the property the whole migration rests on: that a converted call site reads
 * back identically, because if it does not, ~50 assertions elsewhere start failing for a reason
 * that has nothing to do with what they test.
 *
 * The last block is the module's second job, `speakAfterMount`: WHEN a line in a new live region is
 * written. Its callers' own tests drive it through real cards (calendar-access.test.mjs,
 * session.test.mjs, e2e/calendar-access.spec.js); this pins the timing rule itself — after a frame AND
 * a task, never inside the task that mounted the region, and never into a region off the page.
 */
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { getEventListeners } from 'node:events';
import { readdirSync, readFileSync } from 'node:fs';
import { splitStatusGlyph, setStatus, STATUS_GLYPHS, speakAfterMount, markFault, offerReload, asksReload } from '../status-text.js';
import { SAVE_WORDS } from '../al-leave-words.js';
import { blockCommentsOut } from './lib/source-scan.mjs';

const ROOT = new URL('../', import.meta.url);

/** The smallest DOM these functions touch: createElement, createTextNode, appendChild, textContent. */
function makeEl() {
    const el = {
        childNodes: [],
        get textContent() { return this.childNodes.map((n) => n.textContent).join(''); },
        set textContent(v) { this.childNodes = v === '' ? [] : [{ textContent: String(v), attrs: {} }]; },
        appendChild(n) { this.childNodes.push(n); return n; },
        attrs: {},
        _on: {},
        addEventListener(t, fn) { this._on[t] = fn; },
        setAttribute(k, v) { this.attrs[k] = v; },
        getAttribute(k) { return this.attrs[k]; },
        ownerDocument: {
            createElement: () => makeEl(),
            createTextNode: (t) => ({ textContent: String(t), attrs: {} }),
        },
    };
    return el;
}

/** What a screen reader would read: everything not marked aria-hidden. */
const announced = (el) => el.childNodes
    .filter((n) => n.getAttribute?.('aria-hidden') !== 'true')
    .map((n) => n.textContent).join('');

describe('a decorative glyph is hidden, and only a decorative one', () => {
    test('a leading glyph plus a sentence is decoration', () => {
        const el = makeEl();
        setStatus(el, '✓ Settings saved');
        assert.equal(announced(el), ' Settings saved');
        assert.equal(el.childNodes[0].getAttribute('aria-hidden'), 'true');
    });

    test('every glyph in the vocabulary is recognised', () => {
        // A glyph added to STATUS_GLYPHS but never actually split would pass unnoticed: the call
        // site keeps working and the announcement keeps the glyph, i.e. the bug is the silence.
        for (const g of STATUS_GLYPHS) {
            assert.deepEqual(splitStatusGlyph(`${g} done`), { glyph: g, rest: 'done' }, `glyph ${g}`);
        }
    });

    test('no glyph is a prefix of a later one — the list stays longest-first', () => {
        // A STRUCTURAL guard, not a behavioural one, and deliberately so. Reversing the order
        // changes nothing observable today because the space rule below rejects the short match;
        // this asserts the invariant directly so it survives that rule being relaxed. Found by
        // mutation: the behavioural test alone passed with the list reversed.
        for (let i = 0; i < STATUS_GLYPHS.length; i++) {
            for (let j = i + 1; j < STATUS_GLYPHS.length; j++) {
                assert.ok(!STATUS_GLYPHS[j].startsWith(STATUS_GLYPHS[i]),
                    `${STATUS_GLYPHS[i]} (index ${i}) is a prefix of ${STATUS_GLYPHS[j]} (index ${j}) — put the longer one first`);
            }
        }
    });

    test('the emoji forms are split WHOLE, variation selector included', () => {
        // ⚠️ is two code points. Matching the bare ⚠ first would hide the visible half and leave
        // U+FE0F at the head of the announced string — invisible in every editor and every diff.
        const { glyph, rest } = splitStatusGlyph('⚠️ Pension exceeds gross pay');
        assert.equal(glyph, '⚠️');
        assert.equal(rest, 'Pension exceeds gross pay');
        assert.ok(!/️/.test(rest), 'no orphaned variation selector');
    });

    test('a glyph that is the whole message is left alone', () => {
        // `…` and a bare tick are used as the entire content of a cell or button while something
        // loads. Hiding that leaves an element announcing nothing at all.
        const el = makeEl();
        setStatus(el, '✓');
        assert.equal(announced(el), '✓');
        assert.deepEqual(splitStatusGlyph('✓'), { glyph: '', rest: '✓' });
    });

    test('a glyph running into a word is not decoration either', () => {
        assert.deepEqual(splitStatusGlyph('✓Saved'), { glyph: '', rest: '✓Saved' });
    });

    test('a message with no glyph is passed through untouched', () => {
        const el = makeEl();
        setStatus(el, 'Deleted 3 saved changes');
        assert.equal(announced(el), 'Deleted 3 saved changes');
        assert.equal(el.childNodes.length, 1, 'no span is added where there is nothing to hide');
    });

    test('a glyph in the MIDDLE is never touched', () => {
        // "Week 3 ✓ complete" is a sentence containing a tick, not a status prefix.
        assert.deepEqual(splitStatusGlyph('Week 3 ✓ complete'),
            { glyph: '', rest: 'Week 3 ✓ complete' });
    });
});

describe('a converted call site reads back exactly as before', () => {
    // The property the whole migration rests on. If this breaks, every converted call site and every
    // assertion that reads one start failing for a reason unrelated to what they test.
    for (const msg of [
        '✓ Settings saved',
        '⚠ No working days in that range — nothing to record.',
        '⚠️ Some roster details couldn\'t load — please tell the admin.',
        '✗ Copy failed',
        '↻ Updating shifts…',
        'no glyph at all',
    ]) {
        test(JSON.stringify(msg), () => {
            const el = makeEl();
            setStatus(el, msg);
            assert.equal(el.textContent, msg);
        });
    }
});

describe('it never throws where the old assignment could not', () => {
    test('a missing element is a no-op', () => {
        // Several call sites write to an element that only exists on one page, and relied on the
        // caller's own `if (el)`. A helper that threw would turn a cosmetic absence into a fatal.
        assert.doesNotThrow(() => setStatus(null, '✓ ok'));
        assert.doesNotThrow(() => setStatus(undefined, '✓ ok'));
    });

    test('a non-string message is coerced, not crashed', () => {
        const el = makeEl();
        setStatus(el, /** @type {any} */ (42));
        assert.equal(el.textContent, '42');
    });
});

describe('speakAfterMount — a new live region is written once the browser has drawn it', () => {
    /** A fake frame clock: `requestAnimationFrame` queues, `draw()` runs the queue as a frame would. */
    function withFrames(fn) {
        /** @type {Array<(t: number) => void>} */ const frames = [];
        const had = Object.prototype.hasOwnProperty.call(globalThis, 'requestAnimationFrame');
        const before = /** @type {any} */ (globalThis).requestAnimationFrame;
        /** @type {any} */ (globalThis).requestAnimationFrame = (cb) => { frames.push(cb); return frames.length; };
        const draw = () => { for (const cb of frames.splice(0)) cb(0); };
        return Promise.resolve(fn({ frames, draw })).finally(() => {
            if (had) /** @type {any} */ (globalThis).requestAnimationFrame = before;
            else delete /** @type {any} */ (globalThis).requestAnimationFrame;
        });
    }
    const aTask = () => new Promise((r) => setTimeout(r, 0));
    const microtasks = async () => { for (let i = 0; i < 5; i++) await Promise.resolve(); };

    test('not in the mounting task, not inside the frame: after the frame, in a task of its own', () => withFrames(async ({ frames, draw }) => {
        const region = { isConnected: true, said: '' };
        speakAfterMount(/** @type {any} */ (region), () => { region.said = 'Loading the roster…'; });
        await microtasks();
        assert.equal(region.said, '', 'written in the task that mounted the region — a region created with its words is read by nobody');
        assert.equal(frames.length, 1, 'it did not wait for the next frame');
        draw();
        assert.equal(region.said, '', 'written inside the frame callback, before the frame that draws the region empty');
        await aTask();
        assert.equal(region.said, 'Loading the roster…', 'never written');
    }));

    test('a region taken off the page before then is left alone — whatever replaced it says its own words', () => withFrames(async ({ draw }) => {
        const region = { isConnected: true, said: '' };
        speakAfterMount(/** @type {any} */ (region), () => { region.said = 'stale'; });
        region.isConnected = false;
        draw();
        await aTask();
        assert.equal(region.said, '', 'written into a region no longer on the page');
    }));

    test('no region is a no-op, and with no frame clock (a Node test, an old engine) a task alone', async () => {
        assert.doesNotThrow(() => speakAfterMount(null, () => { throw new Error('called'); }));
        assert.doesNotThrow(() => speakAfterMount(undefined, () => { throw new Error('called'); }));
        assert.equal(typeof (/** @type {any} */ (globalThis).requestAnimationFrame), 'undefined', 'premise: Node has no frame clock');
        const region = { said: '' };   // no isConnected at all: a fake, or an older engine — treated as on the page
        speakAfterMount(/** @type {any} */ (region), () => { region.said = 'yes'; });
        await microtasks();
        assert.equal(region.said, '', 'still written in the same task without a frame clock');
        await aTask();
        assert.equal(region.said, 'yes');
    });
});

describe('markFault — the box a refusal is about says so itself', () => {
    const box = (/** @type {string|null} */ help = null) => {
        /** @type {Record<string, string>} */ const at = help ? { 'aria-describedby': help } : {};
        return /** @type {any} */ ({ at, getAttribute: (/** @type {string} */ k) => at[k] ?? null, setAttribute: (/** @type {string} */ k, /** @type {string} */ v) => { at[k] = v; }, removeAttribute: (/** @type {string} */ k) => { delete at[k]; } });
    };
    test('the box at fault is invalid and reads the message before its own help; put right, it is as it was', () => {
        const a = box(), b = box('hint');
        markFault([a, b, null], 'err', b);
        assert.deepEqual(b.at, { 'aria-describedby': 'err hint', 'aria-invalid': 'true' });
        assert.deepEqual(a.at, {});
        markFault([a, b], 'err', a);
        assert.deepEqual(b.at, { 'aria-describedby': 'hint' }, 'the box put right says nothing is wrong with it');
        assert.deepEqual(a.at, { 'aria-describedby': 'err', 'aria-invalid': 'true' });
        markFault([a, b], 'err');
        assert.deepEqual([a.at, b.at], [{}, { 'aria-describedby': 'hint' }]);
    });
    test('a correction takes the mark off, and a box marked again and again holds one listener', () => {
        const b = Object.assign(new EventTarget(), box());
        for (let i = 0; i < 3; i++) markFault([b], 'err', b);
        assert.equal(getEventListeners(b, 'input').length, 1, 'one more was left on the box at every refusal');
        b.dispatchEvent(new Event('input'));
        assert.equal(b.at['aria-invalid'], undefined, 'a corrected box is still marked wrong');
        markFault([b], 'err', b);
        b.dispatchEvent(new Event('input'));
        assert.equal(b.at['aria-invalid'], undefined, 'and only the first correction took it off');
    });
});

describe('offerReload — a message that asks for a reload carries the button that does it', () => {
    const LINE = asksReload('Someone else has changed Mon 5 Oct. Reload the page to see the latest, then try again.');
    test('the button is added after the words, and does the reload; any other words are left as they are', () => {
        const el = makeEl();
        setStatus(el, `⚠ ${LINE}`);
        let reloads = 0;
        offerReload(/** @type {any} */ (el), () => { reloads++; });
        const btn = el.childNodes.at(-1);
        assert.deepEqual([btn.type, btn.textContent], ['button', 'Reload the page']);
        btn._on.click();
        assert.equal(reloads, 1);
        // THE MESSAGE SAYS SO, NOT ITS WORDING (31.04 check): the leave sheet's Save that sent nothing names a reload
        // only as a last resort, and was given the button on its first failure, over a check a reload throws away.
        for (const said of ['⚠ Couldn’t save — check your connection.', '', `⚠ ${SAVE_WORDS.failedBeforeSending}`]) {
            const other = makeEl();
            setStatus(other, said);
            const before = other.childNodes.length;
            offerReload(/** @type {any} */ (other), () => {});
            assert.equal(other.childNodes.length, before, said || 'an empty line');
        }
        assert.doesNotThrow(() => offerReload(null));
    });

    // A NEW MESSAGE DECIDES: said by `asksReload`, or here with why it has no button.
    test('every message that names a reload says whether it asks for one', () => {
        /** @type {Record<string, [number, string]>} */ const NO_BUTTON = {
            'al-leave-words.js': [1, 'a last resort, over a check a reload throws away'],
            'operations-reset.js': [1, 'a dialog, whose own button answers it'],
            'operations-code.js': [1, 'a dialog, whose own button answers it'],
            'admin-day-change.js': [1, 'a day’s reason in the list, not a status line'],
            'pdf-viewer-core.js': [2, 'the viewer draws its own button'],
            'status-text.js': [1, 'the button'],
        };
        /** @type {Record<string, number>} */ const unsaid = {};
        let asked = 0;
        for (const file of readdirSync(ROOT).filter(f => f.endsWith('.js') && f !== 'guide-index.js')) {
            const src = blockCommentsOut(readFileSync(new URL(file, ROOT), 'utf8')).replace(/(^|\s)\/\/.*$/gm, '');
            const wrapped = [...src.matchAll(/asksReload\([\s\S]*?\)(?=[;,)]*\n)/g)].map(m => [m.index, m.index + m[0].length]);
            for (const m of src.matchAll(/reload the page/gi)) {
                if (wrapped.some(([from, to]) => m.index > from && m.index < to)) asked++;
                else unsaid[file] = (unsaid[file] ?? 0) + 1;
            }
        }
        assert.deepEqual(unsaid, Object.fromEntries(Object.entries(NO_BUTTON).map(([f, [n]]) => [f, n])));
        assert.ok(asked >= 12, `only ${asked} messages ask for a reload`);
    });
});
