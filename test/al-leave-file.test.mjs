// @ts-check
// @lane hygiene
/**
 * al-leave-file.test.mjs — what a valid leave file is, and that a changed one is refused
 * (al-leave-file.js; docs/DECISIONS.md → The annual leave uploader).
 * Run: node scripts/run-tests.mjs test/al-leave-file.test.mjs   (part of `npm run test:hygiene`)
 *
 * Every person here is INVENTED ("A. Example" and friends) and so is every date and figure: a leave
 * file is personal data, and nothing in this repository may look like a real one
 * (leave-file-privacy.test.mjs). The sample is built so its own sums hold, and each test breaks ONE
 * thing — so a refusal that appears here appears for the reason the test names, not by accident.
 *
 * The seal is pinned to a fixed vector, checked once against `sha256sum`: the format's canonical
 * form is a CONTRACT between two stages that run in different places, so a change to it must fail
 * here, not surface as every real file refused on the day.
 */
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import {
    LEAVE_FILE_FORMAT, LEAVE_FILE_VERSION, LEAVE_FILE_MAX_AGE_DAYS, FOUND_IN,
    canonicalJson, leaveFileDigest, sealLeaveFile, readLeaveFile, validateLeaveFile,
    personSums, usedRow, leaveFileAgeDays, londonDayOf, describeRefusal, isSundayIso, isRealIsoDate,
} from '../al-leave-file.js';

// Tests live in test/ but address files from the repository root (moved 24 Nov 2026).
const REPO_ROOT_URL = new URL('../', import.meta.url);

const printed = (o = {}) => ({ carriedForward: 0, allowance: 32, used: 3, columnE: 1, remaining: 28, ...o });

/** A small file whose sums hold. Weekdays are asserted below, so a wrong calendar fails loudly. */
function sample() {
    return {
        format: LEAVE_FILE_FORMAT, version: LEAVE_FILE_VERSION, year: 2026,
        source: { sha256: 'a'.repeat(64), firstDate: '2026-01-01', lastDate: '2027-01-02',
                  clerksLastSaved: '2026-11-06T14:07:00Z', lastSavedByClerk: true },
        made: { on: '2026-11-14', script: 'test', appVersion: '26.10' },
        nameMap: { rows: { 'Example . A': 'A. Example' }, cells: {}, tags: { 'A Example': 'A. Example' } },
        people: [
            { name: 'A. Example', grade: 'CEA',
              sheetRows: [
                  { row: 12, spelt: 'Example . A', grade: 'CEA', used: true, printed: printed() },
                  { row: 31, spelt: 'Example . A', grade: 'CEA', used: false, why: 'duplicate-identical', printed: printed() },
              ],
              columnE: { datedDays: 1, joinerReduction: 0, lump: 0, unexplained: 0 },
              corrected: { remaining: 28, because: [] } },
            { name: 'B. Example', grade: 'DISP', sheetRows: [], columnE: null, corrected: null },
        ],
        days: [
            { name: 'A. Example', date: '2026-02-06', kind: 'leave', foundIn: 'grid', countedBySheet: true },
            { name: 'A. Example', date: '2026-02-08', kind: 'sunday-tag', foundIn: 'grid-tag', countedBySheet: false },
            { name: 'A. Example', date: '2026-02-09', kind: 'leave', foundIn: 'grid', countedBySheet: true },
            { name: 'A. Example', date: '2026-02-24', kind: 'leave', foundIn: 'column-e', countedBySheet: true },
            { name: 'A. Example', date: '2027-01-02', kind: 'leave', foundIn: 'grid', countedBySheet: true, leaveYear: 2026 },
            { name: 'B. Example', date: '2026-06-10', kind: 'leave', foundIn: 'no-totals-row', countedBySheet: false },
        ],
        absentFromWorkbook: ['C. Example'],
        notImported: [{ name: 'D. Example', reason: 'leaver' }],
        unplacedSundayTags: 0,
    };
}
/** @param {any} f */
const codes = f => validateLeaveFile(f).map(r => r.code);
/** @param {any} f @returns {Promise<string>} */
const sealedText = async f => JSON.stringify(await sealLeaveFile(f));

test('the sample is what it claims: real dates, the tag on a Sunday, the leave on weekdays, its sums hold', () => {
    const f = sample();
    for (const d of f.days) {
        assert.ok(isRealIsoDate(d.date), d.date);
        assert.equal(isSundayIso(d.date), d.kind !== 'leave', `${d.date} ${d.kind}`);
    }
    assert.deepEqual(validateLeaveFile(f), []);
    assert.deepEqual(personSums(f.people[0], f.days.filter(d => d.name === 'A. Example'), 2026), []);
    assert.equal(usedRow(f.people[0])?.row, 12);
    assert.equal(usedRow(f.people[1]), null);
});

