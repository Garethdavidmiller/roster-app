// @lane hygiene
/**
 * rules-claim-gate.test.mjs — ANONYMOUS GRANTS NOTHING, checked over every rule (AUTH_AND_SESSIONS 9).
 * Run: node scripts/run-tests.mjs test/rules-claim-gate.test.mjs   (part of `npm run test:hygiene`)
 *
 * ── WHY ─────────────────────────────────────────────────────────────────────────────────────────
 *
 * `request.auth != null` is true of ANY signed-in session, and the project's anonymous provider is
 * still enabled, so anybody holding the public web API key can mint one. The Calendar used to sign
 * every visitor in anonymously; a rule that asks only for a session re-admits exactly the people the
 * PIN and the passwords close out. AUTH_AND_SESSIONS 9 says so for every rule — and until this file
 * nothing checked it (sign-in audit F4, Nov 2026). A new collection written
 * `allow read: if request.auth != null;` passed every lane, because the emulator suite exercises only
 * the collections it was written for.
 *
 * ── WHAT IT CHECKS ──────────────────────────────────────────────────────────────────────────────
 *
 * Every `allow` condition in firestore.rules and storage.rules, and every rules `function` body, that
 * tests for a bare session must ALSO REQUIRE a claim or an identity: on EVERY path through its `||`s and `? :`s,
 * in at least one of its `&&`s. The words that count:
 *   · the identity helpers — `isMember()`, `isKnownIdentity()` — and any helper
 *     the rules define, each judged BY ITS OWN BODY, so a helper that is only `request.auth != null`
 *     cannot launder the rule that calls it, and weakening `isMember()` fails here too;
 *   · `memberName()` compared with something (never `== null`, which is a stranger's), or with `!= null` — a value, not a test, so it is the one
 *     word taken on trust, and its body is pinned below (null unless `isMember()`). Compared with a field THIS WRITE sends,
 *     it counts only beside `<that field> is string`: a stranger sends null, and null == null;
 *   · a claim compared EQUAL to true — `token.admin`, `token.manager`,
 *     directly or through `token.get(…)` — or the server-set `member` claim. NOT `calendarViewer`
 *     since the retired staff PIN's server release (Nov 2026): that claim grants nothing any more,
 *     and a token still carrying it is a stranger's, so a rule that asks only for it is flagged;
 *   · an explicit `false`.
 * A NEGATION counts for nothing: `!isMember()` and `token.admin != true` are true of a stranger.
 * And EVERY `allow` must require one, whether or not it names a session: a rule that is unconditional,
 * `if true`, or whose condition never mentions `request.auth` (`resource.data.public == true`,
 * `request.time < …`) admits a visitor with no session at all — a wider hole than the bare session
 * (whole-app check, 18 Dec 2026: such a rule passed this file).
 *
 * Text-level, no emulator: both files are read with their comments blanked out, and each condition
 * is split into its `||`/`&&` structure with strings and brackets respected. An exemption is a
 * DECISION — `EXEMPT` names the rule and says why, and an entry that stops being needed fails.
 */
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

// Tests live in test/ but address files from the repository root (moved 24 Nov 2026).
const REPO_ROOT_URL = new URL('../', import.meta.url);

/**
 * Rules that may test for a bare session with no claim beside it, each with its reason — keyed
 * `<file> <match path> <methods>`, as the failure message prints them. None today.
 * @type {Map<string, string>}
 */
const EXEMPT = new Map([]);

/** A session test, in either order or spelt through the uid. */
const SESSION = /request\.auth\s*!=\s*null|null\s*!=\s*request\.auth|request\.auth\.uid\s*!=\s*null/;

/**
 * The text with every comment blanked to spaces — newlines kept, so every index and line number is
 * the original's — and every string left whole: a `//` inside a string is code.
 * @param {string} src
 */
