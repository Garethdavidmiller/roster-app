// @ts-check
// @lane hygiene
/**
 * calendar-own-copy.test.mjs — what the Calendar keeps of the member's own roster, and when it may
 * offer it (calendar-own-copy.js, 25 Nov 2026).
 * Run with: node scripts/run-tests.mjs test/calendar-own-copy.test.mjs   (part of test:hygiene)
 *
 * The RULE is `ownMonthsToStore`: only months the server settled, and only the member's own records,
 * with the name and date the cache keeps outside a record put back. It is tested on its own, and then
 * through `createOwnCopy(...).save`, the line the page calls after every render — the helper can be
 * right and the wiring still hand it the wrong months or the wrong cache. The storage rules beneath
 * (one member, ageing, the window) are calendar-snapshot.test.mjs's; the paint before the grant is
 * e2e/calendar-access.spec.js's.
 */
import { test, describe, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { domFrom } from './fake-dom.mjs';

/** A localStorage stand-in — ls.js reads the global. @type {Map<string, string>} */
const store = new Map();
globalThis.localStorage = /** @type {any} */ ({
    getItem: (/** @type {string} */ k) => store.has(k) ? store.get(k) : null,
    setItem: (/** @type {string} */ k, /** @type {string} */ v) => { store.set(k, String(v)); },
    removeItem: (/** @type {string} */ k) => { store.delete(k); },
    get length() { return store.size; },
    key: (/** @type {number} */ i) => [...store.keys()][i] ?? null,
});

const { ownMonthsToStore, ownCopyWindow, createOwnCopy } = await import('../calendar-own-copy.js');
const { noteKnowledge, forget: resetKnowledge } = await import('../calendar-data-state.js');
const { MONTHS_BEFORE, MONTHS_AFTER } = await import('../calendar-snapshot.js');
const { CALENDAR_SNAPSHOT, SELECTED_MEMBER, TEAM_VIEW } = await import('../storage-keys.js');

/** calendar-overrides.js's key, which the page hands in (that module needs Firebase). */
const monthKey = (/** @type {number} */ y, /** @type {number} */ m) => `${y}-${String(m + 1).padStart(2, '0')}`;
const ME = 'G. Miller', COLLEAGUE = 'S. Boyexample';
const rec = (extra = {}) => ({ type: 'annual_leave', value: 'AL', source: 'manual', changedBy: ME, ...extra });

describe('ownCopyWindow — the months kept around today', () => {
    test('MONTHS_BEFORE before to MONTHS_AFTER after, across a year end', () => {
        const keys = ownCopyWindow(new Date(2026, 11, 15), monthKey);   // 15 Dec 2026
        assert.equal(keys.length, MONTHS_BEFORE + MONTHS_AFTER + 1);
        assert.equal(keys[MONTHS_BEFORE], '2026-12', 'today\'s month sits after the months before it');
        assert.ok(keys.includes('2027-01'), 'the window crosses into the next year');
        assert.deepEqual([...keys].sort(), keys, 'in order, oldest first');
    });
});

describe('ownMonthsToStore — the rule', () => {
    const cache = new Map([
        [`${ME}|2026-11-03`, rec()],
        [`${ME}|2026-11-04`, rec({ type: 'sick', value: 'SICK' })],
        [`${COLLEAGUE}|2026-11-03`, rec({ changedBy: COLLEAGUE })],
        [`${ME}|2026-12-24`, rec()],
    ]);
    const known = (/** @type {Record<string, string>} */ map) => (/** @type {string} */ k) => map[k] ?? 'unknown';

    test('keeps the member\'s own records of a month the server settled, with name and date put back', () => {
        const out = ownMonthsToStore(ME, cache, ['2026-11'], known({ '2026-11': 'authoritative' }));
        assert.deepEqual(out, { '2026-11': [
            { ...rec(), memberName: ME, date: '2026-11-03' },
            { ...rec({ type: 'sick', value: 'SICK' }), memberName: ME, date: '2026-11-04' },
        ] }, 'a colleague\'s record in the shared cache must never reach the member\'s copy');
    });

    test('a month answered from the device cache, failed or unread, is not kept', () => {
        for (const k of ['cached', 'error', 'unknown']) {
            assert.deepEqual(ownMonthsToStore(ME, cache, ['2026-11'], known({ '2026-11': k })), {},
                `a ${k} month was kept — the copy would later show it as the member's roster`);
        }
    });

    test('a settled month with nothing in it is kept as EMPTY — "no changes" is an answer', () => {
        assert.deepEqual(ownMonthsToStore(ME, cache, ['2027-01'], known({ '2027-01': 'authoritative' })), { '2027-01': [] });
    });

    test('a record is filed under its own month, never a neighbour\'s', () => {
        const out = ownMonthsToStore(ME, cache, ['2026-11', '2026-12'], known({ '2026-11': 'authoritative', '2026-12': 'authoritative' }));
        assert.deepEqual(out['2026-12'].map(r => r.date), ['2026-12-24']);
        assert.ok(out['2026-11'].every(r => r.date.startsWith('2026-11-')));
    });

    test('a name that begins another\'s keeps only its own', () => {
        const prefixed = new Map([[`${ME}son|2026-11-05`, rec()], [`${ME}|2026-11-06`, rec()]]);
        assert.deepEqual(ownMonthsToStore(ME, prefixed, ['2026-11'], known({ '2026-11': 'authoritative' }))['2026-11'].map(r => r.date),
            ['2026-11-06']);
    });
});

// ── THROUGH THE ENTRY POINT: what the page calls after every render ─────────────────────────────
describe('createOwnCopy — save and snapshotFor, wired as the page wires them', () => {
    const now = new Date();
    const thisMonth = monthKey(now.getFullYear(), now.getMonth());
    const today = `${thisMonth}-01`;
    /** @type {Map<string, any>} */ const cache = new Map();
    const world = { session: /** @type {string|undefined} */ (ME), access: 'named', team: false, shown: /** @type {string|undefined} */ (ME) };
    /** When the server answered each month (calendar-overrides.js → `monthAnsweredAt`). @type {Map<string, number>} */
    const answered = new Map();
    /** @type {any[]} */ const built = [];
    /** The App Speed moments the page was told of. @type {string[]} */ const marked = [];
    const copy = createOwnCopy({
        sessionName: () => world.session,
        accessType: () => world.access,
        isTeamViewMode: () => world.team,
        currentMemberName: () => world.shown,
        cache,
        monthKey,
        answeredAt: (key) => answered.get(key),
        buildCalendarContainer: (...args) => { built.push(args); return /** @type {any} */ ({ querySelector: () => null }); },
        markMilestone: (id) => { marked.push(id); },
    });
    const stored = () => JSON.parse(store.get(CALENDAR_SNAPSHOT) ?? 'null');

    beforeEach(() => {
        store.clear();
        resetKnowledge();
        cache.clear();
        Object.assign(world, { session: ME, access: 'named', team: false, shown: ME });
        cache.set(`${ME}|${today}`, rec());
        cache.set(`${COLLEAGUE}|${today}`, rec({ changedBy: COLLEAGUE }));
        noteKnowledge(thisMonth, 'authoritative');
        answered.clear(); answered.set(thisMonth, Date.now());
        built.length = 0;
    });

    test('the member\'s own calendar keeps this month\'s settled records, and only theirs', () => {
        copy.save();
        const s = stored();
        assert.equal(s?.member, ME);
        assert.deepEqual(Object.keys(s.months[thisMonth].days), [today]);
        assert.deepEqual([...copy.snapshotFor(ME, now.getFullYear(), now.getMonth())?.keys() ?? []], [today],
            'what was saved is what the renderer is offered');
    });

    test('nothing is kept from a colleague\'s calendar, Team View, or anything but a named grant', () => {
        for (const change of [{ shown: COLLEAGUE }, { team: true }, { access: 'none' }, { session: undefined }]) {
            store.clear();
            Object.assign(world, { session: ME, access: 'named', team: false, shown: ME }, change);
            copy.save();
            assert.equal(store.get(CALENDAR_SNAPSHOT), undefined, `kept with ${JSON.stringify(change)}`);
        }
    });

    test('the renderer is offered the copy only for the reader\'s own view', () => {
        copy.save();
        const ask = () => copy.snapshotFor(ME, now.getFullYear(), now.getMonth());
        // EACH ROW STARTS FROM A COPY KNOWN TO BE HELD (test audit, 22 Dec 2026). Asked for a colleague, a rule that
        // called every view the reader's own went on to read the copy AS that colleague's — which deletes it — and
        // every row after it then read "nothing" from a copy that was gone: the rule could be turned into "always
        // yes" with this file green.
        const held = (/** @type {string} */ after) => {
            assert.ok(stored(), `${after}: the member's own copy was deleted`);
            assert.ok(ask(), `${after}: the own view is offered the copy`);
        };
        held('guard, as saved');
        assert.equal(copy.snapshotFor(COLLEAGUE, now.getFullYear(), now.getMonth()), null, 'a colleague\'s calendar');
        held('after a colleague\'s calendar asked');
        store.set(SELECTED_MEMBER, COLLEAGUE);
        assert.equal(ask(), null, 'another name picked on this device');
        store.delete(SELECTED_MEMBER);
        held('with the reader\'s own name picked again');
        store.set(TEAM_VIEW, '1');
        assert.equal(ask(), null, 'Team View saved as open');
        store.delete(TEAM_VIEW);
        held('with Team View no longer saved as open');
        world.team = true;
        assert.equal(ask(), null, 'Team View open');
        world.team = false;
        held('with Team View shut');
        world.access = 'none';
        assert.equal(ask(), null, 'no named grant');
        world.access = 'named';
        held('with the named grant back');
    });

    // D4: a month is stamped with when the SERVER answered it. A page left in memory
    // re-stamped every settled month on every render, so MAX_AGE_MS counted from the last save — and a month
    // last read days ago went on being kept as fresh.
    test('a month is stamped with when the server answered it, never with the render that saved it', () => {
        const answeredAt = Date.now() - 3 * 86_400_000;   // read three days ago, never since
        answered.set(thisMonth, answeredAt);
        copy.save();
        assert.equal(stored().months[thisMonth].savedAt, answeredAt, 'the copy was stamped with the save, not the answer');
        copy.save();   // a later render, the month still not re-read
        assert.equal(stored().months[thisMonth].savedAt, answeredAt, 'a render re-stamped a month nobody re-read');
    });

    test('a month the server has not answered under this grant is not kept', () => {
        answered.clear();
        copy.save();
        assert.equal(stored()?.months?.[thisMonth], undefined, 'kept with no answer to date it by');
    });

    // Gap 2 (data audit): a hidden or manager-only member — a leaver, or a login with no row — has no
    // calendar to paint; their stored copy is deleted rather than drawn before the grant.
    test('the paint before the grant draws nobody hidden or manager-only, and deletes their copy', async () => {
        const { teamMembers } = await import('../roster-data.js');
        const { saveSnapshotMonths } = await import('../calendar-snapshot.js');
        const visible = teamMembers.find(m => !m.hidden && !m.managerOnly);
        const unseen = [teamMembers.find(m => m.hidden), teamMembers.find(m => m.managerOnly)];
        assert.ok(visible && unseen.every(Boolean), 'premise: the roster has a visible, a hidden and a manager-only member');
        const savedDoc = /** @type {any} */ (globalThis).document;
        const CONTAINER_PAGE = domFrom('<div class="container"></div>').document;
        const host = { appendChild: (/** @type {any} */ c) => c };
        /** @type {any} */ (globalThis).document = {
            // A real page answers the selector (test/fake-dom.mjs); `host` records what is appended to it.
            querySelector: (/** @type {string} */ sel) => (CONTAINER_PAGE.querySelector(sel) ? host : null), body: host,
            createElement: () => ({ setAttribute() {}, appendChild: (/** @type {any} */ c) => c, querySelector: () => null, remove() {} }),
        };
        try {
            for (const member of [visible, ...unseen]) {
                const name = /** @type {any} */ (member).name;
                store.clear(); built.length = 0; marked.length = 0;
                Object.assign(world, { session: name, shown: name });
                saveSnapshotMonths(name, { [thisMonth]: [] });
                const painted = copy.paintBeforeGrant();
                if (member === visible) {
                    assert.equal(painted, true, 'guard: a visible member\'s copy is painted');
                    assert.equal(built.length, 1);
                    const [month, year, opts] = built[0];
                    assert.deepEqual([month, year], [now.getMonth(), now.getFullYear()], 'the month the page opens on');
                    assert.equal(opts.member, member, 'drawn for the member signed in');
                    assert.deepEqual([...opts.snapshot], [], 'from their stored copy, which says nothing changed: undefined would draw the live cache');
                    assert.deepEqual(marked, ['rosterSnapshot'], 'the moment they first see their shifts is the App Speed card\'s');
                    // …and only as the reader's OWN view (test audit, 22 Dec 2026; CALENDAR_DATA.md 17): with a
                    // colleague's name picked on this device, or Team View saved as open, the page about to open is
                    // not their calendar, and nothing held this paint to that.
                    for (const [key, value, what] of [[SELECTED_MEMBER, COLLEAGUE, 'a colleague\'s name picked'], [TEAM_VIEW, '1', 'Team View saved as open']]) {
                        built.length = 0;
                        store.set(key, value);
                        assert.equal(copy.paintBeforeGrant(), false, `painted with ${what}`);
                        assert.equal(built.length, 0, `a calendar was drawn with ${what}`);
                        store.delete(key);
                    }
                    assert.equal(copy.paintBeforeGrant(), true, 'guard: with both undone, the copy is painted again');
                } else {
                    assert.equal(painted, false, 'a hidden or manager-only member\'s copy was painted');
                    assert.equal(built.length, 0, 'their calendar was drawn');
                    assert.deepEqual(marked, []);
                    assert.equal(store.get(CALENDAR_SNAPSHOT), undefined, 'and their copy was kept');
                }
            }
        } finally { /** @type {any} */ (globalThis).document = savedDoc; }
    });
});
