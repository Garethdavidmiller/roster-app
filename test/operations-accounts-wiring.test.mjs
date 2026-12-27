// @lane unit
// @ts-check
/**
 * operations-accounts-wiring.test.mjs — Operations → Account status and the reset requests, DRIVEN through their own
 * buttons in a real DOM: what one question hands the next, which of two reads is believed, and where the keyboard goes.
 * Each fault here sat between two parts that were right by themselves (27 Dec 2026).
 *
 * Run with: node --experimental-test-module-mocks scripts/run-tests.mjs test/operations-accounts-wiring.test.mjs
 */
import { test, describe, mock, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { domFrom, installDom } from './fake-dom.mjs';
import { fakeFirestore } from './lib/fake-firestore.mjs';
import { fakeSession } from './lib/fake-session.mjs';
import { inventedRow, serveInventedRows } from '../test-fixtures/invented-members.mjs';

/** What each read or request answers, and every one sent. @type {Record<string, (...a: any[]) => any>} */
let on = {};
/** @type {any[][]} */ let sent = [];
const call = (/** @type {string} */ name) => async (/** @type {any[]} */ ...a) => { sent.push([name, ...a]); return on[name]?.(...a); };
fakeFirestore(mock, { uses: [], extra: { withClaimRetry: (/** @type {Function} */ fn) => fn(),
    ...Object.fromEntries(['getAllStaffContacts', 'getAllPasswordStatus', 'saveStaffContact', 'deleteStaffContact', 'resetMemberPassword',
        'issueRecoveryCode', 'getResetRequests', 'clearResetRequest'].map(n => [n, call(n)])) } });
mock.module('../select-sheet.js', { namedExports: { enhanceSelect: () => {} } });
/** The questions asked, the notes shown, the pop-ups that showed a code. @type {any[]} */ let asked = [], notes = [], shown = [];
/** How each question is answered. @type {((question: any) => any)[]} */ let replies = [];
mock.module('../overlay.js', { namedExports: {
    confirmDialog: async (/** @type {any} */ o) => { notes.push(o); return true; },
    confirmWithOption: async (/** @type {any} */ q) => { asked.push(q); const reply = replies.shift(); assert.ok(reply, `nobody expected "${q.title}"`); return reply(q); },
    createLightbox: (/** @type {any} */ o) => ({ open: () => { shown.push(o); } }), arriving: () => {},
} });
fakeSession(mock, { name: 'G. Miller' });

const { teamMembers } = await import('../roster-data.js');
const WHO = 'A. Haexample';
serveInventedRows(teamMembers, [inventedRow({ name: WHO })]);
const { initAccountStatus, createResetRequests } = await import('../operations-accounts.js');

function held() {   // a read the test answers by hand
    /** @type {any} */ let resolve, reject;
    const promise = new Promise((yes, no) => { resolve = yes; reject = no; });
    return { promise, resolve, reject };
}
const settle = async () => { for (let i = 0; i < 12; i++) await new Promise(r => setTimeout(r, 0)); };
/** @type {any} */ let page;
let restoreDom = () => {};
const draw = (/** @type {string} */ html) => { ({ document: page } = domFrom(html)); restoreDom = installDom(page); };
const tap = async (/** @type {any} */ el) => { el.dispatchEvent(new (/** @type {any} */ (globalThis).Event)('click', { bubbles: true })); await settle(); };
const row = () => [...page.querySelectorAll('.acct-row')].find(r => r.dataset.member === WHO);
const codeBtn = () => row().querySelector('.btn-acct-code');

const CANCEL = () => ({ confirmed: false, option: false });
const YES = (/** @type {boolean} */ ticked) => () => ({ confirmed: true, option: ticked });
const AS_DRAWN = (/** @type {any} */ q) => ({ confirmed: true, option: q.option.checked === true });   // the main button, the box untouched
const THE_RESET = (/** @type {boolean} */ ticked) => () => ({ confirmed: false, option: ticked, other: true });   // the code question's second choice
const requests = (/** @type {string} */ name) => sent.filter(([n]) => n === name).map(([, , opts]) => opts);

beforeEach(() => {
    on = { getAllStaffContacts: () => [], getAllPasswordStatus: () => [] };
    sent = []; asked = []; notes = []; shown = []; replies = [];
    for (const level of /** @type {const} */ (['warn', 'error'])) mock.method(console, level, () => {});
});
afterEach(() => { restoreDom(); mock.restoreAll(); assert.equal(replies.length, 0, 'a question this test answers was never asked'); });

describe('Account status', () => {
    beforeEach(() => draw('<div id="accountStatusContent"></div>'));

    test('"their phone is lost", ticked on the code’s question, is still ticked on the Reset’s', async () => {
        await initAccountStatus();
        on.resetMemberPassword = () => ({ ok: true, revoked: true, notified: false, lostDevice: true });
        replies = [THE_RESET(true), AS_DRAWN];
        await tap(codeBtn());
        assert.deepEqual(asked.map(q => q.option.checked === true), [false, true]);
        assert.deepEqual(requests('resetMemberPassword'), [{ lostDevice: true }], 'a reset notice went to the lost phone');
        // It landed, so the next question about them is a new one.
        replies = [CANCEL];
        await tap(codeBtn());
        assert.equal(asked.at(-1).option.checked === true, false);
    });

    for (const [what, first, endpoint] of /** @type {const} */ ([['a code', [YES(true)], 'issueRecoveryCode'], ['a Reset', [THE_RESET(false), YES(true)], 'resetMemberPassword']])) {
        test(`…and "Try again" after ${what} that got no answer keeps it too; Cancel starts afresh`, async () => {
            await initAccountStatus();
            on[endpoint] = () => { throw new TypeError('Failed to fetch'); };
            replies = [...first];
            await tap(codeBtn());
            assert.equal(codeBtn().textContent, 'Try again', 'premise');
            replies = [AS_DRAWN];
            await tap(codeBtn());
            assert.deepEqual(requests(endpoint), [{ lostDevice: true }, { lostDevice: true }]);
            replies = [CANCEL];
            await tap(codeBtn());
            replies = [CANCEL];
            await tap(codeBtn());
            assert.equal(asked.at(-1).option.checked === true, false);
        });
    }

    test('a Reset whose outcome nobody knows says to tick the box again, only where the phone is lost', async () => {
        await initAccountStatus();
        on.resetMemberPassword = () => { throw new TypeError('Failed to fetch'); };
        for (const lost of [true, false]) {
            replies = [THE_RESET(lost), AS_DRAWN];
            await tap(codeBtn());
            assert.equal(/with the box ticked so that no notice goes to the lost phone/.test(notes.at(-1).message), lost);
            replies = [CANCEL];   // "Try again", turned down
            await tap(codeBtn());
        }
    });

    test('"Try again" turned down after a Reset that failed offers a code again', async () => {
        await initAccountStatus();
        on.resetMemberPassword = () => { throw new TypeError('Failed to fetch'); };
        replies = [THE_RESET(false), YES(false)];
        await tap(codeBtn());
        assert.equal(codeBtn().getAttribute('aria-label'), `Try again: reset ${WHO}’s password`, 'premise');
        replies = [CANCEL];
        await tap(codeBtn());
        assert.deepEqual([codeBtn().textContent, codeBtn().disabled], ['Give a code', false]);
        replies = [CANCEL];
        await tap(codeBtn());
        assert.equal(asked.at(-1).title, `Give ${WHO} a one-time code?`, 'only a Reset could be had until the page was reloaded');
    });

    test('an older read of the passwords landing last is not believed: somebody just reset does not read "Own" again', async () => {
        const at = (/** @type {number} */ ms) => ({ toMillis: () => ms });
        const own = { memberName: WHO, passwordSetAt: at(2000) }, reset = { ...own, resetAt: at(3000) };
        on.getAllPasswordStatus = () => [own];
        const { refresh } = await initAccountStatus();
        assert.match(row().querySelector('.acct-pw').textContent, /Own/, 'premise');
        const slow = held();
        on.getAllPasswordStatus = () => slow.promise;
        const back = refresh();                        // a return to the tab, its read out before the reset
        await settle();
        on.getAllPasswordStatus = () => [reset];
        on.resetMemberPassword = () => ({ ok: true, revoked: true, notified: true });
        replies = [THE_RESET(false), YES(false)];
        await tap(codeBtn());
        assert.match(row().querySelector('.acct-pw').textContent, /Default/, 'premise: the reset’s own read has landed');
        slow.resolve([own]);
        await back; await settle();
        assert.match(row().querySelector('.acct-pw').textContent, /Default/);
    });

    test('two codes up at once each name themselves by their own title, above anything opened since', async () => {
        await initAccountStatus();
        on.issueRecoveryCode = () => ({ code: 'J7KM-42PX-QT' });
        for (let i = 0; i < 2; i++) { replies = [YES(false)]; await tap(codeBtn()); }
        const titled = shown.map(o => [o.overlay.getAttribute('aria-labelledby'), o.content.querySelector('.dialog-title').id]);
        assert.equal(new Set(titled.flat()).size, 2);
        for (const [by, id] of titled) assert.equal(by, id);
        for (const o of shown) assert.match(o.overlay.style.zIndex, /--z-picker\) \+ 1/, 'under a list opened meanwhile, Escape throws it away unseen');
    });

    test('an email the server refused gives the keyboard back to Save', async () => {
        await initAccountStatus();
        row().querySelector('details').setAttribute('open', '');
        Object.getPrototypeOf(page.createElement('input')).select ??= () => {};   // linkedom has none
        await tap(row().querySelector('.email-set-btn'));
        const form = row().querySelector('.email-set-form'), save = form.querySelector('.email-set-save');
        form.querySelector('input').value = 'test.person@chilternrailways.co.uk';
        const out = held();
        on.saveStaffContact = () => out.promise;
        save.focus();
        assert.equal(page.activeElement, save, 'premise');
        await tap(save);
        save.blur();                                   // what a browser does to a focused button once it is disabled
        out.reject(Object.assign(new Error('no'), { code: 'permission-denied' }));
        await settle();
        assert.equal(page.activeElement, save);
    });
});

