// @ts-check
// @lane unit
/**
 * login-overlay-card.test.mjs — the sign-in CARD as a member meets it: what it says, what it refuses, and what
 * it locks, driven through `initLoginOverlay` on the card's own markup (login-markup.js) in a real DOM
 * (test/fake-dom.mjs).
 * Run: node --experimental-test-module-mocks scripts/run-tests.mjs test/login-overlay-card.test.mjs   (part of test:unit)
 *
 * WHY A SECOND FILE. login-overlay.test.mjs drives the sign-in CORE through the real session.js, and its card block
 * is about one thing: a change of person while a sign-in is in flight. A mutation audit (Dec 2026) found most of
 * the card itself unguarded — the modal's dialog semantics, Escape and its guard, the Back link's guard, the
 * three-strike lock and its release, the status lines, the reset request, the Show button, a failed `onSuccess`.
 * Those are the card's own wiring, so here session.js is a RECORDER: each test says what the sign-in answers
 * (`answer`) and reads what the card was asked to do. Everything a member sees is read off the real DOM.
 *
 * Names are invented and added to the roster for the file's length (two Dispatchers), so no real colleague's
 * name is in a fixture.
 */
import { test, describe, beforeEach, afterEach, before, after, mock } from 'node:test';
import assert from 'node:assert/strict';
import { installMemoryStorage } from '../test-fixtures/memory-storage.mjs';
import { domFrom, installDom } from './fake-dom.mjs';

// ── session.js, recorded: what the card asked of the sign-in, and what the sign-in answers ──────────────────
/** What the next sign-in answers: signed in or not, and the code it leaves behind. */
let answer = { named: false, code: 'auth/invalid-credential' };
/** When set, every sign-in waits on it — how a test holds an attempt IN FLIGHT. @type {Promise<void>|null} */
let gate = null;
/** @type {{ name: string, password: string|undefined }[]} */ const signIns = [];
/** @type {string[]} */ const saved = [];
let lastCode = /** @type {string|null} */ (null);
let primes = 0;
mock.module('../session.js', { namedExports: {
    ensureNamedSession: async (/** @type {string} */ name, /** @type {any} */ opts) => {
        signIns.push({ name, password: opts?.password });
        if (gate) await gate;
        lastCode = answer.named ? null : answer.code;
        return answer.named;
    },
    saveSession: (/** @type {string} */ name) => { saved.push(name); return true; },
    clearSession: () => {},
    getSession: () => null,
    getFirebaseAuthError: () => lastCode,
    isTransientAuthError: (/** @type {string} */ c) => c === 'auth/network-request-failed',
    primeAuth: () => { primes++; },
    releasePushForEndingHold: () => {},
    signedInAs: () => false,
    AUTH_RESTORE_TIMEOUT_MS: 8000,
} });
// The reset request's endpoint, reached by a dynamic import of firebase-client.js.
/** @type {string[]} */ const resetRequests = [];
/** @type {(name: string) => Promise<void>} */ let resetImpl = async () => {};
/** @type {Array<{ name: string, code: string, password: string }>} */ const redeems = [];
/** @type {() => Promise<unknown>} */ let redeemImpl = async () => ({ ok: true });
mock.module('../firebase-client.js', { namedExports: {
    redeemRecoveryCode: async (/** @type {string} */ name, /** @type {string} */ code, /** @type {string} */ password) => {
        redeems.push({ name, code, password });
        return redeemImpl();
    },
    requestPasswordReset: async (/** @type {string} */ name) => { resetRequests.push(name); await resetImpl(name); },
} });
// overlay.js, recorded: the scroll lock is depth-counted and the focus trap is a cage when inline.
let locks = 0, unlocks = 0, held = 0;
/** @type {string[]} */ const trapped = [];
mock.module('../overlay.js', { namedExports: {
    holdPageBehind: () => { held++; return () => { held--; }; },
    lockBodyScroll: () => { locks++; }, unlockBodyScroll: () => { unlocks++; },
    trapFocus: (/** @type {any} */ _o, /** @type {any} */ e) => { trapped.push(e.key); },
    createLightbox: () => ({ open() {}, close() {} }),
} });
// The pickers' sheet: a trigger beside each select, as login-overlay.test.mjs stands it in — and what the card asked
// the sheet to do INSIDE the tap on a row, before the pick itself lands (`focusOnPick`), kept by the select's id.
/** @type {Record<string, ((value: string) => any)|undefined>} */ const inTheTap = {};
mock.module('../select-sheet.js', { namedExports: { enhanceSelect: (/** @type {HTMLSelectElement} */ select, /** @type {any} */ opts) => {
    inTheTap[select.id] = opts?.focusOnPick;
    const t = select.ownerDocument.createElement('button');
    t.type = 'button';
    t.id = `${select.id}Trigger`;
    select.parentNode?.insertBefore(t, select.nextSibling);
    const paint = () => { t.disabled = select.disabled; };
    paint();
    return paint;
} } });
let loginStartsCleared = 0, awaiting = 0;
mock.module('../perf-reporter.js', { namedExports: {
    markLoginStart: () => {}, clearLoginStart: () => { loginStartsCleared++; }, recordPageLatency: () => {},
    markAwaitingInput: () => { awaiting++; }, whenPageDrawn: (/** @type {() => void} */ fn) => fn(),
} });
let warmed = 0;
mock.module('../warm-connections.js', { namedExports: { warmSignInConnections: () => { warmed++; } } });

const { store } = installMemoryStorage();
const { initLoginOverlay, dismissLoginOverlay } = await import('../login-overlay.js');
const { teamMembers, getMembersForGrade } = await import('../roster-data.js');
const { serverError } = await import('../fetch-timeout.js');
const { PW_FORCE_PENDING_PREFIX } = await import('../storage-keys.js');

const GRADE = 'Dispatcher';
const A = 'Q. Examplar', B = 'Z. Samplewood';
const ROWS = [A, B].map(name => /** @type {any} */ ({ name, currentWeek: 1, rosterType: 'dispatcher', role: GRADE }));
const WRONG = 'Password not recognised — check it and try again. Forgotten it, or new here? Use the button below to ask the admin.';