describe('the seal', () => {
    test('the canonical form is pinned: sorted keys, no whitespace, arrays in order, the digest left out', async () => {
        const v = { format: 'myb-test', digest: 'ignored', b: [1, 'é', { d: true, c: null }], a: null, z: -0.5 };
        const { digest: _d, ...rest } = v;
        assert.equal(canonicalJson(rest), '{"a":null,"b":[1,"é",{"c":null,"d":true}],"format":"myb-test","z":-0.5}');
        // A field that is `undefined` is not in the file at all — as `JSON.stringify` writes it — so an object
        // sealed in memory and the same object read back from its text have one seal.
        assert.equal(canonicalJson({ b: undefined, a: 1 }), '{"a":1}');
        assert.equal(await leaveFileDigest({ format: 'myb-test', b: undefined }), await leaveFileDigest(JSON.parse(JSON.stringify({ format: 'myb-test', b: undefined }))));
        // Checked once against `printf '%s' '<that text>' | sha256sum` — the UTF-8 bytes, not the UTF-16.
        assert.equal(await leaveFileDigest(v), 'sha256:a038c38aead79bb16f687cbb74ffb7ffaf44eccc723f594d0e0651ee6f5b2d13');
    });

    test('a hand-edited file is refused, whatever was edited — a date, a figure, a name', async () => {
        const text = await sealedText(sample());
        for (const [from, to] of [['2026-02-24', '2026-02-25'], ['"remaining":28', '"remaining":29'], ['B. Example', 'B. Exampel']]) {
            assert.ok(text.includes(from), from);
            const read = await readLeaveFile(text.replace(from, to));
            assert.deepEqual(read.ok ? [] : read.refusals.map(r => r.code), ['changed-since-made'], from);
        }
    });

    test('no seal, or a malformed one, is refused as not sealed — never as "fine"', async () => {
        const f = sample();
        for (const digest of [undefined, '', 'sha256:abc', 'md5:' + 'a'.repeat(64)]) {
            const read = await readLeaveFile(JSON.stringify({ ...f, digest }));
            assert.deepEqual(read.ok ? [] : read.refusals.map(r => r.code), ['not-sealed'], String(digest));
        }
    });

    test('a copy that only changed FORM is the file that was made: accents decomposed, a byte-order mark', async () => {
        // Invented accented names (NFC, as the workbook and the roster write them), and two map keys
        // whose ORDER flips when decomposed: `ö` (U+00F6) sorts after `p`, `o` + U+0308 before it — so
        // normalising the canonical TEXT, after the keys were sorted, would still have refused this.
        const f = JSON.parse(JSON.stringify(sample()).replaceAll('A. Example', 'Å. Exåmple'));
        f.nameMap.cells = { 'CEA|öst . ö': null, 'CEA|pst . p': null };
        const text = await sealedText(f);
        const nfd = text.normalize('NFD');
        assert.notEqual(nfd, text, 'the copy is decomposed');
        const read = await readLeaveFile(nfd);
        assert.equal(read.ok, true, read.ok ? '' : JSON.stringify(read.refusals));
        // …and it comes back in NFC, so its names are the roster's however the copy spelt them.
        assert.ok(read.ok && read.file.people[0].name === 'Å. Exåmple' && read.file.days[0].name === 'Å. Exåmple');
        assert.ok(read.ok && Object.keys(read.file.nameMap.cells).every(k => k === k.normalize('NFC')));
        // A byte-order mark is not part of the file: `Blob.text()` drops one, Node's `readFileSync` keeps it.
        const bom = await readLeaveFile(String.fromCharCode(0xFEFF) + text);
        assert.equal(bom.ok, true, bom.ok ? '' : JSON.stringify(bom.refusals));
        assert.deepEqual(await readLeaveFile(String.fromCharCode(0xFEFF)), { ok: false, refusals: [{ code: 'empty' }] });
        // The seal of an NFC file is what it always was: a file sealed before this still verifies.
        const { digest: _d, ...rest } = await sealLeaveFile(sample());
        assert.equal(await leaveFileDigest(sample()), 'sha256:' + createHash('sha256').update(canonicalJson(rest)).digest('hex'));
    });

    test('a file sealed before the seal was worked out over NFC still verifies, whatever form its text was in', async () => {
        // Sealed the old way — over the text as it stood — with names that were never NFC.
        const f = JSON.parse(JSON.stringify(sample()).replaceAll('A. Example', 'Å. Exåmple'.normalize('NFD')));
        const oldSeal = 'sha256:' + createHash('sha256').update(canonicalJson(f)).digest('hex');
        assert.notEqual(oldSeal, await leaveFileDigest(f), 'the old seal differs from the NFC one, or this tests nothing');
        const read = await readLeaveFile(JSON.stringify({ ...f, digest: oldSeal }));
        assert.equal(read.ok, true, read.ok ? '' : JSON.stringify(read.refusals));
        assert.ok(read.ok && read.file.people[0].name === 'Å. Exåmple');
        // …and an edit is still an edit, under either seal.
        const edited = await readLeaveFile(JSON.stringify({ ...f, digest: oldSeal }).replace('2026-02-24', '2026-02-25'));
        assert.deepEqual(edited.ok ? [] : edited.refusals.map(r => r.code), ['changed-since-made']);
    });

    test('a page that cannot work out the seal refuses rather than throws', async () => {
        const text = await sealedText(sample());
        const real = Object.getOwnPropertyDescriptor(globalThis, 'crypto');
        Object.defineProperty(globalThis, 'crypto', { value: {}, configurable: true });
        try {
            const read = await readLeaveFile(text);
            assert.deepEqual(read.ok ? [] : read.refusals.map(r => r.code), ['cannot-check-seal']);
        } finally {
            if (real) Object.defineProperty(globalThis, 'crypto', real);
        }
    });
});

