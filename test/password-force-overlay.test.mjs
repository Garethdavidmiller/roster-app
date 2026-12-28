// @ts-check
// @lane unit
/**
 * password-force-overlay.test.mjs — the forced set-password overlay as the member meets it, drawn from its OWN
 * markup (`_mount` in password-force.js) in a real DOM (test/fake-dom.mjs), driven through `initPasswordForce`.
 * Run: node --experimental-test-module-mocks scripts/run-tests.mjs test/password-force-overlay.test.mjs   (part of test:unit)
 *
 * WHY A THIRD FILE. password-force.test.mjs holds the gate and the shared save sequence; password-force-wiring
 * holds the Enter key and the occasions (on a hand-built DOM until 25 Dec 2026, which answered every lookup whether
 * or not the markup had it). A mutation audit (Dec 2026) found the rest of the overlay unguarded: its dialog semantics, the scroll
 * lock taken and given back exactly once, the sign-in card hidden behind it, the escape after three failures, the
 * fields held while a save is out, the "we don't know" path and its late answer, the device's note that the
 * member has their own password, the focus trap, and the two time-outs that make it fail OPEN. Each is a way the
 * mandatory screen either stops being mandatory or becomes a lockout.
 *
 * The three Firebase calls and the auth snapshot are recorders; own-password.js, claim-retry.js, ls.js (over an
 * in-memory Storage) and auth-identity.js are the real ones.
 */
import { test, beforeEach, afterEach, mock } from 'node:test';
import assert from 'node:assert/strict';
import { installMemoryStorage } from '../test-fixtures/memory-storage.mjs';
import { domFrom, installDom } from './fake-dom.mjs';

const MEMBER = 'Q. Examplar';
const KNOWN = 'myb_pw_own_known_' + MEMBER;

/** What the status read answers ({} = still on the surname). @type {() => Promise<any>} */
let statusImpl = async () => ({});
let statusReads = 0;
/** WHOSE status each read asked for, and whether it refused this device's offline copy. @type {{ member: string, opts: any }[]} */
const statusAsked = [];
/** What the password change answers. @type {() => Promise<any>} */
let changeImpl = async () => ({ stamp: Promise.resolve(true) });
/** @type {{ member: string, next: string }[]} */ const changes = [];
/** WHOSE account each re-authentication was for, and WHICH password it was handed — kept, because a re-authentication
 *  handed the new password (or another box's) is refused as "Current password incorrect" for a password that is right.
 *  @type {{ member: string, current: string }[]} */ const reauths = [];
/** What the re-authentication answers. @type {() => Promise<void>} */
let reauthImpl = async () => {};
mock.module('../firebase-client.js', { namedExports: {
    getPasswordStatus: async (/** @type {string} */ member, /** @type {any} */ opts) => { statusReads++; statusAsked.push({ member, opts }); return statusImpl(); },
    changeOwnPassword: async (/** @type {string} */ member, /** @type {string} */ next) => { changes.push({ member, next }); return changeImpl(); },
    reauthenticateWithPassword: async (/** @type {string} */ member, /** @type {string} */ current) => { reauths.push({ member, current }); return reauthImpl(); },
} });
let authStatus = 'named';
mock.module('../auth-state.js', { namedExports: { getAuthSnapshot: () => ({ status: authStatus }) } });
let locks = 0, unlocks = 0, held = 0;
mock.module('../overlay.js', { namedExports: { holdPageBehind: () => { held++; return () => { held--; }; }, lockBodyScroll: () => { locks++; }, unlockBodyScroll: () => { unlocks++; } } });

const { store } = installMemoryStorage();
const { initPasswordForce } = await import('../password-force.js');
const { PW_FORCE_PENDING_PREFIX } = await import('../storage-keys.js');
const MARKER = PW_FORCE_PENDING_PREFIX + MEMBER;

/** The page: the sign-in card that may still be mounted behind, and what the overlay tells the page. */
/** @type {(() => void)|null} */ let restoreDom = null;
/** @type {any} */ let doc;
/** @type {string[]} */ const told = [];
/** Forms the password manager was shown (`requestSubmit`, which linkedom lacks). @type {string[]} */ const filed = [];
/** Every password a test typed into a box, and everything the page said to the console while it ran: A PASSWORD IS
 *  NEVER LOGGED AND NEVER STORED, on any path — checked after every test below (`afterEach`), because the path that
 *  would leak one is whichever nobody thought to look at. */
