// @lane unit
// @ts-check
/**
 * operations-roster-upload-wiring.test.mjs — the Weekly Roster card DRIVEN, from Read roster to the records
 * Save sends, in a real DOM.
 *
 * WHY A FILE OF ITS OWN. `operations-roster-upload.test.mjs` proves the import's RULES — the cell states, what
 * `collectRosterWrites` returns, the words each refusal says — and its real subject is the four modules under
 * the coordinator. A mutation audit (Dec 2026) found the coordinator itself, `initRosterUpload`, almost
 * untested by any unit test: 179 of its sampled mutants sat on lines no unit test ran, and the Save button's
 * wiring, the banners and the review's controls rested on the e2e suite alone. CLAUDE.md names that risk
 * "the rule tested, the wiring not": a perfect `collectRosterWrites` is no protection if the click that should
 * untick a row paints the tick and never touches the state Save reads.
 *
 * So every test here goes in through the page's own controls — the file input, Read roster, a tick, Skip all,
 * a type pill, a time box, Save — and comes out at what a person would see or what a colleague's calendar would
 * hold: the text on the card, and the records the pretend Firestore was GIVEN (every `set` and `delete` is kept,
 * never discarded). It is kept apart from the big file for a second reason too: that one has async `describe`
 * blocks, so a `--test-name-pattern` run of it fails before anything is mutated; this one has none, so
 * `scripts/mutate.mjs` can run one test of it cleanly.
 *
 * The page is the card's own markup, cut from operations.html, in test/fake-dom.mjs's real parser — never a
 * hand-built selector fake (fake-dom-ratchet.test.mjs). Names on the review must be on the roster
 * (`memberOnReview`), so invented colleagues are served onto it, one in each week of the main line, and each part is
 * found among them by the SHAPE of a base week: no failure here prints a real name beside an absence nobody had.
 *
 * Run with: node --experimental-test-module-mocks scripts/run-tests.mjs test/operations-roster-upload-wiring.test.mjs
 */