function blankComments(src) {
    const out = src.split('');
    for (let i = 0; i < src.length; i++) {
        const c = src[i];
        if (c === "'" || c === '"') {
            for (i++; i < src.length && src[i] !== c; i++) if (src[i] === '\\') i++;
        } else if (c === '/' && (src[i + 1] === '/' || src[i + 1] === '*')) {
            const end = src[i + 1] === '/' ? src.indexOf('\n', i) : src.indexOf('*/', i + 2) + 2;
            const stop = end <= i ? src.length : end;
            for (let j = i; j < stop; j++) if (out[j] !== '\n') out[j] = ' ';
            i = stop - 1;
        }
    }
    return out.join('');
}

/**
 * Walk `text` from `from`, outside strings, with the bracket depth: `visit(char, index, depth)`
 * returns true to stop. Brackets of every kind count, so a map literal or a path's `{id}` balances.
 * @param {string} text @param {number} from @param {(c: string, i: number, depth: number) => boolean|void} visit
 * @returns {number} where it stopped, or the text's length
 */
function walk(text, from, visit) {
    let depth = 0;
    for (let i = from; i < text.length; i++) {
        const c = text[i];
        if (c === "'" || c === '"') {
            for (i++; i < text.length && text[i] !== c; i++) if (text[i] === '\\') i++;
            continue;
        }
        if (visit(c, i, depth)) return i;
        if ('([{'.includes(c)) depth++;
        else if (')]}'.includes(c)) depth--;
    }
    return text.length;
}

/** The index of the bracket closing the one at `open`. @param {string} text @param {number} open */
const closing = (text, open) => walk(text, open, (c, i, depth) => depth === 1 && ')]}'.includes(c) && i > open);

/** `expr` split at `op` where it stands outside every bracket and string. @param {string} expr @param {string} op */
function splitTop(expr, op) {
    const parts = [];
    let last = 0;
    walk(expr, 0, (c, i, depth) => {
        if (depth === 0 && expr.startsWith(op, i)) { parts.push(expr.slice(last, i)); last = i + op.length; }
    });
    parts.push(expr.slice(last));
    return parts.map(p => p.trim());
}

/** Strip parentheses that wrap the WHOLE expression. @param {string} expr */
function unwrap(expr) {
    let e = expr.trim();
    while (e.startsWith('(') && closing(e, 0) === e.length - 1) e = e.slice(1, -1).trim();
    return e;
}

/** What a rules file declares: its functions (by name — a name may be defined in more than one
 *  block), its match blocks, and its `allow` statements with the match path they sit under.
 *  @param {string} src the file as written */
function parseRules(src) {
    const text = blankComments(src);
    const lineOf = (/** @type {number} */ i) => text.slice(0, i).split('\n').length;
    /** @type {Map<string, Array<{ body: string, line: number }>>} */
    const functions = new Map();
    for (const m of text.matchAll(/\bfunction\s+(\w+)\s*\([^)]*\)\s*\{/g)) {
        const open = m.index + m[0].length - 1;
        const body = text.slice(open + 1, closing(text, open));
        if (!functions.has(m[1])) functions.set(m[1], []);
        functions.get(m[1])?.push({ body, line: lineOf(m.index) });
    }
    const blocks = [...text.matchAll(/\bmatch\s+(\/\S*)\s*\{/g)].map(m => {
        const open = m.index + m[0].length - 1;
        return { path: m[1], start: open, end: closing(text, open) };
    });
    const allows = [];
    for (const m of text.matchAll(/\ballow\s+([a-z][a-z,\s]*?)\s*(:\s*if\b|;)/g)) {
        const after = m.index + m[0].length;
        const condition = m[2] === ';' ? null
            : text.slice(after, walk(text, after, (c, _i, depth) => depth === 0 && c === ';')).trim();
        const path = blocks.filter(b => b.start < m.index && m.index < b.end).map(b => b.path).join('');
        allows.push({ methods: m[1].replace(/\s+/g, ''), condition, path, line: lineOf(m.index) });
    }
    return { functions, allows, blocks };
}

/** A function body's returned expression. @param {string} body */
function returned(body) {
    const at = body.lastIndexOf('return');
    if (at < 0) return body.trim();
    const from = at + 'return'.length;
    return body.slice(from, walk(body, from, (c, _i, depth) => depth === 0 && c === ';')).trim();
}

const CLAIMS = '(?:admin|manager)';
/** The words that require a claim or an identity in one comparison, positively. */
const VOCABULARY = [
    new RegExp(`request\\.auth\\.token\\.${CLAIMS}\\s*==\\s*true\\b`),
    new RegExp(`request\\.auth\\.token\\.get\\(\\s*'${CLAIMS}'\\s*,[^)]*\\)\\s*==\\s*true\\b`),
    /request\.auth\.token\.(?:get\(\s*'member'\s*,[^)]*\)|member)\s*==(?!\s*null\b)/,      // the server-set member claim
    /\bmemberName\(\)\s*(?:==(?!\s*null\b)|!=\s*null\b)|(?<!\bnull\s*)==\s*memberName\(\)/,
];