describe('reading refuses by name, never by default', () => {
    test('not JSON: refused, and the refusal carries NOTHING of the text (it would name people)', async () => {
        const text = '{"people":[{"name":"A. Example", oops';
        const read = await readLeaveFile(text);
        assert.equal(read.ok, false);
        assert.deepEqual(!read.ok && read.refusals, [{ code: 'not-json' }]);
        assert.ok(!JSON.stringify(read).includes('Example'));
    });

    test('empty, too large, not a leave file, a newer and an unknown version', async () => {
        const f = sample();
        const first = async (/** @type {string} */ t) => { const r = await readLeaveFile(t); return r.ok ? 'ok' : r.refusals[0].code; };
        assert.equal(await first('   '), 'empty');
        // Nothing at all is refused the same way — never thrown (header: refusals are returned).
        for (const nothing of [undefined, null, 42]) assert.deepEqual(await readLeaveFile(/** @type {any} */ (nothing)), { ok: false, refusals: [{ code: 'empty' }] });
        assert.equal(await first('x'.repeat(2_000_001)), 'too-large');
        assert.equal(await first('[]'), 'not-a-leave-file');
        assert.equal(await first(JSON.stringify({ ...f, format: 'myb-backup' })), 'not-a-leave-file');
        assert.equal(await first(JSON.stringify({ ...f, version: LEAVE_FILE_VERSION + 1 })), 'newer-version');
        assert.equal(await first(JSON.stringify({ ...f, version: '1' })), 'unknown-version');
        // "Reload the app to update it" is said only of a version NUMBER above this copy's: text is not one.
        assert.equal(await first(JSON.stringify({ ...f, version: '9' })), 'unknown-version');
    });

    test('a field the format does not have is refused (a file from elsewhere, or added by hand)', () => {
        assert.deepEqual(codes({ ...sample(), comment: 'x' }), ['bad-field']);
        const f = sample();
        /** @type {any} */ (f.people[0]).note = 'x';
        assert.deepEqual(codes(f), ['bad-field']);   // once — not again for each of their days
        // And on a day: a free-text note there would reach nothing that reads it, and could carry anything.
        const g = sample();
        /** @type {any} */ (g.days[0]).note = 'x';
        assert.deepEqual(validateLeaveFile(g).filter(r => r.code === 'bad-field'), [{ code: 'bad-field', field: 'days' }],
            'refused as a field, and the day it was on is not counted (the sums then differ too)');
    });

    test('a place named after something every object has is not a place: refused, never thrown', async () => {
        // `FOUND_IN.constructor` is Object, whose missing `kinds` threw — and a re-sealed file with it
        // made readLeaveFile throw, the one thing it must never do (header).
        for (const foundIn of ['constructor', 'toString', '__proto__', 'hasOwnProperty']) {
            const f = sample();
            f.days.push({ name: 'A. Example', date: '2026-03-03', kind: 'leave', foundIn, countedBySheet: true });
            assert.deepEqual(codes(f), ['bad-day'], foundIn);
            const read = await readLeaveFile(await sealedText(f));
            assert.deepEqual(read.ok ? [] : read.refusals, [{ code: 'bad-day', name: 'A. Example', date: '2026-03-03' }], foundIn);
        }
        // The refusal table is read the same way: a code it does not have gets the plain default.
        for (const code of ['constructor', 'toString', '__proto__']) assert.equal(describeRefusal({ code }), 'The file couldn’t be read.', code);
    });

    test('a sealed file the validator did not foresee is refused, never thrown — and nothing of the fault is kept', async () => {
        const text = await sealedText(sample());
        // An unforeseen fault inside the validator, made to order: reading a field that is not there
        // throws, with a message that names somebody.
        Object.defineProperty(Object.prototype, 'why', { get() { throw new Error('A. Example 2026-02-06'); }, configurable: true });
        try {
            const read = await readLeaveFile(text);
            assert.deepEqual(read.ok ? [] : read.refusals, [{ code: 'bad-field' }]);
            assert.ok(!JSON.stringify(read).includes('Example'));
        } finally {
            delete /** @type {any} */ (Object.prototype).why;
        }
    });
});

describe('the sheet’s own dates', () => {
    /** @param {(f: any) => void} edit @returns {import('./al-leave-file.js').Refusal[]} */
    const after = edit => { const f = sample(); edit(f); return validateLeaveFile(f); };

    test('the first date is 1 January of the file’s year, and nothing else', () => {
        assert.deepEqual(after(f => { f.source.firstDate = '2026-01-02'; }), [{ code: 'bad-field', field: 'source' }]);
        assert.deepEqual(after(f => { f.source.firstDate = '2025-01-01'; }), [{ code: 'bad-field', field: 'source' }]);
    });
    test('the last date falls from 31 December to the end of the next January — the grid runs into it', () => {
        assert.deepEqual(after(f => { f.source.lastDate = '2026-12-30'; }), [{ code: 'bad-field', field: 'source' }]);
        assert.deepEqual(after(f => { f.source.lastDate = '2027-02-01'; }), [{ code: 'bad-field', field: 'source' }]);
        assert.deepEqual(after(f => { f.source.lastDate = '2027-01-31'; }), []);
    });
    test('a day before the sheet’s first date is outside it, as one after its last is', () => {
        assert.ok(after(f => { f.days[0].date = '2025-12-31'; }).some(r => r.code === 'outside-sheet' && r.date === '2025-12-31'));
    });
});