import { test, describe, mock, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { domFrom, installDom } from './fake-dom.mjs';
import { fakeFirestore, matching } from './lib/fake-firestore.mjs';
import { inventedRow, serveInventedRows } from '../test-fixtures/invented-members.mjs';

// ── The pretend Firestore (test/lib/fake-firestore.mjs): it RECORDS everything it is given ─────────────────────────
/** Every record saved, in this week or any other: the read below hands back only what it was asked for. */
/** @type {any[]} */ let weekRecords = [];
// A roster record is never addressed in another collection, and the week is only ever asked for by its dates.
const fs = fakeFirestore(mock, { collections: ['overrides'], filters: ['date in'],
    uses: ['collection', 'query', 'where', 'getDocs', 'doc', 'writeBatch', 'runTransaction', 'serverTimestamp', 'whenOwnWritesSentFor',
        'writeWithClaimRetry'],
    // Answers as Firestore does: the records whose field is one of the values asked for, and no others.
    answers: { overrides: q => matching(weekRecords, q) } });
/** Each batch (`kind: 'batch'`) or transaction (`'tx'`) that landed, with the `ops` it was handed. */
const committed = fs.commits;
/** What the server holds now, by id — what a transaction reads. Defaults to what the review read. */
const serverDocs = fs.col('overrides');

/** What the card asked before letting a review go, and the answer it gets. */
/** @type {any[]} */ const confirms = [];
let mayGo = true;
mock.module('../overlay.js', { namedExports: { confirmDialog: async (/** @type {any} */ q) => { confirms.push(q); return mayGo; } } });

const card = await import('../operations-roster-upload.js');
const { teamMembers, getBaseShift, CONFIG } = await import('../roster-data.js');
const { formatDisplay } = await import('../admin-period-dates.js');
const { IMPORT_CHANGED_CODE, UNSENT_SAVES_DETAIL } = await import('../roster-import-save.js');
const { detectShiftedRow } = await import('../roster-alignment.js');
const { SIGNED_OUT_CODE, UNCONFIRMED_CODE, UNCONFIRMED_LINE } = await import('../claim-retry.js');

// ── The week, and members found by the shape of their base week ─────────────────────────────────────────────
/** Sunday 14 to Saturday 20 June 2026: no bank holiday, no Christmas. */
const WEEK = ['2026-06-14', '2026-06-15', '2026-06-16', '2026-06-17', '2026-06-18', '2026-06-19', '2026-06-20'];
const [SUN, MON, TUE, WED, THU, FRI, SAT] = WEEK;
const TIME = /^\d{2}:\d{2}-\d{2}:\d{2}$/;
const onReview = Array.from({ length: CONFIG.MAIN_ROSTER_WEEKS }, (_, i) => inventedRow({ name: `${String.fromCharCode(65 + i)}. Example`, currentWeek: i + 1 }));
serveInventedRows(teamMembers, onReview);
/** @param {any} m */
const baseWeek = m => Object.fromEntries(WEEK.map(d => [d, getBaseShift(m, new Date(`${d}T12:00:00`))]));
/** @param {(b: Record<string,string>) => boolean} pred @param {any[]} [not] */
const findMember = (pred, not = []) => onReview.find((/** @type {any} */ m) => !not.includes(m) && pred(baseWeek(m)));
/** Works Tuesday and Wednesday; any Sunday. */
const A = findMember(b => TIME.test(b[TUE]) && TIME.test(b[WED]) && TIME.test(b[THU]));
/** A second worker, for the per-person parts. */
const B = findMember(b => TIME.test(b[TUE]) && TIME.test(b[THU]), [A]);
/** Rests on a weekday — for the rest-day absence question. */
const R = findMember(b => [MON, TUE, WED, THU, FRI].some(d => b[d] === 'RD'));
const R_REST = WEEK.slice(1, 6).find(d => baseWeek(R)[d] === 'RD');
/** Six more staff with a base week the breaker can be tripped on by name. */
const OTHERS = onReview.filter((/** @type {any} */ m) => m !== A && m !== B).slice(0, 6);

/** A parsed row for `m`: their base week, with `edits` on top. @param {any} m @param {Record<string,string>} [edits] */
const row = (m, edits = {}) => ({ memberName: m.name, shifts: { ...baseWeek(m), ...edits } });
/** A parse the server could return. @param {any[]} parsed @param {Record<string, any>} [extra] */
const parseOf = (parsed, extra = {}) => ({ weekEnding: SAT, dates: WEEK, geometry: { status: 'complete' }, crossCheck: 'complete', parsed, ...extra });

/** A time that is never anybody's base (no shift on any roster starts at 05:55). */
const NEW_TIME = '05:55-13:55';

// ── The page ────────────────────────────────────────────────────────────────────────────────────────────────
const html = readFileSync(new URL('../operations.html', import.meta.url), 'utf8');
const CARD = html.slice(html.indexOf('<div class="card" id="rosterUploadCard">'), html.indexOf('<!-- ==================== ANNUAL LEAVE SHEET'));

/** @type {Document} */ let doc;
/** @type {() => void} */ let restoreDom = () => {};
/** @type {Record<string, any>} */ const savedGlobals = {};
/** Every read the card sent: its headers and body. @type {Array<{ url: string, headers: Record<string,string>, body: string }>} */
let sent = [];
/** The admin's token; undefined when this device holds no Firebase user. @type {string|undefined} */ let token = 'tok';
/** What the next read answers. @type {() => any} */
let answer = () => ({ ok: true, status: 200, json: async () => parseOf([]) });
/** Downloads the card started: [url, file name]. @type {Array<[string, string]>} */
let downloads = [];

const $ = (/** @type {string} */ sel) => /** @type {any} */ (doc.querySelector(sel));
const $$ = (/** @type {string} */ sel) => /** @type {any[]} */ ([...doc.querySelectorAll(sel)]);
/** Let every pending promise and zero-delay timer run. */
const settle = async () => { for (let i = 0; i < 12; i++) await new Promise(r => setTimeout(r, 0)); };
/** A bubbling click, as a finger's. @param {Element} el */
const tap = async (el) => { el.dispatchEvent(new (/** @type {any} */ (globalThis).Event)('click', { bubbles: true })); await settle(); };
/** Choose a file in the picker. @param {{ name: string, size: number }|null} f */
const choose = async (f) => {
    // As a browser's: setting the input's value to '' empties its files (which is how the card clears it).
    let picked = f ? [f] : [];
    Object.defineProperty($('#rosterFileInput'), 'files', { get: () => picked, configurable: true });
    Object.defineProperty($('#rosterFileInput'), 'value', { configurable: true,
        get: () => (picked.length ? `C:\\fakepath\\${picked[0].name}` : ''),
        set: (/** @type {string} */ v) => { if (v === '') picked = []; } });
    $('#rosterFileInput').dispatchEvent(new (/** @type {any} */ (globalThis).Event)('change'));
    await settle();
};
/** Read `parse` through the card: choose a PDF, press Read roster, wait. @param {any} parse */
const read = async (parse) => {
    answer = () => ({ ok: true, status: 200, json: async () => parse });
    // The server holds what the review reads, unless a test has said otherwise.
    for (const { id, ...data } of weekRecords) if (!serverDocs.has(id)) serverDocs.set(id, data);
    await choose({ name: 'week-25.pdf', size: 2048 });
    await tap($('#rosterParseBtn'));
};
/** Pick a week ending as the date picker does. @param {string} iso */
const pickWeek = async (iso) => { $('#rosterWeekEnding').value = iso; $('#rosterWeekEnding').dispatchEvent(new (/** @type {any} */ (globalThis).Event)('change')); await settle(); };
/** The admin comes back to the tab. */
const backInView = () => { /** @type {any} */ (doc).visibilityState = 'visible'; doc.dispatchEvent(new (/** @type {any} */ (globalThis).Event)('visibilitychange')); };
const rowOf = (/** @type {any} */ m, /** @type {string} */ d) => $(`.roster-change-row[data-key="${m.name}|${d}"]`);
const sectionOf = (/** @type {any} */ m) => $(`.roster-person-section[data-member="${m.name}"]`);
/** Every record the Save sent, flattened. */
const ops = () => committed.flatMap(c => c.ops);
const sets = () => ops().filter(o => o.op === 'set').map(o => o.data);
const deletes = () => ops().filter(o => o.op === 'delete').map(o => o.id);

beforeEach(() => {
    ({ document: doc } = domFrom(CARD));
    restoreDom = installDom(doc);
    fs.reset(); weekRecords = []; token = 'tok'; sent = []; downloads = [];
    for (const k of ['FileReader', 'fetch', 'CSS', 'URL', 'setTimeout']) savedGlobals[k] = /** @type {any} */ (globalThis)[k];
    const realSetTimeout = savedGlobals.setTimeout;
    Object.assign(globalThis, {
        // A timer of a second or more is a revoke or a slow-save notice, which no test here waits for: it must
        // not hold the file open (the download's 60-second revoke would make every run take a minute).
        setTimeout: (/** @type {Function} */ fn, /** @type {number} */ ms, /** @type {any[]} */ ...a) => {
            const t = realSetTimeout(fn, ms, ...a);
            if (ms >= 1000) t.unref?.();
            return t;
        },
        FileReader: class {
            /** @type {any} */ result = null; onload = () => {}; onerror = () => {};
            readAsDataURL() { this.result = 'data:application/pdf;base64,QUJD'; queueMicrotask(() => this.onload()); }
        },
        fetch: async (/** @type {string} */ url, /** @type {any} */ init) => { sent.push({ url, headers: init.headers, body: init.body }); return answer(); },
        CSS: { escape: (/** @type {string} */ s) => String(s).replace(/["\\]/g, '\\$&') },
        URL: Object.assign(class extends URL {}, {
            createObjectURL: (/** @type {any} */ f) => { downloads.push([`blob:${f.name}`, '']); return `blob:${f.name}`; },
            revokeObjectURL: () => {},
        }),
    });
    $('#rosterUploadCard').style.display = 'none';   // as the page's stylesheet leaves it for a non-admin
    card.initRosterUpload({ currentUser: 'Test Admin', parseUrl: 'https://example.invalid/parseRosterPDF', getIdToken: async () => token });
    $('#rosterType').value = 'cea';
    $('#rosterWeekEnding').value = SAT;
    $('#rosterWeekEnding').dispatchEvent(new (/** @type {any} */ (globalThis).Event)('change'));
});
afterEach(() => {
    restoreDom();
    for (const [k, v] of Object.entries(savedGlobals)) /** @type {any} */ (globalThis)[k] = v;
});

test('premise: the members this file needs exist on the roster', () => {
    assert.ok(A && B && R && R_REST, 'a member shape this file looks for is gone from the roster');
    assert.equal(OTHERS.length, 6);
});

/** A hand-made record on `m`'s `d`. @param {string} id @param {any} m @param {string} d @param {Record<string, any>} [extra] */
const manual = (id, m, d, extra = {}) => ({ id, memberName: m.name, date: d, type: 'shift', value: '10:00-18:00', note: '', source: 'manual', changedBy: 'Someone', ...extra });

// ── 1. WHAT SAVE SENDS — the records that land on a colleague's calendar ───────────────────────────────────
describe('Save sends exactly the ticked rows, as roster-import records', () => {
    test('a changed day is one record: the member, the date, the type, the value, roster_import, the admin', async () => {
        await read(parseOf([row(A, { [TUE]: NEW_TIME }), row(B)]));
        assert.equal($('#rosterApplyBtn').textContent, 'Save 1 change');
        assert.equal($('#rosterApplyBtn').disabled, false);
        await tap($('#rosterApplyBtn'));
        assert.equal(committed.length, 1);
        assert.equal(committed[0].kind, 'batch', 'a part that deletes nothing is a plain batch');
        assert.deepEqual(sets().map(r => [r.memberName, r.date, r.type, r.value, r.source, r.changedBy]),
            [[A.name, TUE, 'shift', NEW_TIME, 'roster_import', 'Test Admin']]);
        assert.deepEqual(deletes(), []);
        assert.equal($('#rosterApplyFeedback').textContent, 'Done — 1 change applied to the roster.');
        assert.ok($('#rosterApplyFeedback').classList.contains('huddle-feedback--ok'));
    });

    // ONE SHEET A GRADE, SEVERAL IN A SITTING, all for one hand-picked week: a Save must not move it. But the page stays
    // open for days, and a pick made before the default week moved on would send the next release a week early.
    test('a picked week serves every sheet of a sitting, and lapses once the default week has moved on', async (t) => {
        const week = () => $('#rosterWeekEnding').value;
        const change = [row(A, { [TUE]: NEW_TIME })];
        let now = Date.parse('2026-06-24T10:00:00Z');   // a Wednesday: the form offers 27 June
        t.mock.method(Date, 'now', () => now);
        await pickWeek(SAT);
        for (const grade of ['cea', 'ces']) {
            $('#rosterType').value = grade;
            await read(parseOf(change));
            await tap($('#rosterApplyBtn'));
            assert.equal(week(), SAT, `the week moved once the ${grade} sheet was saved`);
        }
        now = Date.parse('2026-06-25T10:00:00Z');   // Thursday: it offers 4 July
        await choose({ name: 'next.pdf', size: 2048 });
        assert.equal(week(), '2026-07-04', 'the next file would be read under a week picked for the last ones');
        await tap($('#rosterParseBtn'));
        assert.deepEqual(sent.map(x => [x.headers['X-Roster-Type'], x.headers['X-Week-Ending']]), [['cea', SAT], ['ces', SAT], ['ces', '2026-07-04']]);
        await tap($('#rosterApplyBtn'));
        now = Date.parse('2026-07-02T10:00:00Z');   // a week later, the same page
        backInView();
        assert.equal(week(), '2026-07-11', 'an empty form still held the week of the last roster sent');
    });

    test('…but never under a review, nor under a file already chosen; back on an empty form it does', async (t) => {
        const week = () => $('#rosterWeekEnding').value;
        let now = Date.parse('2026-06-24T10:00:00Z');
        t.mock.method(Date, 'now', () => now);
        let moved = 0;
        $('#rosterWeekEnding').addEventListener('date-refreshed', () => { moved++; });
        await pickWeek(SAT);
        await choose({ name: 'waiting.pdf', size: 2048 });
        now = Date.parse('2026-06-25T10:00:00Z');
        backInView();
        assert.equal(week(), SAT, 'the week was changed under a file already chosen for it');
        await tap($('#rosterParseBtn'));
        assert.equal(sent.at(-1)?.headers['X-Week-Ending'], SAT, 'the file was read under another week than the one on screen');
        await pickWeek(SAT);
        await read(parseOf([row(A, { [TUE]: NEW_TIME })]));
        now = Date.parse('2026-07-02T10:00:00Z');   // the Thursday after, the review still open
        backInView();
        assert.equal(week(), SAT, 'the week was changed while a review was open');
        // ANOTHER file is another job: it takes the new default, which the picker says, and the open review keeps its own week.
        await choose({ name: 'another.pdf', size: 2048 });
        assert.deepEqual([week(), moved], ['2026-07-11', 1], 'a new file was offered a week picked under an older default');
        await tap($('#rosterApplyBtn'));
        assert.equal(sets()[0].date, TUE, 'the open review was saved under the week offered to the next file');
        assert.deepEqual([week(), moved], ['2026-07-11', 1]);
    });

    // The receipt is under a review that has just closed, screens from where the page then stands: nobody saw it.
    test('the answer to a Save, and to a read asked for from a review, takes the reader and the keyboard to it', async () => {
        await read(parseOf([row(A, { [TUE]: NEW_TIME })]));
        /** @type {string[]} */ const scrolled = [];
        for (const id of ['rosterApplyFeedback', 'rosterParseFeedback']) $(`#${id}`).scrollIntoView = () => { scrolled.push(id); };
        await tap($('#rosterApplyBtn'));
        assert.match($('#rosterApplyFeedback').textContent, /^Done/, 'premise');
        assert.equal(doc.activeElement?.id, 'rosterApplyFeedback');
        assert.deepEqual(scrolled, ['rosterApplyFeedback'], 'Safari moves the keyboard there and leaves the page where it was');
        await read(parseOf([row(A, { [TUE]: '06:05-14:05' })]));
        assert.equal(doc.activeElement?.id, 'rosterReviewLabel', 'premise: a good read goes to its review');
        answer = () => ({ ok: false, status: 503, json: async () => ({ error: 'The reader is busy.' }) });
        await tap($('#rosterParseBtn'));
        assert.equal(doc.activeElement?.id, 'rosterParseFeedback');
        assert.ok(scrolled.includes('rosterParseFeedback'));
    });

    test('a read that lands while the admin types in another card leaves the keyboard there, and says where the review is', async () => {
        const other = doc.createElement('input');
        $('#rosterUploadCard').append(other);
        /** @type {() => void} */ let land = () => {};
        const held = new Promise(r => { land = () => r(null); });
        await choose({ name: 'week-25.pdf', size: 2048 });
        answer = () => ({ ok: true, status: 200, json: async () => { await held; return parseOf([row(A, { [TUE]: NEW_TIME })]); } });
        await tap($('#rosterParseBtn'));
        other.focus();
        land();
        await settle();
        assert.ok($('#rosterReviewSection').classList.contains('visible'), 'premise: the review is drawn');
        assert.equal(doc.activeElement, other);
        assert.equal($('#rosterParseFeedback').textContent, 'The roster has been read. Check it below.');
        await tap($('#rosterCancelBtn'));
        assert.equal($('#rosterParseFeedback').textContent, '', 'nothing is below to check any more');
    });

    test('a read refused because the sign-in has gone says so, never the server\'s words for a programmer', async () => {
        await choose({ name: 'week-25.pdf', size: 2048 });
        for (const [status, error] of [[403, 'Forbidden — admin claim required'], [401, 'Unauthorised']]) {
            answer = () => ({ ok: false, status, json: async () => ({ error }) });
            await tap($('#rosterParseBtn'));
            assert.equal($('#rosterParseFeedback').textContent, 'Couldn’t read the roster: This page is no longer signed in as the admin. Sign out, sign back in, then try again.');
        }
    });

    test('a PDF chosen for the next grade while this review was open is still there after its Save', async () => {
        await read(parseOf([row(A, { [TUE]: NEW_TIME })]));
        await choose({ name: 'dispatch.pdf', size: 2048 });
        await tap($('#rosterApplyBtn'));
        assert.match($('#rosterApplyFeedback').textContent, /^Done/, 'premise');
        assert.equal($('#rosterFileInput').files[0]?.name, 'dispatch.pdf');
        assert.ok($('#rosterFileName').classList.contains('visible'));
        assert.equal($('#rosterParseBtn').disabled, false, 'chosen, named, and nothing to press');
    });

    test('a saved review is closed and cannot be saved twice', async () => {
        await read(parseOf([row(A, { [TUE]: NEW_TIME })]));
        await tap($('#rosterApplyBtn'));
        assert.ok(!$('#rosterReviewSection').classList.contains('visible'), 'the review stayed on screen');
        assert.equal($('#rosterParseBtn').disabled, true, 'Read roster stayed armed with no file');
        assert.ok(!$('#rosterFileName').classList.contains('visible'));
        assert.equal(card.rosterUploadWork(), null);
        await tap($('#rosterApplyBtn'));
        assert.equal(committed.length, 1, 'a second press wrote a second copy');
    });

    test('an RDW on a rest day is stored as its plain time with type rdw; a Sunday time is rdw too', async () => {
        // THE SUNDAY HALF HAS A MEMBER OF ITS OWN (test audit, 22 Dec 2026). Asked of R alone it ran only while
        // R's pattern had this Sunday off, and was skipped in silence otherwise. S is anybody with it off — R too.
        const S = findMember(b => !TIME.test(b[SUN]));
        assert.ok(S, 'premise: somebody on the review has this Sunday off, so a time read there is a change');
        const edits = new Map([[R, /** @type {Record<string, string>} */ ({ [R_REST]: 'RDW|10:00-18:00' })]]);
        edits.set(S, { ...edits.get(S), [SUN]: '09:00-17:00' });
        await read(parseOf([...edits].map(([m, e]) => row(m, e))));
        await tap($('#rosterApplyBtn'));
        const sent = (/** @type {any} */ m, /** @type {string} */ d) => sets().find(r => r.memberName === m.name && r.date === d);
        assert.equal(sent(R, R_REST)?.type, 'rdw');
        assert.equal(sent(R, R_REST)?.value, '10:00-18:00', 'the RDW| marker reached the stored value');
        assert.equal(sent(S, SUN)?.type, 'rdw', 'a worked Sunday is rest-day working');
        assert.equal(sent(S, SUN)?.value, '09:00-17:00');
        assert.equal(sets().length, 2, 'the two days, and nothing else');
        assert.ok(sets().every(r => r.source === 'roster_import'));
    });

    test('two changes say "2 changes", on the button and in the receipt', async () => {
        await read(parseOf([row(A, { [TUE]: NEW_TIME, [WED]: NEW_TIME })]));
        assert.equal($('#rosterApplyBtn').textContent, 'Save 2 changes');
        assert.match($('#rosterOutcome').innerHTML, /<strong>2<\/strong> days will be updated/);
        assert.equal($('#rosterOutcome').hidden, false);
        await tap($('#rosterApplyBtn'));
        assert.equal($('#rosterApplyFeedback').textContent, 'Done — 2 changes applied to the roster.');
        assert.deepEqual(sets().map(r => r.date).sort(), [TUE, WED]);
    });

    test('a week that matches what is saved offers nothing to save', async () => {
        await read(parseOf([row(A), row(B)]));
        assert.equal($('#rosterApplyBtn').textContent, 'Nothing to save');
        assert.equal($('#rosterApplyBtn').disabled, true);
        assert.match($('#rosterChangeList').textContent, /The roster matches what’s already saved/);
        assert.equal($('#rosterOutcome').hidden, true);
        assert.equal($$('.roster-person-section').length, 0, 'a person with nothing to show got a section');
        // Pressed regardless (a stale button), Save writes nothing and says so.
        $('#rosterApplyBtn').disabled = false;
        await tap($('#rosterApplyBtn'));
        assert.equal(committed.length, 0);
        assert.equal($('#rosterApplyFeedback').textContent, 'Nothing to save — all changes are either skipped or already up to date.');
    });

    test('an earlier entry for the same day goes with the write, and the receipt says so', async () => {
        weekRecords = [manual('old-1', A, TUE, { source: 'roster_import', value: '07:00-15:00' }), manual('old-2', A, TUE, { source: 'roster_import', value: '07:00-15:00' })];
        await read(parseOf([row(A, { [TUE]: NEW_TIME })]));
        await tap($('#rosterApplyBtn'));
        assert.deepEqual(deletes().sort(), ['old-1', 'old-2']);
        assert.deepEqual(sets().map(r => [r.date, r.value]), [[TUE, NEW_TIME]]);
        assert.equal(committed[0].kind, 'tx', 'a part that deletes is a checked transaction');
        assert.match($('#rosterApplyFeedback').textContent, /^Done — 1 change applied to the roster\. 1 earlier entry for the same day also removed\.$/);
    });
});

// WHAT IS ALREADY SAVED IS ASKED FOR BY THE WEEK'S OWN DATES (test audit, 24 Dec 2026). The fake Firestore answered the
// same records whatever it was asked, so a card that asked for six of the seven days, or another week, passed every
// test here, and would have written over a day somebody had entered by hand without ever seeing it.
describe('the check of what is already saved', () => {
    test('it asks the overrides for exactly the seven days of the week read', async () => {
        await read(parseOf([row(A)]));
        assert.deepEqual(fs.queries, [{ collection: 'overrides', wheres: [{ field: 'date', op: 'in', value: WEEK }], order: [], limit: null }]);
    });

    test('a hand-made entry on any day of the week is met as a conflict, the first and the last as well as the middle', async () => {
        // At a time nobody's base holds, so every one of them disagrees with the roster.
        weekRecords = WEEK.slice(1).map((d, i) => manual(`hand-${i}`, A, d));
        weekRecords.push(manual('hand-sun', A, SUN, { type: 'rdw' }));
        // …and the Sunday after, which is not this week's: it must not be read as this Sunday's.
        weekRecords.push(manual('next-sun', B, '2026-06-21', { type: 'rdw' }));
        await read(parseOf([row(A, Object.fromEntries(WEEK.map(d => [d, NEW_TIME]))), row(B)]));
        assert.deepEqual($$('.roster-change-conflict').map(r => r.dataset.key), WEEK.map(d => `${A.name}|${d}`));
        assert.equal($('#rosterApplyBtn').textContent, 'Nothing to save', 'a day entered by hand would be written over');
        assert.equal(sectionOf(B), null, 'another week\'s entry was read as this one\'s');
    });
});

describe('each person’s section', () => {
    test('the header names them and counts their changes; a section of notices only has no count and no Skip all', async () => {
        await read(parseOf([row(A, { [TUE]: NEW_TIME, [WED]: NEW_TIME }), row(B, { [SUN]: 'TRG' })]));
        assert.equal(sectionOf(A).querySelector('.roster-person-name').textContent, A.name);
        assert.equal(sectionOf(A).querySelector('.roster-change-badge')?.textContent, '2');
        assert.ok(sectionOf(B), 'premise: a Sunday training day is shown as a notice');
        assert.ok(rowOf(B, SUN).classList.contains('roster-change-guarded'));
        assert.equal(sectionOf(B).querySelector('.roster-change-badge'), null, 'a "0" badge on a section of notices');
        assert.equal(sectionOf(B).querySelector('.roster-skip-all-btn'), null);
    });

    test('a name not on the roster gets no section, whatever the read says', async () => {
        await read(parseOf([row(A, { [TUE]: NEW_TIME }), { memberName: 'Nobody Onroster', shifts: { [TUE]: NEW_TIME, [WED]: 'AL' } }]));
        assert.deepEqual($$('.roster-person-section').map(x => x.dataset.member), [A.name]);
        await tap($('#rosterApplyBtn'));
        assert.deepEqual(sets().map(r => r.memberName), [A.name]);
    });
});

// ── 2. THE REVIEW'S CONTROLS change what Save writes ─────────────────────────────────────────────────────────
describe('a tick, Skip all and a conflict choice reach the Save', () => {
    test('each row, and each person’s Skip all, says whose day it is: "Save this change" alone is said thirty times over', async () => {
        await read(parseOf([row(A, { [TUE]: NEW_TIME })]));
        assert.equal(rowOf(A, TUE).getAttribute('role'), 'group');
        assert.equal(rowOf(A, TUE).getAttribute('aria-label'), `${A.name}, Tue 16 Jun`);
        const skip = sectionOf(A).querySelector('.roster-skip-all-btn');
        assert.equal(skip.getAttribute('aria-label'), `Skip all for ${A.name}`);
        await tap(skip);
        assert.deepEqual([skip.textContent, skip.getAttribute('aria-label')], ['Restore', `Restore ${A.name}`]);
    });

    test('unticking a row drops it from the Save, and ticking it again puts it back', async () => {
        await read(parseOf([row(A, { [TUE]: NEW_TIME, [WED]: NEW_TIME })]));
        const tick = rowOf(A, TUE).querySelector('.roster-tick');
        await tap(tick);
        assert.equal(tick.getAttribute('aria-pressed'), 'false');
        assert.equal(tick.textContent, '');
        assert.ok(tick.classList.contains('off'));
        assert.ok(rowOf(A, TUE).classList.contains('is-skipped'));
        assert.equal($('#rosterApplyBtn').textContent, 'Save 1 change', 'the button kept counting an unticked row');
        await tap($('#rosterApplyBtn'));
        assert.deepEqual(sets().map(r => r.date), [WED], 'an unticked row was written');
    });

    test('a tick pressed twice is ticked again', async () => {
        await read(parseOf([row(A, { [TUE]: NEW_TIME })]));
        const tick = () => rowOf(A, TUE).querySelector('.roster-tick');
        await tap(tick());
        await tap(tick());
        assert.equal(tick().getAttribute('aria-pressed'), 'true');
        assert.equal(tick().textContent, '✓');
        assert.ok(!rowOf(A, TUE).classList.contains('is-skipped'));
        await tap($('#rosterApplyBtn'));
        assert.deepEqual(sets().map(r => r.date), [TUE]);
    });

    test('Skip all skips every row of that person only, and says Restore', async () => {
        await read(parseOf([row(A, { [TUE]: NEW_TIME, [WED]: NEW_TIME }), row(B, { [THU]: NEW_TIME })]));
        const skip = sectionOf(A).querySelector('.roster-skip-all-btn');
        await tap(skip);
        assert.ok(sectionOf(A).classList.contains('section-skipped'));
        assert.equal(skip.textContent, 'Restore');
        assert.equal(skip.getAttribute('aria-pressed'), 'true');
        assert.equal(rowOf(A, TUE).inert, true, 'a skipped row kept its controls in the Tab order');
        assert.ok(rowOf(A, WED).querySelector('.roster-tick').classList.contains('off'));
        assert.ok(!sectionOf(B).classList.contains('section-skipped'));
        assert.equal($('#rosterApplyBtn').textContent, 'Save 1 change');
        await tap($('#rosterApplyBtn'));
        assert.deepEqual(sets().map(r => [r.memberName, r.date]), [[B.name, THU]], 'a skipped person was written');
    });

    test('Restore hands back each row the tick it had — one the admin unticked stays unticked', async () => {
        await read(parseOf([row(A, { [TUE]: NEW_TIME, [WED]: NEW_TIME })]));
        await tap(rowOf(A, TUE).querySelector('.roster-tick'));
        const skip = sectionOf(A).querySelector('.roster-skip-all-btn');
        await tap(skip);
        await tap(skip);
        assert.equal(skip.textContent, 'Skip all');
        assert.equal(skip.getAttribute('aria-pressed'), 'false');
        assert.equal(rowOf(A, WED).inert, false);
        assert.equal(rowOf(A, TUE).querySelector('.roster-tick').getAttribute('aria-pressed'), 'false');
        await tap($('#rosterApplyBtn'));
        assert.deepEqual(sets().map(r => r.date), [WED]);
    });

    test('a conflict keeps what is saved until "Use new roster" is pressed, which replaces it', async () => {
        weekRecords = [manual('hand-1', A, WED)];
        await read(parseOf([row(A, { [WED]: NEW_TIME })]));
        const r = rowOf(A, WED);
        assert.ok(r.classList.contains('roster-change-conflict'));
        assert.equal($('#rosterApplyBtn').textContent, 'Nothing to save', 'a conflict defaulted to the new roster');
        assert.match($('#rosterOutcome').textContent, /1 day needs your choice — it stays as saved unless you change it below/);
        await tap(r.querySelector('[data-pick="pdf"]'));
        assert.equal(r.querySelector('[data-pick="pdf"]').getAttribute('aria-pressed'), 'true');
        assert.equal(r.querySelector('[data-pick="manual"]').getAttribute('aria-pressed'), 'false');
        assert.ok(r.querySelector('.roster-cv-manual').classList.contains('cv-dim'), 'the value to be replaced is not dimmed');
        assert.ok(!r.querySelector('.roster-cv-pdf').classList.contains('cv-dim'));
        assert.match($('#rosterOutcome').textContent, /1 switched to the new roster, 0 kept as saved/);
        await tap($('#rosterApplyBtn'));
        assert.deepEqual(deletes(), ['hand-1']);
        assert.deepEqual(sets().map(r2 => [r2.memberName, r2.date, r2.value, r2.source]), [[A.name, WED, NEW_TIME, 'roster_import']]);
    });

    test('"Keep saved" after "Use new roster" writes nothing', async () => {
        weekRecords = [manual('hand-1', A, WED)];
        await read(parseOf([row(A, { [WED]: NEW_TIME })]));
        await tap(rowOf(A, WED).querySelector('[data-pick="pdf"]'));
        await tap(rowOf(A, WED).querySelector('[data-pick="manual"]'));
        assert.ok(!rowOf(A, WED).querySelector('.roster-cv-manual').classList.contains('cv-dim'));
        assert.ok(rowOf(A, WED).querySelector('.roster-cv-pdf').classList.contains('cv-dim'));
        assert.equal($('#rosterApplyBtn').textContent, 'Nothing to save');
    });

    test('Skip all takes back "Use new roster", and Restore does not re-pick it', async () => {
        weekRecords = [manual('hand-1', A, WED)];
        await read(parseOf([row(A, { [WED]: NEW_TIME, [TUE]: NEW_TIME })]));
        await tap(rowOf(A, WED).querySelector('[data-pick="pdf"]'));
        const skip = sectionOf(A).querySelector('.roster-skip-all-btn');
        await tap(skip);
        assert.equal(rowOf(A, WED).querySelector('[data-pick="manual"]').getAttribute('aria-pressed'), 'true');
        await tap(skip);
        await tap($('#rosterApplyBtn'));
        assert.deepEqual(deletes(), [], 'the hand-made record was deleted after Skip all took the answer back');
        assert.deepEqual(sets().map(r => r.date), [TUE]);
    });

    test('an earlier upload now back to the base day is removed, and nothing written in its place', async () => {
        weekRecords = [manual('imp-1', A, TUE, { source: 'roster_import', value: NEW_TIME })];
        await read(parseOf([row(A)]));
        assert.match(rowOf(A, TUE).textContent, /Back to normal/);
        assert.equal($('#rosterApplyBtn').textContent, 'Save 1 change');
        assert.match($('#rosterOutcome').textContent, /1 old entry will be cleared/);
        await tap($('#rosterApplyBtn'));
        assert.deepEqual(deletes(), ['imp-1']);
        assert.deepEqual(sets(), []);
    });
});

// ── 3. AN UNREADABLE CELL, answered in the review ────────────────────────────────────────────────────────────
/** Type into a time box as a keypad does: the digits, then an `input` event. @param {Element} box @param {string} v */
const type = async (box, v) => {
    /** @type {any} */ (box).value = v;
    box.dispatchEvent(new (/** @type {any} */ (globalThis).Event)('input', { bubbles: true }));
    await settle();
};
const enterBtn = (/** @type {any} */ m, /** @type {string} */ d) => rowOf(m, d).querySelector('.roster-choice-btn--enter');

describe('an unreadable cell writes nothing until it is answered, then writes the answer', () => {
    test('unanswered, it is counted as unread and Save has nothing', async () => {
        await read(parseOf([row(A, { [TUE]: 'UNKNOWN|SEE CEM' })]));
        assert.ok(rowOf(A, TUE).classList.contains('roster-change-unreadable'));
        assert.match($('#rosterOutcome').textContent, /1 day couldn’t be read — nothing is saved for it unless you enter it below/);
        assert.equal($('#rosterApplyBtn').textContent, 'Nothing to save');
        assert.equal(card.rosterUploadWork(), null, 'an untouched unreadable row is no work to lose');
    });

    test('a Shift entered with both times is written as that shift, and the row says so', async () => {
        await read(parseOf([row(A, { [TUE]: 'UNKNOWN|SEE CEM' })]));
        await tap(enterBtn(A, TUE));
        assert.ok(rowOf(A, TUE).querySelector('.roster-entry'), 'Enter the shift opened nothing');
        assert.ok(enterBtn(A, TUE).classList.contains('is-open'));
        await tap(rowOf(A, TUE).querySelector('[data-entry-type="shift"]'));
        assert.equal(rowOf(A, TUE).querySelector('[data-entry-type="shift"]').getAttribute('aria-pressed'), 'true');
        assert.equal(card.rosterUploadWork(), 'editing', 'an entry begun is work leaving would lose');
        const [from, to] = rowOf(A, TUE).querySelectorAll('.roster-entry-time');
        await type(from, '0555');
        assert.equal(from.value, '05:55', 'the keypad’s digits were not shaped into a time');
        assert.equal($('#rosterApplyBtn').textContent, 'Nothing to save', 'half a time was counted');
        await type(to, '1355');
        assert.equal(rowOf(A, TUE).querySelector('.roster-act').textContent, 'Your entry');
        assert.equal(rowOf(A, TUE).querySelector('.roster-remove-note').textContent, '✓ you entered the shift below');
        assert.ok(!rowOf(A, TUE).classList.contains('roster-change-unreadable'), 'an answered row kept its unanswered tint');
        assert.equal(enterBtn(A, TUE).textContent, 'Entered — change it');
        assert.equal($('#rosterApplyBtn').textContent, 'Save 1 change');
        await tap($('#rosterApplyBtn'));
        assert.deepEqual(sets().map(r => [r.memberName, r.date, r.type, r.value, r.source]), [[A.name, TUE, 'shift', NEW_TIME, 'roster_import']]);
    });

    test('a time left as three digits is settled when the box is left', async () => {
        await read(parseOf([row(A, { [TUE]: 'UNKNOWN|SEE CEM' })]));
        await tap(enterBtn(A, TUE));
        await tap(rowOf(A, TUE).querySelector('[data-entry-type="shift"]'));
        const [from, to] = rowOf(A, TUE).querySelectorAll('.roster-entry-time');
        await type(from, '130');
        await type(to, '0930');
        assert.equal($('#rosterApplyBtn').textContent, 'Nothing to save', 'premise: "130" may still become "1300"');
        from.dispatchEvent(new (/** @type {any} */ (globalThis).Event)('focusout', { bubbles: true }));
        await settle();
        assert.equal(from.value, '01:30');
        assert.equal($('#rosterApplyBtn').textContent, 'Save 1 change');
        await tap($('#rosterApplyBtn'));
        assert.deepEqual(sets().map(r => r.value), ['01:30-09:30'], 'leaving the box did not commit what it then held');
    });

    test('Skip all throws an entered answer away', async () => {
        await read(parseOf([row(A, { [TUE]: 'UNKNOWN|SEE CEM', [WED]: NEW_TIME })]));
        await tap(enterBtn(A, TUE));
        await tap(rowOf(A, TUE).querySelector('[data-entry-type="shift"]'));
        const [from, to] = rowOf(A, TUE).querySelectorAll('.roster-entry-time');
        await type(from, '0555'); await type(to, '1355');
        await tap(sectionOf(A).querySelector('.roster-skip-all-btn'));
        assert.equal(rowOf(A, TUE).querySelector('.roster-entry'), null, 'the editor stayed open on a skipped row');
        assert.equal(rowOf(A, TUE).querySelector('.roster-act').textContent, 'Couldn’t read');
        await tap(sectionOf(A).querySelector('.roster-skip-all-btn'));
        await tap($('#rosterApplyBtn'));
        assert.deepEqual(sets().map(r => r.date), [WED], 'Restore brought back an entry Skip all had thrown away');
    });

    test('of two readings, the one picked is written; Skip writes nothing', async () => {
        await read(parseOf([row(A, { [TUE]: 'UNKNOWN|06:00-14:00 or 05:55-13:55? (PDF unclear)' })],
            { choices: { [`${A.name}|${TUE}`]: ['06:00-14:00', NEW_TIME] } }));
        const opts = rowOf(A, TUE).querySelectorAll('.roster-choice-btn[data-opt]');
        const second = [...opts].find(b => b.dataset.opt === '1');
        assert.ok(second, 'premise: the row offers its two readings');
        await tap(second);
        assert.equal(second.getAttribute('aria-pressed'), 'true');
        assert.equal(rowOf(A, TUE).querySelector('[data-opt="skip"]').getAttribute('aria-pressed'), 'false');
        assert.equal(rowOf(A, TUE).querySelector('.roster-act').textContent, 'Your choice');
        assert.equal($('#rosterApplyBtn').textContent, 'Save 1 change');
        await tap(rowOf(A, TUE).querySelector('[data-opt="skip"]'));
        assert.equal(second.getAttribute('aria-pressed'), 'false');
        assert.equal(rowOf(A, TUE).querySelector('[data-opt="skip"]').getAttribute('aria-pressed'), 'true');
        assert.equal($('#rosterApplyBtn').textContent, 'Nothing to save');
        await tap(second);
        await tap($('#rosterApplyBtn'));
        assert.deepEqual(sets().map(r => [r.date, r.value]), [[TUE, NEW_TIME]]);
    });
});

// ── 4. A DAY THE GUARDS REFUSE, and the question it asks ─────────────────────────────────────────────────────
describe('an absence on a base rest day asks, and only "Swapped" writes', () => {
    test('unanswered it writes nothing; "Swapped — record it" writes the absence as a swapped working day', async () => {
        await read(parseOf([row(R, { [R_REST]: 'SICK' })]));
        const r = () => rowOf(R, R_REST);
        assert.ok(r().classList.contains('roster-change-guarded'));
        assert.equal($('#rosterApplyBtn').textContent, 'Nothing to save', 'the question was answered for the admin');
        await tap(r().querySelector('[data-swap="yes"]'));
        assert.equal(r().querySelector('[data-swap="yes"]').getAttribute('aria-pressed'), 'true', 'the redraw lost the answer');
        assert.equal($('#rosterApplyBtn').textContent, 'Save 1 change');
        await tap($('#rosterApplyBtn'));
        assert.deepEqual(sets().map(x => [x.memberName, x.date, x.type, x.source]), [[R.name, R_REST, 'sick', 'roster_import']]);
        assert.ok(sets()[0].replacedType, 'a swapped absence went without the stamp that shows it on a rest day');
    });

    test('"Rest day — leave it" writes nothing', async () => {
        await read(parseOf([row(R, { [R_REST]: 'SICK' })]));
        await tap(rowOf(R, R_REST).querySelector('[data-swap="no"]'));
        assert.equal(rowOf(R, R_REST).querySelector('[data-swap="no"]').getAttribute('aria-pressed'), 'true');
        assert.equal($('#rosterApplyBtn').textContent, 'Nothing to save');
    });

    test('Skip all takes the answer back, so a skipped person writes nothing', async () => {
        await read(parseOf([row(R, { [R_REST]: 'SICK' })]));
        await tap(rowOf(R, R_REST).querySelector('[data-swap="yes"]'));
        await tap(sectionOf(R).querySelector('.roster-skip-all-btn'));
        assert.equal(rowOf(R, R_REST).querySelector('[data-swap="yes"]').getAttribute('aria-pressed'), 'false', 'the row still showed the answer');
        assert.equal($('#rosterApplyBtn').textContent, 'Nothing to save');
    });
});

// ── 5. THE NOTES ABOVE THE LIST — what the read could not vouch for ──────────────────────────────────────────
const notes = () => $$('#rosterChangeList .roster-crosscheck-note').map(n => n.textContent.trim());

describe('the review says what the read could not vouch for', () => {
    // A green "✓ layout checked" would be one more thing to read past on every import; and a read with no
    // `duplicateMembers` (as an older Function sends) names nobody.
    test('a complete read with a complete layout check carries no note at all', async () => {
        await read(parseOf([row(A, { [TUE]: NEW_TIME })]));
        assert.ok(rowOf(A, TUE), 'premise: the review really rendered');
        assert.deepEqual(notes(), []);
        assert.equal($('.roster-alignment-stop'), null);
    });

    test('a cross-check that could not run says so for every day; a partial one for some', async () => {
        await read(parseOf([row(A, { [TUE]: NEW_TIME })], { crossCheck: 'unavailable' }));
        assert.deepEqual(notes(), ['⚠ These days couldn’t be double-checked automatically — compare each one with the PDF before saving, or read the roster again.']);
        await read(parseOf([row(A, { [TUE]: NEW_TIME })], { crossCheck: 'partial' }));
        assert.deepEqual(notes(), ['⚠ Some days couldn’t be double-checked automatically, and the app can’t say which — compare every day below with the PDF before saving.']);
        await read(parseOf([row(A, { [TUE]: NEW_TIME })], { crossCheck: 'not-applicable' }));
        assert.deepEqual(notes(), [], 'a grid-placed read needs no cross-check note');
    });

    // Owner, 25 Dec 2026: a week the sheet does not say was only in the server's log, and a whole week out looks right on every row.
    test('a sheet whose own week could not be read says to check it, naming the week chosen; one that matched says nothing', async () => {
        await read(parseOf([row(A, { [TUE]: NEW_TIME })], { sheetWeek: 'unread' }));
        assert.deepEqual(notes(), [`⚠ The week printed on this roster couldn’t be read. Check the PDF is for the week ending ${formatDisplay(SAT)}.`]);
        await read(parseOf([row(A)], { sheetWeek: 'unread' }));
        assert.equal(notes().length, 1, 'and when nothing changed');
        await read(parseOf([row(A, { [TUE]: NEW_TIME })], { sheetWeek: 'match' }));
        assert.deepEqual(notes(), []);
    });

    test('members the read did not find are named, escaped; an empty list says nothing', async () => {
        await read(parseOf([row(A, { [TUE]: NEW_TIME })], { missingMembers: ['Pat <b>Example</b>', 'Sam Sample'] }));
        assert.deepEqual(notes(), ['⚠ Not found in this read: Pat <b>Example</b>, Sam Sample. If they should be on this roster, check the PDF — the read may have skipped a row — or read the roster again.']);
        assert.equal($('#rosterChangeList b'), null, 'a name was drawn as markup');
        await read(parseOf([row(A, { [TUE]: NEW_TIME })], { missingMembers: [] }));
        assert.deepEqual(notes(), []);
    });

    test('a member listed twice gets one line each, escaped', async () => {
        await read(parseOf([row(A, { [TUE]: NEW_TIME })], { duplicateMembers: ['Pat Example', '<b>Sam Sample</b>'] }));
        assert.deepEqual(notes(), [
            '⚠ Pat Example appeared more than once in the read; the first row that was not empty was used. Check it against the PDF.',
            '⚠ <b>Sam Sample</b> appeared more than once in the read; the first row that was not empty was used. Check it against the PDF.']);
        assert.equal($('#rosterChangeList b'), null, 'a name was drawn as markup');
    });

    test('a layout check that could not run, or ran on some rows, says so', async () => {
        await read(parseOf([row(A, { [TUE]: NEW_TIME })], { geometry: { status: 'partial', checked: 3, total: 7 } }));
        assert.match(notes().join('|'), /The PDF layout check read 3 of 7 staff rows/);
        await read(parseOf([row(A, { [TUE]: NEW_TIME })], { geometry: { status: 'no-grid' } }));
        assert.match(notes().join('|'), /The extra PDF layout check couldn’t run for this file/);
    });

    test('the notes stay when nothing changed, and the PDF is still offered', async () => {
        await read(parseOf([row(A)], { missingMembers: ['Pat Example'] }));
        assert.equal(notes().length, 1);
        assert.match($('#rosterChangeList').textContent, /The roster matches what’s already saved/);
        assert.ok($('.roster-download-pdf'), 'nothing to save, and nothing to check it against');
    });

    test('the original roster is offered as a file\'s row: its picture, what it is, and the file\'s own name, each its own part (owner\'s decision: ask before changing it)', async () => {
        await read(parseOf([row(A, { [TUE]: NEW_TIME })]));
        const dl = $('.roster-download-pdf');
        assert.deepEqual(['.rdp-icon', '.rdp-name', '.rdp-file'].map(part => dl.querySelector(part)?.textContent),
            ['📄', 'Download the original roster', 'week-25.pdf']);
        assert.equal(dl.querySelector('.rdp-icon').getAttribute('aria-hidden'), 'true', 'the picture is not read aloud');
    });

    test('the review is headed with its week, and offers the PDF it was read from', async () => {
        await read(parseOf([row(A, { [TUE]: NEW_TIME })]));
        assert.equal($('#rosterReviewLabel').textContent, `Week ending ${formatDisplay(SAT)}`);
        const dl = $('.roster-download-pdf');
        assert.match(dl.textContent, /week-25\.pdf/);
        await tap(dl);
        assert.deepEqual(downloads.map(d => d[0]), ['blob:week-25.pdf'], 'the download did not hand over the file that was read');
        // Another file picked, not yet read: the review still offers the one it was read from.
        await choose({ name: 'week-26.pdf', size: 2048 });
        await tap($('.roster-download-pdf'));
        assert.deepEqual(downloads.map(d => d[0]), ['blob:week-25.pdf', 'blob:week-25.pdf'], 'the review handed over a file it was not read from');
    });
});

// ── 6. A READ ONE DAY OUT — the per-person warning and the whole-read refusal ────────────────────────────────
describe('a row the PDF’s own grid refused, and a read the breaker refuses', () => {
    test('one refused member: a warning on their section, their rows start unticked, the summary says held back', async () => {
        await read(parseOf([row(A, { [TUE]: NEW_TIME }), row(B, { [THU]: NEW_TIME })], { geometryRefused: [A.name] }));
        assert.ok(sectionOf(A).classList.contains('roster-person-suspect'));
        const warning = sectionOf(A).querySelector('.roster-shift-warning').textContent;
        assert.match(warning, /These days may be one day out/);
        // The grid's own words: it has no direction to claim, unlike a base-roster drift.
        assert.match(warning, /PDF’s own table has an empty cell/);
        assert.doesNotMatch(warning, /shifted a day/);
        assert.equal(sectionOf(B).querySelector('.roster-shift-warning'), null);
        assert.equal(rowOf(A, TUE).querySelector('.roster-tick').getAttribute('aria-pressed'), 'false');
        assert.match($('#rosterOutcome').textContent, /1 day held back/);
        await tap($('#rosterApplyBtn'));
        assert.deepEqual(sets().map(r => r.memberName), [B.name], 'a suspect row was written without being ticked');
    });

    test('a suspect row the admin ticks is counted as saving, no longer as held back, and is written', async () => {
        await read(parseOf([row(A, { [TUE]: NEW_TIME })], { geometryRefused: [A.name] }));
        await tap(rowOf(A, TUE).querySelector('.roster-tick'));
        assert.match($('#rosterOutcome').textContent, /will be updated/);
        assert.doesNotMatch($('#rosterOutcome').textContent, /held back/, 'a ticked day read as withheld too');
        await tap($('#rosterApplyBtn'));
        assert.deepEqual(sets().map(r => r.date), [TUE]);
    });

    // @guards import-blocked-read-unticked
    test('three refused: the whole read is stopped, no Save, every control dead, and nothing can be written', async () => {
        const who = [A, ...OTHERS.slice(0, 5)];
        // …and B, whom the grid did NOT refuse: on a stopped read their rows are held back too.
        await read(parseOf([...who.map(m => row(m, { [TUE]: NEW_TIME })), row(B, { [THU]: NEW_TIME })], { geometryRefused: who.map(m => m.name) }));
        const stop = $('.roster-alignment-stop');
        assert.ok(stop, 'no stop banner');
        // A STOPPED READ SELECTS NOTHING — not even the rows of somebody the grid passed (test audit, 22 Dec 2026). The
        // write is refused further down whatever a tick says; this is the screen agreeing with it, so that a refused
        // read never shows a pressed tick over a dead control.
        assert.equal(sectionOf(B).querySelector('.roster-shift-warning'), null, 'premise: B is not one of the refused');
        assert.equal(rowOf(B, THU).querySelector('.roster-tick').getAttribute('aria-pressed'), 'false',
            'a row started ticked on a read the breaker refused');
        // Four names, then "and 2 more".
        assert.match(stop.textContent, /and 2 more/);
        assert.match(stop.textContent, /has not been saved/);
        assert.match(stop.textContent, /PDF’s own table has an empty cell/);
        assert.doesNotMatch(stop.textContent, /shifted a day/);
        assert.equal(who.filter(m => stop.textContent.includes(m.name)).length, 4);
        assert.equal($('#rosterApplyBtn').hidden, true, 'Save stayed on a refused read');
        assert.equal($('#rosterApplyBtn').disabled, true);
        assert.equal($('#rosterCancelBtn').textContent, 'Read the roster again');
        assert.ok($('#rosterCancelBtn').classList.contains('roster-cancel-btn--primary'));
        assert.equal($('#rosterOutcome').hidden, true);
        assert.ok($$('.roster-person-section').every(s => s.classList.contains('roster-blocked')));
        assert.ok($$('#rosterChangeList button:not(.roster-download-pdf)').every(b => b.disabled), 'a live-looking button on a refused read');
        // A press that reaches a tick anyway changes nothing.
        await tap(rowOf(A, TUE).querySelector('.roster-tick'));
        assert.equal(rowOf(A, TUE).querySelector('.roster-tick').getAttribute('aria-pressed'), 'false');
        assert.equal(card.rosterUploadWork(), null);
        $('#rosterApplyBtn').disabled = false; $('#rosterApplyBtn').hidden = false;
        await tap($('#rosterApplyBtn'));
        assert.equal(committed.length, 0, 'a refused read was written');
    });

    // A week lined up with each person's pattern a day early. Read from the PDF's own table, it says so again however often
    // it is read: the banner and the button sent the admin round that loop.
    test('a shifted week the PDF’s own table placed is stopped or unticked the same, and nothing sends the admin to read it again', async () => {
        const shifted = (/** @type {any} */ m) => { const b = baseWeek(m); return row(m, Object.fromEntries(WEEK.slice(0, 6).map((d, i) => [d, b[WEEK[i + 1]]]))); };
        const drifting = onReview.filter(m => detectShiftedRow(m, shifted(m).shifts, WEEK) === 'left');
        assert.ok(drifting.length >= 4, 'premise: enough patterns that can be told a day out');
        await read(parseOf([shifted(drifting[0])], { crossCheck: 'not-applicable' }));
        assert.match(sectionOf(drifting[0]).querySelector('.roster-shift-warning').textContent, /so it may be a real change\. Check each day against the PDF and tick only what you have confirmed\.$/);
        await read(parseOf(drifting.slice(0, 4).map(shifted), { crossCheck: 'not-applicable' }));
        assert.match($('.roster-alignment-stop').textContent, /reading it again will say the same/);
        assert.equal($('#rosterApplyBtn').hidden, true, 'still refused');
        assert.equal($('#rosterCancelBtn').textContent, 'Upload a different file');
        const reads = sent.length;
        await tap($('#rosterCancelBtn'));
        assert.equal(sent.length, reads, 'and it does not read it again');
        assert.equal(doc.activeElement?.id, 'rosterFileInput', 'the picker, screens above, is where it leads');
    });

    test('"Read the roster again" on a refused read sends the same file again', async () => {
        const who = [A, ...OTHERS.slice(0, 2)];
        await read(parseOf(who.map(m => row(m, { [TUE]: NEW_TIME })), { geometryRefused: who.map(m => m.name) }));
        assert.equal(sent.length, 1);
        answer = () => ({ ok: true, status: 200, json: async () => parseOf([row(A, { [TUE]: NEW_TIME })]) });
        await tap($('#rosterCancelBtn'));
        assert.equal(sent.length, 2, 'the button named "Read the roster again" did not read');
        assert.ok($('#rosterReviewSection').classList.contains('visible'));
        assert.equal($('#rosterApplyBtn').hidden, false);
        assert.equal($('#rosterCancelBtn').textContent, 'Upload a different file');
        assert.ok(!$('#rosterCancelBtn').classList.contains('roster-cancel-btn--primary'));
    });

    for (const [button, name] of /** @type {const} */ ([['#rosterCancelBtn', 'Upload a different file'], ['#rosterParseBtn', 'Read roster']])) {
        test(`"${name}" asks before it throws away an answered review, and keeping it keeps every answer`, async () => {
            await read(parseOf([row(A, { [TUE]: NEW_TIME, [WED]: NEW_TIME })]));
            await tap(rowOf(A, WED).querySelector('.roster-tick'));
            confirms.length = 0; mayGo = false;
            await tap($(button));
            mayGo = true;
            assert.deepEqual(confirms.map(q => q.title), ['Close this review?']);
            assert.equal(sent.length, 1, 'kept, yet the roster was read again');
            assert.ok($('#rosterReviewSection').classList.contains('visible'));
            assert.equal(rowOf(A, WED).querySelector('.roster-tick').getAttribute('aria-pressed'), 'false');
            await tap($(button));
            assert.equal(sent.length, button === '#rosterParseBtn' ? 2 : 1);
            assert.equal($('#rosterReviewSection').classList.contains('visible'), button === '#rosterParseBtn');
        });
    }

    test('"Upload a different file" on a review nobody has answered clears the form and reads nothing, unasked', async () => {
        await read(parseOf([row(A, { [TUE]: NEW_TIME })]));
        confirms.length = 0;
        for (const _ of ['Skip all', 'Restore']) await tap(sectionOf(A).querySelector('.roster-skip-all-btn'));   // pressed and put back
        await tap($('#rosterCancelBtn'));
        assert.deepEqual(confirms, []);
        assert.equal(sent.length, 1);
        assert.ok(!$('#rosterReviewSection').classList.contains('visible'));
        assert.equal($('#rosterFileInput').files.length, 0);
        assert.equal($('#rosterParseBtn').disabled, true);
        assert.equal(card.rosterUploadWork(), null);
    });
});

// ── 7. WHAT A SAVE THAT DID NOT LAND SAYS, and what it leaves ────────────────────────────────────────────────
describe('a Save the server refused or never confirmed', () => {
    test('a day changed since the read: nothing is written, the week is read again, and every other answer is kept', async () => {
        weekRecords = [manual('hand-1', A, TUE)];
        await read(parseOf([row(A, { [TUE]: NEW_TIME, [WED]: NEW_TIME, [THU]: NEW_TIME }), row(B, { [THU]: NEW_TIME })]));
        await tap(rowOf(A, TUE).querySelector('[data-pick="pdf"]'));
        await tap(rowOf(A, WED).querySelector('.roster-tick'));              // the admin unticked Wednesday
        await tap(sectionOf(B).querySelector('.roster-skip-all-btn'));      // and skipped B
        const { id, ...changed } = manual('hand-1', A, TUE, { value: '11:00-19:00' });   // somebody changed Tuesday
        serverDocs.set(id, changed);
        weekRecords = [{ id, ...changed }];
        const reads = sent.length;
        await tap($('#rosterApplyBtn'));
        assert.equal(committed.length, 0, 'a refused part wrote something');
        assert.equal(sent.length, reads, 'the PDF was read again — only the week’s records should be');
        assert.ok($('#rosterReviewSection').classList.contains('visible'), 'the review closed instead of redrawing');
        assert.match($('#rosterApplyFeedback').textContent, /^Nothing was saved: .+ changed after the roster was read\. The review now shows that day as it is — check, then save again\.$/);
        assert.ok($('#rosterApplyFeedback').textContent.includes(A.name));
        assert.ok($('#rosterApplyFeedback').classList.contains('huddle-feedback--err'));
        assert.equal(rowOf(A, TUE).querySelector('[data-pick="manual"]').getAttribute('aria-pressed'), 'true', 'the changed day kept an answer given before it changed');
        assert.equal(rowOf(A, WED).querySelector('.roster-tick').getAttribute('aria-pressed'), 'false', 'an unticked row came back ticked');
        assert.ok(sectionOf(B).classList.contains('section-skipped'), 'Skip all was lost');
        assert.equal($('#rosterApplyBtn').textContent, 'Save 1 change');
        await tap($('#rosterApplyBtn'));
        assert.deepEqual(sets().map(r => [r.memberName, r.date]), [[A.name, THU]]);
        assert.deepEqual(deletes(), []);
    });

    test('the other admin uploaded the same week since the read: no day is saved twice, and only what they did not write is offered', async () => {
        await read(parseOf([row(A, { [TUE]: NEW_TIME, [THU]: NEW_TIME })]));
        const { id, ...theirs } = manual('theirs', A, TUE, { source: 'roster_import', value: NEW_TIME });
        serverDocs.set(id, theirs);
        weekRecords = [{ id, ...theirs }];
        await tap($('#rosterApplyBtn'));
        assert.equal(committed.length, 0, 'the same day was written a second time');
        assert.match($('#rosterApplyFeedback').textContent, /^Nothing was saved: .+ changed after the roster was read\. The review now shows that day as it is — check, then save again\.$/);
        assert.equal($('#rosterApplyBtn').textContent, 'Save 1 change');
        weekRecords.push(manual('theirs-2', A, THU, { source: 'roster_import', value: NEW_TIME }));   // …and the rest of the sheet
        await tap($('#rosterApplyBtn'));
        assert.match($('#rosterApplyFeedback').textContent, / as it is, and nothing is left to save\.$/);
        assert.equal($('#rosterApplyBtn').disabled, true);
    });

    test('…and another grade’s sheet uploaded meanwhile is nobody on this review, so the Save goes', async () => {
        await read(parseOf([row(A, { [TUE]: NEW_TIME })]));
        weekRecords = [manual('another-sheet', B, TUE, { source: 'roster_import', value: NEW_TIME })];
        await tap($('#rosterApplyBtn'));
        assert.deepEqual(sets().map(r => [r.memberName, r.date]), [[A.name, TUE]], 'refused over somebody this sheet does not hold');
    });

    // A manual record always outranks an import's, so one made meanwhile is safe from a Save that only adds.
    test('…nor does a day somebody changed by hand meanwhile stop a Save that only adds', async () => {
        await read(parseOf([row(A, { [TUE]: NEW_TIME })]));
        weekRecords = [manual('by-hand', A, TUE)];
        await tap($('#rosterApplyBtn'));
        assert.deepEqual([sets().map(r => [r.memberName, r.date]), deletes()], [[[A.name, TUE]], []]);
    });

    test('…and with no answer to that check, a Save that only adds still goes', async () => {
        await read(parseOf([row(A, { [TUE]: NEW_TIME })]));
        fs.failReads({ error: new Error('no answer') });
        await tap($('#rosterApplyBtn'));
        assert.deepEqual(sets().map(r => [r.memberName, r.date]), [[A.name, TUE]]);
    });

    test('…and when the week cannot be read again, the review closes and says read the roster again', async () => {
        weekRecords = [manual('hand-1', A, TUE)];
        await read(parseOf([row(A, { [TUE]: NEW_TIME })]));
        await tap(rowOf(A, TUE).querySelector('[data-pick="pdf"]'));
        const { id, ...changed } = manual('hand-1', A, TUE, { value: '11:00-19:00' });
        serverDocs.set(id, changed);
        fs.failReads({ error: new Error('offline') });
        await tap($('#rosterApplyBtn'));
        assert.ok(!$('#rosterReviewSection').classList.contains('visible'));
        assert.match($('#rosterApplyFeedback').textContent, /^Nothing was saved: .+ Read the roster again to see the latest, then save again\.$/);
        assert.equal($('#rosterApplyBtn').textContent, 'Save changes');
        assert.equal(card.rosterUploadWork(), null);
    });

    test('a connection lost part-way closes the review, as some of it may be saved', async () => {
        weekRecords = [manual('old-1', A, TUE, { source: 'roster_import', value: '07:00-15:00' })];
        await read(parseOf([row(A, { [TUE]: NEW_TIME })]));
        fs.onCommit = () => { throw Object.assign(new Error('Failed to get document because the client is offline.'), { code: 'unavailable' }); };
        await tap($('#rosterApplyBtn'));
        assert.equal($('#rosterApplyFeedback').textContent, 'The save stopped part-way, so some of the roster may already be saved. Read the roster again to check what was saved before applying it again.');
        assert.ok(!$('#rosterReviewSection').classList.contains('visible'), 'an ambiguous review stayed open to be saved again');
        assert.equal($('#rosterApplyBtn').disabled, true);
        assert.equal($('#rosterApplyBtn').textContent, 'Save changes');
    });

    test('signed out mid-save closes the review and says to check after signing in', async () => {
        await read(parseOf([row(A, { [TUE]: NEW_TIME })]));
        fs.onCommit = () => { throw Object.assign(new Error('signed out'), { code: SIGNED_OUT_CODE }); };
        await tap($('#rosterApplyBtn'));
        assert.equal($('#rosterApplyFeedback').textContent, 'You were signed out before this roster was confirmed. Sign in again, then check what was saved by reading the roster again.');
        assert.ok(!$('#rosterReviewSection').classList.contains('visible'));
        assert.equal($('#rosterApplyBtn').disabled, true);
    });

    test('an earlier unconfirmed write on the page stops the Save, and says reload', async () => {
        await read(parseOf([row(A, { [TUE]: NEW_TIME })]));
        fs.onCommit = () => { throw Object.assign(new Error('unconfirmed'), { code: UNCONFIRMED_CODE }); };
        await tap($('#rosterApplyBtn'));
        const off = (/** @type {string} */ when) => assert.deepEqual([$('#rosterApplyBtn').disabled, $('#rosterApplyBtn').textContent], [true, 'Save changes'], when);
        assert.equal($('#rosterApplyFeedback').textContent, UNCONFIRMED_LINE + 'Reload the page', 'and the button that does it');
        off('as it is refused');
        await tap(rowOf(A, TUE).querySelector('.roster-tick'));
        await tap(rowOf(A, TUE).querySelector('.roster-tick'));
        off('a tick handed back a Save the gate refuses');
        await read(parseOf([row(A, { [TUE]: NEW_TIME })]));
        assert.equal($('#rosterApplyBtn').textContent, 'Save 1 change', 'a new review asks for itself');
    });

    test('a refused permission says the session may have expired, and the review stays with its count', async () => {
        await read(parseOf([row(A, { [TUE]: NEW_TIME })]));
        fs.onCommit = () => { throw Object.assign(new Error('Missing or insufficient permissions.'), { code: 'permission-denied' }); };
        await tap($('#rosterApplyBtn'));
        assert.equal($('#rosterApplyFeedback').textContent, 'Couldn’t save — your session may have expired. Try signing out and back in.');
        assert.ok($('#rosterApplyFeedback').classList.contains('huddle-feedback--err'));
        assert.ok($('#rosterReviewSection').classList.contains('visible'));
        assert.equal($('#rosterApplyBtn').textContent, 'Save 1 change');
        assert.equal($('#rosterApplyBtn').disabled, false);
        assert.equal($('#rosterCancelBtn').disabled, false, 'the form stayed locked after a failed Save');
        assert.equal($('#rosterChangeList').inert, false);
    });

    test('while a Save is sending, the review and the form are locked and it counts as saving', async () => {
        await read(parseOf([row(A, { [TUE]: NEW_TIME })]));
        /** @type {any} */ let during = null;
        fs.onCommit = () => { during = { work: card.rosterUploadWork(), inert: $('#rosterChangeList').inert,
            cancel: $('#rosterCancelBtn').disabled, file: $('#rosterFileInput').disabled, label: $('#rosterApplyBtn').textContent,
            parse: $('#rosterParseBtn').disabled, save: $('#rosterApplyBtn').disabled }; };
        await tap($('#rosterApplyBtn'));
        assert.deepEqual(during, { work: 'saving', inert: true, cancel: true, file: true, label: 'Saving 1 change…', parse: true, save: true });
    });
});

// ── 8. READING THE PDF: what is sent, and what a failed read says ────────────────────────────────────────────
describe('Read roster sends the file with its week and type, and a failed read says why', () => {
    test('the request carries the token, the week, the roster type and the file', async () => {
        await read(parseOf([row(A)]));
        assert.equal(sent.length, 1);
        assert.equal(sent[0].url, 'https://example.invalid/parseRosterPDF');
        assert.deepEqual(sent[0].headers, { 'Authorization': 'Bearer tok', 'Content-Type': 'text/plain', 'X-Week-Ending': SAT, 'X-Roster-Type': 'cea' });
        assert.equal(sent[0].body, 'QUJD', 'the data-URL prefix was sent with the file');
    });

    test('with nobody signed in on this device nothing is sent, and the card says why', async () => {
        token = undefined;
        await read(parseOf([row(A)]));
        assert.equal(sent.length, 0, 'the PDF was sent under "Bearer undefined"');
        assert.equal($('#rosterParseFeedback').textContent, 'Couldn’t read the roster: Your admin sign-in couldn’t be confirmed on this device. Sign out, sign back in, then try again.');
        assert.equal($('#rosterParseBtn').disabled, false);
    });

    test('the form is unlocked again after the read, whatever it answered', async () => {
        await read(parseOf([row(A)]));
        for (const id of ['#rosterParseBtn', '#rosterType', '#rosterWeekEnding', '#rosterFileInput']) assert.equal($(id).disabled, false, id);
        assert.equal($('#rosterParseBtn').textContent, 'Read roster');
        assert.ok(!$('#rosterParseFeedback').classList.contains('huddle-feedback--working'));
        assert.equal($('#rosterParseFeedback').textContent, '');
    });

    test('a refusal in the server’s words is shown in them; one with no words gets the status’s', async () => {
        answer = () => ({ ok: false, status: 400, json: async () => ({ error: 'Check the roster type is correct.' }) });
        await choose({ name: 'week-25.pdf', size: 2048 });
        await tap($('#rosterParseBtn'));
        assert.equal($('#rosterParseFeedback').textContent, 'Couldn’t read the roster: Check the roster type is correct.');
        assert.ok($('#rosterParseFeedback').classList.contains('huddle-feedback--err'));
        answer = () => ({ ok: false, status: 504, json: async () => { throw new SyntaxError('not JSON'); } });
        await tap($('#rosterParseBtn'));
        assert.equal($('#rosterParseFeedback').textContent, 'Couldn’t read the roster: The server stopped the read because it took too long. Try again — if it happens twice, try again later.');
        assert.ok(!$('#rosterReviewSection').classList.contains('visible'));
    });

    test('the check of what is saved failing leaves no review to apply', async () => {
        await read(parseOf([row(A, { [TUE]: NEW_TIME })]));
        assert.ok($('#rosterReviewSection').classList.contains('visible'), 'premise');
        fs.cacheReads({ empty: true });
        await tap($('#rosterParseBtn'));
        assert.equal($('#rosterParseFeedback').textContent, 'Couldn’t check the changes already saved, so the roster was not applied. Check your connection and try again.');
        assert.ok(!$('#rosterReviewSection').classList.contains('visible'));
        assert.equal(card.rosterUploadWork(), null, 'the earlier review’s states survived a failed check');
        $('#rosterApplyBtn').disabled = false;
        await tap($('#rosterApplyBtn'));
        assert.equal(committed.length, 0, 'an earlier review was saved against an unchecked week');
    });

    test('a file this device cannot open says so', async () => {
        /** @type {any} */ (globalThis).FileReader = class { onload = () => {}; onerror = () => {}; readAsDataURL() { queueMicrotask(() => this.onerror()); } };
        await choose({ name: 'week-25.pdf', size: 2048 });
        await tap($('#rosterParseBtn'));
        assert.match($('#rosterParseFeedback').textContent, /^Couldn’t read the roster: This device couldn’t open the PDF\./);
        assert.equal(sent.length, 0);
    });
});

describe('the file and the week the form will send', () => {
    test('a file that is not a PDF is refused and cleared', async () => {
        await choose({ name: 'week-25.docx', size: 2048 });
        assert.equal($('#rosterParseFeedback').textContent, 'Please choose a PDF file');
        assert.ok($('#rosterParseFeedback').classList.contains('huddle-feedback--err'));
        assert.equal($('#rosterParseBtn').disabled, true);
        assert.equal($('#rosterFileInput').files.length, 0);
        // …and an empty one, a cloud file not yet on this device: sent, it came back as "Request body is empty".
        await choose({ name: 'week-25.pdf', size: 0 });
        assert.equal($('#rosterParseFeedback').textContent, 'That PDF is empty — please choose the original file');
        assert.equal($('#rosterParseBtn').disabled, true);
    });

    test('a PDF over the cap is refused; one at the cap is taken, its name shown', async () => {
        await choose({ name: 'big.pdf', size: card.MAX_ROSTER_PDF_MB * 1024 * 1024 + 1 });
        assert.equal($('#rosterParseFeedback').textContent, `File too large — maximum ${card.MAX_ROSTER_PDF_MB} MB`);
        assert.equal($('#rosterParseBtn').disabled, true);
        await choose({ name: 'Week.PDF', size: card.MAX_ROSTER_PDF_MB * 1024 * 1024 });
        assert.equal($('#rosterParseFeedback').textContent, '');
        assert.equal($('#rosterParseBtn').disabled, false);
        assert.equal($('#rosterFileName').textContent, 'Week.PDF');
        assert.ok($('#rosterFileName').classList.contains('visible'));
    });

    test('no file leaves Read roster off', async () => {
        await choose(null);
        assert.equal($('#rosterParseBtn').disabled, true);
        assert.ok(!$('#rosterFileName').classList.contains('visible'));
    });

    test('a week picked on any day is moved to its Saturday; a Saturday stays', async () => {
        const pick = (/** @type {string} */ d) => { $('#rosterWeekEnding').value = d; $('#rosterWeekEnding').dispatchEvent(new (/** @type {any} */ (globalThis).Event)('change')); return $('#rosterWeekEnding').value; };
        assert.equal(pick(WED), SAT);
        assert.equal(pick(SUN), SAT, 'a Sunday is the start of the week that ends six days later');
        assert.equal(pick(FRI), SAT);
        assert.equal(pick(SAT), SAT);
        assert.equal(pick(MON), SAT);
    });
});

// ── 9. WHILE THE READ IS OUT, and the card itself ───────────────────────────────────────────────────────────
describe('the card while a read is in flight', () => {
    test('the card is shown to the admin it was set up for', () => {
        assert.equal($('#rosterUploadCard').style.display, '');
    });

    test('a page without the card is left alone', () => {
        const { document: bare } = domFrom('<main></main>');
        const put = installDom(bare);
        try { assert.doesNotThrow(() => card.initRosterUpload({ currentUser: 'Test Admin', parseUrl: 'x', getIdToken: async () => 't' })); }
        finally { put(); }
    });

    test('the form is locked and says Reading… until the server answers; a week picked meanwhile is put back', async () => {
        /** @type {(v: any) => void} */ let release = () => {};
        answer = () => new Promise(r => { release = r; });
        await choose({ name: 'week-25.pdf', size: 2048 });
        $('#rosterParseBtn').dispatchEvent(new (/** @type {any} */ (globalThis).Event)('click', { bubbles: true }));
        await settle();
        assert.equal(sent.length, 1, 'premise: the read is out');
        for (const id of ['#rosterParseBtn', '#rosterType', '#rosterWeekEnding', '#rosterFileInput']) assert.equal($(id).disabled, true, `${id} was left live mid-read`);
        assert.equal($('#rosterParseBtn').textContent, 'Reading…');
        assert.ok($('#rosterParseFeedback').classList.contains('huddle-feedback--working'));
        assert.match($('#rosterParseFeedback').textContent, /^Reading the PDF — this usually takes a few seconds,/);
        assert.equal(card.rosterUploadWork(), 'saving');
        $('#rosterWeekEnding').value = '2026-06-27';
        $('#rosterWeekEnding').dispatchEvent(new (/** @type {any} */ (globalThis).Event)('change'));
        assert.equal($('#rosterWeekEnding').value, SAT, 'the form showed a week other than the one sent');
        release({ ok: true, status: 200, json: async () => parseOf([row(A, { [TUE]: NEW_TIME })]) });
        await settle();
        assert.equal($('#rosterParseBtn').disabled, false);
        assert.equal(card.rosterUploadWork(), 'editing');
    });

    test('an Other day’s RDW and times are shown on its row', async () => {
        await read(parseOf([row(R, { [R_REST]: 'TRG RDW 10:00-14:00' })]));
        assert.match(rowOf(R, R_REST).querySelector('.roster-to-val').textContent, /RDW 10:00-14:00/);
    });
});

// ── 11. THE WEEK A RETRY SENDS, what leaving would lose, and what a failed read or Save leaves on the card ──────────
// v28.19 asks for the default week again on every press of Read roster, so a page left open across Thursday offers the new
// one. A RETRY is not a new upload: it sends the same file, so it must send the same week, or a read sent at 23:55 on a
// Wednesday and retried at 00:05 goes with the FOLLOWING week — refused (409) for a PDF with a text layer, and written
// seven days late for a scanned one.
describe('a retry sends the week the first read was sent with', () => {
    const week = () => $('#rosterWeekEnding').value;
    const weeksSent = () => sent.map(x => x.headers['X-Week-Ending']);
    const press = () => tap($('#rosterParseBtn'));
    let now = 0;
    /** @type {any} */ let clock;
    beforeEach(async () => {
        // A card started on Wednesday 11 November at 23:55, London, with no week picked, and a server that refuses each read.
        now = Date.parse('2026-11-11T23:55:00Z');
        clock = mock.method(Date, 'now', () => now);
        restoreDom();
        ({ document: doc } = domFrom(CARD));
        restoreDom = installDom(doc);
        card.initRosterUpload({ currentUser: 'Test Admin', parseUrl: 'https://example.invalid/parseRosterPDF', getIdToken: async () => token });
        answer = () => ({ ok: false, status: 503, json: async () => ({ error: 'The roster reader is busy. Try again.' }) });
        await choose({ name: 'roster.pdf', size: 1000 });
    });
    afterEach(() => clock.mock.restore());

    test('Read roster pressed again after midnight into Thursday sends the same week', async () => {
        assert.equal(week(), '2026-11-14', 'premise: on a Wednesday the form offers the week in progress');
        await press();
        now = Date.parse('2026-11-12T00:05:00Z');               // Thursday 00:05: the default is now the 21st
        await press();
        assert.deepEqual(weeksSent(), ['2026-11-14', '2026-11-14'], 'the retry moved the week the file was read for');
        assert.equal(week(), '2026-11-14', 'the form shows the week that was sent');
    });

    test('so does the picker opening between the two presses', async () => {
        await press();
        now = Date.parse('2026-11-12T00:05:00Z');
        $('#rosterWeekEnding').dispatchEvent(new (/** @type {any} */ (globalThis).Event)('date-picker-opening'));
        assert.equal(week(), '2026-11-14');
    });

    test('another file asks the week again, so a page left open across Thursday still moves on', async () => {
        await press();
        now = Date.parse('2026-11-12T10:00:00Z');
        await choose({ name: 'next-week.pdf', size: 1000 });
        await press();
        assert.deepEqual(weeksSent(), ['2026-11-14', '2026-11-21']);
    });

    test('and an untouched form with nothing sent follows the day', async () => {
        now = Date.parse('2026-11-12T00:05:00Z');
        await press();
        assert.deepEqual(weeksSent(), ['2026-11-21']);
    });
});

describe('what the card holds, and what a failed read or Save leaves on it', () => {
    const change = () => parseOf([row(A, { [TUE]: NEW_TIME })]);
    const refuse = () => { answer = () => ({ ok: false, status: 503, json: async () => ({ error: 'The roster reader is busy. Try again.' }) }); };

    test('nothing begun, nothing lost; a review with a change is; cancelled, or hidden by a read that failed, it is not', async () => {
        assert.equal(card.rosterUploadWork(), null, 'nothing begun');
        await read(change());
        assert.equal(card.rosterUploadWork(), 'editing', 'a drawn review with a ticked change, unsaved and unsent');
        await tap($('#rosterCancelBtn'));
        assert.equal(card.rosterUploadWork(), null, 'cancelled: nothing left to lose');
        await read(change());
        refuse();
        await tap($('#rosterParseBtn'));
        assert.ok(!$('#rosterReviewSection').classList.contains('visible'));
        assert.equal(card.rosterUploadWork(), null, 'the hidden review’s states were still counted as work');
    });

    test('a Save that fails with Firestore’s own words shows the plain sentence, and the button gets its count back', async () => {
        await read(change());
        fs.onCommit = () => { throw Object.assign(new Error('Transaction too big. Decrease transaction size.'), { code: 'invalid-argument' }); };
        await tap($('#rosterApplyBtn'));
        assert.equal($('#rosterApplyFeedback').textContent,
            'Couldn’t save — something unexpected went wrong. Read the roster again to see what was saved, then try again.');
        assert.deepEqual([$('#rosterApplyBtn').textContent, $('#rosterApplyBtn').disabled], ['Save 1 change', false]);
    });

    test('the one error this import words itself — saves not yet sent — keeps its words', async () => {
        await read(change());
        fs.onCommit = () => { throw Object.assign(new Error(UNSENT_SAVES_DETAIL), { code: 'unavailable', unsent: true }); };
        await tap($('#rosterApplyBtn'));
        assert.equal($('#rosterApplyFeedback').textContent, `Couldn’t save — ${UNSENT_SAVES_DETAIL}`);
    });

    test('Read roster clears the last Save’s receipt, so a failed read is not shown beside "Done"', async () => {
        await read(change());
        await tap($('#rosterApplyBtn'));
        assert.match($('#rosterApplyFeedback').textContent, /^Done/, 'premise');
        refuse();
        await choose({ name: 'week-25.pdf', size: 2048 });
        await tap($('#rosterParseBtn'));
        assert.match($('#rosterParseFeedback').textContent, /^Couldn’t read the roster/);
        assert.equal($('#rosterApplyFeedback').textContent, '', 'the old receipt outlived a failed read');
    });
});
