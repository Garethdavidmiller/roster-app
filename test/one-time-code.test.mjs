// @lane hygiene
/**
 * one-time-code.test.mjs — every sentence the two halves of a one-time code say: the admin's (operations-code.js) and
 * the member's, on the sign-in card (login-code.js). The pages drive them through the real buttons in
 * e2e/operations-accounts.spec.js and e2e/auth-code.spec.js; this holds the RULES on their own, in the no-install lane.
 *
 * The rules (the module headers have the reasoning):
 *  - an ordinary code changes nothing until it is used, so no failure may suggest the password moved; a LOST PHONE's
 *    shuts the account out first, so one nobody heard back from must say it may have;
 *  - a lost-phone step that did not finish is said, never assumed;
 *  - the card has words for EVERY reason the server gives, and says "couldn't confirm" only where nobody knows.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { codeProblem, codeRefusal } from '../login-code.js';
import { HAVE_CODE_LABEL } from '../login-markup.js';
import { serverError, FETCH_TIMEOUT_CODE } from '../fetch-timeout.js';
import { RESET_NOT_SENT } from '../account-calls.js';

// overlay-history.js, which the pop-up's module reaches, listens for Back as it loads.
globalThis.window = /** @type {any} */ ({ addEventListener() {} });
const { codeQuestion, codeFailure, codeGiven } = await import('../operations-code.js');

const NAME = 'A. Member';
const answered = (/** @type {number} */ status, /** @type {object|string} */ body) => serverError(status, typeof body === 'string' ? body : JSON.stringify(body));
const timedOut = () => new Error('Timed out', { cause: Object.assign(new Error('timeout'), { code: FETCH_TIMEOUT_CODE }) });
const flat = (/** @type {string} */ s) => s.replace(/\u00a0/g, ' ');

// THE ADMIN

test('the question: the current password still works, the box says what a lost phone changes, and the older Reset is the second choice', () => {
    const q = codeQuestion(NAME);
    assert.match(q.title, new RegExp(NAME));
    assert.match(q.message, /lasts 24 hours/);
    assert.match(q.message, /current password still works until they use it/);
    assert.equal(q.option.label, 'Their phone is lost or stolen');
    assert.match(q.option.hint, /password stops working now/);
    assert.equal(q.other.label, 'Reset to their surname instead');
    assert.equal('danger' in q, false, 'an ordinary code destroys nothing, so its button is not red');
});

for (const [what, err, asked, want] of /** @type {Array<[string, unknown, object, { retry: boolean, title: string, says: RegExp, never?: RegExp }]>} */ ([
    ['never sent, for want of a signal', Object.assign(new Error('x'), { code: RESET_NOT_SENT }), {},
        { retry: true, title: 'No code was made', says: /nothing has changed for A\. Member[\s\S]*select Try again/ }],
    ['never sent, signed out in another tab', Object.assign(new Error('x'), { code: RESET_NOT_SENT, signedOut: true }), {},
        { retry: false, title: 'No code was made', says: /no longer signed in as the admin[\s\S]*sign in again/, never: /signal|Try again/ }],
    ['a refusal, in the server\'s words', answered(404, { error: 'A. Member has no account yet. Run Set up accounts first.' }), {},
        { retry: false, title: 'No code was made', says: /^A\. Member has no account yet\. Run Set up accounts first\.$/ }],
    ['a refusal of the sign-in itself', answered(403, { error: 'Forbidden — admin claim required' }), {},
        { retry: false, title: 'No code was made', says: /no longer signed in as the admin, so nothing has changed for A\. Member[\s\S]*sign back in/, never: /claim|Forbidden/ }],
    ['a refusal that is a web page', answered(404, '<!doctype html><title>Not Found</title>'), {},
        { retry: false, title: 'No code was made', says: /answered 404 without a reason/, never: /</ }],
    ['a fault the endpoint put into words', answered(503, { error: 'The code could not be saved, so there is none to give. Try again.' }), {},
        { retry: true, title: 'There is no code to give yet', says: /^The code could not be saved/ }],
    ['no answer in time', timedOut(), {},
        { retry: true, title: 'Couldn’t get the code', says: /didn’t answer in time[\s\S]*the next one replaces it/, never: /password|tick/ }],
    ['a dropped connection', new TypeError('Load failed'), {},
        { retry: true, title: 'Couldn’t get the code', says: /No answer came back/, never: /password/ }],
    ['a gateway\'s own 502', answered(502, { error: 'Bad gateway' }), {},
        { retry: true, title: 'Couldn’t get the code', says: /No answer came back/, never: /Bad gateway/ }],
    ['an answer with no code in it', null, {}, { retry: true, title: 'Couldn’t get the code', says: /no code to show/ }],
    ['no answer in time, for a lost phone', timedOut(), { lostDevice: true },
        { retry: true, title: 'Couldn’t get the code', says: /old password may already have stopped working[\s\S]*Try again\. The box will still be ticked\.$/ }],
])) {
    test(`no code came back: ${what}`, () => {
        const { retry, note } = codeFailure(NAME, err, asked);
        assert.equal(retry, want.retry);
        assert.equal(note.title, want.title);
        assert.match(note.message, want.says);
        if (want.never) assert.doesNotMatch(note.message, want.never);
        assert.doesNotMatch(note.message, / \n|undefined|null/);
    });
}