describe('every day must be a day the app could hold, said honestly', () => {
    /** @param {(f: any) => void} edit @returns {string[]} */
    const after = edit => { const f = sample(); edit(f); return codes(f); };

    // Each row is [edit, EXACTLY the refusals it must produce, why]. A day that is refused drops out of the count, so
    // its person's printed Used no longer adds up as well (`sum-used`) — and nothing else may appear: `includes` let a
    // second, unrelated refusal ride along unnoticed.
    test('each fault in a day, or in who is listed, is refused by its own code', () => {
        for (const [edit, want, why] of /** @type {[(f: any) => void, string[], string][]} */ ([
            [f => { f.days[0].date = '2026-02-01'; }, ['sunday-leave', 'sum-used'], 'leave on a Sunday — the app never records one (SUNDAY_FORBIDDEN_TYPES)'],
            [f => { f.days[1].date = '2026-02-10'; }, ['bad-day'], 'a Sunday kind on a weekday'],
            [f => { f.days[0].date = '2026-12-25'; }, ['christmas-leave', 'sum-used'], 'Christmas Day — the sheet marks it closed'],
            [f => { f.days[0].date = '2026-12-26'; }, ['christmas-leave', 'sum-used'], 'Boxing Day — the sheet marks it closed'],
            [f => { f.days[0].date = '2027-01-04'; }, ['outside-sheet', 'sum-used'], 'a date outside the sheet'],
            [f => { f.days[0].date = '2026-02-30'; }, ['bad-date', 'sum-used'], 'not a real date'],
            [f => { f.days[2].date = '2026-02-06'; }, ['duplicate-day', 'sum-used'], 'the same date twice for one person'],
            // Next January on this year's sheet must say it comes out of THIS year; no other day may.
            [f => { delete f.days[4].leaveYear; }, ['bad-leave-year', 'sum-used'], 'next January with no leaveYear'],
            [f => { f.days[4].leaveYear = 2027; }, ['bad-leave-year', 'sum-used'], 'next January on next year\u2019s allowance'],
            [f => { f.days[0].leaveYear = 2026; }, ['bad-leave-year', 'sum-used'], 'a leaveYear on a day that is not next January'],
            [f => { f.days[5].name = 'E. Example'; }, ['unknown-person'], 'a day for somebody with no entry of their own'],
            [f => { f.notImported[0].name = 'A. Example'; }, ['duplicate-person'], 'one person in two lists (notImported)'],
            [f => { f.absentFromWorkbook.push('D. Example'); }, ['duplicate-person'], 'one person in two lists (absentFromWorkbook)'],
            [f => { f.people.push({ ...f.people[1] }); }, ['duplicate-person'], 'one person listed twice in people'],
            [f => { f.notImported[0].reason = 'left in March'; }, ['bad-field'], 'a reason that is not a code (no free text reaches the screen)'],
        ])) assert.deepEqual(after(edit), want, why);
    });
    test('countedBySheet cannot lie: each place fixes it', () => {
        for (const [foundIn, rule] of Object.entries(FOUND_IN)) {
            const d = { name: 'A. Example', date: rule.kinds.includes('leave') ? '2026-03-03' : '2026-03-01', kind: rule.kinds[0], foundIn, countedBySheet: !rule.counted };
            assert.deepEqual(after(f => { f.days.push(d); }), ['bad-day'], foundIn);
        }
    });
});

describe('the sums: the file must agree with the sheet’s own printed figures', () => {
    /** @param {(f: any) => void} edit @returns {string[]} */
    const after = edit => { const f = sample(); edit(f); return codes(f); };

    test('a grid day dropped while the file was made fails Used — it does not pass on Stage 1’s word', () => {
        assert.deepEqual(after(f => { f.days.splice(0, 1); }), ['sum-used']);
    });
    test('the dated count must be the column-E days themselves, even where the parts still add up', () => {
        // One day dated in column E, the parts 1 + 0 + 0 + 0 = the printed 1 — but the file says two.
        assert.deepEqual(after(f => { f.people[0].columnE.datedDays = 2; }), ['sum-column-e']);
    });
    test('`because` must name exactly what changed the corrected figure — not a reason with no day behind it', () => {
        assert.deepEqual(after(f => { f.people[0].corrected.because = ['sunday-counted']; }), ['sum-corrected']);
    });
    test('column E’s undated parts must make up the printed figure', () => {
        assert.deepEqual(after(f => { f.people[0].columnE.lump = 1; }), ['sum-column-e']);
        assert.deepEqual(after(f => {
            f.people[0].sheetRows[0].printed = printed({ columnE: 3, remaining: 26 });
            f.people[0].columnE.unexplained = 2;
            f.people[0].corrected.remaining = 26;
        }), []);
    });
    test('the sheet’s own formula must hold on EVERY row, the unused one too', () => {
        assert.deepEqual(after(f => { f.people[0].sheetRows[1].printed.remaining = 27; }), ['sum-remaining']);
        // Said once for the person, however many of their rows fail it.
        assert.deepEqual(after(f => {
            for (const r of f.people[0].sheetRows) r.printed.remaining = 27;
            f.people[0].corrected.remaining = 27;
        }), ['sum-remaining']);
    });
    test('a misspelt day still counts: the corrected figure takes it off and says why', () => {
        const misspelt = { name: 'A. Example', date: '2026-03-03', kind: 'leave', foundIn: 'grid-misspelt', countedBySheet: false };
        assert.deepEqual(after(f => { f.days.push(misspelt); }), ['sum-corrected']);
        assert.deepEqual(after(f => { f.days.push(misspelt); f.people[0].corrected = { remaining: 27, because: ['grid-misspelt'] }; }), []);
    });
    test('a dated over-quota day with a blank count, and a Sunday the sheet charges', () => {
        assert.deepEqual(after(f => {
            f.days.push({ name: 'A. Example', date: '2026-03-03', kind: 'leave', foundIn: 'column-e-uncounted', countedBySheet: false });
            f.days.push({ name: 'A. Example', date: '2026-03-01', kind: 'sunday-counted', foundIn: 'grid', countedBySheet: true });
            f.people[0].sheetRows[0].printed = printed({ used: 4, remaining: 27 });
            f.people[0].sheetRows[1].printed = printed({ used: 4, remaining: 27 });
            f.people[0].corrected = { remaining: 27, because: ['sunday-counted', 'column-e-blank'] };
        }), []);
    });
    test('somebody with no totals row has no figures, and every leave day of theirs says so', () => {
        assert.deepEqual(after(f => { f.days[5].foundIn = 'grid-misspelt'; }), ['sum-no-row']);
        assert.deepEqual(after(f => { f.people[1].corrected = { remaining: 0, because: [] }; }), ['bad-field']);
        // A Sunday tag is not leave, so theirs needs no totals row to stand…
        const tag = { name: 'B. Example', date: '2026-06-14', kind: 'sunday-tag', foundIn: 'grid-tag', countedBySheet: false };
        assert.ok(isSundayIso(tag.date), 'premise: a Sunday');
        assert.deepEqual(after(f => { f.days.push(tag); }), []);
        // …and somebody who HAS a totals row cannot hold a day filed as "no totals row".
        assert.deepEqual(after(f => { f.days.push({ name: 'A. Example', date: '2026-03-03', kind: 'leave', foundIn: 'no-totals-row', countedBySheet: false }); }),
            ['sum-no-row']);
    });
    test('exactly one row is the used one', () => {
        assert.deepEqual(after(f => { f.people[0].sheetRows[1].used = true; delete f.people[0].sheetRows[1].why; }), ['bad-field']);
    });
    test('a person’s grade is the grade of the row their figures come from — an unused row may be another’s', () => {
        // The card shows the grade beside figures read from that row's block; the two must agree.
        assert.deepEqual(after(f => { f.people[0].grade = 'CES'; }), ['bad-field']);
        assert.deepEqual(after(f => { f.people[0].sheetRows[0].grade = 'DISP'; }), ['bad-field']);
        // A stale row in another grade is the cross-grade duplicate (AL_WORKBOOK.md §8 defect 1): fine.
        assert.deepEqual(after(f => { f.people[0].sheetRows[1].grade = 'CES'; }), []);
    });
});