/** @type {any} */ let savedWindow;
/** @type {(() => void)|null} */ let restoreDom = null;
/** The page's `window` as the card reads it: where Escape sends the member, and whether the pointer is fine. */
const win = { location: { href: 'start' }, pointerFine: false };
before(() => {
    teamMembers.unshift(...ROWS);
    mock.timers.enable({ apis: ['setTimeout'] });   // the status lines and the 30-second lock, on a clock the test turns
    savedWindow = /** @type {any} */ (globalThis).window;
});
after(() => {
    for (const r of ROWS) teamMembers.splice(teamMembers.indexOf(r), 1);
    mock.timers.reset();
    restoreDom?.();
    /** @type {any} */ (globalThis).window = savedWindow;
});
/** Everything the card said to the console while a test ran — heard as well as printed (`afterEach`). @type {string[]} */
const said = [];
const CONSOLE = /** @type {const} */ (['log', 'info', 'debug', 'warn', 'error']);
/** @type {Record<string, any>} */ const realConsole = {};
const sayable = (/** @type {any} */ a) => { try { return a instanceof Error ? `${a.message} ${a.stack}` : typeof a === 'string' ? a : JSON.stringify(a); } catch { return String(a); } };
// A PASSWORD IS NEVER KEPT AND NEVER LOGGED, on any path through the card: whatever a test typed and sent is looked
// for afterwards in this device's storage and in everything written to the console. The card stores two things — the
// grade last used and the set-password marker — and a third key holding what was typed would be read by the next
// person at a shared PC.
afterEach(() => {
    for (const m of CONSOLE) console[m] = realConsole[m];
    const kept = [...store.entries()].map(([k, v]) => `${k}=${v}`);
    for (const pw of new Set(signIns.map(a => String(a.password ?? '')).filter(p => p.trim()))) {
        assert.deepEqual(kept.filter(entry => entry.includes(pw)), [], 'a typed password was kept in this device\'s storage');
        assert.deepEqual(said.filter(line => line.includes(pw)), [], 'a typed password was written to the console');
    }
});
beforeEach(() => {
    said.length = 0;
    for (const m of CONSOLE) { realConsole[m] = console[m]; console[m] = (/** @type {any[]} */ ...a) => { said.push(a.map(sayable).join(' ')); realConsole[m](...a); }; }
    answer = { named: false, code: 'auth/invalid-credential' }; gate = null; lastCode = null;
    signIns.length = 0; saved.length = 0; resetRequests.length = 0; trapped.length = 0;
    resetImpl = async () => {}; redeemImpl = async () => ({ ok: true }); redeems.length = 0;
    locks = 0; unlocks = 0; held = 0; primes = 0; loginStartsCleared = 0; awaiting = 0; warmed = 0;
    win.location.href = 'start'; win.pointerFine = false;
    store.clear();
});

/**
 * Mount a fresh card, modal unless `host` is asked for, and hand back its controls.
 * @param {{ inline?: boolean, presetName?: string, pageLabel?: string, onSuccess?: (n: string) => any,
 *   alternative?: any, about?: any, notice?: string }} [o]
 */
function mount({ inline = false, presetName = '', pageLabel = 'Admin', onSuccess = () => {}, alternative = null, about = null, notice = '' } = {}) {
    restoreDom?.();
    const { document, window } = domFrom('<main id="cardHost"></main>');
    restoreDom = installDom(document, window);
    /** @type {any} */ (globalThis).window = { location: win.location,
        matchMedia: (/** @type {string} */ q) => ({ matches: q === '(pointer: fine)' && win.pointerFine }) };
    initLoginOverlay({ pageLabel, onSuccess, host: inline ? document.getElementById('cardHost') : null, presetName, alternative, about, notice });
    const overlay = /** @type {HTMLElement} */ (document.getElementById('loginOverlay'));
    const $ = (/** @type {string} */ sel) => /** @type {any} */ (overlay.querySelector(sel));
    return {
        document, overlay, $,
        grade: $('#loginGrade'), name: $('#loginName'), password: $('#loginPassword'), toggle: $('#loginPwToggle'),
        /** Where the caret is, by the control's id — an id, because a failed comparison of two DOM nodes spends minutes
         *  printing both trees before it names the test. */
        caret: () => document.activeElement?.id ?? null,
        submit: $('#loginSubmit'), error: $('#loginError'), status: $('#loginStatus'),
        reset: $('#loginResetRequest'), resetStatus: $('#loginResetStatus'), back: $('.login-back'),
        gradeTrigger: () => $('#loginGradeTrigger'), nameTrigger: () => $('#loginNameTrigger'),
        active: () => document.activeElement,
        send: () => $('#loginForm').dispatchEvent(new Event('submit', { cancelable: true })),
        /** Press a key on the card. @param {string} key @returns {boolean} whether the default was prevented */
        key: (key) => { const e = new Event('keydown', { cancelable: true, bubbles: true }); Object.assign(e, { key }); overlay.dispatchEvent(e); return e.defaultPrevented; },
        /** Click the back link (or the caller's alternative). @returns {boolean} whether it was prevented */
        clickBack: () => { const e = new Event('click', { cancelable: true, bubbles: true }); $('.login-back').dispatchEvent(e); return e.defaultPrevented; },
        pick: (/** @type {string} */ name) => { $('#loginName').value = name; $('#loginName').dispatchEvent(new Event('change')); },
    };
}
/** Let promise jobs and a few `setImmediate` turns run, the mocked clock standing still. */
const turns = async (n = 30) => { for (let i = 0; i < n; i++) await new Promise(r => setImmediate(r)); };
/** Wait — by the real clock, the test's setTimeout being mocked — until `ok()`, or two seconds. A dynamic import
 *  settles off the job queue, so no count of turns is enough on a slow machine. @param {() => boolean} ok */
