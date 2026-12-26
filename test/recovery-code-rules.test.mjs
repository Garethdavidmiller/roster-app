// @lane hygiene
// The rules of a one-time code (functions/recovery-code-rules.js), at their edges; auth-endpoints.test.mjs drives the
// endpoints that ask them. Run: node scripts/run-tests.mjs test/recovery-code-rules.test.mjs
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { validateNewPassword, MIN_PASSWORD_LENGTH } from '../auth-identity.js';

const require = createRequire(new URL('../', import.meta.url));
const R = require('./functions/recovery-code-rules.js');

const NOW = Date.UTC(2026, 11, 26, 12);
const at = (/** @type {number} */ ms) => ({ toMillis: () => ms });

describe('what a code is', () => {
    test('ten characters of the thirty-two nobody mishears, never the same twice, read aloud in groups', () => {
        assert.equal(R.CODE_ALPHABET.length, 32, 'a byte\'s low five bits would favour some letters');
        assert.doesNotMatch(R.CODE_ALPHABET, /[ILOU]/);
        const made = Array.from({ length: 400 }, () => R.newCode());
        assert.equal(new Set(made).size, made.length);
        for (const code of made) assert.match(code, /^[0-9A-HJKMNP-TV-Z]{10}$/);
        assert.equal(new Set(made.join('')).size, 32, 'some characters never come up');
        assert.equal(R.groupCode('J7KM42PXQT'), 'J7KM-42PX-QT');
    });

    test('what is typed is read as the code it means, and anything else costs no try', () => {
        for (const typed of ['J7KM-42PX-QT', 'j7km42pxqt', ' J7KM 42PX QT ', 'j7km–42px–qt', 'J7KM\u201142PX\u2011QT']) {
            assert.equal(R.readCode(typed), 'J7KM42PXQT', typed);
        }
        assert.equal(R.readCode('oOiIlL-2345'), '0011112345', 'the letters it leaves out are the digits they look like');
        for (const typed of ['', 'J7KM-42PX-Q', 'J7KM-42PX-QTT', 'U7KM-42PX-QT', 'J7KM.42PX.QT', 'x'.repeat(65), null, 7, {}, undefined]) {
            assert.equal(R.readCode(typed), null, String(typed));
        }
        for (let i = 0; i < 50; i++) { const c = R.newCode(); assert.equal(R.readCode(R.groupCode(c)), c); }
    });

    test('it is kept as a salted hash that only the same code opens', async () => {
        const [a, b] = [await R.sealCode('J7KM42PXQT'), await R.sealCode('J7KM42PXQT')];
        assert.notEqual(a.hash, b.hash, 'one salt for all would let one search open every code');
        assert.doesNotMatch(JSON.stringify(a), /J7KM/i);
        assert.equal(await R.codeMatches('J7KM42PXQT', a), true);
        assert.equal(await R.codeMatches('J7KM42PXQV', a), false);
        assert.equal(await R.codeMatches('J7KM42PXQT', { salt: a.salt, hash: 'ab' }), false, 'a damaged hash matches nothing');
    });

    test('the password for a lost phone is one nobody knows', () => {
        assert.ok(R.unknownPassword().length >= 40);
        assert.notEqual(R.unknownPassword(), R.unknownPassword());
    });
});

describe('when a code may still be tried', () => {
    const good = { salt: 'aa', hash: 'bb', attempts: 0, issuedAt: at(NOW - 100), expiresAt: at(NOW + 1) };
    test('until its time, its fifth wrong try, or its use — and never when that cannot be read', () => {
        assert.deepEqual(R.liveCode(good, undefined, NOW), { salt: 'aa', hash: 'bb', tries: 0 });
        assert.equal(R.liveCode({ ...good, attempts: R.CODE_TRIES - 1 }, {}, NOW)?.tries, R.CODE_TRIES - 1, 'the last try is a try');
        for (const [why, record] of /** @type {[string, any][]} */ ([
            ['none was given', undefined], ['its time is now', { ...good, expiresAt: at(NOW) }],
            ['every try is used', { ...good, attempts: R.CODE_TRIES }], ['it was used', { ...good, usedAt: at(NOW - 5) }],
            ['its end is missing', { ...good, expiresAt: undefined }], ['its end is not a time', { ...good, expiresAt: 'tomorrow' }],
            ['its tries are missing', { ...good, attempts: undefined }], ['its tries are not a number', { ...good, attempts: 'none' }],
            ['its hash has gone', { ...good, hash: undefined }], ['its salt is empty', { ...good, salt: '' }],
            ['when it was given cannot be read', { ...good, issuedAt: undefined }],
        ])) assert.equal(R.liveCode(record, {}, NOW), null, why);
        assert.equal(R.liveCode({ ...good, attempts: 9 }, {}, NOW, { counted: true })?.tries, 9, 'a try already counted hands back the count, for the endpoint to refuse');
        assert.equal(R.liveCode({ ...good, attempts: 1, usedAt: at(NOW) }, {}, NOW, { counted: true }), null);
    });

    test('and until the password is set any other way after it was given', () => {
        for (const field of ['resetAt', 'passwordSetAt']) {
            assert.equal(R.liveCode(good, { [field]: at(NOW - 99) }, NOW), null, `${field} after it`);
            assert.ok(R.liveCode(good, { [field]: at(NOW - 100) }, NOW), `${field} before it: a lost phone is stamped, then given its code`);
        }
        assert.ok(R.liveCode(good, { resetAt: 'junk', passwordSetAt: null }, NOW), 'a stamp nobody can read is no evidence');
    });
});

test('the server refuses exactly the passwords the sign-in card refuses', () => {
    assert.equal(R.MIN_PASSWORD_LENGTH, MIN_PASSWORD_LENGTH);
    for (const name of ['L. Spexample', 'A. Ng-Ab', 'Madonna']) {
        for (const pw of ['', 'short', 'sevench', 'eightcha', 'spexample', 'Spexample2026!', '1spex-ample1', 'spexamples', 'ngab1234', 'NG-AB-99', '12345678', 'correct horse']) {
            assert.equal(R.newPasswordProblem(name, pw) === null, validateNewPassword(name, pw, pw) === null, `${name}: ${pw}`);
        }
    }
    assert.notEqual(R.newPasswordProblem('L. Spexample', 'x'.repeat(4097)), null, 'longer than Firebase takes would spend the code finding out');
});