/** @type {Set<string>} */ const typed = new Set();
/** @type {string[]} */ const said = [];
const CONSOLE = /** @type {const} */ (['log', 'info', 'debug', 'warn', 'error']);
/** @type {Record<string, any>} */ const realConsole = {};
const sayable = (/** @type {any} */ a) => { try { return a instanceof Error ? `${a.message} ${a.stack}` : typeof a === 'string' ? a : JSON.stringify(a); } catch { return String(a); } };
beforeEach(() => {
    typed.clear(); said.length = 0; reauthImpl = async () => {};
    for (const m of CONSOLE) { realConsole[m] = console[m]; console[m] = (/** @type {any[]} */ ...a) => { said.push(a.map(sayable).join(' ')); realConsole[m](...a); }; }
    const { document, window } = domFrom('<div id="loginOverlay"></div>');
    restoreDom = installDom(document, window);
    doc = document;
    Object.getPrototypeOf(document.createElement('form')).requestSubmit = function requestSubmit() { filed.push(this.id); };
    document.addEventListener('myb:password-set', (/** @type {Event} */ e) => { told.push(e.type); });
    statusImpl = async () => ({}); statusReads = 0; statusAsked.length = 0;
    changeImpl = async () => ({ stamp: Promise.resolve(true) });
    changes.length = 0; reauths.length = 0; told.length = 0; filed.length = 0;
    authStatus = 'named'; locks = 0; unlocks = 0; held = 0;
    store.clear();
    store.set(MARKER, '1');   // a sign-in just happened
});
afterEach(() => {
    for (const m of CONSOLE) console[m] = realConsole[m];
    for (const id of ['pwfNew', 'pwfConfirm', 'pwfCurrent']) { const v = doc.getElementById(id)?.value; if (v) typed.add(v); typed.add(String(v ?? '').trim()); }
    typed.delete('');
    const kept = [...store.entries()].map(([k, v]) => `${k}=${v}`);
    for (const pw of typed) {
        assert.deepEqual(said.filter(line => line.includes(pw)), [], 'a password the member typed was written to the console');
        assert.deepEqual(kept.filter(entry => entry.includes(pw)), [], 'a password the member typed was kept in this device\'s storage');
    }
    mock.timers.reset(); restoreDom?.(); restoreDom = null;
});

const $ = (/** @type {string} */ id) => /** @type {any} */ (doc.getElementById(id));
/** Let promise jobs and `setImmediate` turns run (a mocked setTimeout cannot hold it). */
const turns = async (n = 30) => { for (let i = 0; i < n; i++) await new Promise(r => setImmediate(r)); };
/** Open the overlay; `done` settles when it closes. */
async function open(member = MEMBER) {
    const done = initPasswordForce(member);
    await turns();
    assert.equal(doc.activeElement?.id, 'pwfNew', 'premise: the overlay is up, with the caret in New password');
    return { done };
}
/** Type a new password twice and press Save, then let it answer. @param {string} [pw] */
async function save(pw = 'a-real-password-9') {
    typed.add(pw);
    $('pwfNew').value = pw; $('pwfConfirm').value = pw;
    $('pwfSave').dispatchEvent(new Event('click'));
    await turns();
}
/** Press a key on the overlay with focus on `target`. @returns {boolean} whether the overlay took it */
function key(/** @type {string} */ k, /** @type {any} */ target, shiftKey = false) {
    target.focus();
    const e = new Event('keydown', { cancelable: true, bubbles: true });
    Object.assign(e, { key: k, shiftKey });
    target.dispatchEvent(e);
    return e.defaultPrevented;
}
const escapeShown = () => $('pwfEscape').hidden === false;