async function until(ok) { const end = Date.now() + 2000; while (!ok() && Date.now() < end) await new Promise(r => setImmediate(r)); }
/** Hold every sign-in open until the returned function is called. */
function hold() {
    /** @type {() => void} */ let open = () => {};
    gate = new Promise(r => { open = () => { gate = null; r(); }; });
    return () => open();
}
/** Type a password and send it, and let the attempt settle. @param {ReturnType<typeof mount>} card @param {string} pw */
async function attempt(card, pw) { card.password.value = pw; card.send(); await turns(); }

describe('the modal card and the inline card', () => {
    test('modal: a dialog named for the page, shown, with the page\'s scroll locked — inline: none of that', () => {
        const modal = mount({ pageLabel: 'Operations' });
        assert.equal(modal.overlay.getAttribute('role'), 'dialog');
        assert.equal(modal.overlay.getAttribute('aria-modal'), 'true');
        assert.equal(modal.overlay.getAttribute('aria-label'), 'Sign in to Operations');
        assert.equal(modal.overlay.classList.contains('visible'), true, 'the card was mounted but never shown');
        assert.equal(locks, 1, 'the page behind a modal card scrolled under it');
        assert.equal(held, 1, 'a screen reader could still read the page behind a modal card');
        const inline = mount({ inline: true });
        assert.equal(inline.overlay.getAttribute('role') ?? null, null, 'an inline card is no dialog — and no landmark: the slot it stands in is the page\'s main part (calendar-lock-slot.js)');
        assert.equal(inline.overlay.hasAttribute('aria-modal'), false);
        assert.equal(inline.overlay.classList.contains('visible'), true);
        assert.equal(inline.overlay.classList.contains('login-overlay--inline'), true, 'dismissLoginOverlay reads this to leave the page\'s scroll lock alone');
        assert.equal(locks, 1, 'an inline card locked the page it sits in');
        assert.equal(held, 1, 'an inline card put the page it is part of out of reach');
    });

    test('signed in: the modal card goes, and the page behind it can be reached again', () => {
        mount();
        assert.equal(held, 1, 'premise');
        dismissLoginOverlay();
        assert.equal(held, 0, 'the page the member has just signed in to is dead to every tap');
    });

    test('a second mount is refused: one card, never two', () => {
        const card = mount();
        initLoginOverlay({ pageLabel: 'Admin', onSuccess: () => {} });
        assert.equal(card.document.querySelectorAll('#loginOverlay').length, 1);
        assert.equal(locks, 1, 'the refused mount took a second scroll lock');
    });

    test('mounting starts the sign-in\'s warm-up and stops the page\'s speed sample', () => {
        mount();
        assert.equal(primes, 1, 'Firebase Auth was not primed while the member types');
        assert.equal(awaiting, 1, 'the page\'s speed sample went on timing a person reading the card');
    });

    // The page's own preconnects have lapsed by the time a grade, a name and a password are chosen: the connections to
    // Google are opened again as the member reaches the last two steps, so the tap pays only for the sign-in.
    test('choosing a name, and reaching the password box, each warm the connections the sign-in will use', () => {
        store.set('myb_login_grade', GRADE);
        const card = mount();   // the grade remembered, nobody named: the caret starts on the name
        assert.equal(warmed, 0, 'premise: nothing warmed by the mount alone');
        card.name.value = B; card.name.dispatchEvent(new Event('change'));   // …which moves the caret to the password box
        assert.equal(warmed, 2, 'the name and the password box did not each warm the sign-in\'s connections');
    });

    // WHY THE CARD IS UP — a session this device signed out, a signal that dropped. Written once the card has been
    // DRAWN, never with it: a live region made with its words in it is read by no screen reader.
    test('the card says why it is up — in its status line, after it is drawn', () => {
        const card = mount({ presetName: A, notice: 'You’ve been signed out on this device. Sign in again to carry on.' });
        const line = card.$('#loginNotice');
        assert.equal(line.getAttribute('role'), 'status', 'premise: the notice is a live region');
        assert.equal(line.textContent, '', 'the line was made with its words in it, so nobody hears them');
        mock.timers.tick(0);
        assert.equal(line.textContent, 'You’ve been signed out on this device. Sign in again to carry on.');
        assert.equal(mount({ presetName: A }).$('#loginNotice').textContent, '', 'a card with nothing to say said something');
    });

    test('Escape on the modal card goes back to the calendar; every other key goes to the focus trap', () => {
        const card = mount();
        card.key('Tab');
        assert.deepEqual(trapped, ['Tab'], 'Tab was not trapped inside the modal card');
        card.key('Escape');
        assert.equal(win.location.href, './', 'Escape did not go back to the calendar');
        assert.deepEqual(trapped, ['Tab'], 'Escape was handed to the trap as well');
    });

    test('…but not while a sign-in is in flight: leaving then strands the member half signed in', async () => {
        const card = mount({ presetName: A });
        const release = hold();
        card.password.value = 'anything-9';
        card.send();
        card.key('Escape');
        assert.equal(win.location.href, 'start', 'Escape left the page under a sign-in in flight');
        assert.equal(card.clickBack(), true, 'the Back link was followed under a sign-in in flight');
        release();
        await turns();
        assert.equal(card.clickBack(), false, 'the Back link stayed dead after the attempt settled');
    });

    test('inline: no Escape, no trap — the drawer and the page must stay reachable around it', () => {
        const card = mount({ inline: true });
        card.key('Tab');
        card.key('Escape');
        assert.deepEqual(trapped, [], 'an inline card trapped focus');
        assert.equal(win.location.href, 'start', 'Escape reloaded the page under the card');
    });

    test('the caller\'s alternative replaces the Back link: its words, its hint, and its action — never mid-sign-in', async () => {
        let chosen = 0;
        const card = mount({ inline: true, presetName: A, alternative: { label: '← Back to the roster', hint: 'Or sign in as yourself.', onSelect: () => { chosen++; } } });
        assert.equal(card.$('#loginAlternative').textContent, '← Back to the roster');
        assert.equal(card.$('#loginAlternativeHint').textContent, 'Or sign in as yourself.');
        const release = hold();
        card.password.value = 'anything-9';
        card.send();
        card.clickBack();
        assert.equal(chosen, 0, 'the card was switched under a sign-in in flight');
        release();
        await turns();
        card.clickBack();
        assert.equal(chosen, 1, 'the alternative did nothing');
    });

    // The no-connection card (page-session.js) says "press Try again" and put it at the foot, under a focused password box:
    // on a phone the keyboard stood over the one button that helps.
    test('a LEAD alternative stands before the form, takes the focus, keeps the Back link, and never acts mid-sign-in', async () => {
        let chosen = 0;
        const card = mount({ presetName: A, alternative: { label: 'Try again', lead: true, onSelect: () => { chosen++; } } });
        const html = document.getElementById('loginOverlay').innerHTML;
        assert.equal(card.$('#loginAlternative').textContent, 'Try again');
        assert.ok(html.indexOf('id="loginAlternative"') < html.indexOf('id="loginForm"'), 'Try again is below the password again');
        assert.match(html, /←<\/span> Back to calendar/, 'the way back went with it');
        assert.equal(document.activeElement, card.$('#loginAlternative'), 'the focus went to the password box');
        const release = hold();
        card.password.value = 'anything-9';
        card.send();
        card.$('#loginAlternative').click();
        assert.equal(chosen, 0, 'the page was reloaded under a sign-in in flight');
        release();
        await turns();
        card.$('#loginAlternative').click();
        assert.equal(chosen, 1, 'Try again did nothing');
        assert.equal(win.location.href, 'start');
        card.clickBack();
        assert.equal(chosen, 1, 'the Back link tried again too');
    });

    test('a page\'s explanation: each line its own paragraph, a link only within the app, and the footnote', () => {
        const card = mount({ about: { lines: ['What this page is.', 'Who it is for.'], link: { href: './paycalc-guide.html', label: 'Read the guide' }, footnote: 'A footnote.' } });
        const lines = [...card.$('#loginAbout').querySelectorAll('p.login-about-line')].map(p => p.textContent);
        assert.deepEqual(lines, ['What this page is.', 'Who it is for.']);
        assert.equal(card.$('.login-about-link').getAttribute('href'), './paycalc-guide.html');
        assert.equal(card.$('.login-about-link').textContent, 'Read the guide');
        assert.equal(card.$('#loginFootnote').textContent, 'A footnote.');
        assert.equal(card.overlay.getAttribute('aria-describedby'), 'loginAbout', 'the dialog is not described by its explanation');
        const off = mount({ about: { lines: ['x'], link: { href: 'https://example.com/', label: 'Away' } } });
        assert.equal(!!off.$('.login-about-link'), false, 'a link off the app was drawn on the way in');
    });

    test('the explanation\'s link is dead while a sign-in is in flight, and says so', async () => {
        const card = mount({ presetName: A, about: { lines: ['x'], link: { href: './fip-guide.html', label: 'Guide' } } });
        const link = card.$('.login-about-link');
        const release = hold();
        card.password.value = 'anything-9';
        card.send();
        assert.equal(link.getAttribute('aria-disabled'), 'true');
        const e = new Event('click', { cancelable: true });
        link.dispatchEvent(e);
        assert.equal(e.defaultPrevented, true, 'the guide opened under a sign-in in flight');
        release();
        await turns();
        assert.equal(link.hasAttribute('aria-disabled'), false, 'the link stayed marked dead after the attempt');
        const later = new Event('click', { cancelable: true });
        link.dispatchEvent(later);
        assert.equal(later.defaultPrevented, false, 'the guide would not open once the attempt had answered');
        assert.equal(card.back.classList.contains('login-back--busy'), false, 'the Back link stayed busy after the attempt');
        assert.equal(card.back.hasAttribute('aria-disabled'), false);
    });
});