/** A field of the write itself, compared with `memberName()`: `[, field]`, on whichever side it stands. */
const OWN_NAME_SENT = /^(?:memberName\(\)\s*==\s*(request\.resource\.data\.[\w.]+)|(request\.resource\.data\.[\w.]+)\s*==\s*memberName\(\))$/;

/**
 * Does `expr` require a claim or an identity on every path? `||`: every branch must; `&&`: one part
 * must; a negation never does; a call to a rules function counts only if EVERY definition's body does.
 * @param {string} expr
 * @param {Map<string, Array<{ body: string }>>} functions
 * @param {Set<string>} [visiting]  the helpers being judged up the stack, so a cycle answers no
 * @param {Set<string>} [strings]  the fields an `&&` round this one has held to `is string`
 * @returns {boolean}
 */
function requiresIdentity(expr, functions, visiting = new Set(), strings = new Set()) {
    const e = unwrap(expr);
    // `a ? b : c` answers b or c, so BOTH must require one; what the question asks grants nothing by itself.
    const asked = splitTop(e, '?');
    if (asked.length > 1) return splitTop(asked.slice(1).join('?'), ':').every(p => requiresIdentity(p, functions, visiting, strings));
    const ors = splitTop(e, '||');
    if (ors.length > 1) return ors.every(p => requiresIdentity(p, functions, visiting, strings));
    const ands = splitTop(e, '&&');
    if (ands.length > 1) {
        const held = new Set([...strings, ...ands.flatMap(p => /^(\S+)\s+is\s+string$/.exec(unwrap(p))?.[1] ?? [])]);
        return ands.some(p => requiresIdentity(p, functions, visiting, held));
    }
    if (e.startsWith('!') && !e.startsWith('!=')) return false;
    if (e === 'false') return true;
    const sent = OWN_NAME_SENT.exec(e);
    if (sent) return strings.has(sent[1] ?? sent[2]);
    // ONE COMPARISON, and not with nothing: `(memberName() != null) == false` holds the accepted words and asks the opposite, and a stranger's null equals a default of null.
    if (VOCABULARY.some(re => re.test(e))) return (e.match(/[=!]=/g) ?? []).length === 1 && !/\.get\([^()]*,\s*null\s*\)/.test(e.replace(/request\.auth\.token\.get\([^()]*\)/g, ''));
    const call = /^(\w+)\([^()]*\)$/.exec(e);
    const defs = call && call[1] !== 'memberName' ? functions.get(call[1]) : undefined;
    if (!call || !defs || visiting.has(call[1])) return false;
    const inner = new Set([...visiting, call[1]]);
    return defs.every(d => requiresIdentity(returned(d.body), functions, inner));
}

/**
 * Every rule that does not require a claim or an identity on every path, and every function body that
 * tests for a bare session without one — as `<file> <match path> <methods>` keys, or `function <name>`.
 * @param {string} file @param {string} src
 */