test('it opens as a modal dialog over the page, hides the sign-in card from a screen reader, and locks the scroll once', async () => {
    await open();
    const o = $('pwForceOverlay');
    assert.equal(o.getAttribute('role'), 'dialog');
    assert.equal(o.getAttribute('aria-modal'), 'true');
    assert.equal(o.getAttribute('aria-label'), 'Set your own password');
    assert.equal(o.classList.contains('visible'), true, 'the overlay was built but never shown');
    assert.equal(o.parentNode?.tagName, 'BODY', 'the overlay was not put on the page');
    assert.equal($('loginOverlay').getAttribute('aria-hidden'), 'true', 'the sign-in card behind was still read out');
    assert.equal($('pwfUsername').value, MEMBER, 'the password manager would file the new password under nobody');
    assert.equal(locks, 1);
    assert.equal(held, 1, 'a screen reader could still read the page behind');
    assert.deepEqual(statusAsked, [{ member: MEMBER, opts: { refuseCached: true } }], 'the step was decided on somebody else\'s status, or on an offline copy');
});

test('the form is the password manager\'s only: a submit is always cancelled, so it never leaves the page', async () => {
    await open();
    const submit = new Event('submit', { cancelable: true, bubbles: true });
    $('pwfForm').dispatchEvent(submit);
    assert.equal(submit.defaultPrevented, true);
    assert.equal($('pwForceOverlay').classList.contains('visible'), true);
});

test('"Continue for now" closes it once: the card behind is given back, the scroll unlocked exactly once', async () => {
    changeImpl = async () => { throw Object.assign(new Error('offline'), { code: 'auth/network-request-failed' }); };
    const { done } = await open();
    await save();
    assert.equal(escapeShown(), true, 'premise: the way out is offered');
    $('pwfEscape').dispatchEvent(new Event('click'));
    $('pwfEscape').dispatchEvent(new Event('click'));
    assert.equal(await done, true);
    assert.equal($('pwForceOverlay').classList.contains('visible'), false, 'the overlay stayed on screen');
    assert.equal($('loginOverlay').hasAttribute('aria-hidden'), false, 'the card behind stayed hidden from a screen reader');
    assert.equal(unlocks, 1, 'the depth-counted scroll lock was released twice — somebody else\'s lock with it');
    assert.equal(held, 0, 'the page behind stayed out of reach with nothing over it');
    assert.equal(store.get(KNOWN), undefined, 'leaving stamped the member as having their own password');
});

// TWO SHOWINGS ON ONE PAGE (31.04 check). The second reused the first's box, listeners and all: one press of Save sent
// the change twice, and the words typed the first time were still in it. No caller asks twice today.
test('a second showing starts clean and saves once; an ask while it is up changes nothing', async () => {
    const first = await open();
    typed.add('typed-the-first-time');
    $('pwfNew').value = 'typed-the-first-time';
    assert.equal(await initPasswordForce(MEMBER), false, 'a second ask built over the one that is up');
    assert.equal($('pwfNew').value, 'typed-the-first-time', 'and took what they had typed');
    assert.equal(locks, 1);
    $('pwfEscape').dispatchEvent(new Event('click'));
    assert.equal(await first.done, true);
    const second = await open();
    assert.equal(doc.querySelectorAll('#pwForceOverlay').length, 1);
    assert.equal($('pwfNew').value, '', 'the last showing\'s words were still in the box');
    await save();
    assert.equal(await second.done, true);
    assert.deepEqual([changes.length, filed.length, locks, unlocks], [1, 1, 2, 2], 'one press of Save ran more than once');
});

test('a password the rules refuse is said, the caret goes to the box it is about, and nothing is sent', async () => {
    await open();
    $('pwfNew').value = 'short'; $('pwfConfirm').value = 'short';
    $('pwfSave').dispatchEvent(new Event('click'));
    assert.match($('pwfError').textContent, /^Your new password must be at least \d+ characters\.$/);
    assert.equal($('pwfError').classList.contains('visible'), true, 'the message was written into a box that stays hidden');
    assert.equal(doc.activeElement?.id, 'pwfNew');
    const marked = () => ['pwfNew', 'pwfConfirm', 'pwfCurrent'].filter(id => $(id).getAttribute('aria-invalid') === 'true');
    assert.deepEqual(marked(), ['pwfNew'], 'the box the message is about is not marked for a screen reader');
    $('pwfNew').value = 'a-real-password-9'; $('pwfConfirm').value = 'a-real-password-8';
    $('pwfSave').dispatchEvent(new Event('click'));
    assert.equal($('pwfError').textContent, 'The two new passwords don’t match.');
    assert.equal(doc.activeElement?.id, 'pwfConfirm');
    assert.deepEqual(marked(), ['pwfConfirm'], 'the mark did not move to the box the new message is about');
    await turns();
    assert.deepEqual(changes, [], 'a password the rules refuse was sent');
});

