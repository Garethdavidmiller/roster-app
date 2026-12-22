// @ts-check
// @lane unit
/**
 * password-force-wiring.test.mjs — the forced set-password overlay's ENTER key, driven through the
 * real module against a minimal fake DOM.
 * Run: node --experimental-test-module-mocks scripts/run-tests.mjs test/password-force-wiring.test.mjs   (part of test:unit)
 *
 * WHY THIS IS NOT AN E2E. The browser suite's Firebase stub has no signed-in Firebase user by design
 * (`getAuth()` returns `currentUser: null`, which a dozen specs branch on), so every save there fails
 * with "Not signed in" — and the path this file is about begins with a save that fails for a
 * DIFFERENT reason, `auth/requires-recent-login`, which reveals and focuses the current-password box.
 * That box cannot be reached in a browser without changing the stub for every other spec. Here the
 * three Firebase calls are mocked and the overlay is the real one.
 *
 * WHAT IT PINS (48-hour review, Nov 2026). The overlay's Enter handler was narrowed to the
 * new-password fields so that Enter on "Continue for now" stops re-submitting (v25.06) — and the
 * narrowing left the current-password box out, so on a mandatory screen its Enter and the phone's Go
 * key did nothing. All three fields submit; a button never does.
 */
import { test, mock, beforeEach } from 'node:test';
import assert from 'node:assert/strict';

let setCalls = 0, reauthCalls = 0;
// Settable per test, and RECORDED (test audit, 7 Nov 2026). These were fixed — the auth status always
// `named`, the save always "stale then fine", `lsDel` a no-op — so three wiring lines could be broken
// with this file green: the one-shot marker never consumed (the overlay then ambushes every load),
// the auth status hard-coded (the lockout guard gone), and no escape on a rate limit (trapped).
let authStatus = 'named';
/** @type {null | (() => Promise<any>)} */ let setImpl = null;
/** @type {null | (() => Promise<any>)} */ let statusImpl = null;
/** Whether the status read is answered by this device's offline copy. */
let statusFromCache = false;
/** @type {string[]} */ const lsDeleted = [];
/** By default the first save is refused as stale, so the overlay asks for the current password; later ones land. */
mock.module('../firebase-client.js', { namedExports: {
    // {}: not migrated — the overlay compels. A cached copy stands in for the REAL getPasswordStatus, which
    // refuses one as `unavailable` when asked to (firebase-client.test.mjs pins that half).
    getPasswordStatus: async (/** @type {string} */ _name, /** @type {{ refuseCached?: boolean }|undefined} */ opts) => {
        if (statusFromCache && opts?.refuseCached) throw Object.assign(new Error('Read was served from the offline cache'), { code: 'unavailable' });
        return statusImpl ? statusImpl() : {};
    },
    changeOwnPassword: async () => {
        setCalls++;
        if (setImpl) return setImpl();
        if (setCalls === 1) throw Object.assign(new Error('stale'), { code: 'auth/requires-recent-login' });
        return { stamp: Promise.resolve(true) };
    },
    reauthenticateWithPassword: async () => { reauthCalls++; },
} });
mock.module('../auth-state.js', { namedExports: { getAuthSnapshot: () => ({ status: authStatus }) } });
mock.module('../overlay.js', { namedExports: { lockBodyScroll() {}, unlockBodyScroll() {} } });
/** What the page has stored — a real store, so what the module WRITES is what the next load reads. */
const stored = new Map();
const MARKER = 'myb_pw_force_pending_G. Miller';
const KNOWN = 'myb_pw_own_known_G. Miller';
mock.module('../ls.js', { namedExports: {
    lsGet: (/** @type {string} */ k) => (stored.has(k) ? stored.get(k) : null),
    lsSet(/** @type {string} */ k, /** @type {string} */ v) { stored.set(k, v); },
    lsDel(/** @type {string} */ k) { lsDeleted.push(k); stored.delete(k); },
} });

