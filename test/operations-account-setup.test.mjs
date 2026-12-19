// @lane unit
/**
 * operations-account-setup.test.mjs — the provisioning audit AS THE CARD RUNS IT.
 * Run with: node --experimental-test-module-mocks scripts/run-tests.mjs test/operations-account-setup.test.mjs   (part of `test:unit`)
 *
 * ── WHY THE CARD AND NOT THE RULE ───────────────────────────────────────────────────────────────
 *
 * `summariseAccountGaps` is tested exhaustively in roster-parse-helpers.test.mjs and the endpoint
 * around it in auth-endpoints.test.mjs. Neither can see the thing this file is about, which is what
 * the CARD does with the answer — and CLAUDE.md names that gap by name: the rule tested, the wiring
 * not. A perfect audit whose result is dropped, or whose failure renders as a tick, is exactly as
 * silent as the gap it was written to end, and strictly worse: the admin now has a surface that
 * says everything is fine.
 *
 * ── ORGANISED BY WHAT A WRONG ANSWER COSTS ──────────────────────────────────────────────────────
 *
 * A FALSE ALL-CLEAR is the failure with teeth, and it has two doors. The card can render the tick
 * when the check did not run; and it can REPORT zero to the Needs-attention strip when it does not
 * know, which is worse still, because the strip's whole contract is that an unreported item is
 * unknown while an absent one means nothing to do. Report a zero you did not earn and the strip
 * says "nothing needs attention" on the authority of a request that failed.
 *
 * A FALSE ALARM costs the feature its readership. An admin who is told three people are unprovisioned
 * and finds they are not stops reading the block, and then the real one goes past too.
 *
 * THE BUTTON is pressed here for what the card SAYS about a run — what it sent, every failure's words,
 * the leaver Confirm — through the real fetch-timeout.js over a recorded `fetch` (18 Dec 2026: it was a
 * mock of the whole module, with a hand copy of `serverRefusal`). What the run DOES is covered server-side.
 */