test('the pop-up says when the code ends in London time, how it is used, and that it is seen once', () => {
    const said = codeGiven(NAME, { code: 'x', expiresAt: '2026-06-27T22:30:00.000Z' });
    assert.equal(said.title, 'Code for A. Member');
    assert.equal(said.until, 'Works once, until 23:30 on Sat 27 Jun', 'summer time');
    assert.equal(said.warning, '');
    assert.ok(flat(said.message).includes(`“${HAVE_CODE_LABEL}”`), 'the admin reads out the button the member will look for');
    assert.match(said.message, /only time you’ll see it/);
    assert.doesNotMatch(said.message, /no longer works/, 'an ordinary code leaves the password alone');
    assert.equal(codeGiven(NAME, null).until, 'Works once, and lasts 24 hours', 'no date invented');
});

test('a lost phone\'s code: never told to the lost phone, and a step that did not finish leads', () => {
    const lost = (/** @type {object} */ r) => codeGiven(NAME, { code: 'x', lostDevice: true, revoked: true, ...r }, { lostDevice: true });
    assert.equal(lost({}).warning, '');
    assert.match(lost({}).message, /another phone, never the lost one: their old password no longer works/);
    assert.match(lost({ revoked: false }).warning, /couldn’t be signed out straight away/);
    assert.match(lost({ pushReleaseFailed: true }).warning, /notifications couldn’t be switched off/);
    // The box was ticked and the answer does not say it ran: the old password must not be called dead.
    const ignored = codeGiven(NAME, { code: 'x' }, { lostDevice: true });
    assert.match(ignored.warning, /didn’t run, so their old password still works/);
    assert.doesNotMatch(ignored.message, /no longer works/);
});

// THE MEMBER

test('what is typed: nothing, part of a code, a whole one however it is spaced', () => {
    assert.equal(codeProblem('  - '), 'Enter the code the admin gave you.');
    assert.match(codeProblem('J7KM-42'), /ten letters and numbers/i);
    assert.match(codeProblem('J7KM-42PX-QTT'), /ten letters and numbers/i);
    for (const whole of ['J7KM-42PX-QT', 'j7km42pxqt', ' J7KM 42PX QT ']) assert.equal(codeProblem(whole), '', whole);
});

test('every reason the server gives has its own words, the box it is about, and is unsure only where nobody knows', () => {
    const src = readFileSync(new URL('../functions/recovery-codes.js', import.meta.url), 'utf8');
    const table = /const REFUSALS = [^{]*\{([\s\S]*?)\n\}/.exec(src)?.[1] ?? '';
    const given = [...table.matchAll(/^\s*(\w+):\s*\{/gm)].map(m => m[1]).concat([...src.matchAll(/reason: '(\w+)'/g)].map(m => m[1])).sort();
    const card = /** @type {Record<string, [('code'|'new'|null), RegExp]>} */ ({
        account: [null, /password hasn’t changed/],
        closed: [null, /can’t be used at the moment/],
        code: ['code', /didn’t work/],
        password: ['new', /^Choose something else\.$/],
        shape: ['code', /ten letters and numbers/i],
        spent: ['code', /hasn’t changed, and that code is now used up/],
        trouble: [null, /hasn’t changed\. Try again/],
        unconfirmed: [null, /couldn’t confirm whether your password changed/],
    });
    assert.deepEqual(given, Object.keys(card), 'a reason the card has no words for, or words for one that has gone');
    for (const [reason, [at, says]] of Object.entries(card)) {
        const said = codeRefusal(answered(400, { error: 'Choose something else', reason }));
        assert.match(said.line, says, reason);
        assert.equal(said.at, at, reason);
        assert.equal(said.unsure, reason === 'unconfirmed', reason);
    }
});

test('an answer that is not the endpoint\'s: unknown, unless it says the name is not on the list', () => {
    for (const err of [timedOut(), new TypeError('Failed to fetch'), answered(502, '<html>'), answered(500, { error: 'x' })]) {
        const said = codeRefusal(err);
        assert.equal(said.unsure, true, String(err));
        assert.match(said.line, /try your new password first/, 'it may be set, so the way in is the new one');
    }
    const unknown = codeRefusal(answered(404, { error: 'Unknown member' }));
    assert.equal(unknown.unsure, false);
    assert.match(unknown.line, /isn’t on the app’s list/);
});