// ── A minimal fake DOM: exactly the elements the overlay looks up ──────────────────────────────────
/** Every event the overlay dispatched on the document, by type — the host page's cue. @type {string[]} */
const dispatched = [];
/** @type {any} */
const doc = { activeElement: null, dispatchEvent(/** @type {any} */ ev) { dispatched.push(ev.type); } };
/** @type {Record<string, any>} */
const ids = {};
function el(/** @type {string} */ id) {
    /** @type {Record<string, Function[]>} */
    const on = {};
    /** @type {any} */
    const e = {
        id, hidden: false, value: '', type: 'password', textContent: '', disabled: false, isConnected: true, offsetParent: {},
        classList: { add() {}, remove() {}, toggle() {}, contains: () => false },
        addEventListener(/** @type {string} */ t, /** @type {Function} */ f) { (on[t] ||= []).push(f); },
        fire(/** @type {string} */ t, /** @type {any} */ ev) { for (const f of on[t] || []) f(ev); },
        click() { e.fire('click', { target: e }); },
        focus() { doc.activeElement = e; },
        /** @type {Record<string, string>} */ attrs: {},
        setAttribute(/** @type {string} */ k, /** @type {any} */ v) { e.attrs[k] = String(v); },
        getAttribute(/** @type {string} */ k) { return e.attrs[k] ?? null; },
        removeAttribute(/** @type {string} */ k) { delete e.attrs[k]; },
        hasAttribute: (/** @type {string} */ k) => k in e.attrs, closest: () => null,
        contains: (/** @type {any} */ x) => !!x && Object.values(ids).includes(x),
        querySelectorAll: () => [],
    };
    return e;
}
/**
 * A FRESH set of elements for every test. The overlay mounts once and is reused (`_mount`), and each
 * open adds its listeners to whatever it finds — so with one shared set, an earlier test's overlay
 * went on answering this test's keys: one Enter ran two saves. The app never opens it twice in a page
 * (sign-out and every second sign-in reload the page), so this is the harness's problem, not the app's.
 */
function freshDom() {
    for (const id of ['pwForceOverlay', 'pwfNew', 'pwfConfirm', 'pwfCurrentWrap', 'pwfCurrent', 'pwfToggle', 'pwfError', 'pwfSave', 'pwfEscape']) ids[id] = el(id);
    ids.pwfCurrentWrap.hidden = true;                          // as mounted: the box appears only when asked for
    ids.pwfEscape.hidden = true;                               // and so does the way out
    doc.activeElement = null;
}
freshDom();
doc.getElementById = (/** @type {string} */ id) => ids[id] ?? null;
globalThis.document = /** @type {any} */ (doc);
/** @type {any} */ (globalThis).CustomEvent = class { constructor(/** @type {string} */ t) { /** @type {any} */ (this).type = t; } };

const { initPasswordForce, passwordStepMayBeDue } = await import('../password-force.js');

const settle = () => new Promise(r => setTimeout(r, 20));
/** Press Enter with focus on `target`; report whether the overlay took the key. */
function enter(/** @type {any} */ target) {
    let prevented = false;
    ids.pwForceOverlay.fire('keydown', { key: 'Enter', target, preventDefault() { prevented = true; } });
    return prevented;
}

beforeEach(() => { setCalls = 0; reauthCalls = 0; authStatus = 'named'; setImpl = null; statusImpl = null; statusFromCache = false; lsDeleted.length = 0; dispatched.length = 0; stored.clear(); stored.set(MARKER, '1'); freshDom(); });

/** Let promise chains and the overlay's handlers run (setImmediate, so a mocked setTimeout cannot hold it). */
const flush = async () => { for (let i = 0; i < 5; i++) await new Promise(r => setImmediate(r)); };
/** Open the overlay and wait for it to take focus. `done` resolves when it closes.
 *  @returns {Promise<{ done: Promise<boolean> }>} */
async function openOverlay() {
    const done = initPasswordForce('G. Miller');
    for (let i = 0; i < 40 && doc.activeElement !== ids.pwfNew; i++) await new Promise(r => setTimeout(r, 5));
    assert.equal(doc.activeElement, ids.pwfNew, 'premise: the overlay is up');
    return { done };
}

test('a password that HAS changed closes the overlay while its stamp is still on its way (settings-ops-2)', async () => {
    // The 8-second deadline covered the migration stamp as well — a Firestore write that settles only
    // when the server acknowledges it — so where commits were slow, a password that had changed read
    // "We couldn't confirm whether your password was updated", with Save stuck on "Still saving…".
    setImpl = async () => ({ stamp: new Promise(() => {}) });   // changed; the stamp is never acknowledged
    const { done } = await openOverlay();
    ids.pwfNew.value = ids.pwfConfirm.value = 'a-real-password-9';
    enter(ids.pwfConfirm);
    const closed = await Promise.race([done, new Promise(r => setTimeout(() => r('still open'), 300))]);
    assert.equal(closed, true, 'the member was held on an overlay for a stamp, not for their password');
    assert.ok(dispatched.includes('myb:password-set'), 'and the host page was told');
    assert.equal(ids.pwfEscape.hidden, true, 'nothing went wrong, so no escape was offered');
});