test('while a save is out the button says so and the three boxes are held; a refusal gives them back', async () => {
    /** @type {(e: any) => void} */ let refuse = () => {};
    changeImpl = () => new Promise((_r, j) => { refuse = j; });
    await open();
    await save();
    assert.equal($('pwfSave').textContent, 'Saving…');
    assert.equal($('pwfSave').disabled, true, 'a second save could race the first');
    assert.deepEqual(['pwfNew', 'pwfConfirm', 'pwfCurrent'].map(id => $(id).readOnly), [true, true, true],
        'a correction typed during the save would be filed by the password manager as one the account never had');
    $('pwfSave').focus();   // as a tap on Save leaves it
    refuse(Object.assign(new Error('weak'), { code: 'auth/weak-password' }));
    await turns();
    assert.equal(doc.activeElement?.id, 'pwfNew', 'a refusal about the new password left the caret on Save');
    assert.equal($('pwfSave').textContent, 'Set password →');
    assert.equal($('pwfSave').disabled, false);
    assert.deepEqual(['pwfNew', 'pwfConfirm', 'pwfCurrent'].map(id => $(id).readOnly), [false, false, false], 'the boxes stayed held after the save');
});

test('a new attempt clears the last refusal\'s line while it is out', async () => {
    changeImpl = async () => { throw Object.assign(new Error('weak'), { code: 'auth/weak-password' }); };
    await open();
    await save();
    assert.equal($('pwfError').textContent, 'That password is too weak — choose a longer one.', 'premise: refused');
    changeImpl = () => new Promise(() => {});
    mock.timers.enable({ apis: ['setTimeout'] });   // the save's deadline must not fire after the test
    $('pwfSave').dispatchEvent(new Event('click'));
    assert.equal($('pwfError').textContent, '', 'the old refusal was left under a save still in progress');
    assert.equal($('pwfError').classList.contains('visible'), false);
});

test('a sign-in not recent enough asks for the current password, and puts the caret there', async () => {
    changeImpl = async () => { throw Object.assign(new Error('stale'), { code: 'auth/requires-recent-login' }); };
    await open();
    await save();
    assert.equal($('pwfCurrentWrap').hidden, false);
    assert.equal($('pwfError').textContent, 'For your security, confirm your current password as well.');
    assert.equal(doc.activeElement?.id, 'pwfCurrent');
    assert.equal(escapeShown(), false, 'a refusal the member can type past offered the way out at once');
});

// WHICH ACCOUNT AND WHICH PASSWORD EACH CALL IS HANDED. The three boxes sit together and two of them hold a password
// the account does not have yet; the re-authentication is the member's CURRENT one, for their own account, and the
// new one goes only to the change.
test('the current password it asked for is what re-authenticates — for this member — and the new one goes only to the change', async () => {
    let attempts = 0;
    changeImpl = async () => { if (++attempts === 1) throw Object.assign(new Error('stale'), { code: 'auth/requires-recent-login' }); return { stamp: Promise.resolve(true) }; };
    const { done } = await open();
    await save('a-real-password-9');
    assert.equal($('pwfCurrentWrap').hidden, false, 'premise: the current password was asked for');
    assert.deepEqual(reauths, [], 'premise: straight after a sign-in the first attempt re-authenticates nothing');
    $('pwfCurrent').value = 'what-it-was-7';
    $('pwfSave').dispatchEvent(new Event('click'));
    await turns();
    assert.deepEqual(reauths, [{ member: MEMBER, current: 'what-it-was-7' }]);
    assert.deepEqual(changes, [{ member: MEMBER, next: 'a-real-password-9' }, { member: MEMBER, next: 'a-real-password-9' }]);
    assert.equal(await done, true, 'the change that followed the re-authentication did not finish the step');
});

test('a wrong current password is said as that, the caret goes to that box, and nothing is changed', async () => {
    store.delete(MARKER);   // an ordinary open: the current password is asked for from the start
    reauthImpl = async () => { throw Object.assign(new Error('no'), { code: 'auth/wrong-password' }); };
    await open();
    assert.equal($('pwfCurrentWrap').hidden, false, 'premise: asked for from the start');
    $('pwfCurrent').value = 'not-it-at-all';
    await save();
    assert.equal($('pwfError').textContent, 'Current password incorrect — try again, or ask the admin to reset it.');
    assert.equal(doc.activeElement?.id, 'pwfCurrent');
    assert.deepEqual(changes, [], 'the password was changed behind a refused re-authentication');
});

