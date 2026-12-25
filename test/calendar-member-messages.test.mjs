// @lane unit
/**
 * calendar-member-messages.test.mjs — the words the Calendar says when the saved name has gone from the roster
 * (calendar-member-messages.js → `staleMemberLine`, out of calendar-app.js on 1 Dec 2026).
 * Run: node --experimental-test-module-mocks scripts/run-tests.mjs test/calendar-member-messages.test.mjs   (part of test:unit)
 *
 * The inputs are the two call sites' (calendar-app.js): `renderCalendar` names the member it falls back to, in the
 * Calendar; the start-up block names nobody on a first run, and says Team View when the page opens there.
 */
import { test, describe, mock, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { domFrom } from './fake-dom.mjs';

/** The session the prompt reads, as session.js would answer. @type {{ name: string }|null} */
let session = null;
mock.module('../session.js', { namedExports: { getSession: () => session } });

const { staleMemberLine, showFirstRunPrompt, showStaleMemberBanner } = await import('../calendar-member-messages.js');

describe('staleMemberLine', () => {
    // Names are joined by NON-BREAKING spaces, so a name is never split across lines ("G. / Miller"; whole-app check).
    test('a colleague\'s saved name is quoted (curly quotes, as the sentence\'s ’), and the member now shown is named', () => {
        assert.equal(staleMemberLine({ staleName: 'A. Leaver', fallbackName: 'B. Shown', ownName: 'C. Reader' }),
            '“A.\u00a0Leaver” is no longer in the roster — showing B.\u00a0Shown’s calendar. Choose a name from the list below.');
    });

    test('the reader\'s OWN name is said to them, not about them in quotes', () => {
        assert.equal(staleMemberLine({ staleName: 'C. Reader', fallbackName: 'B. Shown', ownName: 'C. Reader' }),
            'Your name is no longer in the roster — showing B.\u00a0Shown’s calendar. Choose a name from the list below.');
    });

    test('a first run shows nobody, so the line names nobody', () => {
        assert.equal(staleMemberLine({ staleName: 'A. Leaver', fallbackName: null }),
            '“A.\u00a0Leaver” is no longer in the roster. Choose a name from the list below.');
    });

    test('in Team View, where the picker is hidden, it says how to reach it', () => {
        assert.equal(staleMemberLine({ staleName: 'A. Leaver', fallbackName: 'B. Shown', inTeamView: true }),
            '“A.\u00a0Leaver” is no longer in the roster — showing B.\u00a0Shown’s calendar. Select 📅 Month, then choose a name from the list.');
    });

    test('signed out, no name is the reader\'s own', () => {
        assert.match(staleMemberLine({ staleName: 'A. Leaver', fallbackName: 'B. Shown', ownName: null }), /^“A\.\u00a0Leaver”/);
    });
});

// ── showFirstRunPrompt — whose name the first run asks for ──────────────────────────────────────
//
// Two readers meet the prompt (calendar-member.js → isFirstRun): a brand-new visitor, signed out, and a SIGNED-IN
// login with no roster row of its own (Other Staff, a hidden manager — owner, 1 Dec 2026). The second's name is
// not in the list, so "Choose your name" sent it looking for itself. Driven through the real prompt, in a real DOM.
describe('showFirstRunPrompt', () => {
    /** @type {HTMLElement} */ let display;
    /** @type {HTMLElement} */ let announcer;
    /** @type {HTMLElement} */ let header;
    /** What the announcer was given to say, in order. @type {string[]} */ let said;
    beforeEach(() => {
        session = null;
        const { document } = domFrom('<header class="header" data-member-name="A. Member"></header><main id="calendarDisplay"></main><div id="ariaAnnouncer"></div>');
        display = /** @type {HTMLElement} */ (document.getElementById('calendarDisplay'));
        announcer = /** @type {HTMLElement} */ (document.getElementById('ariaAnnouncer'));
        header = /** @type {HTMLElement} */ (document.querySelector('.header'));
        /** @type {any} */ (globalThis).document = document;
        said = [];
        /** @type {any} */ (globalThis).requestAnimationFrame = (/** @type {() => void} */ fn) => { fn(); said.push(announcer.textContent ?? ''); };
    });
    const heading = () => display.querySelector('h2')?.textContent;
    const body = () => display.querySelector('p')?.textContent;

    test('signed out, a new visitor is asked for their own name', () => {
        showFirstRunPrompt();
        assert.equal(heading(), 'Choose your name to see your shifts');
        assert.equal(body(), 'Pick your name from the list above, and your roster will appear.');
        assert.equal(announcer.textContent, 'Choose your name from the list above to see your shifts.');
        assert.equal(header.hasAttribute('data-member-name'), false, 'a real member\'s name was left on the print header');
    });

    // The first load alone draws three or four times, and every draw of a first run comes here.
    test('a redraw of the prompt already up is not said again; the prompt put back over something else is', () => {
        showFirstRunPrompt();
        showFirstRunPrompt();
        assert.equal(said.length, 1, 'the same words were read out twice in a second');
        display.innerHTML = '<table></table>';   // Team View, and back
        showFirstRunPrompt();
        assert.equal(said.length, 2);
        assert.equal(heading(), 'Choose your name to see your shifts');
    });

    test('signed in with no roster of its own, the login is asked whose roster to see — never for "your name"', () => {
        session = { name: 'Q. Example' };
        showFirstRunPrompt();
        assert.equal(heading(), 'Choose whose roster to see');
        assert.equal(body(), 'Your sign-in has no roster of its own. Pick a colleague from the list above to see their shifts.');
        assert.equal(announcer.textContent, 'Choose a colleague from the list above to see their shifts.');
        assert.doesNotMatch(display.innerHTML + announcer.textContent, /your name/i);
    });
});

// ── showStaleMemberBanner — only ITS line times out ───────────────────────
// The start-up roster check may already have written "Some roster details couldn't load — please tell the admin."
// into the banner, to stay until a reload. The stale line's 30 s timeout takes its own line away and hides the banner
// only when nothing else is left in it; an unconditional hide survived every test before this.
describe('showStaleMemberBanner', () => {
    /** A banner with real children, so `textContent` is what is left in it. */
    function fakeBanner() {
        /** @type {any[]} */ const kids = [];
        const classes = new Set();
        const banner = {
            kids, classList: { add: (/** @type {string} */ c) => classes.add(c), remove: (/** @type {string} */ c) => classes.delete(c), contains: (/** @type {string} */ c) => classes.has(c) },
            appendChild(/** @type {any} */ c) { c.parent = banner; kids.push(c); return c; },
            get textContent() { return kids.map(k => k.textContent).join(''); },
        };
        /** @type {any} */ (globalThis).document = {
            getElementById: (/** @type {string} */ id) => (id === 'errorBanner' ? banner : null),
            createElement: () => ({ textContent: '', remove() { kids.splice(kids.indexOf(this), 1); } }),
        };
        return banner;
    }

    test('a banner still holding the start-up warning stays visible when the stale line times out', (t) => {
        t.mock.timers.enable({ apis: ['setTimeout'] });
        const banner = fakeBanner();
        banner.appendChild({ textContent: 'Some roster details couldn’t load — please tell the admin.', remove() {} });
        banner.classList.add('visible');
        showStaleMemberBanner('A. Leaver', 'B. Shown');
        assert.equal(banner.kids.length, 2);
        t.mock.timers.tick(30_000);
        assert.equal(banner.kids.length, 1, 'the stale line did not time out');
        assert.ok(banner.classList.contains('visible'), 'the start-up warning was hidden with the stale line');
    });

    test('a banner holding only the stale line is hidden with it', (t) => {
        t.mock.timers.enable({ apis: ['setTimeout'] });
        const banner = fakeBanner();
        showStaleMemberBanner('A. Leaver', 'B. Shown');
        assert.ok(banner.classList.contains('visible'));
        assert.equal(banner.textContent, staleMemberLine({ staleName: 'A. Leaver', fallbackName: 'B. Shown' }));
        t.mock.timers.tick(30_000);
        assert.equal(banner.classList.contains('visible'), false);
    });

    test('it says what the page told it: the reader\'s own name, in Team View', (t) => {
        t.mock.timers.enable({ apis: ['setTimeout'] });
        const banner = fakeBanner();
        showStaleMemberBanner('C. Reader', 'B. Shown', true, 'C. Reader');
        assert.equal(banner.textContent, 'Your name is no longer in the roster — showing B.\u00a0Shown’s calendar. '
            + 'Select 📅 Month, then choose a name from the list.');
    });
});
