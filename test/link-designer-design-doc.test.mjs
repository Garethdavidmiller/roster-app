// @lane hygiene
/**
 * link-designer-design-doc.test.mjs — the design doc ↔ object mapping (v19.94).
 * Run: node scripts/run-tests.mjs test/link-designer-design-doc.test.mjs   (part of `npm run test:hygiene`)
 *
 * Eleven sites in link-designer-app.js built these objects by hand, in four shapes, with two near-identical
 * copies of the write payload. The way that fails is silent — a field left out of one site is not an
 * error, it is a design that quietly loses something — and it has failed twice:
 *
 *   v19.55  the bin kept `patterns` but not `window`, so a restore handed back a design wearing the
 *           app default and the next save wrote that default over the moved boundary it was built to.
 *   v19.94  the legacy `combined-28` migration was the ONLY read path that skipped
 *           `normalisePatterns` — into memory AND into the new document — and wrote no `window`.
 *           Found by this extraction, not by anything watching. (The migration itself was retired on 16 Dec 2026:
 *           it needed a collection that had never held a design, untrue since Sep 2026.)
 *
 *   v23.62  `revision` — the concurrency identity — was carried out of a document with a `typeof`
 *           guard that nothing asserted. Found by a mutation sweep, not by a defect: replacing the
 *           guard with `?? null` left this file AND link-designer-concurrency.test.mjs green.
 *
 * So the suite is organised around the two INVARIANTS rather than around the functions: every shape
 * carries a window, and everything arriving from Firestore is canonicalised. A per-function suite
 * would pass on exactly the code that produced both bugs.
 *
 * INVARIANT 2 IS ABOUT TYPE AS WELL AS FORMAT. Canonicalising the times was its first instance and
 * for a long time its only one, so the invariant read as "pad the times". It is the wider rule the
 * module header states — exactly one shape of each value exists in memory, because the document is
 * where the other shapes get in — and `revision` is the second instance: a `number|null` in memory,
 * whatever a corrupt or older-client document holds. That half is tested below beside the times.
 */
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
    deepCopyPatterns, designFromDoc, binEntryFromDoc, timeMs, saveWhenWords,
    docPayload, workingCopy, binEntryFrom, liveEntryFrom, lastSavedLabel, recordSave,
    isPre26Design, LINK_26_FROM, PREVIOUS_LINK_LENGTH,
} from '../link-designer-design-doc.js';
import { DEFAULT_WINDOW } from '../link-designer-window.js';

const MOVED = { monSat: { start: '06:20', end: '23:55' }, sun: { start: '07:15', end: '22:00' } };
const PATTERNS = { '1': { sun: 'RD', mon: '06:20-14:20', tue: 'SPARE', wed: 'RD', thu: 'RD', fri: 'RD', sat: 'RD' } };

/** Every producer in the module, as {name, build} — so an invariant is asserted over ALL of them. */
const EVERY_SHAPE = [
    { name: 'designFromDoc',     build: (o) => designFromDoc('d1', o) },
    { name: 'binEntryFromDoc',   build: (o) => binEntryFromDoc('d1', o) },
    { name: 'docPayload',        build: (o) => docPayload(o, { updatedBy: 'G. Miller', updatedAt: 'TS' }) },
    { name: 'workingCopy',       build: (o) => workingCopy({ id: 'd1', ...o }) },
    { name: 'binEntryFrom',      build: (o) => binEntryFrom({ id: 'd1', ...o }, 'G. Miller') },
    { name: 'liveEntryFrom',     build: (o) => liveEntryFrom({ id: 'd1', ...o }, { updatedAt: 'TS', updatedBy: 'G. Miller' }) },
];