// THE CARET AFTER A REFUSAL (review, 11 Nov 2026). With no field to point at it went nowhere — inside a
// mandatory overlay — and once it did move, it moved even when the member had already gone elsewhere.
test('a refusal with no field to point at puts the caret on the way out it offers', async () => {
    setImpl = async () => { throw Object.assign(new Error('offline'), { code: 'auth/network-request-failed' }); };
    await openOverlay();
    ids.pwfNew.value = ids.pwfConfirm.value = 'a-real-password-9';
    enter(ids.pwfConfirm);
    await flush();
    assert.equal(ids.pwfEscape.hidden, false, 'premise: a failure no retyping gets past offers the way out');
    assert.equal(doc.activeElement, ids.pwfEscape, 'the caret was left nowhere inside a mandatory overlay');
});

test('…but a caret the member has moved while the save was out stays where they put it', async () => {
    /** @type {(e: any) => void} */ let refuse = () => {};
    setImpl = () => new Promise((_r, j) => { refuse = j; });
    await openOverlay();
    ids.pwfNew.value = ids.pwfConfirm.value = 'a-real-password-9';
    enter(ids.pwfConfirm);
    await flush();
    ids.pwfToggle.focus();                                   // the member moves on while it is out
    refuse(Object.assign(new Error('weak'), { code: 'auth/weak-password' }));
    await flush();
    assert.match(ids.pwfError.textContent, /too weak/, 'premise: the refusal arrived');
    assert.equal(doc.activeElement, ids.pwfToggle, 'the caret was pulled from where the member had put it');
});

// THE ACCOUNT SIGNED IN IS NOT THIS PAGE'S MEMBER (audit A3/B4): `changeOwnPassword` refuses, coded, and
// the overlay words it through the ladder Settings reads too — never as a wrong password, and never by
// asking for the current password, which cannot get past it.
test('a refusal because the signed-in account is somebody else\'s is worded by the shared ladder', async () => {
    const { passwordChangeFailure } = await import('../auth-identity.js');
    setImpl = async () => { throw Object.assign(new Error('not this member'), { code: 'myb/account-mismatch' }); };
    await openOverlay();
    ids.pwfNew.value = ids.pwfConfirm.value = 'a-real-password-9';
    enter(ids.pwfConfirm);
    await flush();
    assert.equal(setCalls, 1, 'premise: the save was tried');
    assert.equal(ids.pwfError.textContent, passwordChangeFailure('myb/account-mismatch', true).message,
        'the overlay did not word the refusal through the shared ladder');
    assert.doesNotMatch(ids.pwfError.textContent, /incorrect/i, 'a member whose password is fine was told it is wrong');
    assert.equal(ids.pwfCurrentWrap.hidden, true, 'it asked for the current password, which cannot get past it');
    ids.pwfEscape.hidden = false; ids.pwfEscape.click();        // leave, so the overlay is not open for later tests
});

test('the Enter that confirms an input method\'s composition is left to it (review, 11 Nov 2026)', async () => {
    await openOverlay();
    let prevented = false;
    ids.pwForceOverlay.fire('keydown', { key: 'Enter', isComposing: true, target: ids.pwfNew, preventDefault() { prevented = true; } });
    assert.equal(prevented, false, 'the overlay took a composition\'s Enter');
    assert.equal(doc.activeElement, ids.pwfNew, 'a composition\'s Enter moved the caret to Confirm');
});

test('after "Continue for now", a password change that lands late still tells the host page', async (t) => {
    // The overlay is HIDDEN by the escape, not removed, so the late outcome still reaches the page —
    // the Settings card re-reads the member's status on it. The member was already told to keep and
    // try the new password, which is right under both outcomes.
    /** @type {() => void} */ let land = () => {};
    setImpl = () => new Promise(r => { land = () => r({ stamp: Promise.resolve(true) }); });
    await openOverlay();
    t.mock.timers.enable({ apis: ['setTimeout'] });
    ids.pwfNew.value = ids.pwfConfirm.value = 'a-real-password-9';
    enter(ids.pwfConfirm);
    await flush();
    t.mock.timers.tick(8000);                                   // SAVE_TIMEOUT_MS passes, the change still out
    await flush();
    assert.equal(ids.pwfEscape.hidden, false, 'premise: the outcome is unknown, so the escape is offered');
    ids.pwfEscape.click();                                      // Continue for now
    assert.deepEqual(dispatched, [], 'premise: nothing told yet');
    land();
    await flush();
    assert.deepEqual(dispatched, ['myb:password-set']);
});