describe('leave named only in a comment on a closed slot (version 4, `slot-comment`)', () => {
    /** The sample with such days, on the person with a row or the one without. @param {string} name @param {any[]} days @param {number} [remaining] */
    const withSlots = (name, days, remaining = 28) => {
        const f = /** @type {any} */ (sample());
        f.days.push(...days.map(d => ({ name, kind: 'leave', foundIn: 'slot-comment', countedBySheet: false, ...d })));
        if (remaining !== 28) f.people[0].corrected = { remaining, because: ['slot-comment'] };
        return f;
    };
    test('in the sheet’s own January the year before pays for it, says so, and no figure moves', () => {
        assert.deepEqual(validateLeaveFile(withSlots('A. Example', [{ date: '2026-01-05', leaveYear: 2025 }])), []);
        for (const leaveYear of [undefined, 2026, 2024]) {
            assert.deepEqual(codes(withSlots('A. Example', [{ date: '2026-01-05', leaveYear }])), ['bad-leave-year'], `${leaveYear}`);
        }
        // Only a closed slot's comment: a day in the grid is the sheet's own year's, whatever the file says.
        const f = /** @type {any} */ (sample());
        f.days[0].leaveYear = 2025;
        assert.ok(codes(f).includes('bad-leave-year'));
    });
    test('in any other month it is leave the sheet’s total misses, so the corrected figure is lower', () => {
        assert.deepEqual(validateLeaveFile(withSlots('A. Example', [{ date: '2026-05-04' }], 27)), []);
        assert.deepEqual(validateLeaveFile(withSlots('A. Example', [{ date: '2027-01-01', leaveYear: 2026 }], 27)), [], 'next January’s too');
        assert.deepEqual(codes(withSlots('A. Example', [{ date: '2026-05-04' }])), ['sum-corrected']);
        assert.ok(codes(withSlots('A. Example', [{ date: '2026-05-04', leaveYear: 2025 }], 27)).includes('bad-leave-year'));
    });
    test('a person with no totals row may have one — and no file before version 4 may', () => {
        assert.deepEqual(validateLeaveFile(withSlots('B. Example', [{ date: '2026-12-14' }])), []);
        assert.ok(codes({ ...withSlots('B. Example', [{ date: '2026-12-14' }]), version: 3 }).includes('bad-day'));
        const f = /** @type {any} */ (sample());
        f.nameMap.slots = { 'CEA|2026-01-05|a example': 'A. Example', 'CEA|2026-01-06|a example': null };
        assert.deepEqual(validateLeaveFile(f), []);
        assert.deepEqual(codes({ ...f, version: 3 }), ['bad-field']);
    });
});

