// @lane hygiene
/**
 * card-collapse.test.mjs — the deep link that opens a collapsed card by name (`openCardNamedByHash`).
 * Run: node scripts/run-tests.mjs test/card-collapse.test.mjs   (part of `npm run test:hygiene`)
 *
 * `initCardCollapse` is tested by overlay.test.mjs, through overlay.js's re-export. The deep link's rules are the kind
 * that look right and are not: it opens the card through the SAME click a tap makes, it corrects the scroll each time
 * the page GROWS rather than after a guessed delay (card-collapse.js has the measurements that retired the timer), the
 * first real gesture stops it for good, and the watch ends by itself. Plain stubs for the globals it reads; the folded
 * rows are marked on a real DOM (fake-dom.mjs).
 */
import { test, describe, beforeEach, afterEach, mock } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { domFrom } from './fake-dom.mjs';

const winListeners = /** @type {Map<string, Set<Function>>} */ (new Map());
const elements = /** @type {Map<string, any>} */ (new Map());
let observers = /** @type {any[]} */ ([]);

const g = /** @type {any} */ (globalThis);
g.window = {
    location: { hash: '' },
    addEventListener: (/** @type {string} */ type, /** @type {Function} */ fn) => {
        if (!winListeners.has(type)) winListeners.set(type, new Set());
        winListeners.get(type)?.add(fn);
    },
    removeEventListener: (/** @type {string} */ type, /** @type {Function} */ fn) => { winListeners.get(type)?.delete(fn); },
    matchMedia: () => ({ matches: false }),
};
g.history = { pushState() {}, back() {} };
g.document = { getElementById: (/** @type {string} */ id) => elements.get(id) ?? null };
g.MouseEvent = class { constructor(/** @type {string} */ type, /** @type {object} */ init) { this.type = type; Object.assign(this, init); } };
class FakeResizeObserver {
    constructor(/** @type {Function} */ cb) { this.cb = cb; this.targets = /** @type {any[]} */ ([]); this.options = /** @type {any[]} */ ([]); this.disconnected = false; observers.push(this); }
    observe(/** @type {any} */ t, /** @type {any} */ o) { this.targets.push(t); this.options.push(o); }
    disconnect() { this.disconnected = true; }
}

const { openCardNamedByHash, markFoldedRows, redrawInPlace } = await import('../card-collapse.js');

/** A card, its body and its toggle, registered under the ids the deep link looks up. */
function mountCard({ open = false } = {}) {
    const card = { scrolls: /** @type {any[]} */ ([]), scrollIntoView(/** @type {any} */ opts) { this.scrolls.push(opts); } };
    const body = { classList: { contains: (/** @type {string} */ c) => c === 'open' && open } };
    const toggle = { events: /** @type {any[]} */ ([]), dispatchEvent(/** @type {any} */ e) { this.events.push(e); return true; } };
    elements.set('payCard', card);
    elements.set('payBody', body);
    elements.set('payToggle', toggle);
    return { card, body, toggle };
}
/** Fire every window listener for one event type, as a real gesture would. */
const gesture = (/** @type {string} */ type) => [...(winListeners.get(type) ?? [])].forEach(fn => fn());