// ── INVARIANT 1 — the window travels ───────────────────────────────────────────────────────────
describe('every shape carries the window (v19.55)', () => {
    test('a moved boundary survives EVERY conversion in the module', () => {
        // The v19.55 failure was one producer dropping it. Asserting over the whole set is what
        // makes a NEW producer added later fail here rather than in somebody's proposal.
        for (const { name, build } of EVERY_SHAPE) {
            const out = build({ name: 'Option A', patterns: PATTERNS, window: MOVED });
            assert.ok(out.window, `${name} produced no window at all`);
            assert.equal(out.window.sun.end, '22:00',
                `${name} lost the moved Sunday boundary — this is the v19.55 defect`);
        }
    });

    test('a design with no window reads as the app default, not as nothing', () => {
        // A design saved before the field existed must render against the standard hours rather than
        // an undefined span — which is what makes adding the field non-breaking.
        for (const { name, build } of EVERY_SHAPE) {
            const out = build({ name: 'Old', patterns: PATTERNS });
            assert.deepEqual(out.window, DEFAULT_WINDOW, `${name} did not fall back to the default`);
        }
    });

    test('the full round trip — doc → entry → bin → restore → payload — keeps it', () => {
        // The v19.55 route, walked end to end. Every step looked right on its own.
        const doc = { name: 'Option A', patterns: PATTERNS, window: MOVED, updatedAt: 'T1', updatedBy: 'S. Siexample' };
        const entry    = designFromDoc('d1', doc);
        const binned   = binEntryFrom(entry, 'M. Roexample');
        const restored = liveEntryFrom(binned, { updatedAt: 'T2', updatedBy: 'M. Roexample' });
        const payload  = docPayload(restored, { updatedBy: 'M. Roexample', updatedAt: 'T2' });
        assert.equal(payload.window.sun.end, '22:00');
        assert.deepEqual(payload.patterns, entry.patterns);
    });
});

// ── INVARIANT 2 — everything from Firestore is canonicalised ───────────────────────────────────
describe('canonicalisation on the way IN (the v19.94 defect)', () => {
    const LEGACY = { '1': { sun: 'RD', mon: '6:00-14:00', tue: 'RD', wed: 'RD', thu: 'RD', fri: 'RD', sat: 'RD' } };

    test('an unpadded legacy time is padded by every FROM-DOC reader', () => {
        // Unpadded, "6:00-14:00" classified as a worked early — so it counted in the day totals —
        // while startMinutes returned null, making it invisible in the coverage heat map and exempt
        // from every short-turnaround check. Counted, and unchecked, is the worst of both.
        for (const read of [designFromDoc, binEntryFromDoc]) {
            const out = read('d1', { name: 'x', patterns: LEGACY });
            assert.equal(out.patterns['1'].mon, '06:00-14:00',
                `${read.name} did not canonicalise a legacy time`);
        }
    });

    test('in-memory shapes do NOT re-normalise — the asymmetry is deliberate', () => {
        // Values already in memory have been through the gate. Re-running would be harmless but the
        // distinction is what stops a future edit "tidying" the FROM-DOC calls away.
        const weird = { '1': { mon: '6:00-14:00' } };
        assert.equal(binEntryFrom({ id: 'd1', patterns: weird }, 'x').patterns['1'].mon, '6:00-14:00');
        assert.equal(liveEntryFrom({ id: 'd1', patterns: weird }, { updatedAt: null, updatedBy: 'x' })
            .patterns['1'].mon, '6:00-14:00');
    });
});