describe('the owner’s rulings on workbook defects (version 2, a person’s `rulings`)', () => {
    /** @param {(f: any) => void} edit @returns {string[]} */
    const after = edit => { const f = sample(); edit(f); return codes(f); };
    // A. Example's used row 12 holds three grid days. TYPED: the row prints 5 where its COUNTIF would say 3.
    const typed = () => ({ kind: 'typed-used', key: 'CEA|example . a', spelt: 'Example . A', row: 12, typed: 5, counted: 3 });
    /** @param {any} f */
    const typedRow = f => {
        f.people[0].sheetRows[0].printed = printed({ used: 5, remaining: 26 });
        f.people[0].corrected = { remaining: 28, because: ['used-typed'] };
    };
    // DOUBLE: Mon 9 Feb is in two slots, so the row prints 4 for three days.
    const double = (date = '2026-02-09') => ({ kind: 'double-slot', key: `CEA|example . a|${date}`, spelt: 'Example . A', row: 12, date });
    /** @param {any} f */
    const doubleRow = f => {
        f.people[0].sheetRows[0].printed = printed({ used: 4, remaining: 27 });
        f.people[0].corrected = { remaining: 28, because: ['double-slot'] };
    };

    test('a typed Used is accepted by exactly what the ruling says, and the corrected figure gives it back', () => {
        assert.deepEqual(after(f => { typedRow(f); f.people[0].rulings = [typed()]; }), []);
        // No ruling: the printed Used is not the days, and nothing excuses it.
        assert.deepEqual(after(f => { typedRow(f); }), ['sum-used', 'sum-corrected']);
        // A ruling whose count is not the days fails the sum it excuses: it is never a free pass.
        assert.deepEqual(after(f => { typedRow(f); f.people[0].rulings = [{ ...typed(), counted: 4 }]; f.people[0].corrected.remaining = 27; }), ['sum-used']);
        // The corrected figure must give back exactly the difference, and say why.
        assert.deepEqual(after(f => { typedRow(f); f.people[0].rulings = [typed()]; f.people[0].corrected = { remaining: 26, because: [] }; }), ['sum-corrected']);
        // The typed figure must be the one the row prints.
        assert.deepEqual(after(f => { typedRow(f); f.people[0].rulings = [{ ...typed(), typed: 6, counted: 4 }]; }), ['bad-field']);
    });

    test('a double slot lets the printed Used be ONE more than the days, on a grid day of theirs', () => {
        assert.deepEqual(after(f => { doubleRow(f); f.people[0].rulings = [double()]; }), []);
        assert.deepEqual(after(f => { doubleRow(f); }), ['sum-used', 'sum-corrected']);
        // Two ruled dates for one doubled day: the sum is one out.
        assert.deepEqual(after(f => { doubleRow(f); f.people[0].rulings = [double(), double('2026-02-06')]; }), ['sum-used', 'sum-corrected']);
        // The date must be one of their grid days: the slot kept is the day of leave.
        assert.deepEqual(after(f => { doubleRow(f); f.people[0].rulings = [double('2026-02-10')]; }), ['bad-field']);
        // An over-quota day is not a grid day.
        assert.deepEqual(after(f => { doubleRow(f); f.people[0].rulings = [double('2026-02-24')]; }), ['bad-field']);
    });

    test('a ruling on a row that is not the used one moves nothing', () => {
        // Row 31, the unused duplicate, prints a typed 5 too, and its ruling says so.
        const onStale = { ...typed(), row: 31 };
        /** @param {any} f */
        const staleTyped = f => { f.people[0].sheetRows[1].printed = printed({ used: 5, remaining: 26 }); f.people[0].rulings = [onStale]; };
        assert.deepEqual(after(f => { staleTyped(f); }), []);
        // The used row typed the same way is NOT excused by the other row's ruling.
        assert.deepEqual(after(f => { staleTyped(f); typedRow(f); }), ['sum-used', 'sum-corrected']);
    });

    test('a ruling is in one form: its own row and spelling, its key made from them, once, and only from version 2', () => {
        const refused = [
            f => { f.people[0].rulings = []; },                                              // present means non-empty
            f => { typedRow(f); f.people[0].rulings = [{ ...typed(), row: 99 }]; },                       // not their row
            f => { typedRow(f); f.people[0].rulings = [{ ...typed(), key: 'CES|example . a' }]; },         // another block's key
            f => { typedRow(f); f.people[0].rulings = [{ ...typed(), spelt: 'Exampel . A', key: 'CEA|exampel . a' }]; },   // another spelling than its row's
            f => { f.people[0].rulings = [{ ...double(), key: 'CEA|example . a|2026-02-10' }]; },   // the key's date is not the date
            f => { typedRow(f); f.people[0].rulings = [{ ...typed(), note: 'x' }]; },                     // a field the kind does not have
            f => { typedRow(f); const { counted: _c, ...rest } = typed(); f.people[0].rulings = [rest]; },   // one it must have
            f => { typedRow(f); f.people[0].rulings = [{ ...typed(), kind: 'other' }]; },
            f => { f.people[0].rulings = [double('2027-01-03')]; },                          // outside the sheet
            f => { doubleRow(f); f.people[0].rulings = [double(), double()]; },              // twice
            f => { typedRow(f); f.people[0].rulings = [typed()]; f.version = 1; },           // version 1 has none
        ];
        // Each case is otherwise valid, so the one fault named beside it is what refuses it.
        for (const [i, edit] of refused.entries()) assert.ok(after(edit).includes('bad-field'), `case ${i}`);
        assert.deepEqual(after(f => { typedRow(f); f.people[0].rulings = [typed()]; }), [], 'the baseline the cases break');
        // The spelling is matched as the key is made: case and spaces are not a difference.
        assert.deepEqual(after(f => { typedRow(f); f.people[0].rulings = [{ ...typed(), spelt: 'EXAMPLE  .  A' }]; f.people[0].sheetRows[0].spelt = 'EXAMPLE  .  A'; }), []);
    });

    test('a version 1 file — made before rulings — still reads; a version this copy does not know is refused', async () => {
        const v1 = await readLeaveFile(await sealedText({ ...sample(), version: 1 }));
        assert.equal(v1.ok, true);
        const f = sample();
        typedRow(f);
        f.people[0].rulings = [typed()];
        const v2 = await readLeaveFile(await sealedText(f));
        assert.deepEqual(v2.ok && v2.file.people[0].rulings, [typed()]);
        const zero = await readLeaveFile(await sealedText({ ...sample(), version: 0 }));
        assert.deepEqual(!zero.ok && zero.refusals.map(r => r.code), ['unknown-version']);
    });
});