// THE WRITE IS COUNTED FOR AS LONG AS IT RUNS (audit E5). A release's reload waits for `writesInFlight`
// (slow-save.js) on the pages that ask, and the forced change can open on any page; its write was counted
// by none, so an update could reload the page mid-write. Past the overlay's own deadline too: that ends
// the WAIT, never the write.
test('the password write is counted until it settles — past the overlay\'s own wait', async (t) => {
    const { backgroundWritesInFlight } = await import('../claim-retry.js');
    /** @type {() => void} */ let land = () => {};
    setImpl = () => new Promise(r => { land = () => r({ stamp: Promise.resolve(true) }); });
    await openOverlay();
    t.mock.timers.enable({ apis: ['setTimeout'] });
    const before = backgroundWritesInFlight();
    ids.pwfNew.value = ids.pwfConfirm.value = 'a-real-password-9';
    enter(ids.pwfConfirm);
    await flush();
    assert.equal(backgroundWritesInFlight(), before + 1, 'the write is not counted, so a release could reload over it');
    t.mock.timers.tick(8000);                                   // SAVE_TIMEOUT_MS passes, the change still out
    await flush();
    assert.equal(ids.pwfEscape.hidden, false, 'premise: the overlay has stopped waiting');
    assert.equal(backgroundWritesInFlight(), before + 1, 'the count ended with the overlay\'s wait, not the write');
    land();
    await flush();
    assert.equal(backgroundWritesInFlight(), before, 'a write that landed is still counted — every later reload is held');
    ids.pwfEscape.click();                                      // leave, so the overlay is not open for later tests
});

test('…and a write that is REFUSED stops being counted, so no reload is held for ever', async () => {
    const { backgroundWritesInFlight } = await import('../claim-retry.js');
    setImpl = async () => { throw Object.assign(new Error('offline'), { code: 'auth/network-request-failed' }); };
    await openOverlay();
    const before = backgroundWritesInFlight();
    ids.pwfNew.value = ids.pwfConfirm.value = 'a-real-password-9';
    enter(ids.pwfConfirm);
    await flush();
    assert.equal(setCalls, 1, 'premise: the save was tried');
    assert.equal(backgroundWritesInFlight(), before, 'a refused write is still counted');
    ids.pwfEscape.click();
});

test('Enter in the revealed current-password field re-authenticates and saves', async () => {
    void initPasswordForce('G. Miller');                       // resolves only when the overlay closes
    for (let i = 0; i < 40 && doc.activeElement !== ids.pwfNew; i++) await new Promise(r => setTimeout(r, 5));
    assert.equal(doc.activeElement, ids.pwfNew, 'premise: the overlay is up');

    ids.pwfNew.value = ids.pwfConfirm.value = 'a-real-password-9';
    assert.equal(enter(ids.pwfConfirm), true, 'a new-password field still submits');
    await settle();
    assert.equal(setCalls, 1);
    assert.equal(ids.pwfCurrentWrap.hidden, false, 'premise: the stale sign-in revealed the current-password box');
    assert.equal(doc.activeElement, ids.pwfCurrent, 'premise: and focused it');

    assert.equal(enter(ids.pwfEscape), false, 'a button never takes the key — it activates itself');
    await settle();
    assert.equal(reauthCalls, 0);

    ids.pwfCurrent.value = 'miller';
    assert.equal(enter(ids.pwfCurrent), true, 'the current-password box submits too');
    await settle();
    assert.equal(reauthCalls, 1, 'the re-authentication ran');
    assert.equal(setCalls, 2, 'and the save was retried');
});

test('the one-shot marker is consumed, so a later load is never taken for a sign-in', async () => {
    authStatus = 'none';                                       // refused below — this is about the marker
    assert.equal(await initPasswordForce('G. Miller'), false);
    assert.ok(lsDeleted.includes(MARKER),
        'the marker was left in place, so the NEXT load would be treated as a sign-in too');
});

