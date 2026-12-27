// @lane unit
/**
 * notice-photo-viewer.test.mjs — a notice's photo, whole: one viewer, filled from the tap.
 * Run with: node --experimental-test-module-mocks scripts/run-tests.mjs test/notice-photo-viewer.test.mjs
 *
 * What a wrong answer costs: the photo of ANOTHER notice shown (the viewer is shared, so a stale fill is the likely
 * fault), a credit lost (the licence asks for it wherever the photo is shown), a screen reader told nothing, or a
 * second listener stacking a second open. `overlay.js` is faked — its lifecycle is overlay.test.mjs's — and the page
 * is a small fake DOM that records what the module writes. The browser half (the ✕, Back, the notice still up
 * beneath) is e2e/calendar-notices.spec.js's.
 */
import { test, describe, mock, beforeEach } from 'node:test';
import assert from 'node:assert/strict';

/** @type {Array<{ cfg: any, opens: number, closes: number }>} */
let _lightboxes = [];
mock.module('../overlay.js', {
    namedExports: {
        createLightbox: (/** @type {any} */ cfg) => {
            const lb = { cfg, opens: 0, closes: 0, open() { lb.opens += 1; }, close() { lb.closes += 1; } };
            _lightboxes.push(lb);
            return lb;
        },
    },
});

/** A node that can be cloned and recognised. @param {string} text */
const textNode = (text) => ({ text, cloneNode: () => ({ text, cloned: true }) });

/** An element with what the module touches. @param {string} id */
function el(id) {
    /** @type {Record<string, Function>} */ const on = {};
    /** @type {Record<string, string>} */ const vars = {};
    return {
        id, src: '', alt: '', attrs: /** @type {Record<string, string>} */ ({}), children: /** @type {any[]} */ ([]),
        style: { setProperty(/** @type {string} */ k, /** @type {string} */ v) { vars[k] = v; } }, vars,
        addEventListener(/** @type {string} */ t, /** @type {Function} */ fn) { on[t] = fn; },
        fire(/** @type {string} */ t, /** @type {any} */ e) { on[t]?.(e); },
        setAttribute(/** @type {string} */ k, /** @type {string} */ v) { this.attrs[k] = v; },
        replaceChildren(/** @type {any[]} */ ...kids) { this.children = kids; },
    };
}

/** @type {Record<string, any>} */ let _byId = {};
/** @type {Function|null} */ let _docClick = null;
const g = /** @type {any} */ (globalThis);
g.document = {
    getElementById: (/** @type {string} */ id) => _byId[id] ?? null,
    addEventListener: (/** @type {string} */ t, /** @type {Function} */ fn) => { if (t === 'click') _docClick = fn; },
};

/** A notice's photo as the markup builds it: the button, its <img>, and the figure's credit. It has a size once downloaded. */
function noticePhoto({ src, alt, credit, width = 0, height = 0 }) {
    const img = { src, currentSrc: src, alt, naturalWidth: width, naturalHeight: height };
    const figure = { querySelector: (/** @type {string} */ s) => s === '.notice-photo-credit' ? { childNodes: credit.map(textNode) } : null };
    const button = {
        closest: (/** @type {string} */ s) => s === '.notice-photo-open' ? button : s === '.notice-photo' ? figure : null,
        querySelector: (/** @type {string} */ s) => s === 'img' ? img : null,
    };
    /** What a tap on the photo (or anything in it) dispatches to the document. */
    return { tap: () => _docClick?.({ target: { closest: (/** @type {string} */ s) => button.closest(s) } }) };
}

let _n = 0;
async function load() {
    _lightboxes = []; _docClick = null;
    return import(`../notice-photo-viewer.js?n=${++_n}`);
}
const VIEWER = ['photoViewerLb', 'photoViewerContent', 'photoViewerClose', 'photoViewerImg', 'photoViewerCaption'];

describe('the one viewer, filled from the photo that was tapped', () => {
    beforeEach(() => { _byId = Object.fromEntries(VIEWER.map(id => [id, el(id)])); });

    test('a tap copies THAT photo, its words for a screen reader and its credit, and opens the viewer once', async () => {
        const mod = await load();
        mod.initNoticePhotoViewer();
        assert.equal(_lightboxes.length, 1, 'one lightbox, the canonical lifecycle');
        assert.equal(_lightboxes[0].cfg.overlay, _byId.photoViewerLb);
        assert.equal(_lightboxes[0].cfg.closeBtn, _byId.photoViewerClose, 'the standard ✕');

        const a = noticePhoto({ src: './images/notices/balcombe-street-full.webp', alt: 'Balcombe Street', credit: ['Balcombe Street, 2007. Photo: ', 'Oxyman'] });
        const b = noticePhoto({ src: './images/notices/great-central-1961.webp', alt: 'A steam engine', credit: ['Marylebone, 1961 · ', 'Ben Brooksbank'] });
        a.tap();
        assert.equal(_byId.photoViewerImg.src, './images/notices/balcombe-street-full.webp');
        assert.equal(_byId.photoViewerImg.alt, 'Balcombe Street');
        assert.equal(_byId.photoViewerLb.attrs['aria-label'], 'Photo: Balcombe Street', 'the dialog is named for its photo');
        assert.deepEqual(_byId.photoViewerCaption.children, [{ text: 'Balcombe Street, 2007. Photo: ', cloned: true }, { text: 'Oxyman', cloned: true }],
            'the credit COPIED (cloned), so the notice keeps its own');
        assert.equal(_lightboxes[0].opens, 1);

        b.tap();
        assert.equal(_byId.photoViewerImg.src, './images/notices/great-central-1961.webp', 'the second photo, never the first one again');
        assert.equal(_byId.photoViewerImg.alt, 'A steam engine');
        assert.deepEqual(_byId.photoViewerCaption.children.map((/** @type {any} */ n) => n.text), ['Marylebone, 1961 · ', 'Ben Brooksbank'], 'and its own credit');
        assert.equal(_lightboxes[0].opens, 2);
    });

    test('the paper takes the photo\'s shape; one not downloaded yet leaves the shape alone', async () => {
        const mod = await load();
        mod.initNoticePhotoViewer();
        noticePhoto({ src: 'a.webp', alt: 'A', credit: [], width: 680, height: 400 }).tap();
        assert.equal(_byId.photoViewerContent.vars['--photo-ratio'], '1.7000');
        noticePhoto({ src: 'b.webp', alt: 'B', credit: [] }).tap();
        assert.equal(_byId.photoViewerContent.vars['--photo-ratio'], '1.7000', 'not a number is no shape');
    });

    test('a tap anywhere else does nothing; a tap on the photo in the viewer closes it', async () => {
        const mod = await load();
        mod.initNoticePhotoViewer();
        _docClick?.({ target: { closest: () => null } });
        _docClick?.({ target: null });
        assert.equal(_lightboxes[0].opens, 0);
        _byId.photoViewerImg.fire('click');
        assert.equal(_lightboxes[0].closes, 1, 'on a phone the photo fills the screen and the ✕ is the far corner');
    });

    test('wired once however often it is called, and a page without the viewer is left alone', async () => {
        let mod = await load();
        mod.initNoticePhotoViewer();
        mod.initNoticePhotoViewer();
        assert.equal(_lightboxes.length, 1, 'a second call adds no second lightbox, and no second open per tap');

        _byId = {};
        mod = await load();
        assert.doesNotThrow(() => mod.initNoticePhotoViewer());
        assert.equal(_lightboxes.length, 0);
        assert.equal(_docClick, null, 'no listener for a viewer that is not there');
    });
});