function problems(file, src) {
    const { functions, allows } = parseRules(src);
    const found = [];
    for (const a of allows) {
        const key = `${file} ${a.path} ${a.methods}`;
        if (a.condition === null || a.condition === 'true') { found.push({ key, line: a.line, why: 'admits everybody' }); continue; }
        if (!requiresIdentity(a.condition, functions)) {
            found.push({ key, line: a.line, why: SESSION.test(a.condition) ? 'a bare session, with no claim beside it'
                : 'no claim or identity at all — it admits a visitor with no session' });
        }
    }
    for (const [name, defs] of functions) {
        for (const d of defs) {
            if (SESSION.test(d.body) && !requiresIdentity(returned(d.body), functions, new Set([name]))) {
                found.push({ key: `${file} function ${name}`, line: d.line, why: 'a bare session, with no claim beside it' });
            }
        }
    }
    return found;
}

/**
 * What is wrong with an exemption list: an entry no flagged rule needs any more, or one with no real reason.
 * @param {Map<string, string>} exempt @param {Set<string>} flagged the keys `problems` reports
 * @returns {string[]}
 */
function exemptionFaults(exempt, flagged) {
    const faults = [];
    for (const [key, why] of exempt) {
        if (!flagged.has(key)) faults.push(`EXEMPT names "${key}", which no longer needs it — remove the entry`);
        if (why.trim().length < 25) faults.push(`EXEMPT "${key}" needs a reason a reader can disagree with`);
    }
    return faults;
}

const FILES = ['firestore.rules', 'storage.rules'];
const source = (/** @type {string} */ f) => readFileSync(new URL(`./${f}`, REPO_ROOT_URL), 'utf8');

describe('every rule that asks for a session also asks for a claim', () => {
    for (const file of FILES) {
        test(`${file}: no rule is satisfied by a bare session, and none admits everybody`, () => {
            const bad = problems(file, source(file)).filter(p => !EXEMPT.has(p.key));
            assert.deepEqual(bad.map(p => `${p.key} (line ${p.line}): ${p.why}`), [],
                'these rules admit an ANONYMOUS session — anybody with the public API key can mint one ' +
                '(AUTH_AND_SESSIONS 9). Ask for a claim or an identity helper beside `request.auth != null`, ' +
                'or add the rule to EXEMPT with the reason it is safe.');
        });
    }

    test('every exemption still names a rule that needs it, and says why', () => {
        const flagged = new Set(FILES.flatMap(f => problems(f, source(f)).map(p => p.key)));
        assert.deepEqual(exemptionFaults(EXEMPT, flagged), []);
    });

    // EXEMPT is empty today, so the check above has nothing to walk: this is the same check over a map
    // that has entries, so the day an exemption is added it is already known to bite (test audit, Dec 2026).
    test('the exemption check bites: a stale entry and a reasonless one are each named', () => {
        const src = `service cloud.firestore { match /databases/{database}/documents {
            match /things/{id} { allow read: if request.auth != null; }
        } }`;
        const flagged = new Set(problems('fixture', src).map(p => p.key));
        const needed = 'fixture /databases/{database}/documents/things/{id} read';
        assert.ok(flagged.has(needed), 'the fixture rule is one that needs an exemption');
        assert.deepEqual(exemptionFaults(new Map([[needed, 'a reason long enough for a reader to disagree with']]), flagged), []);
        assert.equal(exemptionFaults(new Map([['fixture /gone/{id} read', 'a reason long enough for a reader to disagree with']]), flagged).length, 1,
            'an entry no rule needs any more was not named');
        assert.match(exemptionFaults(new Map([['fixture /gone/{id} read', 'a reason long enough for a reader to disagree with']]), flagged)[0], /no longer needs it/);
        assert.match(exemptionFaults(new Map([[needed, 'because']]), flagged)[0], /needs a reason/);
    });
});