// ── INVARIANT 2, second instance — the CONCURRENCY IDENTITY is coerced, not carried ────────────
//
// WHAT A WRONG ANSWER COSTS. `revision` is the exact identity `conflictOf` compares with `===` to
// decide whether a colleague saved while this page was open. A non-number that survives the read is
// not a wrong figure on a screen — it is an identity nobody can be equal to, or (with a document
// written by an older client at both ends) two values that ARE equal and mean nothing. Both
// directions land in the class link-designer-concurrency.js exists to prevent: the loser of the race sees a
// successful save, the work destroyed is somebody else's, and they find out on reopening.
//
// WHY THE GUARD LIVES HERE AND IS TESTED HERE. Every downstream consumer re-asks `typeof` —
// `baselineFromEntry`, `conflictOf`'s own `freshRev`, the store's `liveRev` — so this coercion is
// defence in depth for them, and a case in link-designer-concurrency.test.mjs cannot see it removed
// (measured: with the guard replaced by `?? null`, that whole file stays green). But it is NOT
// defence in depth for everybody. A rename of a design that is NOT open reads its baseline from the entry
// with `(entry.revision ?? null)` and no guard of its own (`renameBaseline`, link-designer-working-state.js),
// so this line is the only thing standing between a corrupt document and the value `store.rename` compares
// to decide whether our baseline may advance.
describe('a revision arriving from Firestore is a number or it is nothing', () => {
    // The shapes a document can actually hold: an older client's string, a boolean somebody wrote,
    // an object, the empty string. Not NaN — that IS a number and the module lets it through, which
    // is safe here (it can never be `===` anything, so it always reports a conflict) and would be a
    // product change to alter.
    const NOT_A_REVISION = [false, true, '3', '', 'rev-3', {}, [], () => 3];

    test('designFromDoc coerces every non-number to null — the trust boundary', () => {
        for (const bad of NOT_A_REVISION) {
            assert.equal(designFromDoc('d1', { name: 'A', revision: bad }).revision, null,
                `a revision of ${JSON.stringify(bad) ?? String(bad)} was carried into memory as an identity`);
        }
        assert.equal(designFromDoc('d1', { name: 'A' }).revision, null,
            'a design nobody has saved since v22.18 has no revision, and null is what says so');
    });

    test('…and a REAL revision survives, or the guard would simply have disabled the feature', () => {
        // The control. Without it the assertions above would pass equally on `revision: null` hard-coded,
        // which loses the exact identity and silently drops every design back to the timestamp rules.
        assert.equal(designFromDoc('d1', { name: 'A', revision: 7 }).revision, 7);
        assert.equal(designFromDoc('d1', { name: 'A', revision: 0 }).revision, 0,
            'zero is a number — the guard must test the TYPE, never the truthiness');
    });

    test('the consumer sees null — `renameBaseline`, for a design that is not open, reads `entry.revision ?? null`', async () => {
        // Through the real consumer (link-designer-working-state.js), because `??` is exactly what does NOT stop
        // `false` or `'3'`. The rename then hands that value to `store.rename` as `preRevision`, where
        // `liveRev === preRevision` decides whether our baseline may advance over a colleague's save.
        const { createWorkingState } = await import('../link-designer-working-state.js');
        const ws = createWorkingState();   // nothing open, so the baseline comes from the entry
        for (const bad of NOT_A_REVISION) {
            const entry = designFromDoc('d1', { name: 'A', revision: bad });
            assert.equal(ws.renameBaseline('d1', entry).preRevision, null,
                'the one unguarded consumer would receive a non-number as an exact version identity');
        }
    });

    test('every FROM-DOC reader obeys it, so a new one cannot join carrying the raw value', () => {
        // The EVERY_SHAPE discipline applied to this invariant: the rule is asserted over the
        // readers whose INPUT is a Firestore document, not over the one that happens to have the
        // field today. `binEntryFromDoc` emits no revision at all and passes by absence — which is
        // the point, since the day it starts emitting one it is checked here rather than in a
        // designer's proposal.
        for (const read of [designFromDoc, binEntryFromDoc]) {
            for (const bad of NOT_A_REVISION) {
                const out = /** @type {any} */ (read('d1', { name: 'A', revision: bad }));
                assert.ok(!('revision' in out) || out.revision === null || typeof out.revision === 'number',
                    `${read.name} carried a ${typeof bad} out of a document as a revision`);
            }
        }
    });
});