describe('every field is in its one form — refused by the field’s own name, and nothing else rides along', () => {
    /** @param {(f: any) => void} edit @returns {import('./al-leave-file.js').Refusal[]} */
    const after = edit => { const f = sample(); edit(f); return validateLeaveFile(f); };
    const bad = (/** @type {string} */ field) => [{ code: 'bad-field', field }];

    test('what is not a leave file at all, a version this copy does not read, a year no sheet has', () => {
        // Stage 1 calls the validator itself, before it seals: these are refused here too, never thrown.
        for (const nothing of [null, undefined, [], 'x', 42]) assert.deepEqual(validateLeaveFile(nothing), [{ code: 'not-a-leave-file' }], String(nothing));
        assert.deepEqual(after(f => { f.format = 'myb-backup'; }), [{ code: 'not-a-leave-file' }]);
        assert.deepEqual(after(f => { f.version = 9; }), [{ code: 'unknown-version' }]);
        for (const year of [2019, 2101, 2026.5, '2026']) assert.deepEqual(after(f => { f.year = year; }), bad('year'), String(year));
    });

    test('the source: its own fields only, a real hash, a save time that is an instant or null', () => {
        for (const [why, edit] of /** @type {[string, (f: any) => void][]} */ ([
            ['a field it does not have', f => { f.source.note = 'x'; }],
            ['a hash that is not one', f => { f.source.sha256 = 'abc'; }],
            ['a hash in capitals', f => { f.source.sha256 = 'A'.repeat(64); }],
            ['a save time in words', f => { f.source.clerksLastSaved = 'yesterday'; }],
            ['a save time that is only a day', f => { f.source.clerksLastSaved = '2026-11-06'; }],
            ['who saved it, in words', f => { f.source.lastSavedByClerk = 'yes'; }],
        ])) assert.deepEqual(after(edit), bad('source'), why);
        assert.deepEqual(after(f => { f.source.clerksLastSaved = null; f.source.lastSavedByClerk = null; }), [], 'not known is allowed, and said as null');
    });

    test('how it was made, the name map and the unplaced tags', () => {
        for (const [why, edit] of /** @type {[string, (f: any) => void][]} */ ([
            ['a day that is not a date', f => { f.made.on = '2026-02-30'; }],
            ['a script name too long to be one', f => { f.made.script = 'x'.repeat(65); }],
            ['a script that is not text', f => { f.made.script = 5; }],
            ['an app version too long to be one', f => { f.made.appVersion = 'x'.repeat(17); }],
            ['a field it does not have', f => { f.made.note = 'x'; }],
        ])) assert.deepEqual(after(edit), bad('made'), why);
        for (const [why, edit] of /** @type {[string, (f: any) => void][]} */ ([
            ['a name that is not text', f => { f.nameMap.rows['Example . A'] = 5; }],
            ['a name with a space at its end', f => { f.nameMap.tags['A Example'] = 'A. Example '; }],
            ['an empty key', f => { f.nameMap.cells[''] = null; }],
            ['a key too long to be a spelling', f => { f.nameMap.cells['x'.repeat(121)] = null; }],
            ['a list where a map belongs', f => { f.nameMap.rows = []; }],
            ['a map it does not have', f => { f.nameMap.extra = {}; }],
        ])) assert.deepEqual(after(edit), bad('nameMap'), why);
        assert.deepEqual(after(f => { f.nameMap.cells['CEA|exampel . a'] = null; }), [], '"not in the app" is null');
        for (const n of [-1, 1.5, 1001, '0']) assert.deepEqual(after(f => { f.unplacedSundayTags = n; }), bad('unplacedSundayTags'), String(n));
    });

    test('a person: a name, a grade, rows and figures in the sheet’s own form — refused once, their days not counted against them', () => {
        const [A, B] = ['people:A. Example', 'people:B. Example'];
        for (const [why, edit, want] of /** @type {[string, (f: any) => void, string][]} */ ([
            ['more people than a depot has', f => { f.people = Array.from({ length: 501 }, (_, i) => ({ name: `P. Example${i}` })); }, 'people'],
            ['an entry that is not a person', f => { f.people.push(null); }, 'people'],
            ['a name with a space before it', f => { f.people.push({ name: ' E. Example', grade: 'CEA', sheetRows: [], columnE: null, corrected: null }); }, 'people'],
            ['a grade the sheet does not have, on somebody with no row', f => { f.people[1].grade = 'MGR'; }, B],
            // Seven rows, each one valid: only the cap refuses them.
            ['more rows than anybody has', f => { const [used, spare] = f.people[0].sheetRows; f.people[0].sheetRows = [used, ...Array.from({ length: 6 }, () => ({ ...spare }))]; }, A],
            ['a field a row does not have', f => { f.people[0].sheetRows[1].note = 'x'; }, A],
            ['a row numbered 0', f => { f.people[0].sheetRows[1].row = 0; }, A],
            ['a row with no spelling', f => { f.people[0].sheetRows[1].spelt = ''; }, A],
            ['a printed figure below nothing', f => { f.people[0].sheetRows[1].printed.used = -1; }, A],
            ['a Remaining that is not a whole number', f => { f.people[0].sheetRows[1].printed.remaining = 27.5; }, A],
            ['a Remaining no sheet prints', f => { f.people[0].sheetRows[1].printed.remaining = 1001; }, A],
            ['a column-E part below nothing', f => { f.people[0].columnE.lump = -1; }, A],
            ['a countedTwice of nothing: it is there only above 0', f => { f.people[0].columnE.countedTwice = 0; }, A],
            ['a reason the corrected figure does not have', f => { f.people[0].corrected.because = ['made-up']; }, A],
        ])) assert.deepEqual(after(edit), bad(want), why);
    });

    test('the days and the two lists of who is not in them', () => {
        assert.deepEqual(after(f => { f.days = Array.from({ length: 20_001 }, () => ({ ...f.days[0] })); }), bad('days'), 'more days than a year of a depot holds');
        // A place holds only its own kinds of day: a Sunday tag is never found "in the grid's count".
        const tagInGrid = { name: 'A. Example', date: '2026-03-01', kind: 'sunday-tag', foundIn: 'grid', countedBySheet: true };
        assert.ok(isSundayIso(tagInGrid.date), 'premise: a Sunday');
        assert.deepEqual(after(f => { f.days.push(tagInGrid); }), [{ code: 'bad-day', name: 'A. Example', date: '2026-03-01' }]);
        // Only LEAVE in next January says which year it comes out of: a Sunday tag there says nothing.
        const nextJanuaryTag = { name: 'A. Example', date: '2027-01-03', kind: 'sunday-tag', foundIn: 'grid-tag', countedBySheet: false };
        assert.ok(isSundayIso(nextJanuaryTag.date), 'premise: a Sunday');
        assert.deepEqual(after(f => { f.source.lastDate = '2027-01-31'; f.days.push(nextJanuaryTag); }), []);
        assert.deepEqual(after(f => { f.source.lastDate = '2027-01-31'; f.days.push({ ...nextJanuaryTag, leaveYear: 2026 }); }),
            [{ code: 'bad-leave-year', name: 'A. Example', date: '2027-01-03' }]);
        for (const [why, edit] of /** @type {[string, (f: any) => void][]} */ ([
            ['a field it does not have', f => { f.notImported[0].note = 'x'; }],
            ['a name too long to be one', f => { f.notImported[0].name = 'x'.repeat(81); }],
            ['a name with a space before it', f => { f.notImported[0].name = ' D. Example'; }],
        ])) assert.deepEqual(after(edit), bad('notImported'), why);
        assert.deepEqual(after(f => { f.absentFromWorkbook = [42]; }), bad('absentFromWorkbook'));
        assert.deepEqual(after(f => { f.absentFromWorkbook = 'C. Example'; }), bad('absentFromWorkbook'));
    });
});