describe('openCardNamedByHash — the deep link that opens a collapsed card', () => {
    beforeEach(() => {
        elements.clear();
        winListeners.clear();
        observers = [];
        g.ResizeObserver = FakeResizeObserver;
        g.window.location.hash = '#payCard';
        mock.timers.enable({ apis: ['setTimeout'] });
    });
    // Each ends its own watch: cleared after the reset, a leftover one takes the next test's timer out of the pretend clock.
    afterEach(() => { gesture('wheel'); mock.timers.reset(); });

    test('a fragment naming another card does nothing at all', () => {
        const { card, toggle } = mountCard();
        g.window.location.hash = '#someOtherCard';
        assert.equal(openCardNamedByHash('payCard', 'payBody', 'payToggle'), false);
        assert.deepEqual([card.scrolls.length, toggle.events.length, observers.length], [0, 0, 0]);
    });

    test('a card that is not on the page is reported, not acted on', () => {
        assert.equal(openCardNamedByHash('payCard', 'payBody', 'payToggle'), false);
        assert.equal(observers.length, 0, 'nothing is watched for a card that is not there');
    });

    test('a collapsed card opens through its toggle — the click a tap makes — and goes to the top', () => {
        const { card, toggle } = mountCard();
        assert.equal(openCardNamedByHash('payCard', 'payBody', 'payToggle'), true);
        assert.equal(toggle.events.length, 1);
        assert.equal(toggle.events[0].type, 'click');
        assert.equal(toggle.events[0].bubbles, true, 'the click bubbles, as a real one does, so the header handler sees it');
        assert.deepEqual(card.scrolls, [{ block: 'start' }]);
    });

    test('a card already open is not toggled shut', () => {
        const { card, toggle } = mountCard({ open: true });
        assert.equal(openCardNamedByHash('payCard', 'payBody', 'payToggle'), true);
        assert.equal(toggle.events.length, 0);
        assert.equal(card.scrolls.length, 1, 'still brought to the top');
    });

    test('every growth of the page brings the card back to the top, until the first real gesture', () => {
        const { card } = mountCard();
        openCardNamedByHash('payCard', 'payBody', 'payToggle');
        const [ro] = observers;
        assert.ok(ro, 'the page body is watched for growth');
        assert.deepEqual(ro.options, [{ box: 'border-box' }, undefined], 'the page by its BORDER box: space reserved as padding (Pay’s take-home bar) is growth too; and the card, in a column that scrolls by itself');
        ro.cb();
        ro.cb();
        assert.equal(card.scrolls.length, 3, 'one scroll at once, one per growth');
        gesture('wheel');
        assert.equal(ro.disconnected, true, 'a gesture stops the watch');
        ro.cb();
        assert.equal(card.scrolls.length, 3, 'and nobody reading is yanked back up');
        for (const type of ['pointerdown', 'wheel', 'touchstart', 'keydown']) {
            assert.equal(winListeners.get(type)?.size ?? 0, 0, `the ${type} listener is removed with it`);
        }
    });

    test('a place in the card to land on is asked for at each correction, and centred; until there is one, the card', () => {
        const { card } = mountCard();
        const spot = { scrolls: /** @type {any[]} */ ([]), scrollIntoView(/** @type {any} */ o) { this.scrolls.push(o); } };
        /** @type {any} */ let waiting = null;
        openCardNamedByHash('payCard', 'payBody', 'payToggle', () => waiting);
        observers[0].cb();
        waiting = spot;   // the box the link is about is drawn now
        observers[0].cb();
        assert.deepEqual([card.scrolls.length, spot.scrolls], [2, [{ block: 'center' }]]);
    });

    test('a press, a touch or a key counts as a gesture too', () => {
        // A mouse or pen press is the station PC's gesture: with 'pointerdown' out of the list this stayed green.
        for (const type of ['pointerdown', 'touchstart', 'keydown']) {
            winListeners.clear();
            observers = [];
            mountCard();
            openCardNamedByHash('payCard', 'payBody', 'payToggle');
            gesture(type);
            assert.equal(observers[0].disconnected, true, `${type} stops the watch`);
        }
    });

    test('the watch is bounded: still listening after a second, ended by itself well before a minute', () => {
        mountCard();
        openCardNamedByHash('payCard', 'payBody', 'payToggle');
        const [ro] = observers;
        mock.timers.tick(1000);
        assert.equal(ro.disconnected, false, 'growth still arriving ~a second in must still be followed');
        mock.timers.tick(59_000);
        assert.equal(ro.disconnected, true, 'a settled page is not watched for ever');
        assert.equal(winListeners.get('wheel')?.size ?? 0, 0, 'the gesture listeners go with it');
    });

    test('with no ResizeObserver it still makes one late correction', () => {
        delete g.ResizeObserver;
        const { card } = mountCard();
        openCardNamedByHash('payCard', 'payBody', 'payToggle');
        assert.equal(card.scrolls.length, 1);
        mock.timers.tick(400);
        assert.equal(card.scrolls.length, 2);
    });
});