// ── An ORDINARY open asks too (owner, 26 Nov 2026): the installed app no longer signs anyone out, so
// a member on the surname would otherwise never be asked. ──────────────────────────────────────────
test('an ordinary open compels a member still on the surname — and asks for the current password from the start', async () => {
    stored.delete(MARKER);
    let read = 0;
    statusImpl = async () => { read++; return {}; };           // {}: not migrated
    const done = initPasswordForce('G. Miller');
    for (let i = 0; i < 40 && doc.activeElement !== ids.pwfNew; i++) await new Promise(r => setTimeout(r, 5));
    assert.equal(doc.activeElement, ids.pwfNew, 'the overlay did not open on an ordinary open');
    assert.equal(read, 1);
    assert.equal(ids.pwfCurrentWrap.hidden, false, 'weeks after a sign-in, Firebase needs the current password: ask for it up front');
    ids.pwfEscape.click();
    await done;
});

test('after a sign-in the current-password box stays hidden — the sign-in was seconds ago', async () => {
    const done = initPasswordForce('G. Miller');
    for (let i = 0; i < 40 && doc.activeElement !== ids.pwfNew; i++) await new Promise(r => setTimeout(r, 5));
    assert.equal(ids.pwfCurrentWrap.hidden, true);
    ids.pwfEscape.click();
    await done;
});

test('an ordinary open costs nothing once this device has seen the member\'s own password', async () => {
    stored.delete(MARKER);
    let read = 0;
    statusImpl = async () => { read++; return { passwordSetAt: { toMillis: () => 1 } }; };
    assert.equal(await initPasswordForce('G. Miller'), false);
    assert.equal(read, 1, 'the first open asks the server');
    assert.equal(stored.get(KNOWN), '1', 'and keeps the answer');
    assert.equal(await initPasswordForce('G. Miller'), false);
    assert.equal(read, 1, 'the next open needs no read at all');
});

test('a sign-in asks the server whatever this device remembers — and forgets a "migrated" the server denies', async () => {
    stored.set(KNOWN, '1');                                    // e.g. remembered from before an admin reset
    statusImpl = async () => ({});                             // the server: back on the surname
    const done = initPasswordForce('G. Miller');
    for (let i = 0; i < 40 && doc.activeElement !== ids.pwfNew; i++) await new Promise(r => setTimeout(r, 5));
    assert.equal(doc.activeElement, ids.pwfNew, 'a remembered answer must never stop the step after a sign-in');
    assert.equal(stored.has(KNOWN), false, 'the stale "migrated" was kept, so later opens would skip the step');
    ids.pwfEscape.click();
    await done;
});

// A reset ends in a sign-in on the surname. When the read after it failed, the device kept its old
// "own password" and skipped every later open — and the installed app may never sign in by hand again
// (24-hour check, 27 Nov 2026). The Calendar's `passwordStepMayBeDue` read the same note.
test('a sign-in whose status read fails forgets the old "own password", so the next open asks again', async () => {
    stored.set(KNOWN, '1');                                    // remembered from before the admin reset
    statusImpl = async () => { throw new Error('offline'); };  // the read after the sign-in fails
    assert.equal(await initPasswordForce('G. Miller'), false, 'a failed read never blocks');
    assert.equal(stored.has(KNOWN), false, 'the old "own password" outlived the sign-in');
    assert.equal(passwordStepMayBeDue('G. Miller'), true, 'the Calendar would skip the step on every later open');

    statusImpl = async () => ({});                             // the next open reads: on the surname
    const done = initPasswordForce('G. Miller');
    for (let i = 0; i < 40 && doc.activeElement !== ids.pwfNew; i++) await new Promise(r => setTimeout(r, 5));
    assert.equal(doc.activeElement, ids.pwfNew, 'the next ordinary open did not ask');
    ids.pwfEscape.click();
    await done;
});

test('passwordStepMayBeDue: a sign-in marker, or no note of the member\'s own password, makes the step due', () => {
    stored.clear();
    assert.equal(passwordStepMayBeDue('G. Miller'), true, 'nothing known: due');
    stored.set(KNOWN, '1');
    assert.equal(passwordStepMayBeDue('G. Miller'), false, 'own password seen, no sign-in: nothing to do');
    stored.set(MARKER, '1');
    assert.equal(passwordStepMayBeDue('G. Miller'), true, 'a sign-in is always due');
});

test('a load whose identity is not a named member is never compelled — whatever the marker says', async () => {
    for (const status of ['signedOut', 'degraded', 'anonymous', 'initialising']) {
        doc.activeElement = null;
        authStatus = status;
        const r = await Promise.race([initPasswordForce('G. Miller'), new Promise(res => setTimeout(() => res('opened'), 200))]);
        assert.equal(r, false, `the overlay compelled a ${status} load`);
        assert.notEqual(doc.activeElement, ids.pwfNew, `the overlay opened for a ${status} load`);
    }
});