test('refusals are capped, and the cap says how many more there were', () => {
    const f = sample();
    for (let i = 0; i < 40; i++) f.days.push({ name: 'Z. Nobody', date: '2026-04-01', kind: 'leave', foundIn: 'grid', countedBySheet: true });
    const r = validateLeaveFile(f);
    assert.equal(r.length, 26);
    assert.deepEqual(r.at(-1), { code: 'more', field: '15' });
});

describe('the age of the clerks’ copy', () => {
    test('whole days from their last save; null when the file does not know it', () => {
        const f = sample();
        assert.equal(leaveFileAgeDays(f, '2026-11-14'), 8);
        assert.equal(leaveFileAgeDays(f, '2026-11-06'), 0);
        assert.equal(leaveFileAgeDays(f, '2026-11-05'), -1, 'a day still to come is below 0, never today');
        assert.equal(leaveFileAgeDays({ source: { clerksLastSaved: null } }, '2026-11-14'), null);
        assert.equal(leaveFileAgeDays(f, 'today'), null);
        // A save time that is not an instant — a bare day, or a time no clock shows — is not known: never an age.
        assert.equal(leaveFileAgeDays({ source: { clerksLastSaved: '2026-11-06' } }, '2026-11-14'), null);
        assert.equal(leaveFileAgeDays({ source: { clerksLastSaved: '2026-13-45T10:00:00Z' } }, '2026-11-14'), null);
        // The clerks' day is London's: 00:30 on a summer night is 23:30 the day before in UTC (review, 15 Nov 2026).
        const late = (/** @type {string} */ at) => ({ source: { clerksLastSaved: at } });
        assert.equal(leaveFileAgeDays(late('2026-07-20T23:30:00Z'), '2026-07-21'), 0, 'saved at 00:30 on 21 July, so today');
        assert.equal(leaveFileAgeDays(late('2026-11-20T23:30:00Z'), '2026-11-21'), 1, 'in winter London is UTC: 23:30 on 20 Nov');
        assert.equal(londonDayOf('2026-07-20T23:30:00Z'), '2026-07-21');
        assert.equal(londonDayOf('2026-03-29T00:30:00Z'), '2026-03-29', 'the night the clocks go forward');
        assert.equal(londonDayOf('not a time'), null);
        assert.equal(LEAVE_FILE_MAX_AGE_DAYS, 14);   // the owner's figure (14 Nov 2026) — a change is a decision
    });
});

test('every refusal the readers can return has its own sentence, and none falls through to the default', async () => {
    const emitted = new Set(['empty', 'too-large', 'not-json', 'not-a-leave-file', 'newer-version', 'unknown-version',
        'not-sealed', 'changed-since-made', 'cannot-check-seal', 'duplicate-person', 'unknown-person', 'bad-date', 'bad-day',
        'duplicate-day', 'outside-sheet', 'sunday-leave', 'christmas-leave', 'bad-leave-year', 'more', 'bad-field',
        'sum-used', 'sum-column-e', 'sum-remaining', 'sum-corrected', 'sum-no-row']);
    // Every `code: '…'` and `sum-…` in the module is in the list above, so a new refusal without words fails here. A code it RETURNS bare (`dayRefusal`'s) is listed by hand.
    const src = (await import('node:fs')).readFileSync(new URL('./al-leave-file.js', REPO_ROOT_URL), 'utf8');
    for (const m of src.matchAll(/code: '([a-z-]+)'/g)) assert.ok(emitted.has(m[1]), `no sentence checked for ${m[1]}`);
    for (const m of src.matchAll(/out\.push\('([a-z-]+)'\)/g)) assert.ok(emitted.has(`sum-${m[1]}`), `no sentence checked for sum-${m[1]}`);
    const fallback = describeRefusal({ code: 'never-a-code' });
    // A refusal names its day in the card's words, never the file's ISO date; a date that is not real
    // is quoted as it stands, because it is the thing refused (whole-app review, 24 Nov 2026).
    assert.equal(describeRefusal({ code: 'sunday-leave', name: 'A. Example', date: '2026-02-08' }),
        'A. Example: leave on a Sunday (Sun 8 February 2026). The app never records leave on a Sunday.');
    assert.equal(describeRefusal({ code: 'outside-sheet', name: 'A. Example', date: '2026-02-24' }),
        'A. Example: a date outside the sheet’s own dates (Tue 24 February 2026).');
    assert.equal(describeRefusal({ code: 'bad-date', name: 'A. Example', date: '2026-02-30' }),
        'A. Example: a date that is not a real date (2026-02-30).');
    for (const code of emitted) {
        const line = describeRefusal({ code, name: 'A. Example', date: '2026-02-06', field: '3' });
        assert.notEqual(line, fallback, code);
        assert.ok(!/!/.test(line), `calm, no exclamation: ${code}`);
    }
});