// Folded sections read as one list (Satin 1.1): which are rows, and which rows start and end a run.
describe('markFoldedRows — folded sections marked, and the ends of each run', () => {
    // Drawn in a real DOM, so what is asked of the page is what counts: a hand-built page once answered every
    // selector alike, and `.content-card` could be dropped from the search with nothing red. The one thing a DOM
    // without layout cannot say is whether a card is drawn; `hidden` answers for it.
    /** A child of the page: 'folded', 'open', 'plain' (a card that does not fold), 'inner' (a plain card holding a
     *  chevron of its own) or 'label' (not a card). @param {string} kind @param {boolean} [hidden] @param {string} [cls] */
    const child = (kind, hidden = false, cls = 'card') => {
        const chevron = (/** @type {string} */ c) => `<div class="card-header-toggle"><h2>T</h2><span class="collapse-chevron${c}">▾</span></div>`;
        const inside = { folded: chevron(''), open: chevron(' open'), plain: '<h2>T</h2>', inner: `<div>${chevron('')}</div>`, label: 'L' }[kind];
        return kind === 'label' ? '<h2 class="group-label">L</h2>' : `<section class="${cls}"${hidden ? ' hidden' : ''}>${inside}</section>`;
    };
    /** Draw a page of these. @param {string[]} kids */
    const page = (...kids) => {
        const root = domFrom(`<main>${kids.join('')}</main>`).document.querySelector('main');
        for (const k of /** @type {any} */ (root).children) k.getClientRects = () => (k.hasAttribute('hidden') ? [] : [{}]);
        return /** @type {any} */ (root);
    };
    /** Mark the page, and say what each child wears: '' for no row, '-' for a middle one. @param {any} root @returns {string[]} */
    const mark = (root) => {
        markFoldedRows(root);
        return [...root.children].map(k => [...k.classList].filter(c => c.startsWith('is-folded')).map(c => c.replace('is-folded', '') || '-').sort().join(''));
    };

    test('a run has one start and one end; an open section, a plain card and a label each break it', () => {
        assert.deepEqual(mark(page(child('folded'), child('folded'), child('folded'))), ['--first', '-', '--last']);
        assert.deepEqual(mark(page(child('folded'), child('open'), child('folded'))), ['--first-last', '', '--first-last']);
        assert.deepEqual(mark(page(child('plain'), child('folded'), child('label'), child('folded'))), ['', '--first-last', '', '--first-last']);
    });
    test('a hidden card is no row and does not break the run either side of it', () => {
        assert.deepEqual(mark(page(child('folded'), child('folded', true), child('folded'))), ['--first', '', '--last']);
    });
    test('both kinds of card fold; a chevron deeper inside a card is not the card\'s own', () => {
        assert.deepEqual(mark(page(child('folded', false, 'content-card'), child('folded'), child('inner'))), ['--first', '--last', '']);
    });
    test('marking again after one opens moves the ends, and marking twice writes nothing', () => {
        const root = page(child('folded'), child('folded'), child('folded'));
        mark(root);
        let writes = 0, late = 0;
        for (const k of root.children) {
            const drawn = k.getClientRects; k.getClientRects = () => { if (writes) late++; return drawn(); };
            const toggle = k.classList.toggle; k.classList.toggle = function (/** @type {any[]} */ ...a) { writes++; return toggle.apply(this, a); };
        }
        mark(root);
        assert.equal(writes, 0, 'only a class that changed is written: the observer that calls this watches for change');
        root.children[1].querySelector('.collapse-chevron').classList.add('open');
        assert.deepEqual(mark(root), ['--first-last', '', '--first-last']);
        assert.ok(writes > 0, 'premise: the writes are counted');
        assert.equal(late, 0, 'every card is measured before any is marked: a measurement after a mark lays the page out again');
    });
});

describe('redrawInPlace — a redraw that keeps the reader\'s place', () => {
    /** A box that writes down what is done to it, in order. */
    const box = () => {
        const did = /** @type {string[]} */ ([]);
        const style = { set minHeight(/** @type {string} */ v) { did.push(v ? `hold ${v}` : 'let go'); } };
        return { did, get offsetHeight() { did.push('measure'); return 240; }, style };
    };
    // THE ORDER IS THE FIX, and only Safari shows it: held but not measured before the old content goes, or let go before the new
    // is measured, and the page jumps.
    test('the held height is measured before the old content goes, and the new content before it is let go', () => {
        const b = box();
        redrawInPlace(/** @type {any} */ (b), () => { b.did.push('draw'); });
        assert.deepEqual(b.did, ['measure', 'hold 240px', 'measure', 'draw', 'measure', 'let go']);
    });
    test('a redraw that throws still lets the height go, and still throws', () => {
        const b = box();
        assert.throws(() => redrawInPlace(/** @type {any} */ (b), () => { throw new Error('no'); }), /no/);
        assert.equal(b.did.at(-1), 'let go');
    });
});

describe('scrollMotion — a reader who asked for less motion gets none', () => {
    test('glides, unless the device asks for less motion; and never throws where there is no matchMedia', async () => {
        const { scrollMotion } = await import('../card-collapse.js');
        const had = g.matchMedia;
        try {
            const asks = (/** @type {boolean} */ on) => { g.matchMedia = (/** @type {string} */ q) => ({ matches: on && q === '(prefers-reduced-motion: reduce)' }); };
            asks(true); assert.equal(scrollMotion(), 'auto');
            asks(false); assert.equal(scrollMotion(), 'smooth');
            g.matchMedia = undefined; assert.equal(scrollMotion(), 'smooth');
        } finally { g.matchMedia = had; }
    });

    test('no page module glides by hand: a browser does not honour the setting for a script', () => {
        const root = new URL('../', import.meta.url), GLIDE = /behavior\s*:\s*['"`]smooth['"`]/;
        assert.match("scrollIntoView({ behavior: 'smooth' })", GLIDE, 'premise: the scan can see one');
        const byHand = readdirSync(root).filter(f => f.endsWith('.js'))
            .filter(f => GLIDE.test(readFileSync(new URL(f, root), 'utf8').replace(/\/\*[\s\S]*?\*\/|\/\/[^\n]*/g, '')));
        assert.deepEqual(byHand, []);
    });
});