import { test, describe, mock, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { sheetFiles } from '../scripts/app-pages.mjs';

// Tests live in test/ but address files from the repository root (moved 24 Nov 2026).
const REPO_ROOT_URL = new URL('../', import.meta.url);

// ── A DOM, just enough ──────────────────────────────────────────────────────────────────────────
function makeEl(tag = 'div', id = '') {
    /** @type {any} */
    const el = {
        tag, id, hidden: false, disabled: false, type: '', checked: false,
        className: '', style: {}, attrs: /** @type {Record<string, string>} */ ({}),
        children: /** @type {any[]} */ ([]), listeners: /** @type {Record<string, Function[]>} */ ({}),
        _text: '',
        set textContent(v) { this._text = String(v); this.children = []; },
        get textContent() {
            return this._text + this.children.map(c => (typeof c === 'string' ? c : c.textContent)).join('');
        },
        set innerHTML(v) { this._text = String(v); this.children = []; },
        get innerHTML() { return this.textContent; },
        append(...kids) { for (const k of kids) if (k && typeof k === 'object') k._parent = this; this.children.push(...kids); },
        appendChild(k) { k._parent = this; this.children.push(k); return k; },
        /** Out of its parent. */
        remove() { if (this._parent) this._parent.children = this._parent.children.filter((/** @type {any} */ c) => c !== this); },
        /** A single-class selector — all a card here asks. @param {string} sel */
        querySelector(sel) { const cls = sel.replace(/^\./, ''); return this.find((/** @type {any} */ c) => String(c.className).split(/\s+/).includes(cls)); },
        insertAdjacentHTML(_pos, html) { this.children.push(String(html)); },
        setAttribute(k, v) { this.attrs[k] = String(v); },
        removeAttribute(k) { delete this.attrs[k]; },
        getAttribute(k) { return this.attrs[k] ?? null; },
        classList: {
            _s: new Set(),
            add(c) { this._s.add(c); }, remove(c) { this._s.delete(c); },
            contains(c) { return this._s.has(c); },
        },
        addEventListener(ev, fn) { (this.listeners[ev] ||= []).push(fn); },
        /** Fire every handler for an event, as a click would. */
        fire(ev) { return Promise.all((this.listeners[ev] || []).map(fn => fn({}))); },
        /** Depth-first search of the rendered subtree. */
        find(pred) {
            for (const c of this.children) {
                if (typeof c === 'string') continue;
                if (pred(c)) return c;
                const hit = c.find?.(pred);
                if (hit) return hit;
            }
            return null;
        },
    };
    return el;
}

/** @type {Record<string, any>} */ let els = {};
global.document = /** @type {any} */ ({
    getElementById: (/** @type {string} */ id) => els[id] ?? null,
    createElement: (/** @type {string} */ tag) => makeEl(tag),
});

// ── THE REST OF THE APP ─────────────────────────────────────────────────────────────────────────
/** What getAccountSetupGaps does on the next call: a value to resolve, or an Error to throw. */
/** @type {any} */ let _next;
let _calls = 0;

/** What setupRosterAuth answers when the button is pressed, or an Error for the request to throw.
 *  An ARRAY is a queue: each request takes the next answer (the dry run, then the confirm). */
/** @type {any} */ let _setupReply = new Error('unused');
/** Every setupRosterAuth request body, parsed — what the card actually SENT. @type {any[]} */
let _setupSent = [];
/** What getAllPasswordStatus answers next — rows, or an Error to throw — and how often it was asked. @type {any} */
let _statuses = [];
let _statusReads = 0;
/** The claims on the admin's fresh ID token. @type {Record<string, any>} */
let _claims = { admin: true };
/** Whether this device has a Firebase user at all (5 Dec 2026). */
let _signedIn = true;
/** Whether renewing the admin's ID token fails — no signal, so nothing can be sent (16 Dec 2026). */
let _tokenFails = false;

mock.module('../firebase-client.js', {
    namedExports: {
        auth: { get currentUser() {
            return _signedIn ? { uid: 'admin', getIdTokenResult: async () => {
                if (_tokenFails) throw Object.assign(new Error('Firebase: Error (auth/network-request-failed).'), { code: 'auth/network-request-failed' });
                return { token: 't', claims: _claims };
            } } : null;
        } },
        getAccountSetupGaps: async () => {
            _calls += 1;
            if (!_signedIn) throw new Error('Not signed in');   // account-calls.js, with no Firebase user
            if (_next instanceof Error) throw _next;
            return _next;
        },
        // Account status's reads (operations-accounts.js), for the block at the end of this file.
        withClaimRetry: (/** @type {Function} */ fn) => fn(),
        getAllStaffContacts: async () => [],
        getAllPasswordStatus: async () => {
            _statusReads += 1;
            if (_statuses instanceof Error) throw _statuses;
            return _statuses;
        },
        saveStaffContact: async () => {}, deleteStaffContact: async () => {}, resetMemberPassword: async () => ({}),
        getResetRequests: async () => [], clearResetRequest: async () => {},
    },
});
mock.module('../select-sheet.js', { namedExports: { enhanceSelect: () => {} } });
mock.module('../overlay.js', { namedExports: {
    confirmDialog: async () => false, confirmWithOption: async () => ({ confirmed: false, option: false }), createLightbox: () => ({}),
} });
mock.module('../session.js', {
    namedExports: {
        sessionReady: Promise.resolve(),
        getFirebaseAuthError: () => null,
        restoreFirstAuthUser: async () => (_signedIn ? { uid: 'admin' } : null),
    },
});
/** A request that never answers, until the bound aborts it — what the timeout test hands `fetch`. */
const HANG = Symbol('hang');
// THE REAL fetch-timeout.js, over a recorded `fetch` (18 Dec 2026): a mock of the module tested a hand copy of
// `serverRefusal`, and a timeout `fetchWithTimeout` can never throw.
globalThis.fetch = /** @type {any} */ (async (/** @type {string} */ _url, /** @type {any} */ init) => {
    _setupSent.push(JSON.parse(init.body));
    const reply = Array.isArray(_setupReply) ? _setupReply.shift() : _setupReply;
    if (reply === HANG) {
        return new Promise((_, reject) => init.signal.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError'))));
    }
    // A 200 whose body cannot be read is a JSON failure in `r.json()`, not in `fetch`.
    if (reply instanceof SyntaxError) return { ok: true, status: 200, json: async () => { throw reply; }, text: async () => '' };
    if (reply instanceof Error) throw reply;
    // `{ status, body }` is a reply the server ANSWERED with an error (5 Dec 2026).
    if (reply?.status) return { ok: false, status: reply.status, json: async () => JSON.parse(reply.body), text: async () => reply.body };
    return { ok: true, status: 200, json: async () => reply, text: async () => '' };
});

const { initAuthSetup } = await import('../operations-account-setup.js');
const { initAccountStatus } = await import('../operations-accounts.js');
const { signInMembers } = await import('../roster-data.js');

/** Let the audit's promise chain settle: sessionReady → loadGaps, then the awaited read inside it. */
async function drain() { for (let i = 0; i < 10; i++) await Promise.resolve(); }

/** Build the card, run init, and let the audit's promise chain settle. `withdrawals` counts the
 *  `onWithdraw` calls — one entry per call. */
async function wire(response) {
    els = {
        authSetupCard:    makeEl('div', 'authSetupCard'),
        authSetupBtn:     makeEl('button', 'authSetupBtn'),
        authSetupOrphans: makeEl('input', 'authSetupOrphans'),
        authSetupResult:  makeEl('div', 'authSetupResult'),
        authSetupGaps:    makeEl('div', 'authSetupGaps'),
    };
    _next = response;
    /** @type {any[]} */ const reported = [];
    /** @type {true[]} */ const withdrawals = [];
    /** @type {true[]} */ const runs = [];
    const card = initAuthSetup({ onAttention: (c) => reported.push(c), onWithdraw: () => withdrawals.push(true), onRun: () => runs.push(true) });
    await drain();
    return { reported, withdrawals, runs, gaps: els.authSetupGaps, card };
}

const CLEAN   = { setUp: [], leavers: [] };
const REFUSED = { refused: 'no-accounts-visible', setUp: [], leavers: [] };
const GAPPY   = {
    setUp: [{ name: 'B. Toexample', why: 'no-account' }, { name: 'S. Siexample', why: 'claims' }],
    leavers: ['B. Khexample'],
};

beforeEach(() => { _calls = 0; _setupSent = []; _claims = { admin: true }; _signedIn = true; _tokenFails = false; });

/** The leaver Confirm a preview drew — BUILT as a button, never looked up by id (16 Dec 2026). @returns {any} */
const confirmButton = () => els.authSetupResult.find((/** @type {any} */ c) => c.tag === 'button');

describe('a false all-clear — the failure this card exists to prevent', () => {
    test('a FAILED check reports nothing to the strip', async () => {
        const { reported } = await wire(new Error('offline'));
        assert.deepEqual(reported, [],
            'reporting {setUp:0, leavers:0} here would tell the strip the roster is clean on the '
            + 'authority of a request that never completed');
    });

    test('a failed check says so, rather than showing the tick', async () => {
        const { gaps } = await wire(new Error('offline'));
        assert.match(gaps.textContent, /Couldn’t check/);
        assert.ok(!/Everyone on the roster/.test(gaps.textContent));
        assert.equal(gaps.hidden, false, 'and it is visible — a silent failure is the same as a tick');
    });

    test('a REFUSED check reports nothing either', async () => {
        // The server saw no roster accounts and declined to name everybody as missing. "We could
        // not tell" and "there is nothing wrong" are different sentences and this is the first.
        const { reported, gaps } = await wire(REFUSED);
        assert.deepEqual(reported, []);
        assert.match(gaps.textContent, /didn’t load/);
        assert.ok(!/Everyone on the roster/.test(gaps.textContent));
    });

    test('a clean answer DOES report zeros, because that is knowledge', async () => {
        // The mirror image, and the reason the two cannot share a code path: a known-clean roster
        // must report so, or an item raised on an earlier load could never be cleared.
        const { reported, gaps } = await wire(CLEAN);
        assert.deepEqual(reported, [{ setUp: 0, leavers: 0 }]);
        assert.match(gaps.textContent, /Everyone on the roster has a login/);
    });

    // A body without both lists is not "no gaps found" (test audit, 7 Nov 2026). This test used to
    // check only that no GAP was invented — and the app read `{}` as the all-clear, which is the line
    // /leaver step 6 reads as proof that a leaver can no longer sign in.
    for (const [what, body] of /** @type {[string, any][]} */ ([
        ['an empty body', {}],
        ['a body with only one list', { setUp: [] }],
        ['lists that are not lists', { setUp: 'none', leavers: null }],
    ])) {
        test(`${what} is not read as clean — it says it could not check`, async () => {
            const { gaps, reported } = await wire(body);
            assert.doesNotMatch(gaps.textContent, /Everyone on the roster has a login/,
                'an unreadable answer must never render the all-clear');
            assert.match(gaps.textContent, /Couldn’t check/);
            assert.deepEqual(reported, [], 'and nothing is reported to the attention strip, in either direction');
        });
    }
});

describe('and the gaps themselves reach both the card and the strip', () => {
    test('the two groups are reported separately, never as one total', async () => {
        const { reported } = await wire(GAPPY);
        assert.deepEqual(reported, [{ setUp: 2, leavers: 1 }]);
    });

    test('the block NAMES people — a count alone cannot be acted on', async () => {
        const { gaps } = await wire(GAPPY);
        assert.match(gaps.textContent, /B\. Toexample/);
        assert.match(gaps.textContent, /S\. Siexample/);
        assert.match(gaps.textContent, /B\. Khexample/);
    });

    test('each name carries WHY, in words rather than the wire value', async () => {
        const { gaps } = await wire(GAPPY);
        assert.match(gaps.textContent, /B\. Toexample \(no account\)/);
        assert.match(gaps.textContent, /S\. Siexample \(wrong permissions\)/);
        assert.ok(!/no-account/.test(gaps.textContent), 'the code is for the wire, not for a person');
    });

    test('each line says which BUTTON fixes it', async () => {
        // The grouping is by remedy; a group that does not state its remedy has thrown away the
        // only thing that made the grouping worth doing.
        const { gaps } = await wire(GAPPY);
        assert.match(gaps.textContent, /Press Set up accounts below/);
        assert.match(gaps.textContent, /Tick the leavers box below/);
    });

    test('a leaver alone does not claim anybody needs setting up', async () => {
        const { gaps, reported } = await wire({ setUp: [], leavers: ['B. Khexample'] });
        assert.ok(!/not set up/.test(gaps.textContent));
        assert.match(gaps.textContent, /can still sign in/);
        assert.deepEqual(reported, [{ setUp: 0, leavers: 1 }]);
    });

    test('one of each is singular, two is plural', async () => {
        const { gaps } = await wire({ setUp: [{ name: 'B. Toexample', why: 'disabled' }], leavers: ['B. Khexample'] });
        assert.match(gaps.textContent, /1 member is not set up/);
        assert.match(gaps.textContent, /1 leaver can still sign in/);
    });
});

// ── WHAT PRESSING WILL DO, SAID BEFORE IT IS PRESSED (sign-in audit E6, Nov 2026) ───────────────────────────────────
// Set up accounts TAKES BACK an account with no permissions at all and RE-ENABLES a disabled one, each on the surname
// default with every device signed out. Both were listed with "Press Set up accounts below." and nothing more, so the
// admin learned from the result that colleagues had been put back on their surname. A wrong tier is only re-stamped.
describe('the members Set up accounts will reset are named, before it is pressed', () => {
    /** The remedy lines of the set-up line, in order. @param {any} gaps */
    const remedies = (gaps) => {
        const line = gaps.find((/** @type {any} */ e) => e.className === 'auth-gap-line');
        return line.children.filter((/** @type {any} */ c) => typeof c !== 'string' && c.className === 'auth-gap-fix').map((/** @type {any} */ c) => c.textContent);
    };

    test('no permissions and a disabled account say what pressing will do to them, by name, each on its own line', async () => {
        const { gaps, reported } = await wire({ setUp: [
            { name: 'B. Toexample', why: 'no-account' }, { name: 'S. Siexample', why: 'unstamped' }, { name: 'B. Khexample', why: 'disabled' },
        ], leavers: [] });
        assert.match(gaps.textContent, /S\. Siexample \(no permissions\)/);
        assert.match(gaps.textContent, /B\. Khexample \(account disabled\)/);
        assert.deepEqual(remedies(gaps), ['Press Set up accounts below.',
            'It will reset the passwords of S. Siexample and B. Khexample to their surnames and sign them out — tell them afterwards.']);
        assert.deepEqual(reported, [{ setUp: 3, leavers: 0 }], 'the strip counts every gap, reset or not');
    });

    test('one member is told in the singular', async () => {
        const { gaps } = await wire({ setUp: [{ name: 'B. Khexample', why: 'disabled' }], leavers: [] });
        assert.equal(remedies(gaps)[1], 'It will reset B. Khexample’s password to their surname and sign them out — tell them afterwards.');
    });

    test('three are listed as a sentence lists them', async () => {
        const { gaps } = await wire({ setUp: ['A. One', 'B. Two', 'C. Three'].map(name => ({ name, why: 'unstamped' })), leavers: [] });
        assert.match(remedies(gaps)[1], /of A\. One, B\. Two and C\. Three to their surnames/);
    });

    test('a wrong tier, or no account at all, warns of no reset — neither is put back on a surname by the press', async () => {
        const { gaps } = await wire({ setUp: [{ name: 'B. Toexample', why: 'no-account' }, { name: 'S. Siexample', why: 'claims' }], leavers: [] });
        assert.deepEqual(remedies(gaps), ['Press Set up accounts below.']);
        assert.match(gaps.textContent, /S\. Siexample \(wrong permissions\)/, 'an older server sends this for no permissions too, and it still reads');
    });

    test('a reason this page does not know is shown as the server sent it, and warns of nothing', async () => {
        const { gaps } = await wire({ setUp: [{ name: 'B. Toexample', why: 'something-new' }], leavers: [] });
        assert.match(gaps.textContent, /B\. Toexample \(something-new\)/);
        assert.deepEqual(remedies(gaps), ['Press Set up accounts below.']);
    });
});

// ── THE REASON SET UP ACCOUNTS REFUSES (review D3, Nov 2026) ────────────────────────────────────
// An account whose permissions name another member came back as "wrong permissions" with "Press Set
// up accounts below." — and the press only reported the refusal. It now says what the button says when
// it refuses it. (The second refusal, the shared PIN account at a member's address, went with that
// account in the staff PIN's cleanup release, 27 Nov 2026.)
describe('the gap Set up accounts cannot mend says so, with its own remedy', () => {
    /** @param {any} gaps */
    const remedies = (gaps) => gaps.find((/** @type {any} */ e) => e.className === 'auth-gap-line').children
        .filter((/** @type {any} */ c) => typeof c !== 'string' && c.className === 'auth-gap-fix').map((/** @type {any} */ c) => c.textContent);

    test('it is named in words, and its remedy is the refusal\'s — the press is not offered for it alone', async () => {
        const { gaps, reported } = await wire({ setUp: [
            { name: 'S. Siexample', why: 'other-member' }, { name: 'A. Haexample', why: 'other-member' },
        ], leavers: [] });
        assert.match(gaps.textContent, /S\. Siexample \(account claimed for another member\)/);
        assert.doesNotMatch(gaps.textContent, /wrong permissions/);
        assert.deepEqual(remedies(gaps), [
            'S. Siexample and A. Haexample: the account at that address is claimed for another member, so Set up accounts will not adopt it. Check it in the Firebase console.',
        ]);
        assert.deepEqual(reported, [{ setUp: 2, leavers: 0 }], 'still counted: each is a member who cannot sign in properly');
    });

    test('beside a gap the press DOES mend, the press is offered first', async () => {
        const { gaps } = await wire({ setUp: [{ name: 'B. Toexample', why: 'no-account' }, { name: 'S. Siexample', why: 'other-member' }], leavers: [] });
        const r = remedies(gaps);
        assert.equal(r[0], 'Press Set up accounts below.');
        assert.match(r[1], /^S\. Siexample: the account at that address is claimed for another member/);
    });

    test('a reason no server sends any more reads as itself, never as the PIN account (27 Nov 2026)', async () => {
        const { gaps } = await wire({ setUp: [{ name: 'B. Toexample', why: 'viewer-linked' }], leavers: [] });
        assert.doesNotMatch(gaps.textContent, /staff PIN/);
    });
});

// ── THE CONFIRM SENDS WHAT THE PREVIEW NAMED (review D1, Nov 2026) ──────────────────────────────
// The server disables only the overlap of these uids with the leavers it finds at the confirm, and
// names the two differences; this is the card's half — what it sends, and what it then says.
describe('the leaver confirm is tied to the preview the admin read', () => {
    const PREVIEW = { created: [], skipped: [], orphanDryRun: true, orphansToDisable: ['X. Gone', 'Y. Gone'], orphanUids: ['u1', 'u2'] };

    /** Press Set up accounts with the leavers box ticked, then Confirm. @param {any[]} replies */
    async function previewThenConfirm(replies) {
        await wire(CLEAN);
        els.authSetupOrphans.checked = true;
        _setupReply = [...replies];
        await els.authSetupBtn.fire('click');
        await drain();
        const confirm = confirmButton();
        assert.ok(confirm, 'premise: the preview drew its Confirm');
        assert.equal(confirm.textContent, 'Confirm — disable 2 leavers');
        assert.equal(confirm.id, '', 'no id: the handler holds THIS button, so no lookup can reach another preview\'s');
        await confirm.fire('click');
        await drain();
        return els.authSetupResult.textContent;
    }

    test('the confirm carries the previewed uids', async () => {
        await previewThenConfirm([PREVIEW, { created: [], skipped: [], disabled: ['X. Gone', 'Y. Gone'] }]);
        assert.deepEqual(_setupSent, [{ removeOrphans: true },
            { removeOrphans: true, confirmOrphanRemoval: true, confirmUids: ['u1', 'u2'] }]);
    });

    test('what the server left alone is named — a skipped uid by the label the admin read', async () => {
        const text = await previewThenConfirm([PREVIEW,
            { created: [], skipped: [], disabled: ['X. Gone'], confirmSkipped: ['u2'], notPreviewed: ['Z. New'] }]);
        assert.match(text, /🚫 Disabled leavers \(1\): X\. Gone/);
        assert.match(text, /⏭️ Not disabled — no longer found as a leaver since the preview \(1\): Y\. Gone/);
        assert.match(text, /⚠️ Not disabled — not in the preview you confirmed \(1\): Z\. New — press Set up accounts again with the leavers box ticked to preview them\./);
    });

    test('a preview from an older server (no uids) confirms with an EMPTY list — never "everyone it finds"', async () => {
        const { orphanUids: _drop, ...older } = PREVIEW;
        await previewThenConfirm([older, { created: [], skipped: [], disabled: [] }]);
        assert.deepEqual(_setupSent[1].confirmUids, []);
    });

    test('an older server\'s confirm answer — neither list — reads as it always did', async () => {
        const text = await previewThenConfirm([PREVIEW, { created: [], skipped: [], disabled: ['X. Gone', 'Y. Gone'] }]);
        assert.match(text, /🚫 Disabled leavers \(2\): X\. Gone, Y\. Gone/);
        assert.doesNotMatch(text, /Not disabled/);
    });
});

// The Firebase console cannot set a custom claim (review D2, Nov 2026): the card sent the admin there.
test('a missing admin claim points at the runbook, never at the console, and sends nothing', async () => {
    await wire(CLEAN);
    _claims = {};
    await els.authSetupBtn.fire('click');
    await drain();
    const text = els.authSetupResult.textContent;
    assert.match(text, /The Firebase console cannot restore it: follow “Restoring a lost admin claim” in RECOVERY_RUNBOOK\.md/);
    assert.doesNotMatch(text, /Set the admin claim in the Firebase console/);
    assert.deepEqual(_setupSent, [], 'the call would only be refused');
    const runbook = readFileSync(new URL('./docs/RECOVERY_RUNBOOK.md', REPO_ROOT_URL), 'utf8');
    assert.match(runbook, /^#+ .*Restoring a lost admin claim/m, 'the section the card names exists');
});

describe('the retry', () => {
    test('a failed check offers one, and it asks again', async () => {
        const { gaps } = await wire(new Error('offline'));
        const retry = gaps.find((/** @type {any} */ e) => String(e.className).split(/\s+/).includes('card-retry-btn'));
        assert.ok(retry, 'a check that cannot be re-run leaves the admin with a dead line of text');
        // The page's other cards' way back, word and look alike (operations-reports.js `cardLoadError`).
        assert.equal(retry.textContent, '↻ Try again');
        assert.equal(retry.className, 'btn-action btn-secondary card-retry-btn');
        assert.equal(_calls, 1);
        _next = CLEAN;
        await retry.fire('click');
        await drain();
        assert.equal(_calls, 2);
        assert.match(gaps.textContent, /Everyone on the roster has a login/);
    });
});

// ── A CHECK THAT CANNOT ANSWER TAKES BACK WHAT AN EARLIER ONE TOLD THE STRIP (settings-ops-6) ────
// Reporting nothing on a failure keeps a zero from being invented; it does not take back a count
// the strip already shows. The strip read "Leavers still active 2" while the card beneath it, after
// the re-audit that follows a run had failed, said it could not tell.
describe('a check that cannot answer takes back what an earlier one told the strip', () => {
    /** Answer the load with GAPPY, then press Set up accounts with the re-audit answering `after`. */
    async function runThenReaudit(/** @type {any} */ after) {
        const w = await wire(GAPPY);
        assert.deepEqual(w.reported, [{ setUp: 2, leavers: 1 }], 'premise: the load answered');
        assert.equal(w.withdrawals.length, 0, 'premise: an answer withdraws nothing');
        _setupReply = { created: [], skipped: [] };
        _next = after;
        await els.authSetupBtn.fire('click');
        await drain();
        assert.equal(_calls, 2, 'premise: the run re-audited');
        return w;
    }

    for (const [what, after] of /** @type {[string, any][]} */ ([
        ['fails', new Error('timeout')],
        ['is refused', REFUSED],
        ['cannot be read', {}],
    ])) {
        test(`a re-audit after a run that ${what} withdraws the counts`, async () => {
            const w = await runThenReaudit(after);
            assert.match(w.gaps.textContent, /Couldn’t check/);
            assert.equal(w.withdrawals.length, 1,
                'the strip would go on stating two leavers beside a card that says it cannot tell');
            assert.deepEqual(w.reported, [{ setUp: 2, leavers: 1 }], 'and nothing is reported in their place');
        });
    }

    test('a re-audit that answers reports its counts, and withdraws nothing', async () => {
        const w = await runThenReaudit(CLEAN);
        assert.equal(w.withdrawals.length, 0);
        assert.deepEqual(w.reported, [{ setUp: 2, leavers: 1 }, { setUp: 0, leavers: 0 }]);
    });

    test('a Retry that fails again withdraws again', async () => {
        const w = await wire(new Error('offline'));
        assert.equal(w.withdrawals.length, 1, 'the first load could not answer either');
        const retry = w.gaps.find((/** @type {any} */ e) => String(e.className).split(/\s+/).includes('card-retry-btn'));
        await retry.fire('click');
        await drain();
        assert.equal(w.withdrawals.length, 2);
        assert.deepEqual(w.reported, []);
    });
});

// ── THE CLASSES IT WRITES ARE CLASSES THAT ARE STYLED (whole-app check, 10 Nov 2026) ─────────────
// `auth-gaps--warn` was toggled on every load and `auth-gap-line--setup` stamped on every set-up
// line; no rule in operations.css — the page that shows the card — reads either. A class nothing
// styles tells the next reader there is a warn state to look for, and there is not.
test('every class the block writes is one the page styles', async () => {
    // The page loads shared.css too, where the app's button recipe (`.btn-action`) lives — all its files (STYLESHEET_PARTS).
    const css = [...sheetFiles('operations.css'), ...sheetFiles('shared.css')].map(f => readFileSync(new URL(`./${f}`, REPO_ROOT_URL), 'utf8')).join('\n');
    /** @type {Set<string>} */ const seen = new Set();
    const walk = (/** @type {any} */ el) => {
        if (typeof el === 'string') return;
        for (const c of String(el.className || '').split(/\s+/).filter(Boolean)) seen.add(c);
        for (const c of el.classList._s) seen.add(c);
        el.children.forEach(walk);
    };
    for (const answer of [GAPPY, CLEAN, REFUSED, new Error('offline')]) walk((await wire(answer)).gaps);
    for (const c of ['auth-gap-line', 'auth-gap-line--leaver', 'auth-gap-fix', 'auth-gap-ok', 'auth-gap-unknown', 'card-retry-btn']) {
        assert.ok(seen.has(c), `premise: ${c} was rendered`);
    }
    const unstyled = [...seen].filter(c => !new RegExp(`\\.${c}(?![\\w-])`).test(css));
    assert.deepEqual(unstyled, [], 'a class with no rule behind it');
});

test('a page without the block still initialises', async () => {
    // A page carrying the card without this element (as one once did) still gets a working button;
    // a hard requirement would take the whole Staff Login Accounts card down with it.
    els = {
        authSetupCard:    makeEl('div', 'authSetupCard'),
        authSetupBtn:     makeEl('button', 'authSetupBtn'),
        authSetupOrphans: makeEl('input', 'authSetupOrphans'),
        authSetupResult:  makeEl('div', 'authSetupResult'),
    };
    _next = CLEAN;
    assert.doesNotThrow(() => initAuthSetup({}));
    await drain();
    // …and the button works: it was asserted only not to throw (18 Dec 2026).
    _setupReply = { created: ['N. Ew'], skipped: [] };
    await els.authSetupBtn.fire('click');
    await drain();
    assert.deepEqual(_setupSent, [{ removeOrphans: false }]);
    assert.match(els.authSetupResult.textContent, /Created \(1\): N\. Ew/);
    assert.equal(els.authSetupBtn.textContent, 'Set up accounts');
});

// ── THE RETIRED STAFF PIN IS NOT ON THE CARD (its server release, Nov 2026) ─────────────────────
// The audit's answer carried `pinLockout` (getAccountSetupGaps), and the card drew a line from it and
// reported a third count. Both went with the PIN's endpoint. The page and the Functions deploy in
// parallel, so a server from before the release can still send the field for minutes: the card must
// draw nothing from it and report the two counts it has.
describe('the retired staff PIN lockout is not on the card', () => {
    test('an answer still carrying the field draws no PIN line and reports only the two counts', async () => {
        const NOW = Date.now();
        const { gaps, reported } = await wire({ ...CLEAN,
            pinLockout: { active: true, blockedUntil: NOW + 10 * 60_000, lastBlockedAt: NOW - 5 * 60_000, blocks: 1 } });
        assert.doesNotMatch(gaps.textContent, /staff PIN/);
        assert.match(gaps.textContent, /Everyone on the roster has a login/, 'the audit\'s own answer still shows');
        assert.deepEqual(reported, [{ setUp: 0, leavers: 0 }]);
    });
});

// ── ASKED AGAIN (whole-app check, 17 Nov 2026) ──────────────────────────────────────────────────
// The audit ran once, at load. So a push tapped with Operations already open landed on a card drawn from
// an answer before it (the push was the retired staff PIN's lockout notice). The card now hands the page
// a `refresh` (operations-app.js calls it on a deep link and on a return to the tab), and the answer
// asked LAST is the one drawn.
describe('the audit is asked again on demand', () => {
    test('refresh asks again, and draws the newer answer — a deep link on a page already open', async () => {
        const { gaps, reported, card } = await wire(CLEAN);
        assert.doesNotMatch(gaps.textContent, /B\. Toexample/, 'premise: no gap when the page loaded');
        _next = GAPPY;
        await card.refresh();
        await drain();
        assert.equal(_calls, 2, 'the tap asked the server again');
        assert.match(gaps.textContent, /B\. Toexample/);
        assert.deepEqual(reported.at(-1), { setUp: 2, leavers: 1 });
    });

    test('the answer asked LAST is the one drawn, whichever lands last', async () => {
        const { gaps, reported, card } = await wire(CLEAN);
        /** @type {(v: any) => void} */ let land = () => {};
        _next = new Promise(r => { land = r; });          // an earlier check, still on its way…
        const earlier = card.refresh();
        _next = GAPPY;                                     // …and a later one that answers first
        await card.refresh();
        await drain();
        assert.match(gaps.textContent, /B\. Toexample/);
        land(CLEAN);                                       // the earlier answer lands after it
        await earlier;
        await drain();
        assert.match(gaps.textContent, /B\. Toexample/, 'an answer from before was painted over the one after');
        assert.deepEqual(reported.at(-1), { setUp: 2, leavers: 1 });
        assert.equal(reported.length, 2, 'and the stale answer reported nothing to the strip');
    });

    test('a check that cannot answer withdraws what the last one reported, and reports nothing', async () => {
        const { reported, withdrawals, card } = await wire(GAPPY);
        _next = new Error('offline');
        await card.refresh();
        await drain();
        assert.equal(withdrawals.length, 1);
        assert.equal(reported.length, 1, 'the failed check reported counts nobody knows any more');
    });
});

// ── AFTER A RUN, AND WHEN ONE FAILS (5 Dec 2026) ────────────────────────────────────────────────
// A run can take an account back to the surname default, so the page reads Account status again
// (`onRun`); and a run that fails says so in the admin's words, never the raw reply.
describe('a run tells the page, and a failed one says why in words', () => {
    test('a run the server answered asks Account status to read again', async () => {
        const w = await wire(CLEAN);
        _setupReply = { created: [], skipped: [], reclaimed: ['A. Test'] };
        await els.authSetupBtn.fire('click');
        await drain();
        assert.equal(w.runs.length, 1, 'the reset member’s row would go on saying "Own" until a reload');
    });

    test('a run that failed asks nothing', async () => {
        const w = await wire(CLEAN);
        _setupReply = { status: 500, body: '{"error":"x"}' };
        await els.authSetupBtn.fire('click');
        await drain();
        assert.equal(w.runs.length, 0);
    });

    test('a refusal shows the server’s sentence, not the raw reply', async () => {
        await wire(CLEAN);
        _setupReply = { status: 500, body: '{"error":"Server roster config has no admin — refusing to run."}' };
        await els.authSetupBtn.fire('click');
        await drain();
        const text = els.authSetupResult.textContent;
        assert.match(text, /Couldn’t set up the accounts: Server roster config has no admin — refusing to run\./);
        assert.doesNotMatch(text, /Server responded|\{"error"/);
    });

    test('a reply with no sentence, or markup, gives the status and a next step', async () => {
        for (const body of ['', '<html><body>Bad gateway</body></html>', '{"error":"<b>x</b>"}']) {
            await wire(CLEAN);
            _setupReply = { status: 502, body };
            await els.authSetupBtn.fire('click');
            await drain();
            const text = els.authSetupResult.textContent;
            assert.match(text, /Couldn’t set up the accounts: the server answered 502\. Try again in a few minutes\./, body);
            assert.doesNotMatch(text, /<html|<b>/, body);
        }
    });

    test('a timeout points at this card’s own check, not at Account status', async (t) => {
        await wire(CLEAN);
        t.mock.timers.enable({ apis: ['setTimeout'] });
        _setupReply = HANG;
        const pressed = els.authSetupBtn.fire('click');
        await drain();
        assert.equal(_setupSent.length, 1, 'premise: the request went');
        t.mock.timers.tick(130_000);   // the card's own bound (fetchWithTimeout's real timer)
        await pressed;
        await drain();
        const text = els.authSetupResult.textContent;
        assert.match(text, /account setup may still be running\. Reload the page and read the check at the top of this card before you run it again\./);
        assert.doesNotMatch(text, /check Account status/);
    });

    test('no sign-in on this device says what to do, without Firebase words', async () => {
        await wire(CLEAN);
        _signedIn = false;
        await els.authSetupBtn.fire('click');
        await drain();
        const text = els.authSetupResult.textContent;
        assert.match(text, /Your admin sign-in could not be confirmed on this device\. Sign out, sign back in, then try again\./);
        assert.doesNotMatch(text, /Firebase/);
        assert.deepEqual(_setupSent, []);
    });
});

// ── WHAT NOBODY KNOWS, AND WHAT THE CHECK COULD NOT SEE (an audit, 16 Dec 2026) ───────────────────
// Set up accounts is the app's broadest write. Only a TIMEOUT said the run might have happened: a connection that
// dropped after the request had gone showed the browser's own words ("Load failed") as if the run had failed. The
// leaver Confirm provisions too, and never asked Account status to read again. And the audit said "check your
// connection" for every failure, a lost admin claim's 403 and a 500 included.
describe('a run nobody knows the end of says it may have run, in words', () => {
    for (const [what, reply, lead] of /** @type {Array<[string, any, RegExp]>} */ ([
        ['Chrome’s dropped connection', new TypeError('Failed to fetch'), /^❌ The connection dropped — account setup may still have run\./],
        ['Safari’s dropped connection', new TypeError('Load failed'), /^❌ The connection dropped — account setup may still have run\./],
        ['a 200 whose body cannot be read', new SyntaxError('Unexpected end of JSON input'), /^❌ The server’s answer couldn’t be read — account setup may still have run\./],
    ])) {
        test(`${what}: may still have run, and what to read before running it again`, async () => {
            const w = await wire(CLEAN);
            _setupReply = reply;
            await els.authSetupBtn.fire('click');
            await drain();
            const text = els.authSetupResult.textContent.replace(/<[^>]+>/g, '');   // the fake DOM keeps innerHTML as written
            assert.match(text, lead);
            assert.match(text, /Reload the page and read the check at the top of this card before you run it again\.$/);
            assert.doesNotMatch(text, /Failed to fetch|Load failed|JSON/, 'the browser’s words read as a failure of a write that may have run');
            assert.equal(w.runs.length, 0, 'no answer, so nothing to read again from');
        });
    }

    test('the same on the leaver Confirm, which stays pressable', async () => {
        await wire(CLEAN);
        els.authSetupOrphans.checked = true;
        _setupReply = [{ created: [], skipped: [], orphanDryRun: true, orphansToDisable: ['X. Gone'], orphanUids: ['u1'] }, new TypeError('Load failed')];
        await els.authSetupBtn.fire('click'); await drain();
        const confirm = confirmButton();
        await confirm.fire('click'); await drain();
        const text = els.authSetupResult.textContent;
        // Its next step is to LOOK, alone: "press Confirm to try again" beside it said the opposite (18 Dec 2026).
        assert.match(text, /❌ The connection dropped — account setup may still have run\. Reload the page and read the check at the top of this card before you run it again\.<\/p>$/);
        assert.doesNotMatch(text, /Load failed|\.\s*—|Confirm to try again/);
        assert.equal(confirm.disabled, false);
        assert.equal(confirm.textContent, 'Confirm — disable 1 leaver');
    });

    test('a sign-in that cannot be renewed sent nothing, and says so without Firebase’s words', async () => {
        await wire(CLEAN);
        _tokenFails = true;
        await els.authSetupBtn.fire('click');
        await drain();
        const text = els.authSetupResult.textContent;
        assert.match(text, /couldn’t renew your admin sign-in — usually because there is no signal — so nothing was sent\. Check the connection\./);
        assert.doesNotMatch(text, /Firebase|auth\//);
        assert.deepEqual(_setupSent, []);
    });
});

test('a CONFIRMED leaver sweep asks Account status to read again — the confirm provisions too', async () => {
    const { runs } = await wire(CLEAN);
    els.authSetupOrphans.checked = true;
    _setupReply = [
        { created: [], skipped: [], orphanDryRun: true, orphansToDisable: ['X. Gone'], orphanUids: ['u1'] },
        { created: [], skipped: [], reclaimed: ['B. Member'], disabled: ['X. Gone'] },   // functions/auth-endpoints.js walks the roster first
    ];
    await els.authSetupBtn.fire('click'); await drain();
    assert.equal(runs.length, 1, 'premise: the first run asked once');
    await confirmButton().fire('click'); await drain();
    assert.match(els.authSetupResult.textContent, /Reset to the default password and signed out \(1\): B\. Member/, 'premise: the confirm reported a reset');
    assert.equal(runs.length, 2, 'the confirm reset B. Member, and their row would go on saying "Own"');
    assert.equal(confirmButton(), null, 'the pressed Confirm goes');
});

test('a confirm that fails asks Account status for nothing', async () => {
    const { runs } = await wire(CLEAN);
    els.authSetupOrphans.checked = true;
    _setupReply = [{ created: [], skipped: [], orphanDryRun: true, orphansToDisable: ['X. Gone'], orphanUids: ['u1'] }, { status: 500, body: '{"error":"x"}' }];
    await els.authSetupBtn.fire('click'); await drain();
    await confirmButton().fire('click'); await drain();
    assert.equal(runs.length, 1);
    // Answered, so nothing ran: pressing again is the next step.
    assert.match(els.authSetupResult.textContent, /❌ Couldn’t set up the accounts: x\. Press Confirm to try again\.<\/p>$/);
});

describe('a check that could not answer says why, and blames the connection only when it was', () => {
    for (const [what, err, line] of /** @type {Array<[string, Error|null, string]>} */ ([
        ['a lost admin claim', new Error('Server responded 403: {"error":"Admin only."}'), 'Couldn’t check the accounts: Admin only.'],
        ['a refusal with a page for a body', new Error('Server responded 404: <!doctype html><title>Not Found</title>'), 'Couldn’t check the accounts: the server answered 404.'],
        ['a 500 in a sentence', new Error('Server responded 500: {"error":"Could not list the accounts"}'), 'Couldn’t check the accounts: Could not list the accounts.'],
        ['a 500 with no sentence', new Error('Server responded 500: <html>Internal error</html>'), 'Couldn’t check the accounts: the server answered 500. Try again in a few minutes.'],
        ['a dropped connection', new TypeError('Failed to fetch'), 'Couldn’t check the accounts — check your connection.'],
        // No Firebase user here at all (18 Dec 2026): it said "check your connection".
        ['no admin sign-in on this device', null, 'Couldn’t check the accounts — your admin sign-in could not be confirmed on this device. Sign out, sign back in, then try again.'],
    ])) {
        test(what, async () => {
            if (!err) _signedIn = false;
            const { gaps, reported, withdrawals } = await wire(err ?? CLEAN);
            assert.equal(gaps.querySelector('.auth-gap-unknown')?.textContent, line);
            if (!err) assert.equal(_calls, 0, 'nobody to ask as, so the endpoint is not called');
            assert.deepEqual(reported, [], 'unknown is never a count');
            assert.equal(withdrawals.length, 1);
        });
    }
});

test('an earlier check that FAILS after a later one answered draws nothing, and withdraws nothing', async () => {
    const { gaps, reported, withdrawals, card } = await wire(CLEAN);
    /** @type {(e: Error) => void} */ let fail = () => {};
    _next = new Promise((_, reject) => { fail = reject; });   // an earlier check, still on its way…
    const earlier = card.refresh();
    _next = GAPPY;                                            // …and a later one that answers first
    await card.refresh();
    await drain();
    assert.match(gaps.textContent, /B\. Toexample/);
    fail(new Error('offline'));                               // the earlier one fails after it
    await earlier;
    await drain();
    assert.match(gaps.textContent, /B\. Toexample/, '"Couldn’t check" was painted over the answer after it');
    assert.equal(withdrawals.length, 0, 'and the strip lost counts the later check had just given it');
    assert.deepEqual(reported.at(-1), { setUp: 2, leavers: 1 });
});

// ── ACCOUNT STATUS, READ AGAIN AFTER A RUN (5 Dec 2026) ─────────────────────────────────────────
// The card read the password statuses once, at load. Set up accounts can take an account back to the
// surname default (`setupRosterAuth` stamps `resetAt`), and the row went on saying "✓ Own" beside a run
// result that said the member had been reset, until the page was reloaded. `initAccountStatus` now
// returns `refresh`, which the page calls through `onRun` (above) and on a return to the tab. This drives
// the REAL card with a fake DOM of its own (it asks more of one than the setup card does) and fakes only
// at the Firebase boundary. The member is picked by position from `signInMembers()`, never written down.

/** Does one simple selector (`.a.b`, `tag`, `tag:disabled`, `.a:not(.b)`) match? @param {any} el @param {string} sel */
function matches(el, sel) {
    const m = /^([a-z]*)((?:\.[\w-]+)*)(:disabled)?(?::not\(\.([\w-]+)\))?$/i.exec(sel.trim());
    if (!m) throw new Error(`the fake DOM cannot read the selector "${sel}"`);
    const [, tag, cls, disabled, not] = m;
    if (tag && el.tag !== tag) return false;
    const have = String(el.className).split(/\s+/);
    if (cls && !cls.split('.').filter(Boolean).every(c => have.includes(c))) return false;
    if (not && have.includes(not)) return false;
    return !disabled || el.disabled === true;
}

function acctEl(tag = 'div') {
    /** @type {any} */
    const el = {
        tag, className: '', dataset: {}, style: {}, disabled: false, type: '', value: '',
        attrs: /** @type {Record<string, string>} */ ({}), children: /** @type {any[]} */ ([]),
        listeners: /** @type {Record<string, Function[]>} */ ({}), _text: '',
        set textContent(v) { this._text = String(v); this.children = []; },
        get textContent() { return this._text + this.children.map(c => (typeof c === 'string' ? c : c.textContent)).join(''); },
        set innerHTML(v) { this._text = String(v); this.children = []; },
        get innerHTML() { return this.textContent; },
        append(/** @type {any[]} */ ...kids) { for (const k of kids) if (k && typeof k === 'object') k._parent = this; this.children.push(...kids); },
        appendChild(/** @type {any} */ k) { k._parent = this; this.children.push(k); return k; },
        remove() { if (this._parent) this._parent.children = this._parent.children.filter((/** @type {any} */ c) => c !== this); },
        // A redraw carries an open email form into the member's new row (`carryForm`, operations-accounts.js):
        // it asks whether focus is inside the form, and places it after the row's email line.
        contains(/** @type {any} */ n) { for (let x = n; x; x = x._parent) if (x === this) return true; return false; },
        after(/** @type {any} */ k) {
            k.remove?.(); const sibs = this._parent?.children; if (!sibs) return;
            sibs.splice(sibs.indexOf(this) + 1, 0, k); k._parent = this._parent;
        },
        setAttribute(/** @type {string} */ k, /** @type {string} */ v) { this.attrs[k] = String(v); },
        removeAttribute(/** @type {string} */ k) { delete this.attrs[k]; },
        getAttribute(/** @type {string} */ k) { return this.attrs[k] ?? null; },
        addEventListener(/** @type {string} */ ev, /** @type {Function} */ fn) { (this.listeners[ev] ||= []).push(fn); },
        fire(/** @type {string} */ ev) { return Promise.all((this.listeners[ev] || []).map(fn => fn({}))); },
        focus() {},
        /** @param {string} sel */
        querySelectorAll(sel) {
            const parts = sel.split(',');
            /** @type {any[]} */ const out = [];
            (function walk(/** @type {any} */ n) {
                for (const c of n.children) {
                    if (typeof c === 'string') continue;
                    if (parts.some(p => matches(c, p))) out.push(c);
                    walk(c);
                }
            })(this);
            return out;
        },
        /** @param {string} sel */
        querySelector(sel) { return this.querySelectorAll(sel)[0] ?? null; },
        classList: { add() {}, remove() {}, contains() { return false; } },
    };
    return el;
}

const stamp = (/** @type {number} */ ms) => ({ toMillis: () => ms });
const WHO = signInMembers()[0].name;
/** The card's content element, made fresh per test. @type {{ content: any }} */
const acct = { content: null };
const OWN   = [{ memberName: WHO, passwordSetAt: stamp(2000) }];
const RESET = [{ memberName: WHO, passwordSetAt: stamp(2000), resetAt: stamp(3000) }];

/** The password chip on the member's row. */
function chipOf(/** @type {string} */ name) {
    const row = acct.content.querySelectorAll('.acct-row').find((/** @type {any} */ r) => r.dataset.member === name);
    assert.ok(row, 'premise: the member has a row');
    return row.querySelector('.acct-pw');
}

describe('Account status is read again on demand, so a reset member stops reading "Own"', () => {
    /** @type {any} */ let saved;
    beforeEach(() => {
        acct.content = acctEl('div');
        _statusReads = 0;
        saved = globalThis.document;
        globalThis.document = /** @type {any} */ ({
            getElementById: (/** @type {string} */ id) => (id === 'accountStatusContent' ? acct.content : null),
            createElement: (/** @type {string} */ tag) => acctEl(tag),
            activeElement: null, body: null,
        });
    });
    afterEach(() => { globalThis.document = saved; });

    test('refresh reads the statuses again and redraws the row', async () => {
        _statuses = OWN;
        const card = await initAccountStatus();
        assert.match(chipOf(WHO).textContent, /Own/, 'premise: the load drew their own password');
        _statuses = RESET;                       // Set up accounts took the account back to the default
        await card.refresh();
        assert.equal(_statusReads, 2);
        assert.equal(chipOf(WHO).textContent, 'Default', 'the row still says "Own" after a run that reset them');
    });

    test('an open email form is left alone, and the next draw shows the new status', async () => {
        _statuses = OWN;
        const card = await initAccountStatus();
        const form = acctEl('div');
        form.className = 'email-set-form';
        acct.content.querySelector('.acct-row').appendChild(form);
        _statuses = RESET;
        await card.refresh();
        assert.ok(acct.content.querySelector('.email-set-form'), 'a redraw would throw away what the admin is typing');
        acct.content.querySelector('select').value = '';
        await acct.content.querySelector('select').fire('change');
        assert.equal(chipOf(WHO).textContent, 'Default');
        // …and that filter redraw carries the open form across, rather than dropping it (slow-save audit, 14 Dec 2026).
        assert.equal(acct.content.querySelectorAll('.email-set-form').length, 1, 'the redraw dropped (or doubled) the open form');
    });

    test('a refresh that cannot read keeps the rows as they were, and throws nothing', async () => {
        _statuses = OWN;
        const card = await initAccountStatus();
        _statuses = new Error('offline');
        await card.refresh();
        assert.match(chipOf(WHO).textContent, /Own/);
    });

    test('after a failed load, the handle reaches the card a Try again draws', async () => {
        _statuses = new Error('offline');
        const card = await initAccountStatus();
        const retry = acct.content.querySelector('.card-retry-btn');
        assert.ok(retry, 'premise: a failed load offers Try again');
        _statuses = OWN;
        await retry.fire('click');
        for (let i = 0; i < 10; i++) await Promise.resolve();
        assert.match(chipOf(WHO).textContent, /Own/, 'premise: the retry drew the card');
        _statuses = RESET;
        await card.refresh();
        assert.equal(chipOf(WHO).textContent, 'Default');
    });
});