describe('where the caret starts', () => {
    test('preset to a member: the password box, the one thing only they can do', () => {
        const card = mount({ presetName: A });
        assert.equal(card.grade.value, GRADE);
        assert.equal(card.name.value, A);
        assert.equal(card.caret(), 'loginPassword');
    });

    test('a remembered grade: the name; nothing remembered: the grade', () => {
        store.set('myb_login_grade', GRADE);
        const remembered = mount();
        assert.equal(remembered.grade.value, GRADE);
        assert.equal(remembered.caret(), 'loginNameTrigger', 'a returning member was not taken to their name');
        store.clear();
        const fresh = mount();
        assert.equal(fresh.caret(), 'loginGradeTrigger');
    });

    test('inline on a phone the caret is left alone; with a real pointer it starts on the form', () => {
        const phone = mount({ inline: true, presetName: A });
        assert.notEqual(phone.caret(), 'loginPassword', 'a phone\'s keyboard was thrown up over a card not yet read');
        win.pointerFine = true;
        const desk = mount({ inline: true, presetName: A });
        assert.equal(desk.caret(), 'loginPassword');
    });
});

describe('what a sign-in that cannot start says', () => {
    test('no grade, no name, or a blank password: a line, the caret where it is missing, and nothing sent', async () => {
        const card = mount();
        await attempt(card, 'anything-9');
        assert.equal(card.error.textContent, 'Choose your grade first.');
        assert.equal(card.error.classList.contains('visible'), true);
        const named = mount({ presetName: A });
        await attempt(named, '   ');
        assert.equal(named.error.textContent, 'Enter your password.');
        assert.equal(named.caret(), 'loginPassword', 'the caret was not sent to the empty password');
        assert.deepEqual(signIns, [], 'a sign-in went out without everything it needs');
    });

    test('a new grade offers that grade\'s names alone, with the caret on them; no grade offers none', () => {
        const names = (/** @type {any} */ card) => [...card.name.options].map((/** @type {any} */ o) => o.value).filter(Boolean);
        const card = mount({ presetName: A });
        assert.ok(names(card).includes(A), 'premise: the Dispatchers are listed');
        card.grade.value = 'CEA';
        card.grade.dispatchEvent(new Event('change'));
        assert.deepEqual(names(card), getMembersForGrade('CEA').map((/** @type {any} */ m) => m.name), 'the last grade\'s names were left in the list');
        assert.equal(card.caret(), 'loginNameTrigger', 'the caret was not taken on to the name');
        card.grade.value = '';
        card.grade.dispatchEvent(new Event('change'));
        assert.deepEqual(names(card), []);
        assert.equal(card.name.disabled, true, 'an empty name list was offered');
    });

    test('a new grade empties the name and the password', () => {
        const card = mount({ presetName: A });
        card.password.value = 'typed-for-A';
        card.grade.value = 'CEA';
        card.grade.dispatchEvent(new Event('change'));
        assert.equal(card.password.value, '', 'A\'s password stayed in a card now on another grade');
        assert.equal(card.name.value, '', 'A stayed chosen under another grade');
    });
});