// ── The remaining shape rules ──────────────────────────────────────────────────────────────────
describe('the working copy is genuinely a copy', () => {
    test('editing the live design does not reach back into the list entry', () => {
        // The grid writes patterns[pos][day]. A SHALLOW copy still shares the row objects, so an
        // edit would mutate the designs[] entry the concurrency baseline is compared against — a
        // save would then be diffed against data that had already changed underneath it.
        const entry = { id: 'd1', name: 'A', patterns: PATTERNS, window: MOVED };
        const live  = workingCopy(entry);
        live.patterns['1'].mon = 'RD';
        assert.equal(entry.patterns['1'].mon, '06:20-14:20', 'the working copy aliased its source');
    });

    test('deepCopyPatterns survives null/undefined without throwing', () => {
        assert.deepEqual(deepCopyPatterns(null), {});
        assert.deepEqual(deepCopyPatterns(undefined), {});
    });

    test('the working copy carries NO updatedAt/updatedBy', () => {
        // Those describe the SAVED document. Holding them on the live copy is how a printed sheet
        // ends up carrying somebody else's "Last saved by" over your unsaved edits.
        const live = workingCopy({ id: 'd1', name: 'A', patterns: PATTERNS, window: MOVED,
                                   updatedAt: 'T1', updatedBy: 'S. Siexample' });
        assert.deepEqual(Object.keys(live).sort(), ['id', 'name', 'patterns', 'window']);
    });
});

describe('the Firestore write payload', () => {
    test('it contains ONLY the keys firestore.rules allows', () => {
        // The rules pin create/update to hasOnly — name, patterns, window, revision, updatedAt, updatedBy and the
        // optional deleted pair; the store adds `revision`, not this payload. An extra key does not warn — every save
        // permission-denies, on every device, until the rules catch up (and hosting and rules ship
        // from the same push through separate workflows with no ordering guarantee).
        const payload = docPayload({ name: 'A', patterns: PATTERNS, window: MOVED },
                                   { updatedBy: 'G. Miller', updatedAt: 'TS' });
        assert.deepEqual(Object.keys(payload).sort(),
            ['name', 'patterns', 'updatedAt', 'updatedBy', 'window']);
        // …and each of them, with the store's `revision`, is in the rules' OWN list, read from firestore.rules (test audit,
        // 21 Dec 2026): the list above is this file's copy, so a key added to the payload and to it passed here and was
        // refused on every save.
        const rules = readFileSync(new URL('../firestore.rules', import.meta.url), 'utf8');
        const block = rules.slice(rules.indexOf('match /linkDesigns/'), rules.indexOf('match /linkTargetSets/'));
        const allowed = /keys\(\)\.hasOnly\(\[([^\]]*)\]\)/.exec(block)?.[1].match(/'([^']+)'/g)?.map(k => k.slice(1, -1)) ?? [];
        assert.ok(allowed.length > 0, 'the linkDesigns hasOnly list was not found in firestore.rules — has the rule been reshaped?');
        const refused = [...Object.keys(payload), 'revision'].filter(k => !allowed.includes(k));
        assert.deepEqual(refused, [], `firestore.rules refuses ${refused.join(', ')} on linkDesigns: every save would permission-deny`);
    });

    test('it never carries deletedAt/deletedBy — a save must not resurrect or re-bin', () => {
        const payload = docPayload(
            { name: 'A', patterns: PATTERNS, window: MOVED, deletedAt: 'X', deletedBy: 'Y' },
            { updatedBy: 'G. Miller', updatedAt: 'TS' });
        assert.equal('deletedAt' in payload, false);
        assert.equal('deletedBy' in payload, false);
    });

    test('an unnamed design gets NO made-up name (16 Dec 2026)', () => {
        // It got "Design 1": unreachable, and exactly the silent naming link-designer-design-naming.js refuses — a
        // second "Design 1" the duplicate check never saw. Nameless is written nameless, and the rules refuse it
        // (`name.size() >= 1`), which the page reports as a failed save.
        assert.equal(docPayload({}, { updatedBy: 'x', updatedAt: 'TS' }).name, '');
        assert.equal(docPayload({ name: '' }, { updatedBy: 'x', updatedAt: 'TS' }).name, '');
        assert.equal(docPayload({ name: 'Option A' }, { updatedBy: 'x', updatedAt: 'TS' }).name, 'Option A');
    });
});

