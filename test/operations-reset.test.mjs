// @lane hygiene
/**
 * operations-reset.test.mjs — every sentence Operations → Account status → Reset says, held to what the
 * server's answer reports (operations-reset.js). The page drives these through the real button in
 * e2e/operations-accounts.spec.js; this holds the RULES on their own, every combination of stages, fast, in the
 * no-install lane — so a sentence that claims more than the answer said fails here first.
 *
 * The rules (the module header has the reasoning):
 *  - a timeout is not a failure: no Retry, and nothing may say the reset failed;
 *  - a refusal (4xx) names its reason and offers no Retry; markup is never shown as a reason;
 *  - a 503 or 500 the endpoint answered in a sentence is shown as written, beside Retry;
 *  - any other failure — a dropped connection, a 502/504, a 5xx with no sentence — may have gone through, and says so
 *    in the timeout's words, beside Retry (owner, 16 Dec 2026);
 *  - an answered reset is reported from its stages, and a ticked lost-phone box an older server ignored
 *    is said, never assumed to have run.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { resetQuestion, resetFailure, resetOutcome, LOST_PHONE, endpointSentence, isMarkup, answeredLine } from '../operations-reset.js';
import { FETCH_TIMEOUT_CODE } from '../fetch-timeout.js';
import { buildAccountCalls } from '../account-calls.js';
import { createRowLedger, paintCode } from '../operations-account-row.js';

const NAME = 'A. Member';
const LANDED = Object.freeze({ success: true, revoked: true, notified: true });
/** What firebase-client.js's resetMemberPassword throws for a non-2xx answer. */
const answered = (/** @type {number} */ status, /** @type {string} */ body) => new Error(`Server responded ${status}: ${body}`);