test('Show is a plain button that names what it will do — never a toggle as well (sessions-5)', async () => {
    // With `aria-pressed` beside the changing name, a screen reader read "Hide password, pressed": a
    // toggle's label must not change with its state (WAI-ARIA APG, Button). The name has to change
    // here, because it carries the visible "Show"/"Hide" — so the pressed state is what goes.
    void initPasswordForce('G. Miller');                       // resolves only when the overlay closes
    for (let i = 0; i < 40 && doc.activeElement !== ids.pwfNew; i++) await new Promise(r => setTimeout(r, 5));
    assert.equal(doc.activeElement, ids.pwfNew, 'premise: the overlay is up');
    ids.pwfToggle.click();
    assert.equal(ids.pwfNew.type, 'text');
    assert.equal(ids.pwfConfirm.type, 'text', 'both new-password fields are shown together');
    assert.equal(ids.pwfToggle.textContent, 'Hide');
    assert.equal(ids.pwfToggle.attrs['aria-label'], 'Hide password');
    assert.equal('aria-pressed' in ids.pwfToggle.attrs, false, 'a changing name AND a pressed state contradict each other');
    ids.pwfToggle.click();
    assert.equal(ids.pwfNew.type, 'password');
    assert.equal(ids.pwfToggle.attrs['aria-label'], 'Show password');
});

test('a rate-limited save offers the escape — the member cannot proceed by typing', async () => {
    setImpl = async () => { throw Object.assign(new Error('slow down'), { code: 'auth/too-many-requests' }); };
    const done = initPasswordForce('G. Miller');               // resolves when the overlay closes
    for (let i = 0; i < 40 && doc.activeElement !== ids.pwfNew; i++) await new Promise(r => setTimeout(r, 5));
    assert.equal(doc.activeElement, ids.pwfNew, 'premise: the overlay is up');
    ids.pwfNew.value = ids.pwfConfirm.value = 'a-real-password-9';
    enter(ids.pwfConfirm);
    await settle();
    assert.equal(setCalls, 1, 'premise: the save was tried');
    assert.equal(ids.pwfEscape.hidden, false, 'a rate-limited member was left with no way out');
    ids.pwfEscape.click();                                     // leave, so the overlay is not open for later tests
    await Promise.race([done, settle()]);
});


// ── A MANDATORY SCREEN MUST NEVER BECOME A LOCKOUT (sign-in check, 11 Nov 2026) ───────────────────────
// Two of the overlay's ways out had nothing holding them: a status read that fails lets the member
// through rather than compelling them on a guess, and a save that cannot reach the server offers the
// escape, as a rate limit does. Breaking either left every suite green.
test('a status read that fails lets the member through — the overlay never opens', async () => {
    statusImpl = async () => { throw Object.assign(new Error('offline'), { code: 'unavailable' }); };
    assert.equal(await initPasswordForce('G. Miller'), false);
    assert.equal(doc.activeElement, null, 'the overlay opened on a read nobody could complete');
});

test('an answer from this device\'s offline copy is not trusted — the overlay stays shut', async () => {
    // The copy can still say "surname" after the member chose their own password on another device; the
    // mandatory screen then told them, offline, that their current password was their surname.
    stored.delete(MARKER);                                     // an ordinary open
    statusFromCache = true;
    assert.equal(await initPasswordForce('G. Miller'), false);
    assert.equal(doc.activeElement, null, 'the overlay opened on the offline copy');
    assert.ok(!lsDeleted.includes(KNOWN), 'a read that was not made decides nothing about the "own password" note');
});

test('an offline or timed-out save offers the escape too — typing again cannot help', async () => {
    for (const code of ['auth/network-request-failed', 'myb/timeout']) {
        freshDom(); setCalls = 0;
        setImpl = async () => { throw Object.assign(new Error('no connection'), { code }); };
        const { done } = await openOverlay();
        ids.pwfNew.value = ids.pwfConfirm.value = 'a-real-password-9';
        enter(ids.pwfConfirm);
        await settle();
        assert.equal(setCalls, 1, `premise: the save was tried (${code})`);
        assert.equal(ids.pwfEscape.hidden, false, `${code}: a member who cannot reach the server was left with no way out`);
        ids.pwfEscape.click();
        await Promise.race([done, settle()]);
    }
});