describe('the bin entry', () => {
    test('an UNRESOLVED deletedAt is passed through as null, not coerced', () => {
        // That is what serverTimestamp() reads back as on the device that just wrote it, and
        // link-designer-deletion.js depends on the distinction: unresolved counts as DELETED (so the design
        // leaves the picker at once) but never as PURGEABLE (an age you cannot read has not expired).
        assert.equal(binEntryFromDoc('d1', { name: 'A', deletedAt: undefined }).deletedAt, null);
        assert.equal(binEntryFrom({ id: 'd1', name: 'A' }, 'G. Miller').deletedAt, null);
        // A resolved one is preserved untouched.
        const ts = { toMillis: () => 1 };
        assert.equal(binEntryFromDoc('d1', { name: 'A', deletedAt: ts }).deletedAt, ts);
    });

    test('the bin keeps PATTERNS, so a restore is a merge and never re-uploads a stale copy', () => {
        assert.deepEqual(binEntryFrom({ id: 'd1', patterns: PATTERNS }, 'x').patterns, PATTERNS);
    });
});

describe('reading a malformed document', () => {
    test('missing fields produce a usable object rather than throwing', () => {
        // getDocs returns whatever is there. A single malformed doc must not take the whole
        // workspace down to the load-failed empty state.
        for (const read of [designFromDoc, binEntryFromDoc]) {
            const out = read('d1', {});
            assert.equal(out.id, 'd1');
            assert.equal(out.name, '');
            assert.deepEqual(out.patterns, {});
            assert.ok(out.window);
        }
    });

    test('a name is trimmed, because the picker sorts on it', () => {
        assert.equal(designFromDoc('d1', { name: '  Option A  ' }).name, 'Option A');
    });
});


// ── lastSavedLabel (v21.08) ─────────────────────────────────────────────────────────────────────
//
// The line under the Save button, and the one thing it must never do is make an OLD save look like
// a recent one. It printed the time alone until v21.08, so a design last touched three days ago
// read "at 15:06" — indistinguishable from one saved this afternoon, which is the exact question
// the line is there to answer. `now` is injected so the today boundary is a fact rather than a
// property of when the suite happens to run.
describe('lastSavedLabel — an old save must not read as a recent one', () => {
    const NOW = new Date(2026, 7, 12, 16, 30);          // 12 Aug 2026, 16:30

    test('today is a time — adding today\'s date to every save would be noise', () => {
        const label = lastSavedLabel('G. Miller', new Date(2026, 7, 12, 15, 6), NOW);
        assert.match(label, /^Last saved by G\. Miller at 15:06$/);
    });

    test('yesterday gains the date — the defect, stated directly', () => {
        const label = lastSavedLabel('G. Miller', new Date(2026, 7, 11, 15, 6), NOW);
        assert.match(label, /11 Aug/);
        assert.match(label, /15:06/);
        assert.notEqual(label, lastSavedLabel('G. Miller', new Date(2026, 7, 12, 15, 6), NOW),
            'the same clock time on two different days must not produce the same label');
    });

    test('a different year gains the year — proposals get read months later', () => {
        assert.match(lastSavedLabel('S. Siexample', new Date(2025, 11, 3, 9, 0), NOW), /2025/);
        assert.doesNotMatch(lastSavedLabel('S. Siexample', new Date(2026, 0, 3, 9, 0), NOW), /2026/,
            'the current year is not worth the width');
    });

    test('same day-of-month in a different month is still not today', () => {
        // The boundary a naive `getDate()` comparison gets wrong.
        assert.match(lastSavedLabel('G. Miller', new Date(2026, 6, 12, 15, 6), NOW), /12 Jul/);
    });

    test('no name means no line at all — never a dangling "Last saved by"', () => {
        assert.equal(lastSavedLabel('', new Date(), NOW), '');
        assert.equal(lastSavedLabel(null, new Date(), NOW), '');
    });

    test('a missing or unreadable time still names who saved it', () => {
        assert.equal(lastSavedLabel('G. Miller', null, NOW), 'Last saved by G. Miller');
        assert.equal(lastSavedLabel('G. Miller', new Date(NaN), NOW), 'Last saved by G. Miller');
    });
});