test('a refusal with no box to point at and no way out yet leaves the caret on Save — never on a hidden button', async () => {
    changeImpl = async () => { throw Object.assign(new Error('refused'), { code: 'auth/internal-error' }); };
    await open();
    await save();
    assert.equal($('pwfError').textContent, 'Your password wasn’t updated — try again shortly.');
    assert.equal(escapeShown(), false, 'premise: one failure a retry can get past offers no way out');
    assert.equal(doc.activeElement?.id, 'pwfSave');
});

test('a space pasted after the new password is not part of it: the two boxes still match, and the change is handed it trimmed', async () => {
    const { done } = await open();
    typed.add('a-real-password-9');
    $('pwfNew').value = 'a-real-password-9 '; $('pwfConfirm').value = 'a-real-password-9';
    $('pwfSave').dispatchEvent(new Event('click'));
    await turns();
    assert.equal($('pwfError').textContent, '', 'a pasted trailing space read as two passwords that do not match');
    assert.deepEqual(changes, [{ member: MEMBER, next: 'a-real-password-9' }]);
    assert.equal(await done, true);
});

// THE KEY DOES WHAT THE KEYBOARD LABELS IT: New password's is "next", so it moves on; it never saves a password the
// member has not yet confirmed by eye.
test('Enter in New password moves to Confirm and saves nothing; Enter in Confirm saves', async () => {
    const { done } = await open();
    typed.add('a-real-password-9');
    $('pwfNew').value = 'a-real-password-9'; $('pwfConfirm').value = 'a-real-password-9';
    assert.equal(key('Enter', $('pwfNew')), true);
    await turns();
    assert.equal(doc.activeElement?.id, 'pwfConfirm');
    key('Enter', $('pwfToggle'));   // a button answers Enter itself: caught as well, it would save
    await turns();
    assert.deepEqual(changes, [], 'Enter in the first box, or on Show, saved the password');
    assert.equal(key('Enter', $('pwfConfirm')), true);
    await turns();
    assert.deepEqual(changes, [{ member: MEMBER, next: 'a-real-password-9' }]);
    assert.equal(await done, true);
});

test('three failures of any kind offer the way out — not two', async () => {
    changeImpl = async () => { throw Object.assign(new Error('weak'), { code: 'auth/weak-password' }); };
    await open();
    await save();
    await save();
    assert.equal(escapeShown(), false, 'the way out came after two');
    await save();
    assert.equal(escapeShown(), true, 'a member refused three times was held on a mandatory screen');
    assert.equal(changes.length, 3);
});

test('a confirmed change: the device notes the member\'s own password, the password manager files it, the page is told, and it closes', async () => {
    const { done } = await open();
    await save('a-real-password-9');
    assert.deepEqual(changes, [{ member: MEMBER, next: 'a-real-password-9' }]);
    assert.equal(store.get(KNOWN), '1', 'every later open would ask the server again');
    assert.deepEqual(filed, ['pwfForm'], 'the password manager was not shown the new password');
    assert.deepEqual(told, ['myb:password-set']);
    assert.equal(await done, true);
    assert.equal(unlocks, 1);
});

test('a refused change is never filed by the password manager', async () => {
    changeImpl = async () => { throw Object.assign(new Error('offline'), { code: 'auth/network-request-failed' }); };
    await open();
    await save();
    assert.deepEqual(filed, [], 'Keychain would hold a password the account does not have');
    assert.equal(store.get(KNOWN), undefined);
});