// A TIER IS READ THROUGH ITS HELPER, WHICH ALSO CHECKS THE ADDRESS (owner, 21 Dec 2026). A rule reading the claim itself
// would honour it on an account no reset or leaver step can find.
test('no rule reads admin or manager except inside the helper that also checks the address', () => {
    const TIER = /token\.(?:get\(\s*')?(?:admin|manager)\b/g;
    for (const file of FILES) {
        const src = blankComments(source(file));
        const helpers = [...parseRules(source(file)).functions].filter(([n]) => ['isAdmin', 'isManager'].includes(n))
            .flatMap(([, defs]) => defs.map(d => d.body));
        assert.ok(helpers.length, `${file}: no tier helper found`);
        for (const body of helpers) assert.match(body, /atRosterAddress\(\)|myb-roster\[\.\]local/, `${file}: a tier with no address check`);
        const inside = helpers.reduce((n, b) => n + (b.match(TIER) ?? []).length, 0);
        assert.equal((src.match(TIER) ?? []).length, inside, `${file}: a rule reads a tier claim itself — use isAdmin() or isManager()`);
    }
});

// Two services, one rule, and no way to share code between them: storage.rules carries copies.
test('storage.rules decides who is the admin exactly as firestore.rules does', () => {
    const helper = (/** @type {string} */ file, /** @type {string} */ name) => {
        const defs = parseRules(source(file)).functions.get(name) ?? [];
        assert.equal(defs.length, 1, `${file}: expected one ${name}(), found ${defs.length}`);
        return defs[0].body.replace(/\s+/g, ' ').trim();
    };
    for (const name of ['memberEmailFor', 'atRosterAddress', 'isAdmin']) {
        assert.equal(helper('storage.rules', name), helper('firestore.rules', name), `${name}() has drifted between the two files`);
    }
});

describe('guard the guard', () => {
    /** One collection's rule inside a minimal file, beside the real helpers' shapes. */
    const fixture = (/** @type {string} */ condition, /** @type {string} */ extra = '') => `
        service cloud.firestore { match /databases/{database}/documents {
          function isMember() { return request.auth != null && request.auth.token.get('member', null) == request.auth.token.name; }
          function memberName() { return isMember() ? request.auth.token.name : null; }
          ${extra}
          match /things/{id} { allow read: if ${condition}; }
        } }`;
    const flagged = (/** @type {string} */ condition, extra = '') =>
        problems('fixture', fixture(condition, extra)).some(p => p.key === 'fixture /databases/{database}/documents/things/{id} read');

    test('it flags each way a stranger gets in', () => {
        const strangers = [
            'request.auth != null',
            'null != request.auth',
            'request.auth.uid != null',
            '(request.auth != null)',
            'request.auth != null || request.auth.token.admin == true',
            'request.auth != null && request.auth.token.admin != true',
            'request.auth != null && !isMember()',
            '(memberName() != null) == false',
            '(request.auth.token.admin == true) == false',
            "memberName() == resource.data.get('owner', null)",
            "request.auth != null && !('admin' in request.auth.token)",
            "request.auth != null && (resource.data.source == 'manual' || request.auth.token.admin == true)",
            "request.auth != null && 'admin' in request.auth.token",
            'request.auth != null && memberName() != resource.data.memberName',
            // NOBODY is what `== null` asks for: `memberName()` is null for every stranger, and so is their member claim.
            'request.auth != null && memberName() == null',
            'request.auth != null && null == memberName()',
            "request.auth != null && request.auth.token.get('member', null) == null",
            "request.auth != null && resource.data.note.matches('a||b') ",
            // …and null is what a stranger SENDS, where nothing holds the field to a string: null == null (emulator, 27 Dec 2026).
            'request.auth != null && request.resource.data.createdBy == memberName()',
            'request.auth != null && memberName() == request.resource.data.createdBy',
            "request.auth != null && request.resource.data.note is string && request.resource.data.createdBy == memberName()",
            // One arm of a choice lets the stranger in, whatever the other arm asks.
            'request.auth != null && (resource == null ? true : request.auth.token.admin == true)',
            // The retired staff PIN's claim (its server release, Nov 2026): a leftover session's token
            // still carries it, and it is a stranger's.
            "request.auth != null && request.auth.token.get('calendarViewer', false) == true",
            // A condition that never names a session admits a visitor with none (whole-app check, 18 Dec 2026).
            'resource.data.public == true',
            'request.time < timestamp.date(2027, 1, 1)',
        ];
        for (const c of strangers) assert.ok(flagged(c), `a stranger's session passes: ${c}`);
        assert.ok(flagged('signedIn()', 'function signedIn() { return request.auth != null; }'),
            'a helper that is only a session must not launder the rule that calls it');
        assert.ok(problems('fixture', fixture('false', 'function signedIn() { return request.auth != null; }'))
            .some(p => p.key === 'fixture function signedIn'), 'and the helper itself is named');
        assert.ok(problems('fixture', fixture('true')).length > 0, '`if true` admits everybody');
        assert.ok(problems('fixture', fixture('true').replace('allow read: if true;', 'allow read;')).length > 0,
            'and so does a rule with no condition at all');
    });

    test('and passes each way the real rules ask', () => {
        const members = [
            'request.auth != null && request.auth.token.admin == true',
            "request.auth != null && request.auth.token.get('manager', false) == true",
            'request.auth != null && (isMember() || request.auth.token.manager == true)',
            'request.auth != null && memberName() == resource.data.memberName',
            'request.auth != null && ((resource == null && memberName() != null) || request.auth.token.admin == true)',
            'request.auth != null && request.resource.data.createdBy is string && request.resource.data.createdBy == memberName()',
            'request.auth != null && (resource == null ? isMember() : request.auth.token.admin == true)',
            'false',
        ];
        for (const c of members) assert.ok(!flagged(c), `a rule that asks for a claim was flagged: ${c}`);
        assert.ok(!flagged('isWriter()', 'function isWriter() { return request.auth != null && request.auth.token.manager == true; }'),
            'a helper is judged by its own body');
    });

    test('it reads the real files, rule by rule — not a vacuous pass', () => {
        const fs = parseRules(source('firestore.rules'));
        const st = parseRules(source('storage.rules'));
        assert.ok(fs.allows.length >= 40, `only ${fs.allows.length} allow statements read from firestore.rules`);
        // storage.rules: the document block's read, create/update and delete, and the catch-all (one block since 18 Dec 2026).
        assert.ok(st.allows.length >= 4, `only ${st.allows.length} allow statements read from storage.rules`);
        assert.ok(st.allows.some(a => a.path.endsWith('/{folder}/{fileName}') && a.methods === 'read'),
            'the document block\'s read rule was not found under its own path');
        const asking = [...fs.allows, ...st.allows].filter(a => a.condition && (SESSION.test(a.condition) || /\bis(?:Admin|Manager)\(\)/.test(a.condition)));
        assert.ok(asking.length >= 30, `only ${asking.length} rules test for a session or a tier — the reading is wrong`);
        assert.ok(fs.allows.some(a => a.path === '/databases/{database}/documents/overrides/{docId}' && a.methods === 'read'),
            'the overrides read rule was not found under its own path');
        for (const name of ['isMember', 'isKnownIdentity', 'memberName']) {
            assert.ok(fs.functions.has(name), `the identity helper ${name} was not read`);
        }
    });

    test('memberName() is null unless isMember() — the one word this file takes on trust', () => {
        const defs = parseRules(source('firestore.rules')).functions.get('memberName') ?? [];
        assert.equal(defs.length, 1);
        assert.equal(returned(defs[0].body).replace(/\s+/g, ' '), 'isMember() ? request.auth.token.name : null',
            'memberName() changed shape — re-read what this file lets it vouch for');
    });

    test('a comment is not a rule, and a string is not a comment', () => {
        const text = blankComments("allow read: if x == 'a//b'; // allow write: if request.auth != null;\n/* allow x; */");
        assert.ok(text.includes("'a//b'"), 'a // inside a string was taken for a comment');
        assert.ok(!text.includes('allow write') && !text.includes('allow x'), 'a commented-out rule was read');
        assert.equal(text.length, "allow read: if x == 'a//b'; // allow write: if request.auth != null;\n/* allow x; */".length);
    });
});
