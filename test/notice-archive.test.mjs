// @lane hygiene
/**
 * notice-archive.test.mjs — the App Notices archive read and written as storage, with no drawer.
 * Run: node scripts/run-tests.mjs test/notice-archive.test.mjs   (part of `npm run test:hygiene`)
 *
 * Everything about the archive: when a day is over (`dayHasPassed`), the write rules (dedupe, the 180-day prune, the legacy
 * migration, the cap), what the drawer's panel READS (`readArchivedNotices`) and the round trip between the two halves.
 * No module mocks: `ls.js` is real, over an in-memory `localStorage`, so a storage that throws is the real wrapper's case
 * too; `mock.timers` fixes the clock where a test needs one.
 */
import { test, describe, mock, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { installMemoryStorage } from '../test-fixtures/memory-storage.mjs';

const KEY = 'myb_app_notices';
const { store, refuse, log } = installMemoryStorage();
/** A device whose storage throws on every access (iOS private mode). */
const refuseAll = () => { refuse.read.add(KEY); refuse.write.add(KEY); };

const { readArchivedNotices, archiveNotice, dayHasPassed, noticeDateInFull, reviseArchivedNotice, READ_AGAIN_IDS, noticeReadsAgain, READ_AGAIN_PARAM, readAgainHref } = await import('../notice-archive.js');

const DAY = 86_400_000;
/** When a record archived this many days ago was archived. @param {number} days */
const ago = (days) => new Date(Date.now() - days * DAY).toISOString();
/** Leave these records in storage, whatever they are. @param {unknown} records */
const stored = (records) => store.set(KEY, JSON.stringify(records));
/** The stored archive, as written — the write rules are about what reaches storage. @returns {any[]} */
const readArchive = () => JSON.parse(store.get(KEY) || '[]');
const ids = (/** @type {any[]} */ list) => list.map(n => n.id);
beforeEach(() => { store.clear(); log.length = 0; refuse.read.clear(); refuse.write.clear(); });
afterEach(() => mock.timers.reset());

const notice = (/** @type {string} */ id) => ({ id, title: `Title ${id}`, section: 'Pay', date: '1 Nov 2026', body: `Body ${id}` });

describe('readArchivedNotices — what the App Notices panel lists', () => {
    test('an archive never written reads as empty', () => {
        assert.deepEqual(readArchivedNotices(), []);
    });

    test('a notice archived more than 180 days ago is not listed, though nothing has been written since; one with no date is', () => {
        stored([{ ...notice('recent'), archivedAt: ago(179) }, { ...notice('old'), archivedAt: ago(181) }, notice('legacy')]);
        assert.deepEqual(ids(readArchivedNotices()), ['recent', 'legacy']);
    });

    test('read and write agree on a record whose archivedAt cannot be read: neither keeps it', () => {
        stored([{ ...notice('kept'), archivedAt: ago(0) }, { ...notice('garbled'), archivedAt: 'not a date' }]);
        assert.deepEqual(ids(readArchivedNotices()), ['kept'], 'the panel listed a record the next write drops');
        archiveNotice(notice('new'));
        assert.deepEqual(ids(readArchivedNotices()), ['new', 'kept'], 'premise: the write drops it too');
    });

    test('unreadable storage reads as empty rather than throwing into the panel', () => {
        store.set(KEY, 'not json at all');
        assert.deepEqual(readArchivedNotices(), []);
    });

    test('valid JSON that is not a list reads as empty — the panel\'s forEach must never meet `{}`', () => {
        for (const held of [{ not: 'a list' }, null]) { stored(held); assert.deepEqual(readArchivedNotices(), []); }
    });

    test('a null or bare value inside the list is left out, so the panel never reads a field off it', () => {
        stored([null, notice('kept'), 7, 'text', notice('also')]);
        assert.deepEqual(ids(readArchivedNotices()), ['kept', 'also']);
    });

    test('a device whose storage throws on every access (iOS private mode) reads as empty, and archiving is silent', () => {
        stored([notice('kept')]);
        refuseAll();
        assert.deepEqual(readArchivedNotices(), []);
        assert.doesNotThrow(() => archiveNotice(notice('a')));
    });

    test('what is archived is what the panel reads back, newest first, once per notice', () => {
        archiveNotice(notice('older'));
        archiveNotice(notice('newer'));
        archiveNotice(notice('older'));   // seen again on another page load
        const listed = readArchivedNotices();
        assert.deepEqual(ids(listed), ['newer', 'older']);
        assert.equal(listed[0].body, 'Body newer');
        assert.ok(listed.every(n => typeof n.archivedAt === 'string'), 'every record carries when it was archived');
    });
});

describe('a RE-POSTED notice — the same id, a different date — replaces its old record', () => {
    const RUN_1 = { id: 'ytd_2627', title: 'Enter your Year to Date figures', section: 'Pay', date: '6 Apr 2026', body: 'Run one.' };
    const RUN_2 = { ...RUN_1, date: '28 Aug 2026', body: 'Run two.' };

    test('the re-post\'s record takes the old one\'s place: its date and words, a fresh archivedAt, at the top', () => {
        stored([{ ...notice('other'), archivedAt: ago(1) }, { ...RUN_1, archivedAt: ago(140) }]);
        archiveNotice(RUN_2);
        const listed = readArchivedNotices();
        assert.deepEqual(ids(listed), ['ytd_2627', 'other'], 'one record for the id, and it is the newest');
        assert.equal(listed[0].date, '28 Aug 2026');
        assert.equal(listed[0].body, 'Run two.');
        assert.ok(Date.now() - new Date(listed[0].archivedAt).getTime() < 60_000,
            'kept for 180 days from THIS dismissal, not the first run\'s');
    });

    test('the same id with the SAME date is still idempotent — a notice that archives on every showing is not refreshed by it', () => {
        const then = ago(10);
        stored([{ ...notice('other'), archivedAt: ago(1) }, { ...RUN_2, archivedAt: then }]);
        archiveNotice({ ...RUN_2 });
        const listed = readArchivedNotices();
        assert.deepEqual(ids(listed), ['other', 'ytd_2627'], 'not moved');
        assert.equal(listed[1].archivedAt, then, 'and not re-stamped');
    });
});

describe('dayHasPassed', () => {
    test('a date it cannot read is not over (fail-open)', () => {
        assert.equal(dayHasPassed('not a date'), false);
    });
    test('a date that is not a string is not expired, and does not throw', () => {
        for (const v of [undefined, null, 20261216, {}, ['16 Dec 2026']]) {
            assert.equal(dayHasPassed(/** @type {any} */ (v)), false, `${JSON.stringify(v)}`);
        }
    });
    test('a day is not over until its last minute has gone', () => {
        mock.timers.enable({ apis: ['Date'], now: new Date(2026, 9, 31, 23, 59, 59) });
        assert.equal(dayHasPassed('31 Oct 2026'), false, 'still offered a second before midnight');
        mock.timers.setTime(new Date(2026, 10, 1, 0, 0, 1).getTime());
        assert.equal(dayHasPassed('31 Oct 2026'), true, 'gone a second after it');
    });
    // A notice can carry a deadline, so its last day is London's wherever the phone is (an outside review of v31.37).
    test('one last day for every clock: London’s, in the summer too', () => {
        const realTZ = process.env.TZ;
        mock.timers.enable({ apis: ['Date'] });
        try {
            for (const [day, lastMinute, nextMinute] of [['28 Dec 2026', '2026-12-28T23:59:00Z', '2026-12-29T00:00:00Z'], ['14 Jul 2027', '2027-07-14T22:59:00Z', '2027-07-14T23:00:00Z']]) {
                // An instant of its own for each zone: `formatISO` keeps its answer by the instant, so a second zone would be handed the first's.
                for (const [i, zone] of ['Europe/London', 'Australia/Sydney', 'America/New_York', 'Pacific/Kiritimati', 'Pacific/Pago_Pago'].entries()) {
                    process.env.TZ = zone;
                    mock.timers.setTime(Date.parse(lastMinute) + i);
                    assert.equal(dayHasPassed(day), false, `${zone}: gone before ${day} ended in London`);
                    mock.timers.setTime(Date.parse(nextMinute) + i);
                    assert.equal(dayHasPassed(day), true, `${zone}: still offered after it`);
                }
            }
        } finally { if (realTZ === undefined) delete process.env.TZ; else process.env.TZ = realTZ; }
    });
    // The day the clocks change is 25 hours long in October and 23 in March: a last day is not 24 hours from its midnight.
    test('a last day on the day the clocks change is still the whole of that day, in London', () => {
        const realTZ = process.env.TZ;
        process.env.TZ = 'Europe/London';
        mock.timers.enable({ apis: ['Date'] });
        try {
            for (const [day, lastMinute, nextMinute] of /** @type {Array<[string, Date, Date]>} */ ([
                ['25 Oct 2026', new Date(2026, 9, 25, 23, 30), new Date(2026, 9, 26, 0, 0, 1)],   // the clocks go back
                ['28 Mar 2027', new Date(2027, 2, 28, 23, 30), new Date(2027, 2, 29, 0, 30)],     // the clocks go forward
            ])) {
                mock.timers.setTime(lastMinute.getTime());
                assert.equal(dayHasPassed(day), false, `${day}: gone before its last day ended`);
                mock.timers.setTime(nextMinute.getTime());
                assert.equal(dayHasPassed(day), true, `${day}: still offered the next day`);
            }
        } finally {
            if (realTZ === undefined) delete process.env.TZ; else process.env.TZ = realTZ;
        }
    });
});

describe('archiveNotice', () => {
    const NEW = { id: 'new', title: 'New', section: 'General', date: '22 Jun 2026', body: 'b' };

    test('a legacy record with no archivedAt is kept, and stamped now — when a notice is added, and when it was there already', () => {
        for (const before of [[notice('old')], [notice('old'), { ...NEW, archivedAt: ago(0) }]]) {
            stored(before);
            archiveNotice(NEW);
            assert.deepEqual(ids(readArchive()).sort(), ['new', 'old'], 'both, once each');
            const old = readArchive().find(n => n.id === 'old');
            assert.ok(Date.now() - new Date(old.archivedAt).getTime() < 60_000, `stamped ${old.archivedAt}`);
        }
    });

    test('a record is kept for 180 days from its archiving, and the next write after that drops it', () => {
        stored([{ ...notice('in'), archivedAt: ago(179) }, { ...notice('out'), archivedAt: ago(181) }]);
        archiveNotice(NEW);
        assert.deepEqual(ids(readArchive()), ['new', 'in']);
    });

    // Or one bad value ends archiving on the device: the throw is caught, so nothing is written, this notice or any later one.
    test('whatever is stored — not JSON, not a list, a null or a bare value in it — the new notice is saved and good records stay', () => {
        const kept = { ...notice('kept'), archivedAt: ago(0) };
        for (const [held, want] of /** @type {Array<[string, string[]]>} */ ([['not json at all', ['new']], [JSON.stringify({ not: 'a list' }), ['new']],
            [JSON.stringify([null, kept, 7, 'text']), ['new', 'kept']]])) {
            store.set(KEY, held);
            archiveNotice(NEW);
            assert.deepEqual(ids(readArchive()), want, held);
        }
    });

    test('archive is capped at 50 entries, the newest kept', () => {
        stored(Array.from({ length: 60 }, (_, i) => ({ ...notice(`n${i}`), archivedAt: ago(0) })));
        archiveNotice(NEW);
        assert.deepEqual(ids(readArchive()), ['new', ...Array.from({ length: 49 }, (_, i) => `n${i}`)]);
    });
});

describe('a posting date shown in full, and a record corrected in place', () => {
    const FIX = { id: 'tt', date: '16 Nov 2026', title: 'New title', body: 'runs from Sunday' };

    test('the month is written in full for the reader, and only for the reader', () => {
        assert.equal(noticeDateInFull('22 Oct 2026'), '22 October 2026');
        assert.equal(noticeDateInFull('9 Nov 2026'), '9 November 2026');
        assert.equal(noticeDateInFull('1 Sep 2026'), '1 September 2026');
        // Anything it cannot read comes back as given — never "Invalid Date", never blank.
        assert.equal(noticeDateInFull('16 November 2026'), '16 November 2026');
        assert.equal(noticeDateInFull(''), '');
    });
    test('…because the stored form is the expiry key, and a month in full is never read as one', () => {
        // The trap that keeps the stored date short: respelt, the notice would never end.
        assert.equal(dayHasPassed('16 November 2026'), false, 'a full month never expires — so it must never be stored');
        assert.equal(dayHasPassed('16 Nov 2020'), true);
    });
    test('a record already archived takes the corrected words, and keeps its place and its age', () => {
        const at = '2026-11-20T09:00:00.000Z';
        stored([{ ...notice('a'), archivedAt: at }, { id: 'tt', title: 'Old title', section: 'Trains', date: '16 Nov 2026', body: 'starts on Sunday', archivedAt: at }]);
        reviseArchivedNotice(FIX);
        const after = readArchive();
        assert.deepEqual(after[1], { ...FIX, section: 'Trains', archivedAt: at }, 'same place, same age: it is not a new showing');
        assert.deepEqual(after[0], { ...notice('a'), archivedAt: at }, 'nothing else touched');
    });
    test('another date under the same id is a different run, and is left alone', () => {
        stored([{ ...FIX, date: '1 Oct 2026', body: 'old run', archivedAt: ago(0) }]);
        reviseArchivedNotice(FIX);
        assert.equal(readArchive()[0].body, 'old run');
    });
    test('a device that never archived it gets nothing, and one already correct is not written', () => {
        reviseArchivedNotice(FIX);
        assert.equal(store.has(KEY), false, 'no archive was invented');
        stored([{ ...FIX, section: 'G', archivedAt: ago(4) }]);
        reviseArchivedNotice(FIX);
        assert.deepEqual(log.filter(([op]) => op === 'set'), []);
    });
    test('storage that throws, or holds nonsense, never makes it throw', () => {
        store.set(KEY, '{not json');
        assert.doesNotThrow(() => reviseArchivedNotice(FIX));
        stored([null, 3, { ...FIX, body: 'B' }]);
        reviseArchivedNotice(FIX);
        assert.equal(readArchive()[2].body, FIX.body, 'a null or bare member beside it does not stop the correction');
        refuseAll();
        assert.doesNotThrow(() => reviseArchivedNotice(FIX));
    });
});

describe('"Read in full": which records App Notices shows again, and where it asks for one (owner decision)', () => {
    test('only the history notices, Valentine’s Day’s story and the two that explain a part of the app — never one that dates or acts', () => {
        assert.deepEqual([...READ_AGAIN_IDS].sort(), ['adrian-shooter-2026', 'baker-street-bank-2026', 'balcombe-street-2026', 'beatles-2026', 'christmas-carol-2026', 'great-central-2026', 'links-selector-2026', 'marylebone-closure-2026', 'marylebone-platforms-2026', 'marylebone-revamp-2026', 'project-evergreen-2026', 'team-view-2026', 'valentines-2027', 'watkins-tower-2026', 'west-hampstead-2026']);
        assert.ok(Object.isFrozen(READ_AGAIN_IDS), 'a list no page can add to at run time');
        for (const id of READ_AGAIN_IDS) assert.equal(noticeReadsAgain(id), true, id);
        for (const id of ['install-app-2026', 'move-to-main-2026', 'timetable-soon-2026', 'newlink-vote-2026', 'ytd_2627', '', 'great-central', null, undefined, 42]) {
            assert.equal(noticeReadsAgain(id), false, String(id));
        }
    });

    test('from another page it leads to the Calendar, relative (the mirror keeps its /roster-app/ path), the id encoded', () => {
        assert.equal(READ_AGAIN_PARAM, 'notice');
        assert.equal(readAgainHref('great-central-2026'), './?notice=great-central-2026');
        assert.equal(new URL(readAgainHref('balcombe-street-2026'), 'https://garethdavidmiller.github.io/roster-app/paycalc.html').href,
            'https://garethdavidmiller.github.io/roster-app/?notice=balcombe-street-2026');
        assert.equal(readAgainHref('a&b c'), './?notice=a%26b%20c', 'an id never becomes a second parameter');
    });
});

describe('a record with a last day of its own (`until`) leaves App Notices after it', () => {
    // The whole of that day is still offered; from the next midnight the list stops showing it on EVERY page, whether or not
    // anything is archived again.
    const xmas = { id: 'christmas-2026', title: 'A thought for Christmas', section: 'General', date: '22 Dec 2026', body: 'Body', until: '27 Dec 2026' };

    test('archived with its last day, listed through the whole of 27 December, gone from midnight on the 28th', () => {
        mock.timers.enable({ apis: ['Date'], now: new Date(2026, 11, 22, 9, 0) });
        archiveNotice(xmas);
        archiveNotice(notice('other'));
        assert.equal(readArchive().find(n => n.id === 'christmas-2026')?.until, '27 Dec 2026', 'stored with the record');
        mock.timers.setTime(new Date(2026, 11, 27, 23, 59).getTime());
        assert.deepEqual(ids(readArchivedNotices()), ['other', 'christmas-2026'], 'still listed late on the 27th');
        mock.timers.setTime(new Date(2026, 11, 28, 0, 1).getTime());
        assert.deepEqual(ids(readArchivedNotices()), ['other'], 'gone on the 28th, with nothing written since');
    });

    test('the next write after its last day removes it from storage too, and leaves a record without one alone', () => {
        mock.timers.enable({ apis: ['Date'], now: new Date(2026, 11, 22, 9, 0) });
        archiveNotice(xmas);
        archiveNotice(notice('other'));
        mock.timers.setTime(new Date(2027, 0, 2, 9, 0).getTime());
        archiveNotice(notice('later'));
        assert.deepEqual(ids(readArchive()), ['later', 'other']);
        assert.ok(!('until' in readArchive()[0]), 'a record given no last day is stored without one');
    });
});