describe('the reset requests', () => {
    const REQUESTS = [{ memberName: WHO, provisioned: true }, { memberName: 'B. Toexample', provisioned: true }];
    /** @type {(opts?: { autoOpen?: boolean }) => Promise<void>} */ let load;
    const clear = (n = 0) => page.querySelectorAll('.btn-rr-clear')[n];
    /** Press a Clear as a keyboard does, its button letting go of the keyboard while the write is out. */
    const pressClear = async (n = 0) => {
        const btn = clear(n);
        btn.focus();
        btn.dispatchEvent(new (/** @type {any} */ (globalThis).Event)('click', { bubbles: true }));
        btn.blur();
        await settle();
    };
    beforeEach(async () => {
        draw('<div id="resetRequestsContent"></div><span id="resetRequestsCountChip"></span>');
        on.getResetRequests = () => REQUESTS;
        load = createResetRequests({ attention: { report() {}, unchecked() {} }, card: { setOpen() {} } });
        await load();
    });

    test('the place a Clear hands on is its own read’s: when that failed, a later read leaves the keyboard alone', async () => {
        on.getResetRequests = () => { throw new Error('offline'); };
        await pressClear();
        assert.ok(page.querySelector('.card-retry-btn'), 'premise: the read the Clear asked for failed');
        on.getResetRequests = () => REQUESTS.slice(1);
        await load({ autoOpen: false });
        assert.equal(page.activeElement, page.body);
    });

    test('…and when an older read was still out, it is the Clear’s own that hands it on', async () => {
        const slow = held();
        on.getResetRequests = () => slow.promise;
        void load({ autoOpen: false });                // a return to the tab
        await pressClear();
        on.getResetRequests = () => REQUESTS.slice(1);
        slow.reject(new Error('offline'));
        await settle();
        assert.equal(page.activeElement, clear());
        assert.equal(clear().dataset.member, 'B. Toexample');
    });

    test('a Clear the server refused gives the keyboard back to its button', async () => {
        on.clearResetRequest = () => { throw Object.assign(new Error('no'), { code: 'permission-denied' }); };
        await pressClear(1);
        assert.match(page.querySelector('.rr-error').textContent, /^Couldn’t clear/, 'premise');
        assert.equal(page.activeElement, clear(1));
    });
});