test('…and with the current password asked for, Confirm\'s key moves on to it, and that box saves', async () => {
    store.delete(MARKER);   // an ordinary open
    const { done } = await open();
    typed.add('a-real-password-9');
    $('pwfNew').value = 'a-real-password-9'; $('pwfConfirm').value = 'a-real-password-9';
    assert.equal($('pwfConfirm').getAttribute('enterkeyhint'), 'next', 'the keyboard still called it the last box');
    assert.equal(key('Enter', $('pwfConfirm')), true);
    await turns();
    assert.equal(doc.activeElement?.id, 'pwfCurrent');
    assert.equal($('pwfError').textContent, '', 'told off for a box they had not reached');
    $('pwfCurrent').value = 'what-it-was-7'; typed.add('what-it-was-7');
    assert.equal(key('Enter', $('pwfCurrent')), true);
    await turns();
    assert.deepEqual(reauths, [{ member: MEMBER, current: 'what-it-was-7' }]);
    assert.equal(await done, true);
});

test('past its deadline the save is "we don\'t know": the button holds, the member is told to keep the new password, the way out is offered', async () => {
    /** @type {(v: any) => void} */ let land = () => {};
    changeImpl = () => new Promise((_r, j) => { land = j; });
    await open();
    mock.timers.enable({ apis: ['setTimeout'] });
    await save();
    mock.timers.tick(8000);
    await turns();
    assert.equal($('pwfSave').textContent, 'Still saving…');
    assert.equal($('pwfSave').disabled, true, 'a second save could race one that may still land');
    assert.match($('pwfError').textContent, /^We couldn’t confirm whether your password was updated\. Remember the new password/);
    assert.equal(escapeShown(), true);
    // …and when it finally answers NO, a retry is safe, and the member is told the truth.
    land(Object.assign(new Error('refused'), { code: 'auth/internal-error' }));
    await turns();
    assert.equal($('pwfError').textContent, 'Your password wasn’t updated — try again shortly.');
    assert.equal($('pwfSave').disabled, false, 'a member told to try again could not');
    assert.equal($('pwfSave').textContent, 'Set password →');
    assert.equal($('pwfNew').readOnly, false, 'the boxes stayed held after the late answer');
});

test('…and the keyboard goes to the way out with it — unless the member has moved on to a box of their own', async () => {
    for (const [on, lands] of [['pwfSave', 'pwfEscape'], ['pwfNew', 'pwfNew']]) {
        changeImpl = () => new Promise(() => {});
        store.set(MARKER, '1');
        const { done } = await open();
        mock.timers.enable({ apis: ['setTimeout'] });
        $(on).focus();
        await save();
        mock.timers.tick(8000);
        await turns();
        assert.equal($('pwfSave').textContent, 'Still saving…', 'premise: past the deadline');
        assert.equal(doc.activeElement?.id, lands, 'the held button lets go of the keyboard, and Tab then reaches the page behind');
        mock.timers.reset();
        $('pwfEscape').dispatchEvent(new Event('click'));   // closed, for the next one
        await done;
    }
});

test('…and when its connection drops instead, nobody knows still: never "wasn’t updated", which may be untrue', async () => {
    /** @type {(v: any) => void} */ let drop = () => {};
    changeImpl = () => new Promise((_r, j) => { drop = j; });
    await open();
    mock.timers.enable({ apis: ['setTimeout'] });
    await save();
    mock.timers.tick(8000);
    await turns();
    drop(Object.assign(new Error('offline'), { code: 'auth/network-request-failed' }));
    await turns();
    assert.match($('pwfError').textContent, /^We couldn’t confirm whether your password was updated\./);
    assert.equal($('pwfSave').disabled, false);
});

test('a change that landed without an answer: pressed again, the new password is what proves who they are', async () => {
    store.delete(MARKER);   // an ordinary open
    let password = 'what-it-was-7';
    reauthImpl = async () => { if (reauths.at(-1)?.current !== password) throw Object.assign(new Error('no'), { code: 'auth/wrong-password' }); };
    changeImpl = async () => { const first = password === 'what-it-was-7'; password = 'a-real-password-9'; if (first) throw Object.assign(new Error('gone'), { code: 'auth/network-request-failed' }); return { stamp: Promise.resolve(true) }; };
    const { done } = await open();
    $('pwfCurrent').value = 'what-it-was-7'; typed.add('what-it-was-7');
    await save();
    assert.match($('pwfError').textContent, /^We couldn’t confirm/, 'premise: nobody knows');
    await save();
    assert.equal(await done, true, `told "${$('pwfError')?.textContent}" of a password that had changed`);
});