// WHAT ONE PERSON TYPED IS NEVER SENT AS ANOTHER. On a phone the box is emptied and focused inside the tap on a name,
// because the pick itself lands after the sheet has closed — and by then the next person may have started typing.
describe('a password box belongs to the name above it', () => {
    test('choosing another name empties it, and puts the caret in it', () => {
        const card = mount({ presetName: A });
        card.password.value = 'typed-for-A';
        card.pick(B);
        assert.equal(card.password.value, '', 'A\'s password was left under B\'s name');
        assert.equal(card.caret(), 'loginPassword');
    });

    test('the tap on another name empties it at once, and what is typed before the pick lands is kept', () => {
        const card = mount({ presetName: A });
        card.password.value = 'typed-for-A';
        assert.equal(inTheTap.loginName?.(B)?.id, 'loginPassword', 'the tap hands the sheet the box to focus');
        assert.equal(card.password.value, '', 'A\'s password was still there when B\'s keyboard came up');
        card.password.value = 'typed-by-B';
        card.pick(B);
        assert.equal(card.password.value, 'typed-by-B', 'the pick landing wiped what B had already typed');
        card.pick(A);
        assert.equal(card.password.value, '', '…and the next change of person empties it as usual');
    });

    test('a tap on the name already chosen empties nothing', () => {
        const card = mount({ presetName: A });
        card.password.value = 'typed-for-A';
        inTheTap.loginName?.(A);
        assert.equal(card.password.value, 'typed-for-A');
        assert.equal(inTheTap.loginName?.(''), null, 'the placeholder row focuses nothing');
    });
});

describe('the Show button', () => {
    test('shows and masks the password, and names what it will do', () => {
        const card = mount({ presetName: A });
        assert.equal(card.password.type, 'password', 'premise: masked at mount');
        card.toggle.dispatchEvent(new Event('click'));
        assert.equal(card.password.type, 'text');
        assert.equal(card.toggle.textContent, 'Hide');
        assert.equal(card.toggle.getAttribute('aria-label'), 'Hide password');
        assert.equal(card.caret(), 'loginPassword', 'the member was taken out of the box they were typing in');
        card.toggle.dispatchEvent(new Event('click'));
        assert.equal(card.password.type, 'password');
        assert.equal(card.toggle.textContent, 'Show');
        assert.equal(card.toggle.getAttribute('aria-label'), 'Show password');
    });

    test('a change of person masks it again: a secret shown for one colleague is not left showing for the next', () => {
        const card = mount({ presetName: A });
        card.toggle.dispatchEvent(new Event('click'));
        card.pick(B);
        assert.equal(card.password.type, 'password');
        assert.equal(card.toggle.textContent, 'Show');
    });
});

describe('while a sign-in is out, the card says it is working', () => {
    test('the status line moves on at 1.5 and 4 seconds, and is gone once the attempt answers', async () => {
        const card = mount({ presetName: A });
        const release = hold();
        card.password.value = 'anything-9';
        card.send();
        assert.equal(card.status.textContent, 'Checking your sign-in…');
        assert.equal(card.status.classList.contains('visible'), true);
        mock.timers.tick(1499);
        assert.equal(card.status.textContent, 'Checking your sign-in…', 'the second line came early');
        mock.timers.tick(1);
        assert.equal(card.status.textContent, 'Still checking — almost there…');
        mock.timers.tick(2500);
        assert.equal(card.status.textContent, 'Still working — this can happen after an app update or on weak signal.');
        release();
        await turns();
        assert.equal(card.status.textContent, '', 'a progress line was left under a settled attempt');
        assert.equal(card.status.classList.contains('visible'), false);
        mock.timers.tick(10_000);
        assert.equal(card.status.textContent, '', 'a progress timer outlived its attempt');
    });

    test('the attempt sends the member\'s name and the password exactly as typed', async () => {
        const card = mount({ presetName: A });
        await attempt(card, '  MixedCase 9 ');
        assert.deepEqual(signIns, [{ name: A, password: '  MixedCase 9 ' }]);
    });

    // A PRESET NAME IS SET IN CODE and raises no change event, so the hidden username box — what the password manager
    // files the password under — is written as the attempt starts; and the grade is remembered for the next visit.
    test('…files it under their name for the password manager, and remembers the grade for next time', async () => {
        const card = mount({ presetName: A });
        assert.equal(store.get('myb_login_grade'), undefined, 'premise: no grade remembered yet');
        await attempt(card, 'anything-9');
        assert.equal(card.$('#loginUsername').value, A, 'the password manager was shown a password under nobody\'s name');
        assert.equal(store.get('myb_login_grade'), GRADE, 'a returning member is asked for their grade again');
        card.pick(B);
        assert.equal(card.$('#loginUsername').value, B, 'the next person\'s password would be filed under the last one\'s name');
    });
});

