// @ts-check
// @lane hygiene
/**
 * guide-back.test.mjs — a guide's ‹ (and its footer link) STEPS BACK to the page it came from, whichever way the guide
 * was opened, and otherwise links where it says.
 *
 * guide-back.js is a classic script that runs once on load, so it is run here in a `vm` context against a guide page
 * drawn in a real DOM (test/fake-dom.mjs), with a referrer and a history. What is recorded is what a reader would meet: the arrow's
 * href and label, and whether a click went BACK (`history.back()`, the click's default prevented) or followed the link.
 *
 * Before 16 Dec 2026 (guides check) only the drawer's route stepped back. The drawer adds `?from=`, and the script
 * returned before it read the referrer when there was none, so Pay → its own "Pay Calculator Guide" link → ‹ pushed
 * a second Pay over the guide, and the phone's Back from there landed on the guide again — the very "Admin, guide,
 * Admin" bug the script exists for. e2e/guides.spec.js drives both routes in a browser; this pins the rule.
 *
 * Run: node scripts/run-tests.mjs test/guide-back.test.mjs   (part of `npm run test:hygiene`)
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { domFrom } from './fake-dom.mjs';

const SOURCE = readFileSync(new URL('../guide-back.js', import.meta.url), 'utf8');

/**
 * Run guide-back.js on a guide page drawn in a real DOM (test/fake-dom.mjs), with the referrer, the address and the
 * history it would meet.
 * @param {{ url: string, referrer?: string, backHref: string, footerHref?: string|null, historyLength?: number, state?: any }} o
 */
function run({ url, referrer = '', backHref, footerHref = null, historyLength = 2, state = null }) {
    const { document, window } = domFrom(
        `<header class="page-header"><a href="${backHref}" class="btn-back" aria-label="Back to calendar">‹</a></header>`
        + `<main><p>A guide.</p>${footerHref === null ? '' : `<a class="guide-back-link" href="${footerHref}">← Back to calendar</a>`}</main>`);
    Object.defineProperty(document, 'referrer', { value: referrer, configurable: true });
    let backs = 0;
    const history = {
        length: historyLength, state: /** @type {any} */ (state),
        replaceState(/** @type {any} */ s) { this.state = s; },
        back() { backs++; },
    };
    vm.runInNewContext(SOURCE, { URL, URLSearchParams, Object, document, window: { location: new URL(url), history } });
    /** @param {Element|null} el */
    const control = (el) => el && {
        get attrs() { return Object.fromEntries([...el.attributes].map(a => [a.name, a.value])); },
        get textContent() { return el.textContent; },
        /** A plain left click, or one with `how` (a held key, another button); returns whether the script took it
         *  (went back rather than following the link). @param {Record<string, unknown>} [how] */
        click(how = {}) {
            const e = new window.Event('click', { bubbles: true, cancelable: true });
            Object.assign(e, { button: 0, metaKey: false, ctrlKey: false, shiftKey: false, altKey: false }, how);
            el.dispatchEvent(e);
            return e.defaultPrevented;
        },
    };
    return {
        back: /** @type {NonNullable<ReturnType<typeof control>>} */ (control(document.querySelector('.btn-back'))),
        footer: control(document.querySelector('.guide-back-link')),
        history, backs: () => backs,
    };
}

const ORIGIN = 'https://myb-roster.web.app';

test('opened from a page\'s own link (no `from`), the ‹ steps back to the authored page', () => {
    // Pay → "Pay Calculator Guide — what each figure means" (paycalc.html's footer link): no `from`.
    const g = run({ url: `${ORIGIN}/paycalc-guide.html`, referrer: `${ORIGIN}/paycalc.html`, backHref: './paycalc.html' });
    assert.equal(g.back.attrs.href, './paycalc.html', 'the authored href is kept');
    assert.equal(g.history.state?.mybGuideLanding, true, 'the landing entry is marked');
    assert.equal(g.back.click(), true, 'the ‹ went back rather than pushing a second Pay');
    assert.equal(g.backs(), 1);
});

test('the Calendar\'s About → the Staff Guide steps back too, `/` and `/index.html` being one page', () => {
    const g = run({ url: `${ORIGIN}/staff-guide.html`, referrer: `${ORIGIN}/index.html`, backHref: './' });
    assert.equal(g.back.click(), true);
    // …and on the Pages mirror, whose app lives under /roster-app/.
    const m = run({ url: 'https://garethdavidmiller.github.io/roster-app/staff-guide.html',
        referrer: 'https://garethdavidmiller.github.io/roster-app/', backHref: './' });
    assert.equal(m.back.click(), true, 'the mirror\'s sub-path resolves the same way');
});

test('a card guide\'s footer link steps back with the arrow when it goes to the same page, and only then', () => {
    const same = run({ url: `${ORIGIN}/railcard-guide.html`, referrer: `${ORIGIN}/`, backHref: './', footerHref: './' });
    assert.equal(same.footer?.click(), true, 'the footer went back');
    assert.equal(same.footer?.textContent, '← Back to calendar', 'with no `from` the footer keeps its authored words');
    const other = run({ url: `${ORIGIN}/railcard-guide.html`, referrer: `${ORIGIN}/`, backHref: './', footerHref: './admin.html' });
    assert.equal(other.back.click(), true);
    assert.equal(other.footer?.click(), false, 'a footer that goes somewhere else is a link, not a step back');
});

test('the drawer\'s route still retargets the arrow and the footer, and steps back', () => {
    const g = run({ url: `${ORIGIN}/railcard-guide.html?from=admin.html`, referrer: `${ORIGIN}/admin.html`,
        backHref: './', footerHref: './' });
    assert.equal(g.back.attrs.href, './admin.html');
    assert.equal(g.back.attrs['aria-label'], 'Back to Admin');
    assert.equal(g.footer?.attrs.href, './admin.html');
    assert.equal(g.footer?.textContent, '← Back to Admin');
    assert.equal(g.back.click(), true);
    assert.equal(g.footer?.click(), true);
});