test('…and when it lands late after all, it finishes as a confirmed change', async () => {
    /** @type {(v: any) => void} */ let land = () => {};
    changeImpl = () => new Promise(r => { land = r; });
    const { done } = await open();
    mock.timers.enable({ apis: ['setTimeout'] });
    await save();
    mock.timers.tick(8000);
    await turns();
    assert.equal($('pwfSave').textContent, 'Still saving…', 'premise: past the deadline');
    land({ stamp: Promise.resolve(true) });
    await turns();
    assert.equal(store.get(KNOWN), '1');
    assert.deepEqual(told, ['myb:password-set']);
    assert.equal(await done, true);
});

test('Tab is held inside: past the last control to the first, Shift+Tab from the first to the last — the hidden ones skipped', async () => {
    await open();
    // As opened after a sign-in: New, Show, Confirm and Save are the stops; the hidden username, the hidden
    // current-password box and the hidden way out are not.
    assert.equal(key('Tab', $('pwfSave')), true, 'Tab from Save left the overlay');
    assert.equal(doc.activeElement?.id, 'pwfNew');
    assert.equal(key('Tab', $('pwfNew'), true), true, 'Shift+Tab from New password left the overlay');
    assert.equal(doc.activeElement?.id, 'pwfSave', 'Shift+Tab did not wrap to the last control');
    assert.equal(key('Tab', $('pwfConfirm')), false, 'a Tab between two controls was taken from the browser');
    assert.equal(key('Tab', $('pwfConfirm'), true), false);
});

test('…and once the way out appears, it is the last stop', async () => {
    changeImpl = async () => { throw Object.assign(new Error('offline'), { code: 'auth/network-request-failed' }); };
    await open();
    await save();
    assert.equal(escapeShown(), true, 'premise');
    assert.equal(key('Tab', $('pwfSave')), false, 'Save is no longer the last stop');
    assert.equal(key('Tab', $('pwfEscape')), true);
    assert.equal(doc.activeElement?.id, 'pwfNew');
});

test('no member: nothing is read and nothing opens', async () => {
    assert.equal(await initPasswordForce(''), false);
    assert.equal(await initPasswordForce(null), false);
    assert.equal(statusReads, 0);
    assert.equal(!!$('pwForceOverlay'), false, 'the overlay was drawn');
});

test('the page\'s barrier is waited for before the identity is judged', async () => {
    authStatus = 'initialising';
    mock.timers.enable({ apis: ['setTimeout'] });   // the barrier's own four-second race is left pending by design
    /** @type {() => void} */ let settle = () => {};
    const ready = new Promise(r => { settle = () => { authStatus = 'named'; r(undefined); }; });
    const done = initPasswordForce(MEMBER, { ready });
    await turns();
    assert.equal(!!$('pwForceOverlay'), false, 'premise: nothing yet');
    settle();
    await turns();
    assert.equal(doc.activeElement?.id, 'pwfNew', 'the identity was judged before the session had settled, and the member never asked');
    $('pwfEscape').hidden = false; $('pwfEscape').dispatchEvent(new Event('click'));
    assert.equal(await done, true);
});

test('a barrier that never settles, or a status read that never answers, gives up at four seconds — it fails open', async () => {
    mock.timers.enable({ apis: ['setTimeout'] });
    statusImpl = () => new Promise(() => {});
    let result = /** @type {boolean|string} */ ('pending');
    initPasswordForce(MEMBER, { ready: new Promise(() => {}) }).then(r => { result = r; });
    await turns();
    mock.timers.tick(3999);
    await turns();
    assert.equal(statusReads, 0, 'the barrier was not waited for');
    mock.timers.tick(1);
    await turns();
    assert.equal(statusReads, 1, 'a barrier that never settled held the step for ever');
    assert.equal(result, 'pending');
    mock.timers.tick(4000);
    await turns();
    assert.equal(result, false, 'a status read that never answered held the page');
    assert.equal(!!$('pwForceOverlay'), false, 'the overlay was drawn');
});

test('an overlay that cannot be drawn fails open, rather than throwing into the page', async () => {
    mock.method(doc.body, 'appendChild', () => { throw new Error('nowhere to draw it'); });
    const warn = mock.method(console, 'warn', () => {});
    try {
        assert.equal(await initPasswordForce(MEMBER), false);
        assert.equal(warn.mock.callCount(), 1, 'the failure was swallowed without a word in the console');
    } finally { warn.mock.restore(); }
});