describe('the wrong-password lock — three strikes, thirty seconds, one person', () => {
    test('the first wrong password: the line, the password emptied for the retry, the caret back in it — no reset push yet', async () => {
        const card = mount({ presetName: A });
        card.submit.focus();
        await attempt(card, 'wrong-1');
        assert.equal(card.error.textContent, WRONG);
        assert.equal(card.error.classList.contains('visible'), true);
        assert.equal(card.password.value, '', 'the wrong password was left for the member to edit');
        assert.equal(card.password.getAttribute('aria-invalid'), 'true', 'the box at fault does not say so to a screen reader');
        assert.equal(card.caret(), 'loginPassword');
        assert.equal(card.submit.textContent, 'Sign in →');
        assert.equal(card.submit.disabled, false);
        assert.equal(card.reset.classList.contains('login-reset-request--prompted'), false, 'one mistype pushed a reset');
        assert.equal(loginStartsCleared, 1, 'a failed sign-in left its timer to be logged by a later load');
    });

    test('the second raises the reset link; the third locks the button for thirty seconds', async () => {
        const card = mount({ presetName: A });
        await attempt(card, 'wrong-1');
        await attempt(card, 'wrong-2');
        assert.equal(card.reset.classList.contains('login-reset-request--prompted'), true, 'a stuck member was not pointed at a reset');
        assert.equal(card.submit.disabled, false, 'locked after two');
        await attempt(card, 'wrong-3');
        assert.equal(card.submit.textContent, 'Try again in 30 seconds');
        assert.equal(card.submit.disabled, true);
        assert.equal(card.error.textContent, WRONG, 'the lock hid why');
        assert.equal(card.password.value, '');
        await attempt(card, 'wrong-4');
        assert.equal(signIns.length, 3, 'a sign-in went out inside the lock');
        // THE LOCK STOPS A FOURTH TRY, NOT THE WAY OUT: Back and Escape are dead only while a sign-in is in flight, and
        // a guard keyed on the disabled button would hold a locked-out member on the card for the thirty seconds.
        assert.equal(card.submit.disabled, true, 'premise: still locked');
        assert.equal(card.clickBack(), false, 'a locked-out member could not go back to the calendar');
        card.key('Escape');
        assert.equal(win.location.href, './', '…nor leave by Escape');
    });

    test('the lock lifts at thirty seconds, and the member starts a fresh streak', async () => {
        const card = mount({ presetName: A });
        for (const pw of ['w1', 'w2', 'w3']) await attempt(card, pw);
        mock.timers.tick(29_999);
        assert.equal(card.submit.disabled, true, 'the lock lifted early');
        mock.timers.tick(1);
        assert.equal(card.submit.disabled, false, 'the lock never lifted');
        assert.equal(card.submit.textContent, 'Sign in →');
        await attempt(card, 'w4');
        assert.equal(card.submit.disabled, false, 'one wrong password after the lock locked them again');
        assert.equal(signIns.length, 4);
    });

    test('the streak is each person\'s own: a colleague after two failures starts at one', async () => {
        const card = mount({ presetName: A });
        await attempt(card, 'a-1');
        await attempt(card, 'a-2');
        card.pick(B);
        assert.equal(card.reset.classList.contains('login-reset-request--prompted'), false, 'A\'s reset push was left on B');
        await attempt(card, 'b-1');
        assert.equal(card.reset.classList.contains('login-reset-request--prompted'), false, 'B\'s first mistype counted as A\'s third');
        await attempt(card, 'b-2');
        await attempt(card, 'b-3');
        assert.equal(card.submit.textContent, 'Try again in 30 seconds', 'B\'s three failures did not lock B');
    });

    test('one person\'s lock lifting takes nothing from the next: their streak stands, and so does their sign-in in flight', async () => {
        const card = mount({ presetName: A });
        for (const pw of ['a-1', 'a-2', 'a-3']) await attempt(card, pw);
        card.pick(B);
        await attempt(card, 'b-1');
        await attempt(card, 'b-2');
        mock.timers.tick(10_000);   // so that A's lock lifts well before the app would end B's own attempt
        const release = hold();
        card.password.value = 'b-3';
        card.send();
        mock.timers.tick(20_000);   // A's lock lifts
        assert.equal(card.submit.disabled, true, 'A\'s lock lifting woke the button under B\'s sign-in');
        release();
        await turns();
        assert.equal(card.submit.textContent, 'Try again in 30 seconds', 'A\'s lock lifting wiped B\'s two failures');
    });

    test('a connection failure is not a wrong password: the password stays, nothing is counted, no lock', async () => {
        answer = { named: false, code: 'auth/network-request-failed' };
        const card = mount({ presetName: A });
        for (let i = 0; i < 3; i++) await attempt(card, 'their-right-password');
        assert.equal(card.error.textContent, 'Couldn’t reach sign-in — check your connection and try again.');
        assert.equal(card.password.value, 'their-right-password', 'a password that was never refused was thrown away');
        assert.equal(card.password.hasAttribute('aria-invalid'), false, 'weak signal called the password wrong');
        assert.equal(card.submit.disabled, false, 'weak signal locked the member out');
        assert.equal(card.reset.classList.contains('login-reset-request--prompted'), false, 'a reset was pushed for weak signal');
    });

    // A DISABLED BUTTON LETS GO OF THE KEYBOARD (a browser moves focus to the page), so a keyboard user who pressed
    // Sign in would be left nowhere when the attempt fails for a reason no retyping fixes. The fake DOM keeps focus
    // on a disabled control, so the test lets go of it the way a browser does.
    test('…and the keyboard goes back to the button it was pressed on — unless the member has moved on meanwhile', async () => {
        answer = { named: false, code: 'auth/network-request-failed' };
        const card = mount({ presetName: A });
        card.submit.focus();
        let release = hold();
        card.password.value = 'their-right-password';
        card.send();
        assert.equal(card.submit.disabled, true, 'premise: the button is disabled while the sign-in is out');
        /** @type {any} */ (card.document).activeElement = null;
        assert.equal(card.caret(), '', 'premise: focus has dropped to the page');
        release();
        await turns();
        assert.equal(card.caret(), 'loginSubmit', 'a keyboard user was left at the top of the page after a failed sign-in');

        release = hold();
        card.send();
        card.toggle.focus();   // gone on to something else while it worked
        release();
        await turns();
        assert.equal(card.caret(), 'loginPwToggle', 'focus was pulled away from where the member had gone');
    });
});

