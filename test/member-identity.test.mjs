// @lane hygiene
// member-identity.test.mjs — the server's copy of "which member does this token speak for" (v24.23).
//
// functions/member-identity.js and `isMember()` in firestore.rules are two copies of one rule; the
// rules copy is run against every roster name in firestore.rules.test.mjs. This runs the SERVER copy
// against the same names, so a member cannot be recognised by the rules and refused a document link
// (`getDocumentUrl`, doc-url-core.js), or the reverse. Pure: needs no install.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { teamMembers } from '../roster-member-data.js';
import { nameToEmail } from '../auth-identity.js';
import { CONFIG } from '../roster-data.js';

// Tests live in test/ but address files from the repository root (moved 24 Nov 2026).
const REPO_ROOT_URL = new URL('../', import.meta.url);

const require = createRequire(REPO_ROOT_URL);
const { memberNameFromClaims, holdsRole } = require('./functions/member-identity.js');

const real = (/** @type {string} */ name) =>
    ({ name, member: name, email: nameToEmail(name), firebase: { sign_in_provider: 'password' } });

test('every roster member is recognised on their own account — the client and server emails agree', () => {
    const names = teamMembers.map(m => m.name);
    assert.ok(names.length > 40, `expected the whole roster, got ${names.length}`);
    for (const name of names) assert.equal(memberNameFromClaims(real(name)), name, `${name} is locked out`);
});

test('a name arriving any other way is nobody', () => {
    const impostors = [
        { name: 'G. Miller' },
        { name: 'G. Miller', firebase: { sign_in_provider: 'anonymous' } },
        { name: 'G. Miller', calendarViewer: true, firebase: { sign_in_provider: 'custom' } },
        { name: 'G. Miller', email: 'attacker@myb-roster.local', firebase: { sign_in_provider: 'password' } },
        { name: 'G. Miller', email: nameToEmail('G. Miller'), firebase: { sign_in_provider: 'google.com' } },
        { name: 'G. Miller', email: nameToEmail('S. Siexample'), firebase: { sign_in_provider: 'password' } },
        { name: '', email: 'x', firebase: { sign_in_provider: 'password' } },
        // v24.27 — self-registered at the derived email: everything v24.23 checked, no server stamp.
        { name: 'G. Miller', email: nameToEmail('G. Miller'), firebase: { sign_in_provider: 'password' } },
        { name: 'G. Miller', member: 'S. Siexample', email: nameToEmail('G. Miller'), firebase: { sign_in_provider: 'password' } },
        { name: 'G. Miller', member: true, email: nameToEmail('G. Miller'), firebase: { sign_in_provider: 'password' } },
        null, undefined, 'G. Miller', {},
    ];
    for (const c of impostors) assert.equal(memberNameFromClaims(/** @type {any} */ (c)), null, JSON.stringify(c));
});

test('the server\'s `member` stamp is not enough on its own — the provider and the email still decide', () => {
    // Every impostor above also lacks `member === name`, so that ONE check refused them all and the
    // other two could be deleted with this file green (test audit, 7 Nov 2026: removing the
    // password-provider check, or the email binding, left 321 tests in six suites passing). These
    // carry a correct stamp, so only the check under test can refuse them.
    const stamped = (/** @type {object} */ rest) => ({ name: 'G. Miller', member: 'G. Miller', ...rest });
    const impostors = [
        // the right email, the wrong way in
        stamped({ email: nameToEmail('G. Miller'), firebase: { sign_in_provider: 'google.com' } }),
        stamped({ email: nameToEmail('G. Miller'), firebase: { sign_in_provider: 'anonymous' } }),
        stamped({ email: nameToEmail('G. Miller'), firebase: { sign_in_provider: 'custom' } }),
        stamped({ email: nameToEmail('G. Miller') }),
        // the right way in, somebody else's address — or none
        stamped({ email: nameToEmail('S. Siexample'), firebase: { sign_in_provider: 'password' } }),
        stamped({ email: 'attacker@myb-roster.local', firebase: { sign_in_provider: 'password' } }),
        stamped({ firebase: { sign_in_provider: 'password' } }),
    ];
    for (const c of impostors) assert.equal(memberNameFromClaims(/** @type {any} */ (c)), null, JSON.stringify(c));
});

test('an email differing only in case is still the member (Firebase lower-cases emails)', () => {
    assert.equal(memberNameFromClaims({ ...real('G. Miller'), email: 'G.Miller@myb-roster.local' }), 'G. Miller');
});