describe('recordSave — the list entry takes what was WRITTEN', () => {
    test('patterns, window, author and revision all move; a missing stamp keeps the old one', () => {
        const entry = /** @type {any} */ ({ id: 'd1', name: 'A', patterns: { 1: 'old' }, window: 'old-w',
            updatedBy: 'S. Siexample', updatedAt: 'then', revision: 2 });
        const landedAt = new Date(2026, 8, 26, 9, 0);
        recordSave(entry, { patterns: { 1: 'new' }, window: 'new-w' }, 'G. Miller', null, 3, landedAt);
        assert.deepEqual(entry, { id: 'd1', name: 'A', patterns: { 1: 'new' }, window: 'new-w',
            updatedBy: 'G. Miller', updatedAt: 'then', savedAt: landedAt, revision: 3 });
        recordSave(entry, { patterns: {}, window: 'w' }, 'G. Miller', 'now', 4);
        assert.equal(entry.updatedAt, 'now');
    });

    // THE SERVER STAMP IS A BASELINE; THE DISPLAY TIME IS NOT (Sep 2026 polish). A stampless save
    // (a queued write, a failed read-back) must record WHEN for the masthead without putting a
    // local clock value into `updatedAt`, which the rename path compares as a concurrency baseline.
    test('a stampless save records a display time and leaves the server stamp alone', () => {
        const stamp = { toMillis: () => 1_000, toDate: () => new Date(1_000) };
        const entry = /** @type {any} */ ({ id: 'd1', patterns: {}, updatedAt: stamp, revision: 1 });
        const landedAt = new Date(2026, 8, 26, 9, 0);
        recordSave(entry, { patterns: {}, window: null }, 'G. Miller', null, 2, landedAt);
        assert.equal(entry.updatedAt, stamp, 'the baseline is still the server value');
        assert.equal(entry.updatedAt.toMillis(), 1_000);
        assert.equal(entry.savedAt, landedAt);
    });
    test('a stamped save clears the display time, so the server time is the one shown', () => {
        const entry = /** @type {any} */ ({ id: 'd1', patterns: {}, savedAt: new Date(2030, 0, 1), revision: 1 });
        recordSave(entry, { patterns: {}, window: null }, 'G. Miller', 'stamp', 2);
        assert.equal(entry.updatedAt, 'stamp');
        assert.equal('savedAt' in entry, false);
    });
    test('the display time never reaches Firestore', () => {
        const entry = /** @type {any} */ ({ name: 'A', patterns: {}, window: null, savedAt: new Date() });
        assert.equal('savedAt' in docPayload(entry, { updatedBy: 'X', updatedAt: 'ts' }), false);
    });

    test('no entry (the design left the list) or nothing written is a no-op, not a throw', () => {
        assert.doesNotThrow(() => recordSave(undefined, { patterns: {}, window: null }, 'X', null, 1));
        const entry = /** @type {any} */ ({ patterns: { 1: 'keep' } });
        recordSave(entry, null, 'X', null, 1);
        assert.deepEqual(entry, { patterns: { 1: 'keep' } });
    });
});