describe('a sign-in that works', () => {
    test('the card says it is opening the page, saves the session, sets the password step\'s marker, and runs the page', async () => {
        /** @type {string[]} */ const opened = [];
        /** @type {string|null} */ let markerAtOpen = null;
        answer = { named: true, code: '' };
        const card = mount({ presetName: A, pageLabel: 'Settings', onSuccess: (n) => { opened.push(n); markerAtOpen = store.get(PW_FORCE_PENDING_PREFIX + n) ?? null; return new Promise(() => {}); } });
        await attempt(card, 'their-right-password');
        assert.equal(card.submit.textContent, 'Signed in — opening Settings…');
        assert.deepEqual(saved, [A]);
        assert.deepEqual(opened, [A]);
        assert.equal(markerAtOpen, '1', 'the page opened with no set-password marker');
        assert.equal(card.status.textContent, '', 'the progress line was left under "Signed in"');
    });

    test('a page that fails to open after the sign-in gives the member the button back, and says so', async () => {
        answer = { named: true, code: '' };
        const card = mount({ presetName: A, onSuccess: async () => { throw new Error('the page broke'); } });
        await attempt(card, 'their-right-password');
        assert.equal(card.error.textContent, 'Signed in, but the page couldn’t open — try again.');
        assert.equal(card.error.classList.contains('visible'), true);
        assert.equal(card.submit.disabled, false, 'the button was stranded on "Signed in — opening…"');
        assert.equal(card.submit.textContent, 'Sign in →');
        assert.equal(loginStartsCleared, 1, 'the login timer was left to log an inflated time');
    });

    test('a success clears the wrong-password streak: two more failures after it do not lock', async () => {
        const card = mount({ presetName: A, onSuccess: async () => { throw new Error('stay on the card'); } });
        await attempt(card, 'w1');
        await attempt(card, 'w2');
        answer = { named: true, code: '' };
        await attempt(card, 'right');
        assert.equal(card.reset.classList.contains('login-reset-request--prompted'), false, 'the reset push outlived a success');
        answer = { named: false, code: 'auth/invalid-credential' };
        await attempt(card, 'w3');
        assert.equal(card.submit.disabled, false, 'a failure after a success was counted as a third strike');
    });
});

describe('the reset request', () => {
    const SENT = /^Request sent\. The admin will give you a code to use here, or set your password back to your surname in lowercase/;
    const click = (/** @type {any} */ card) => card.reset.dispatchEvent(new Event('click'));
    /** The send goes through a dynamic import, so wait on the control coming back, not on a fixed count of turns.
     *  @param {any} card */
    const answered = async (card) => { await until(() => !card.reset.disabled && card.reset.textContent !== 'Sending…'); await turns(); };

    test('with no name chosen it asks for one, and files nothing', async () => {
        const card = mount();
        click(card);
        await turns();
        assert.equal(card.resetStatus.textContent, 'Choose your name first.');
        assert.equal(card.resetStatus.className, 'login-receipt login-receipt--fail');
        assert.deepEqual(resetRequests, []);
    });

    test('for the member named, it files one request, puts the button away and says what happens next', async () => {
        const card = mount({ presetName: A });
        click(card);
        await answered(card);
        assert.deepEqual(resetRequests, [A]);
        assert.match(card.resetStatus.textContent, SENT);
        assert.equal(card.resetStatus.className, 'login-receipt login-receipt--ok');
        assert.equal(card.reset.hidden, true, 'a filed request left a button to file it again');
        assert.equal(card.reset.disabled, false, 'the button behind `hidden` was left dead for a later failure to re-reveal');
    });

    test('…and the keyboard, if it was on that button, goes on to the password box — a hidden button cannot keep it', async () => {
        const card = mount({ presetName: A });
        card.reset.focus();
        assert.equal(card.caret(), 'loginResetRequest', 'premise: the keyboard is on the request button');
        click(card);
        await answered(card);
        assert.equal(card.reset.hidden, true, 'premise: the request was filed and the button put away');
        assert.equal(card.caret(), 'loginPassword', 'the keyboard was left on a button that is no longer on screen');
    });

    test('a refusal says why, and the button comes back', async () => {
        resetImpl = async () => { throw new Error('Server responded 404: {"error":"Unknown member"}'); };
        const card = mount({ presetName: A });
        click(card);
        await answered(card);
        assert.equal(card.resetStatus.textContent, 'Your name isn’t on the app’s list for reset requests yet — contact the admin directly.');
        assert.equal(card.resetStatus.className, 'login-receipt login-receipt--fail');
        assert.equal(card.reset.hidden, false);
        assert.equal(card.reset.disabled, false);
    });

    for (const [answers, refuse] of /** @type {const} */ ([['a receipt', false], ['a refusal', true]])) {
        test(`${answers} that lands after the card has moved to somebody else is not written under their name`, async () => {
            /** @type {() => void} */ let land = () => {};
            resetImpl = () => new Promise((yes, no) => { land = () => (refuse ? no(new Error('Server responded 404: {}')) : yes()); });
            const card = mount({ presetName: A });
            click(card);
            await until(() => resetRequests.length > 0);
            assert.deepEqual(resetRequests, [A], 'premise: the request is out');
            card.pick(B);
            land();
            await turns();
            assert.equal(card.resetStatus.textContent, '', 'B was told the answer to what A had filed');
            assert.equal(card.reset.hidden, false);
        });
    }
});