// "We've moved" sends an old bookmark of a guide on with `?from=old`, for the first app page to say welcome and what to do with
// the old copy. A guide has no module to read it, so its ‹ carries it on.
test('an old bookmark of a guide: the mark goes on to the page its ‹ and its footer open, and nothing else changes', () => {
    for (const from of ['old', 'old-pay']) {
        const g = run({ url: `${ORIGIN}/railcard-guide.html?from=${from}`, backHref: './', footerHref: './' });
        assert.deepEqual([g.back.attrs.href, g.footer?.attrs.href], [`./?from=${from}`, `./?from=${from}`]);
        assert.deepEqual([g.back.attrs['aria-label'], g.footer?.textContent], ['Back to calendar', '← Back to calendar']);
        assert.equal(g.back.click(), false, 'there is no page to step back to');
    }
    // A guide bookmarked after the menu opened it names its page as well, and "We've moved" adds the mark after that
    // (mirror-gate.test.mjs): the mark goes on, and the ‹ still goes to the page named.
    const menu = run({ url: `${ORIGIN}/railcard-guide.html?from=admin.html&from=old-pay`, backHref: './', footerHref: './' });
    assert.deepEqual([menu.back.attrs.href, menu.back.attrs['aria-label'], menu.footer?.attrs.href, menu.footer?.textContent],
        ['./admin.html?from=old-pay', 'Back to Admin', './admin.html?from=old-pay', '← Back to Admin']);
});

test('the href stands where stepping back is not certain', () => {
    // Came from somewhere else: Admin's Other-Staff card links the Staff Guide with no `from`; its ‹ is the Calendar.
    assert.equal(run({ url: `${ORIGIN}/staff-guide.html`, referrer: `${ORIGIN}/admin.html`, backHref: './' }).back.click(), false);
    // No referrer (a bookmark, a shared link), another origin, or a tab with no history.
    assert.equal(run({ url: `${ORIGIN}/staff-guide.html`, backHref: './' }).back.click(), false);
    assert.equal(run({ url: `${ORIGIN}/staff-guide.html`, referrer: 'https://garethdavidmiller.github.io/roster-app/', backHref: './' }).back.click(), false);
    // Another origin at the SAME path (test audit, 22 Dec 2026): the mirror's address above differs in its path too,
    // so the origin check itself could be deleted with this file passing — and Back would then leave the app for
    // whichever site had linked the guide.
    assert.equal(run({ url: `${ORIGIN}/staff-guide.html`, referrer: 'https://elsewhere.example/', backHref: './' }).back.click(), false,
        'a page on another site, at the same path, is not the Calendar');
    assert.equal(run({ url: `${ORIGIN}/staff-guide.html`, referrer: `${ORIGIN}/`, backHref: './', historyLength: 1 }).back.click(), false);
    // A hostile or unknown `from` changes nothing — and the authored href may still be stepped back to.
    const hostile = run({ url: `${ORIGIN}/staff-guide.html?from=https://elsewhere.example/`, referrer: `${ORIGIN}/admin.html`, backHref: './' });
    assert.equal(hostile.back.attrs.href, './', 'a hostile `from` never becomes the arrow');
    assert.equal(hostile.back.click(), false);
    // …nor does a `from` that names something every object has: looked up without the own-property check,
    // `constructor` is found, and the arrow's href became the text "undefined" (test audit, 22 Dec 2026).
    for (const from of ['constructor', '__proto__', 'toString', 'hasOwnProperty']) {
        const g = run({ url: `${ORIGIN}/railcard-guide.html?from=${from}`, referrer: `${ORIGIN}/admin.html`, backHref: './', footerHref: './' });
        assert.deepEqual([g.back.attrs.href, g.back.attrs['aria-label'], g.footer?.attrs.href, g.footer?.textContent],
            ['./', 'Back to calendar', './', '← Back to calendar'], `?from=${from} rewrote the way back`);
    }
});

// A CLICK THAT IS NOT A PLAIN ONE IS THE BROWSER'S (test audit, 22 Dec 2026): Ctrl or ⌘ opens the link in a new tab, Shift
// in a new window, the middle button likewise. With the check deleted the script went back in THIS tab as well, and
// this file passed.
test('a click with a key held, or another button, follows the link as the browser means it to', () => {
    for (const how of [{ ctrlKey: true }, { metaKey: true }, { shiftKey: true }, { altKey: true }, { button: 1 }]) {
        const g = run({ url: `${ORIGIN}/paycalc-guide.html`, referrer: `${ORIGIN}/paycalc.html`, backHref: './paycalc.html' });
        assert.equal(g.back.click(how), false, `${JSON.stringify(how)}: the script took the click`);
        assert.equal(g.backs(), 0);
        assert.equal(g.back.click(), true, 'premise: the same arrow steps back on a plain click');
    }
});

test('marking the landing entry keeps what the entry already held', () => {
    const g = run({ url: `${ORIGIN}/paycalc-guide.html`, referrer: `${ORIGIN}/paycalc.html`, backHref: './paycalc.html', state: { scrollY: 120 } });
    assert.deepEqual({ ...g.history.state }, { scrollY: 120, mybGuideLanding: true });
});

test('a move within the guide since it loaded hands the click back to the href', () => {
    const g = run({ url: `${ORIGIN}/fip-guide.html`, referrer: `${ORIGIN}/`, backHref: './' });
    g.history.state = null;   // a country link pushed a #fragment entry
    assert.equal(g.back.click(), false);
    assert.equal(g.backs(), 0);
});