// claimedByAnotherMember (whole-app check, 10 Nov 2026) — Set up accounts adopts an existing account
// only when the member its claims name derives to that account's own address.
test('an account whose claims name another member is somebody else\'s; this address\'s own is not', () => {
    const { claimedByAnotherMember } = require('./functions/member-identity.js');
    const at = (/** @type {string} */ owner, /** @type {any} */ customClaims) => ({ email: nameToEmail(owner), customClaims });
    // every roster member's own account is their own — the same two derivations as above
    for (const { name } of teamMembers) {
        assert.equal(claimedByAnotherMember(at(name, { name, member: name })), null, `${name} refused on their own account`);
    }
    assert.equal(claimedByAnotherMember(at('A. Haexample', { name: 'L. Spexample', member: 'L. Spexample' })), 'L. Spexample');
    assert.equal(claimedByAnotherMember(at('A. Haexample', { name: 'L. Spexample' })), 'L. Spexample', 'a pre-`member` account too');
    assert.equal(claimedByAnotherMember(at('L. Spexample', { name: 'l. SPEXAMPLE', member: 'l. SPEXAMPLE' })), null,
        'a respelling that derives the same address is the same person');
    for (const c of [null, undefined, {}, { admin: true }, { stamped: true }]) {
        assert.equal(claimedByAnotherMember(at('L. Spexample', c)), null, `${JSON.stringify(c)} names nobody`);
    }
    assert.equal(claimedByAnotherMember({ email: undefined, customClaims: { name: 'L. Spexample' } }), 'L. Spexample',
        'an account with no address is never assumed to be the claimed member\'s');
    // `member` is the stamp only the server sets; `name` beside it is read only when there is no stamp. Where the two
    // disagree the STAMP is who the account belongs to — in both directions.
    assert.equal(claimedByAnotherMember(at('A. Haexample', { member: 'L. Spexample', name: 'A. Haexample' })), 'L. Spexample',
        'an account stamped for somebody else was adopted because its display name matched the address');
    assert.equal(claimedByAnotherMember(at('A. Haexample', { member: 'A. Haexample', name: 'L. Spexample' })), null,
        'a member\'s own stamped account was refused over the name beside the stamp');
});

// holdsRole (owner, 21 Dec 2026) — a tier counts only on an account at its roster address. Checked for every REAL
// role-holder, because the way this rule could go wrong is to lock the only admin out.
test('every listed admin and manager holds their tier at their own address, and nowhere else', () => {
    const tiers = /** @type {const} */ ([['admin', CONFIG.ADMIN_NAMES], ['manager', CONFIG.MANAGER_NAMES]]);
    for (const [role, names] of tiers) {
        assert.ok(names.length > 0, role);
        for (const name of names) {
            const token = { [role]: true, name, member: name, email: nameToEmail(name) };
            assert.equal(holdsRole(token, role), true, `${name} would lose ${role}`);
            for (const email of ['someone@example.com', nameToEmail('Q. Nobody'), `${nameToEmail(name)}.example.com`, '', undefined]) {
                assert.equal(holdsRole({ ...token, email }, role), false, `${role} at ${email}`);
            }
            assert.equal(holdsRole({ ...token, [role]: 'true' }, role), false, 'strictly true');
        }
    }
    assert.equal(holdsRole({ admin: true, name: 'Anything', email: nameToEmail('G. Miller') }, 'admin'), true, 'set by hand, naming nobody');
    // …and THAT token has no `member` for the address to be checked against, so the roster address is the only thing
    // between a tier and an account anywhere: every case above carried a stamp, and the stamp alone refused it.
    for (const email of ['someone@example.com', `${nameToEmail('G. Miller')}.example.com`, `x@y@myb-roster.local`, '@myb-roster.local', '', undefined, 42]) {
        assert.equal(holdsRole(/** @type {any} */ ({ admin: true, name: 'Anything', email }), 'admin'), false, `a hand-set admin at ${email}`);
    }
    // A `member` that is there must name this address's own: `atRosterAddress()` in firestore.rules refuses every other
    // value, and this copy took an empty or malformed one for "naming nobody" (25 Dec 2026).
    for (const member of ['', ' ', 42, true, {}, [], 'S. Siexample']) {
        assert.equal(holdsRole(/** @type {any} */ ({ admin: true, email: nameToEmail('G. Miller'), member }), 'admin'), false, `member: ${JSON.stringify(member)}`);
    }
    for (const member of [null, undefined]) assert.equal(holdsRole({ admin: true, email: nameToEmail('G. Miller'), member }, 'admin'), true, 'the rules read null as absent too');
    assert.equal(holdsRole({ admin: true, email: nameToEmail('G. Miller').toUpperCase() }, 'admin'), true, 'an address differing only in case is still the roster\'s');
    assert.equal(holdsRole(null, 'admin'), false);
});

// unlinkOtherProviders (v24.56) — what a take-back or a re-enable removes beside the password. The
// handler paths that use it are run by auth-endpoints.test.mjs; this pins the edges they do not reach.
test('every sign-in method but the password is unlinked, and a password-only account is left alone', () => {
    const { unlinkOtherProviders } = require('./functions/member-identity.js');
    const methods = (/** @type {any[]} */ ids) => ({ providerData: ids.map(providerId => ({ providerId })) });
    assert.deepEqual(unlinkOtherProviders(methods(['password', 'google.com', 'phone'])), { providersToUnlink: ['google.com', 'phone'] });
    assert.deepEqual(unlinkOtherProviders(methods(['password'])), {}, 'nothing to remove is no field at all');
    assert.deepEqual(unlinkOtherProviders(methods([])), {});
    assert.deepEqual(unlinkOtherProviders({}), {}, 'an account record without providerData');
    assert.deepEqual(unlinkOtherProviders(/** @type {any} */ ({ providerData: [null, { providerId: '' }, { providerId: 'google.com' }] })),
        { providersToUnlink: ['google.com'] }, 'a malformed entry is skipped, never sent as a provider id');
});