// ── THE 24-LINE DESIGNS GO TO THE BIN (v24.47, owner) ───────────────────────────────────────────
// A move nobody pressed, applied on page open — so the rule must be narrow, and each half is pinned
// with the case the OTHER half would get wrong on its own.
describe('isPre26Design — which saved designs were drawn for the 24-line link', () => {
    const ts = (/** @type {number} */ ms) => ({ toMillis: () => ms });
    const BEFORE = LINK_26_FROM - 86_400_000, AFTER = LINK_26_FROM + 1;
    const lines = (/** @type {number} */ n, /** @type {string} */ v = '06:20-14:20') => Object.fromEntries(
        Array.from({ length: n }, (_, i) => [String(i + 1), { sun: 'RD', mon: v, tue: v, wed: v, thu: v, fri: 'RD', sat: 'RD' }]));

    test('a 24-line design last saved before the release is binned', () => {
        assert.equal(isPre26Design({ patterns: lines(24), updatedAt: ts(BEFORE) }), true);
    });

    test('…but not once anybody has saved it since — including a RESTORE, which stamps updatedAt', () => {
        assert.equal(isPre26Design({ patterns: lines(24), updatedAt: ts(AFTER) }), false,
            'binning a restored design on the next open would undo the restore silently, for ever');
    });

    test('a design with work on line 25 or 26 is never binned, whatever the clock says', () => {
        assert.equal(isPre26Design({ patterns: lines(26), updatedAt: ts(BEFORE) }), false);
        const spare = lines(24); spare['26'] = { sun: 'SPARE', mon: 'SPARE', tue: 'SPARE', wed: 'SPARE', thu: 'SPARE', fri: 'SPARE', sat: 'SPARE' };
        assert.equal(isPre26Design({ patterns: spare, updatedAt: ts(BEFORE) }), false, 'a cover week is work too');
    });

    test('rest days on lines 25–26 are no evidence of a 26-line design', () => {
        const p = lines(24); p['25'] = { sun: 'RD', mon: 'RD', tue: 'RD', wed: 'RD', thu: 'RD', fri: 'RD', sat: 'RD' };
        assert.equal(isPre26Design({ patterns: p, updatedAt: ts(BEFORE) }), true);
        // OFF is rest too (`isRest`): it counted as drawn work, and kept such a design out of the move (LD2-3).
        p['26'] = { sun: 'OFF', mon: 'OFF', tue: 'OFF', wed: 'OFF', thu: 'OFF', fri: 'OFF', sat: 'OFF' };
        assert.equal(isPre26Design({ patterns: p, updatedAt: ts(BEFORE) }), true);
    });

    test('a BLANK design is never binned — it says nothing about which link it was for', () => {
        // The bug this guards: New blank design on the release day, reopened before midnight UTC,
        // would have vanished into the bin on the designer's next page open.
        assert.equal(isPre26Design({ patterns: {}, updatedAt: ts(BEFORE) }), false);
        const allRest = lines(26, 'RD');
        assert.equal(isPre26Design({ patterns: allRest, updatedAt: ts(BEFORE) }), false);
    });

    test('an unresolved or missing timestamp is NOT old — when in doubt, leave it alone', () => {
        for (const updatedAt of [null, undefined, {}, ts(NaN)]) {
            assert.equal(isPre26Design({ patterns: lines(24), updatedAt }), false, String(updatedAt));
        }
    });

    test('the release line is the START of 3 Oct 2026, UTC, and the old length is 24', () => {
        assert.equal(new Date(LINK_26_FROM).toISOString(), '2026-10-03T00:00:00.000Z');
        assert.equal(PREVIOUS_LINK_LENGTH, 24);
    });
});

// ── THE ONE READER OF A TIME, AND THE ONE READING OF A SAVE'S DATE (16 Dec 2026) ─────────────────
describe('timeMs — every shape a time arrives in, one reader', () => {
    test('a Timestamp (either method), a Date and epoch ms all read; nothing else does', () => {
        assert.equal(timeMs({ toMillis: () => 1234 }), 1234);
        assert.equal(timeMs({ toDate: () => new Date(5678) }), 5678, 'a stub with toDate alone');
        assert.equal(timeMs(new Date(42)), 42);
        assert.equal(timeMs(99), 99);
        for (const v of [null, undefined, {}, 'yesterday', NaN, new Date('nope'), { toMillis: () => NaN }]) {
            assert.equal(timeMs(v), null, String(v));
        }
    });
});

describe('saveWhenWords — the save row and the pill read a date alike', () => {
    const NOW = new Date(2026, 11, 16, 10, 0);
    test('today is a time; this year a day and month; another year the year too', () => {
        const today = saveWhenWords(new Date(2026, 11, 16, 9, 5), NOW);
        assert.deepEqual([today.today, today.time], [true, '09:05']);
        const earlier = saveWhenWords(new Date(2026, 11, 3, 9, 5), NOW);
        assert.equal(earlier.today, false);
        assert.doesNotMatch(earlier.date, /2026/);
        assert.match(saveWhenWords(new Date(2025, 11, 3, 9, 5), NOW).date, /2025/);
    });
    test('the save row says it in those words', () => {
        const when = new Date(2026, 11, 3, 9, 5);
        const { date, time } = saveWhenWords(when, NOW);
        assert.equal(lastSavedLabel('S. Siexample', when, NOW), `Last saved by S. Siexample · ${date} at ${time}`);
    });
});