test('the question asks about a lost phone with a box that names what ticking it changes', () => {
    const q = resetQuestion(NAME);
    assert.equal(q.title, 'Reset password?');
    assert.equal(q.confirmLabel, 'Reset password');
    assert.equal(q.danger, true);
    assert.ok(q.message.includes(`Reset ${NAME}’s password to their surname and sign them out`));
    // What the server does (functions/auth-endpoints.js): the old password stops at once, and a notice goes unless ticked.
    assert.match(q.message, /current password stops working straight away/);
    assert.match(q.message, /Unless you tick the box below, a notice goes to their devices/);
    assert.doesNotMatch(q.message, /'/, 'curly apostrophes in visible copy');
    assert.equal(q.option, LOST_PHONE, 'the dialog carries the one lost-phone option');
    assert.equal(LOST_PHONE.label, 'Their phone is lost or stolen');
    assert.match(LOST_PHONE.hint, /No reset notice is sent/);
    assert.match(LOST_PHONE.hint, /you tell them yourself/);
});

test('a timeout offers no Retry and never says the reset failed', () => {
    const err = new Error('The reset was sent, but the server did not answer in time');
    /** @type {any} */ (err).cause = Object.assign(new Error('timeout'), { code: FETCH_TIMEOUT_CODE });
    const { retry, note } = resetFailure(NAME, err);
    assert.equal(retry, false, 'a Retry would describe an outcome nobody knows');
    assert.equal(note?.title, 'Couldn’t confirm the reset');
    assert.match(note?.message ?? '', /may still have gone through/);
    assert.doesNotMatch(note?.message ?? '', /failed/i);
});

test('a refusal names its reason and offers no Retry; markup is never shown as a reason', () => {
    const refused = resetFailure(NAME, answered(409, JSON.stringify({ error: 'Firebase refused the new password. Nothing was changed.' })));
    assert.equal(refused.retry, false);
    assert.deepEqual(refused.note, { title: 'The reset was refused', message: 'Firebase refused the new password. Nothing was changed.' });

    const page = resetFailure(NAME, answered(404, '<!doctype html><title>Not Found</title>'));
    assert.equal(page.retry, false);
    assert.equal(page.note?.message, 'The server answered 404 without a reason this page can show. Nothing was reset.');
});

// "Forbidden — admin claim required" was read out to the admin, who has never heard of a claim.
test('a refusal of the sign-in itself is said in words, for a reset and every "Couldn’t …" on the page', () => {
    for (const status of [401, 403]) {
        const err = new Error(`Server responded ${status}: {"error":"Forbidden — admin claim required"}`);
        const { retry, note } = resetFailure('A. Member', err);
        assert.equal(retry, false);
        assert.match(note.message, /^This page is no longer signed in as the admin, so A\. Member’s password has not changed\.\n\nSign out, sign back in, then /);
        assert.equal(answeredLine(err), 'this page is no longer signed in as the admin. Sign out, sign back in, then try again.');
    }
    assert.equal(answeredLine(new Error('Server responded 409: {"error":"Their account is disabled."}')), 'Their account is disabled.');
    assert.equal(answeredLine(new Error('Server responded 404: <!doctype html>')), 'the server answered 404. Try again in a few minutes.');
    assert.equal(answeredLine(new TypeError('Failed to fetch')), '', 'nobody answered, so it is the connection\'s to say');
});

test('a 503 and a 500 answered in a sentence are shown as written, beside Retry', () => {
    const unrecorded = resetFailure(NAME, answered(503, JSON.stringify({ error: 'Could not record the reset, so nothing was changed — try again' })));
    assert.equal(unrecorded.retry, true);
    assert.deepEqual(unrecorded.note, { title: 'The reset didn’t go through', message: 'Could not record the reset, so nothing was changed — try again' });

    // The server's "unknown outcome" (sign-in audit E1): the stamp was kept, and resetting again is safe.
    const unknown = `It isn’t known whether ${NAME}’s password changed: Firebase did not confirm it. Trying again is safe.`;
    const fivehundred = resetFailure(NAME, answered(500, JSON.stringify({ error: unknown })));
    assert.equal(fivehundred.retry, true);
    assert.equal(fivehundred.note?.title, 'The reset ran into a problem', 'a title that claims neither outcome');
    assert.equal(fivehundred.note?.message, unknown);
});

// A RESET THAT WAS NEVER SENT SAYS SO (18 Nov 2026). The admin's sign-in is renewed before the request, and a renewal
// that failed (offline, most often) reached the page unmarked: a bare "Retry" with no reason, though it is the one
// failure that knows nothing changed. Through the REAL caller (account-calls.js), as the page calls it.
test('a reset whose admin sign-in could not be renewed was never sent: Retry, and a reason that says nothing changed', async () => {
    const realFetch = globalThis.fetch;
    let fetched = 0;
    globalThis.fetch = /** @type {any} */ (async () => { fetched++; throw new Error('sent'); });
    try {
        const offline = Object.assign(new Error('Firebase: Error (auth/network-request-failed).'), { code: 'auth/network-request-failed' });
        const { resetMemberPassword } = buildAccountCalls({ auth: { currentUser: { getIdTokenResult: async () => { throw offline; } } } });
        const err = await resetMemberPassword(NAME).then(() => null, (/** @type {any} */ e) => e);
        assert.ok(err, 'premise: the call failed');
        assert.equal(fetched, 0, 'premise: nothing was sent');
        const { retry, note } = resetFailure(NAME, err);
        assert.equal(retry, true, 'nothing changed, so trying again is the right offer');
        assert.equal(note?.title, 'The reset wasn’t sent', 'a bare Retry gave the admin no reason');
        assert.match(note?.message ?? '', new RegExp(`nothing was sent and ${NAME.replace('.', '\\.')}’s password has not changed`));
        assert.equal(err.cause, offline, 'the renewal\'s own error is kept, for the console');
        // …and the button it tells the admin to press is the one the row draws for a Retry (a review, 18 Dec 2026: it
        // said "press Retry" beside a button that reads "Try again").
        const ledger = createRowLedger();
        ledger.setSaid(NAME, { reset: 'retry' });
        const btn = /** @type {any} */ ({ textContent: '', disabled: true, setAttribute() {}, classList: { toggle() {} } });
        paintCode(btn, NAME, ledger);
        assert.ok(note?.message.endsWith(`then select ${btn.textContent}.`), `names the row's button, "${btn.textContent}"`);
    } finally { globalThis.fetch = realFetch; }
});

// …and the same with no admin signed in here at all (whole-app review, 24 Nov 2026): it was a plain error, a bare Retry.
test('a reset with no admin signed in on this device was never sent either: the same reason, not a bare Retry', async () => {
    const { resetMemberPassword } = buildAccountCalls({ auth: { currentUser: null } });
    const err = await resetMemberPassword(NAME).then(() => null, (/** @type {any} */ e) => e);
    assert.ok(err, 'premise: the call failed');
    const { retry, note } = resetFailure(NAME, err);
    // …and it says the REAL cause (review of v26.72): it was told "no signal" and offered a Retry that cannot work.
    assert.equal(retry, false, 'Retry fails the same way until somebody signs in');
    assert.equal(note?.title, 'The reset wasn’t sent', 'a bare Retry gave the admin no reason');
    assert.match(note?.message ?? '', /no longer signed in as the admin/);
    assert.match(note?.message ?? '', /sign in again/);
    assert.doesNotMatch(note?.message ?? '', /signal|Retry/, 'not the renewal\'s cause or remedy');
});

// AN ANSWER NOBODY HAS SAYS WHAT THE TIMEOUT SAYS, BESIDE RETRY (owner, 16 Dec 2026 — the audit's 5a). A dropped
// connection, a 408, 502 or 504 from in front of the function, a 5xx with no sentence: the reset may have landed, exactly as
// with a timeout, and a bare "Try again" implied nothing had happened. Resetting again is harmless, so Retry stays.
test('a 5xx with no sentence, a 408/502/504 or a dropped connection may have gone through: it says so, beside Retry', () => {
    const timeout = Object.assign(new Error('timed out'), { cause: Object.assign(new Error('timeout'), { code: FETCH_TIMEOUT_CODE }) });
    const timedOutNote = resetFailure(NAME, timeout).note;
    for (const err of [
        answered(500, '<html><body>Internal error</body></html>'),
        answered(500, JSON.stringify({ error: '<b>broken</b>' })),
        answered(502, JSON.stringify({ error: 'Bad gateway' })),   // not one the endpoint writes
        answered(504, '<html>upstream request timeout</html>'),
        answered(408, JSON.stringify({ error: 'Request Timeout' })),   // the platform's: it may come while the reset runs
        answered(500, 'not json'),
        new TypeError('Failed to fetch'),   // Chrome
        new TypeError('Load failed'),       // Safari
    ]) {
        const { retry, note } = resetFailure(NAME, err);
        assert.equal(retry, true, `resetting again is harmless, so Retry stays: ${err.message}`);
        assert.equal(note.title, 'Couldn’t confirm the reset', err.message);
        assert.match(note.message, /may have reached the server, but no answer came back that this page can read/, err.message);
        assert.match(note.message, /It may still have gone through — their password may already be their surname/, err.message);
        assert.match(note.message, /Resetting again is safe\.$/, err.message);
        assert.doesNotMatch(note.message, /failed|<|Failed to fetch|Load failed|Bad gateway/i, `no raw words, and never "failed": ${err.message}`);
        // The timeout's own words, after the first sentence: one wording for "nobody knows".
        const tail = (/** @type {string} */ m) => m.slice(m.indexOf('It may still have gone through'));
        assert.equal(tail(note.message), tail(timedOutNote.message), err.message);
    }
});

// The page's ONE reading of an error body (the module's header, "A sentence, or markup"): Set up accounts and Document
// links read theirs through these two, so the rule is held here once.
test('endpointSentence shows the endpoint\'s own sentence and nothing else; isMarkup knows a page from a sentence', () => {
    assert.equal(endpointSentence(JSON.stringify({ error: '  Could not record the reset.  ' })), 'Could not record the reset.');
    for (const body of ['', 'not json', '<!doctype html><p>Error', JSON.stringify({ error: '<b>x</b>' }), JSON.stringify({ error: 42 }),
        JSON.stringify({ message: 'no error field' }), 'null', /** @type {any} */ (undefined)]) {
        assert.equal(endpointSentence(body), '', String(body));
    }
    for (const page of ['<!DOCTYPE html>', '<html>', '  <p>Server Error', 'Error: </body>', '<!-- x -->']) assert.equal(isMarkup(page), true, page);
    for (const sentence of ['Nothing was changed.', 'a < b and 3<4', 'Use the <surname> default']) {
        assert.equal(isMarkup(sentence), sentence === 'Use the <surname> default', sentence);
    }
});

test('a reset that did everything says nothing more than the row', () => {
    assert.equal(resetOutcome(NAME, LANDED), null);
    assert.equal(resetOutcome(NAME, undefined), null, 'an empty answer claims nothing');
});

// @guards reset-untold-member
test('a member nobody told is the admin\'s errand, whether or not the sign-out worked (E2)', () => {
    const untold = resetOutcome(NAME, { ...LANDED, notified: false });
    assert.equal(untold?.title, 'Password reset — tell them yourself');
    // `notified: false` is also a send that failed, so the line says what happened, never that the member has no notifications.
    assert.match(untold?.message ?? '', new RegExp(`No reset notice reached ${NAME.replace('.', '\\.')}’s devices, so they have not been told`));
    assert.doesNotMatch(untold?.message ?? '', /has no notifications/, 'a send that failed is blamed on the member\'s phone');
    assert.match(untold?.message ?? '', /their password is now their surname and they are signed out\./);
    assert.match(untold?.message ?? '', /They are signed out on every device\./);
    assert.doesNotMatch(untold?.message ?? '', /lost phone/, 'an ordinary reset never speaks of a lost phone');

    const both = resetOutcome(NAME, { ...LANDED, revoked: false, revokeFailed: true, notified: false });
    assert.equal(both?.title, 'Password reset — not signed out yet', 'the live sign-in leads');
    assert.match(both?.message ?? '', /ends every sign-in when it next renews, within the hour/);
    // The revoke is the MEMBER's whole sign-out, and the admin's device is not one of theirs: no "other devices".
    assert.match(both?.message ?? '', /They couldn’t be signed out of their devices straight away/);
    assert.doesNotMatch(`${both?.title} ${both?.message}`, /other devices/);
    assert.match(both?.message ?? '', /they have not been told/, 'and the untold member is no longer hidden');
    assert.doesNotMatch(both?.message ?? '', /and they are signed out/, 'never claims a sign-out that failed');
});

test('a lost-phone reset says what it did, that nobody was told, and that the surname works until a new password', () => {
    const lost = resetOutcome(NAME, { ...LANDED, notified: false, lostDevice: true, pushReleased: 2 }, { lostDevice: true });
    assert.equal(lost?.title, 'Password reset — tell them yourself');
    const m = lost?.message ?? '';
    assert.match(m, /signed out on every device, the lost phone included/);
    assert.match(m, /notifications are now off on every device/);
    assert.match(m, new RegExp(`No reset notice was sent\\. Tell ${NAME.replace('.', '\\.')} yourself`));
    assert.match(m, /their surname signs in to their account — on the lost phone too/);
    assert.doesNotMatch(m, /No reset notice reached/, 'the lost-phone reset says it in its own words');
});

test('a lost-phone reset whose notifications could not be switched off says so', () => {
    const failed = resetOutcome(NAME, { ...LANDED, notified: false, lostDevice: true, pushReleaseFailed: true }, { lostDevice: true });
    assert.equal(failed?.title, 'Password reset — notifications still on');
    assert.match(failed?.message ?? '', /couldn’t be switched off/);
    assert.match(failed?.message ?? '', /Reset again with the box ticked/);
    assert.doesNotMatch(failed?.message ?? '', /notifications are now off/);
});

test('a ticked box an older server ignored is said, never assumed to have run', () => {
    const toldAnyway = resetOutcome(NAME, LANDED, { lostDevice: true });
    assert.equal(toldAnyway?.title, 'Password reset — the lost-phone step didn’t run');
    assert.match(toldAnyway?.message ?? '', /the usual reset notice went to their devices/);
    assert.doesNotMatch(toldAnyway?.message ?? '', /No reset notice was sent/);

    const untold = resetOutcome(NAME, { ...LANDED, notified: false }, { lostDevice: true });
    assert.match(untold?.message ?? '', /The lost-phone step didn’t run\. Reset again with the box ticked\./);
    assert.match(untold?.message ?? '', /they have not been told/);

    assert.equal(resetOutcome(NAME, LANDED, { lostDevice: false }), null, 'an unticked box expects nothing more');
});

test('an account taken back waits on Set up accounts, and is never also called untold', () => {
    const back = resetOutcome(NAME, { ...LANDED, notified: false, takenBack: true });
    assert.equal(back?.title, 'Account taken back — run Set up accounts');
    assert.match(back?.message ?? '', /Run Set up accounts next/);
    assert.doesNotMatch(back?.message ?? '', /No reset notice reached|have not been told/, 'the outsider\'s devices were never the member\'s');

    const lostToo = resetOutcome(NAME, { ...LANDED, notified: false, takenBack: true, lostDevice: true, pushReleased: 0 }, { lostDevice: true });
    assert.equal(lostToo?.title, 'Account taken back — run Set up accounts');
    assert.match(lostToo?.message ?? '', /No reset notice was sent/);
});

test('a lost-phone reset whose sign-out failed never says they are signed out', () => {
    const r = resetOutcome(NAME, { ...LANDED, revoked: false, revokeFailed: true, notified: false, lostDevice: true, pushReleased: 1 }, { lostDevice: true });
    assert.equal(r?.title, 'Password reset — not signed out yet');
    assert.doesNotMatch(r?.message ?? '', /the lost phone included/);
    assert.doesNotMatch(r?.message ?? '', /, they are signed out,/);
    assert.match(r?.message ?? '', /their password is now their surname and the app asks for a new one/);
});