// The card's other face (login-code.js); its page's own story is e2e/auth-code.spec.js.
describe('a one-time code whose outcome is not known', () => {
    const PW = 'a password of my own', CODE = 'J7KM-42PX-QT';
    const lost = async () => { throw new TypeError('Failed to fetch'); };
    const notThatCode = async () => { throw serverError(403, JSON.stringify({ error: 'x', reason: 'code' })); };
    function codeCard() {
        const card = mount({ presetName: A });
        const code = card.$('#loginCode'), next = card.$('#loginNewPw'), confirm = card.$('#loginConfirmPw');
        card.$('#loginUseCode').dispatchEvent(new Event('click', { bubbles: true }));
        code.value = CODE; next.value = confirm.value = PW;
        return { ...card, code, next, confirm, codeError: card.$('#loginCodeError'), face: () => card.$('#loginCard').dataset.mode ?? 'password',
            redeem: async (/** @type {number} how many calls have been answered by then */ n) => { card.$('#loginCodeForm').dispatchEvent(new Event('submit', { cancelable: true })); await until(() => redeems.length >= n); await turns(60); } };
    }

    test('refused, but the sign-in that would tell got no answer either: still not known, and never called a dead code or a new password', async () => {
        const card = codeCard();
        redeemImpl = lost;
        await card.redeem(1);
        assert.match(card.codeError.textContent, /couldn’t confirm whether your password changed/);
        redeemImpl = notThatCode; answer = { named: false, code: 'auth/network-request-failed' };
        await card.redeem(2);
        assert.deepEqual(signIns.map(s => s.password), [PW], 'it looked');
        assert.equal(card.face(), 'code');
        assert.match(card.codeError.textContent, /couldn’t confirm whether your password changed/, 'the code may well have worked');
        assert.deepEqual([card.code.value, card.next.value, card.confirm.value], [CODE, PW, PW]);
        assert.equal(card.resetStatus.textContent, '', '"your new password is set" is not known either');
        answer = { named: true, code: '' };
        await card.redeem(3);
        assert.deepEqual(saved, [A], 'asked again with a signal, it is still remembered, and lets them in');
    });

    test('refused, and so is the sign-in: the code was wrong, and nothing of the look is left on the password\'s face', async () => {
        const card = codeCard();
        redeemImpl = lost;
        await card.redeem(1);
        redeemImpl = notThatCode;
        card.next.value = card.confirm.value = `${PW}, or another`;
        await card.redeem(2);
        assert.equal(signIns.length, 0, 'only the password that may have been set is worth trying');
        card.next.value = card.confirm.value = PW;
        await card.redeem(3);
        assert.match(card.codeError.textContent, /That code didn’t work/);
        assert.equal(card.code.getAttribute('aria-invalid'), 'true');
        assert.equal(card.resetStatus.textContent, '', 'no new password was set');
        assert.equal(card.password.value, '');
        assert.equal(card.error.classList.contains('visible'), false, 'nor were they told a password they never typed there was wrong');
        await card.redeem(4);
        assert.equal(signIns.length, 1, 'settled: it is not tried again');
    });

    test('set, but the sign-in then fails: the new password is said to be theirs, and is in the box to try again', async () => {
        const card = codeCard();
        answer = { named: false, code: 'auth/network-request-failed' };
        await card.redeem(1);
        assert.equal(card.face(), 'password');
        assert.match(card.resetStatus.textContent, /Your new password is set/);
        assert.equal(card.password.value, PW);
        assert.match(card.error.textContent, /check your connection/);
    });

    test('set by somebody locked out for three wrong passwords: the lock was the old one\'s, so it lets them in at once', async () => {
        const card = mount({ presetName: A });
        for (const pw of ['one', 'two', 'three']) await attempt(card, pw);
        assert.equal(card.submit.disabled, true, 'premise: locked');
        card.$('#loginUseCode').dispatchEvent(new Event('click', { bubbles: true }));
        card.$('#loginCode').value = CODE; card.$('#loginNewPw').value = card.$('#loginConfirmPw').value = PW;
        answer = { named: true, code: '' };
        card.$('#loginCodeForm').dispatchEvent(new Event('submit', { cancelable: true }));
        await until(() => saved.length > 0);
        assert.deepEqual(saved, [A]);
    });

    test('an answer that lands with somebody else in the card is not read out to them — and is remembered for its own person', async () => {
        const card = codeCard();
        /** @type {() => void} */ let land = () => {};
        redeemImpl = () => new Promise((_, no) => { land = () => no(new TypeError('Failed to fetch')); });
        card.$('#loginCodeForm').dispatchEvent(new Event('submit', { cancelable: true }));
        await until(() => redeems.length === 1);
        card.pick(B);   // from a sheet already closing: the pickers are held by now
        land();
        await turns(60);
        assert.equal(card.codeError.textContent, '');
        card.pick(A);
        card.code.value = CODE; card.next.value = card.confirm.value = PW;
        redeemImpl = notThatCode; answer = { named: true, code: '' };
        await card.redeem(2);
        assert.deepEqual(saved, [A], 'the password may be set, so it is tried before the refusal is believed');
    });

    test('a space the keyboard left at the end is not theirs: it is not sent, and the refusal is about the right box', async () => {
        const card = codeCard();
        card.next.value = 'shorty1 '; card.confirm.value = 'shorty1';
        await card.redeem(0);
        assert.match(card.codeError.textContent, /at least 8 characters/);
        assert.equal(card.caret(), 'loginNewPw', 'too short, so it is the new password, not its confirmation');
        card.next.value = `${PW} `; card.confirm.value = PW;
        await card.redeem(1);
        assert.deepEqual(redeems, [{ name: A, code: CODE, password: PW }]);
    });

    test('the return key does what the keyboard calls it: Next moves on, and only the last box sends', async () => {
        const card = codeCard();
        const enter = (/** @type {any} */ box, more = {}) => {
            const e = new Event('keydown', { cancelable: true, bubbles: true }); Object.assign(e, { key: 'Enter', ...more });
            box.dispatchEvent(e); return e.defaultPrevented;
        };
        card.code.focus();
        assert.equal(enter(card.code, { isComposing: true }), false, 'an input method\'s own Enter is not ours');
        assert.equal(card.caret(), 'loginCode');
        assert.equal(enter(card.code), true, 'or the browser sends the form half filled');
        assert.equal(card.caret(), 'loginNewPw');
        assert.equal(enter(card.next), true);
        assert.equal(card.caret(), 'loginConfirmPw');
        assert.equal(enter(card.confirm), false, 'Go is the browser\'s to answer: it submits');
    });
});
