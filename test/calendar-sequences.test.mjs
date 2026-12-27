// @lane unit
/**
 * calendar-sequences.test.mjs — the Calendar's access, reads and redraws, driven through thousands of
 * seeded random ORDERS of events, with the rules that must hold whatever the order checked after every
 * event.
 * Run: node --experimental-test-module-mocks scripts/run-tests.mjs test/calendar-sequences.test.mjs
 *
 * The Calendar's regressions have come from its STATE, each one an order of events nobody had written a test for. The unit
 * suites test the orders their authors thought of, and stay the first line (.claude/rules/calendar.md → "A change to the
 * Calendar's state brings a test of the ORDER it could break"); this file tries the orders nobody thought of.
 *
 * WHAT IS REAL AND WHAT IS NOT
 * Real: calendar-access-state.js, calendar-overrides.js, calendar-data-state.js, calendar-redraw.js and the first load
 * (calendar-initial-fetch.js). Not real: Firestore — every read PARKS until the sequence answers it, so answers land in any
 * order; the clocks, which move only on an event; and the page. `calendar-app.js` cannot load outside a browser, so
 * `makePage` below wires the modules the way it does, and each copied line names the line it copies.
 *
 * Some events are deliberately WRONG callers: a read asked for while the Calendar is locked, the way a future edit could
 * misorder the page. And a grant can land on a Calendar that is already open: calendar-access.js grants only from locked
 * today, but calendar-access-state.js promises that every grant is a fresh start, open or shut.
 *
 * THE RULES, CHECKED AFTER EVERY EVENT
 *   1. NOTHING IS READ WHILE LOCKED, from the server or this device's cache (CALENDAR_DATA.md 3).
 *   2. A LOCKED CALENDAR KNOWS NOTHING. Every month is `unknown`, so no grid can be drawn as a roster; a draw made while
 *      locked is checked as it happens.
 *   3. AN ANSWER NOBODY WANTS CHANGES NOTHING. One that lands after the access its read was issued under has gone, or been
 *      replaced by a new grant, leaves the cache, every month's knowledge, access itself and the page as they were
 *      (CALENDAR_DATA.md 20). Rules 2 and 3 together are "no answer from before a lock is ever drawn after the next unlock".
 *   4. A WANTED ANSWER ARRIVES. A month read answered under its own grant makes its month current, and reaches the page:
 *      drawn, held for the gesture or the press, or Team View redrawn. And whenever the Calendar is on screen, holding
 *      access, with nothing held and no read of its month still out, the screen is not empty, not waiting, and not claiming
 *      more than is known. Without this rule, rules 1–3 could all pass by nothing ever happening.
 *   5. NOTHING IS DRAWN MID-GESTURE, NOR INTO TEAM VIEW, by a background repaint — nor Team View under a press on it.
 *   6. WHAT IS HELD IS SETTLED ONCE. Held work always has exactly one tick waiting for it, and the first tick with no
 *      gesture or press live settles everything owed in one draw. No event draws more than a handful of times.
 *   7. A NEW NAME IS NEVER DROPPED. A name picked mid-gesture is held, and saved when the gesture ends.
 *   8. A MONTH IS READ ONCE AT A TIME. A draw joins the read already out for its month — unless the month has been handed
 *      back since that read went out: by Try again, by a stale month released, or by a read of it that failed.
 *   9. AN OLD MONTH IS READ AGAIN ON THE RETURN (CALENDAR_DATA.md 18), the first load still out or not: only that load's own
 *      months wait for it.
 *
 * The page's idea of whether access is held is kept by this file from the events it ran, NOT read from the modules, so a
 * module that miscounts its grants cannot also mislead the check.
 *
 * When the events run out the sequence is wound down — the gesture ended, every tick taken, every read answered, the page's
 * own recovery pressed where it offers one — and THE CALENDAR MUST GO QUIET: nothing still coming after a bounded number of
 * rounds, nothing owed, and a Calendar that holds access showing its month as current.
 *
 * A FAILURE IS A SEED. The message names the seed, the rule, and the events that led to it; run that sequence alone with
 *     CALENDAR_SEQUENCE_SEED=<seed> node --experimental-test-module-mocks scripts/run-tests.mjs test/calendar-sequences.test.mjs
 * A seed is never "flaky": the same seed is the same sequence. Fix the code, not the seed list.
 *
 * THE FIRST LOAD IS ONE OF THE EVENTS. Two sequences in three start it at the first grant, as calendar-app.js does: its cache
 * paint, today's month, the months either side, its deadline, its chip and the chip's retry, and the page coming back into
 * view through its own listener. Its clock is node's mock timers, moved by the 'time passes' event. Its reads are told apart
 * by who issued them (`firstLoad`): a stale one may hand the months to the grant that holds the Calendar now (`standDown`
 * repaints it), and must change nothing else (rule 3).
 *
 * WHAT IT DOES NOT COVER: the documents' gate, the member's stored copy, and the screen itself (the chip is a record of its
 * state, not a drawn header).
 */
import { test, mock } from 'node:test';
import assert from 'node:assert/strict';
import { domFrom } from './fake-dom.mjs';
import { installMemoryStorage } from '../test-fixtures/memory-storage.mjs';

// THE FAKE FIRESTORE: every read parks until the sequence answers it

/** The sequence being run. The fake files each read it is asked for against it. @type {any} */
let page = null;

/**
 * File a read and hand the module the promise it awaits. Rules 1 and 8 are checked HERE, as the read
 * is issued, because that is the moment they are about.
 * @param {'server'|'cache'} kind
 * @param {any[]} args  what `query(…)` was given
 */
function issue(kind, args) {
    const bound = (/** @type {string} */ op) => args.find(a => a?._where?.[0] === 'date' && a._where[1] === op)?._where[2];
    const from = bound('>='), to = bound('<=');
    const read = {
        id: ++page.readCount, kind, from, to, epoch: page.epoch,
        // A MONTH read is a server read of exactly one month: `ensureOverridesCached`. The first load's
        // window spans three, and the cache read is the first load's early paint.
        month: kind === 'server' && from?.slice(0, 7) === to?.slice(0, 7) ? from.slice(0, 7) : null,
        // Issued by the first load (calendar-initial-fetch.js) itself: its synchronous call is on the stack,
        // and no month read is — a render the first load calls reads through `ensureOverridesCached`.
        firstLoad: /calendar-initial-fetch\.js/.test(String(new Error().stack)) && !/ensureOverridesCached/.test(String(new Error().stack)),
        /** @type {(v: any) => void} */ resolve: () => {}, /** @type {(e: any) => void} */ reject: () => {},
    };
    if (!page.open) violation(page, 1, `a ${kind} read of ${from}…${to} was issued while the Calendar was locked`);
    if (read.month && !read.firstLoad) {
        const handedBack = page.handedBack.get(read.month) ?? 0;
        // The first load's own read is one a DRAW waits on, and only while that load holds its months: Team View's week and a
        // bare read may ask beside it, and one a retry has overtaken holds nothing.
        const twin = page.pending.find((/** @type {any} */ r) => r.month === read.month && r.epoch === page.epoch && r.id > handedBack
            && (!r.firstLoad || (page.drawing && overrides._initialFetchInProgress)));
        if (twin) violation(page, 8, `a second read of ${read.month} was started while read ${twin.id} was still out for it`);
    }
    page.pending.push(read);
    return new Promise((resolve, reject) => { read.resolve = resolve; read.reject = reject; });
}

// calendar-overrides.js records here which months this device has read WHOLE (`WHOLE_MONTHS`), which decides whether an answer
// the cache gave may be drawn as the labelled saved copy.
const { store: storage } = installMemoryStorage();

mock.module('../firebase-client.js', {
    namedExports: {
        db: {},
        collection: () => ({}),
        query: (/** @type {any[]} */ ...args) => args,
        where: (/** @type {string} */ f, /** @type {string} */ op, /** @type {any} */ v) => ({ _where: [f, op, v] }),
        getDocs: (/** @type {any[]} */ q) => issue('server', q),
        getDocsFromCache: (/** @type {any[]} */ q) => issue('cache', q),
        COLLECTIONS: { overrides: 'overrides' },
    },
});

/** Kept whole for its live `_initialFetchInProgress`: whether the first load is out. */
const overrides = await import('../calendar-overrides.js');
const {
    rosterOverridesCache, ensureOverridesCached, fetchOverridesForRange, fetchOverridesForRangeFromCache,
    setOverrideAccessLostHandler, hasOverrideAccess, clearFetchedMonth, releaseStaleMonths, setInitialFetchInProgress, firstLoadHolds,
} = overrides;
const { setCalendarAccess, hasCalendarAccess, onCalendarAccess } = await import('../calendar-access-state.js');
const { knowledgeOf, decideDisplay, showsRoster, forget } = await import('../calendar-data-state.js');
const { createRedrawScheduler, GESTURE_POLL_MS } = await import('../calendar-redraw.js');
const { initInitialFetch } = await import('../calendar-initial-fetch.js');
const { setDisplayMonth, setDisplayYear } = await import('../calendar-state.js');
// calendar-app.js: a Calendar that locks is emptied, so what was on screen is not there for the next grant.
onCalendarAccess(({ open }) => { if (!open && page) page.lastDraw = null; });

/** The first load's "today": inside the world's middle month, so its window is the world's three. */
const TODAY = new Date(2026, 11, 15, 12);

// THE WORLD: four months, and how many sequences

/** The months a sequence moves between — a year's end, so a read can straddle it — and one the first load never reads. */
const MONTHS = [[2026, 10], [2026, 11], [2027, 0], [2027, 1]].map(([y, m]) => {
    const key = `${y}-${String(m + 1).padStart(2, '0')}`;
    const last = new Date(y, m + 1, 0).getDate();
    return { y, m, key, first: `${key}-01`, last: `${key}-${String(last).padStart(2, '0')}` };
});
/** The first load's window: its three months in one read. */
const WINDOW = { from: MONTHS[0].first, to: MONTHS[2].last };

const RUNS = 2000;
const FIRST_SEED = 1;
const ONLY = process.env.CALENDAR_SEQUENCE_SEED ? Number(process.env.CALENDAR_SEQUENCE_SEED) : null;

/** A small, fast generator whose sequence is fixed by its seed (mulberry32). @param {number} seed */
function generator(seed) {
    let a = seed >>> 0;
    return () => {
        a = (a + 0x6D2B79F5) >>> 0;
        let t = a;
        t = Math.imul(t ^ (t >>> 15), t | 1);
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

/** What happened across every sequence, so the run can show it was not vacuous. */
const seen = new Map();
const count = (/** @type {string} */ what) => { seen.set(what, (seen.get(what) ?? 0) + 1); };

// THE PAGE: the modules wired as calendar-app.js wires them

/** @param {number} seed */
function makePage(seed) {
    const p = {
        seed, rng: generator(seed), trace: /** @type {string[]} */ ([]), violations: /** @type {string[]} */ ([]),
        // The page's own record of access (see the header): set by the events, never read from a module.
        open: false, epoch: 0, started: false,
        readCount: 0, pending: /** @type {any[]} */ ([]), handedBack: new Map(),
        drawing: false, gesture: false, teamView: false, teamPressed: false, teamOwed: false, shown: 1,
        draws: 0, backgroundDraws: 0, teamDraws: 0, saves: 0, nameDirty: false, lockShown: 0,
        /** What the Calendar's last draw put on screen. @type {{ key: string, display: string }|null} */ lastDraw: null,
        /** What the event just run did, for the trace. */ note: '',
        now: 0, timers: /** @type {{ at: number, fn: () => void }[]} */ ([]),
        /** @type {any} */ redraw: null, /** @type {() => void} */ repaintAfterMonthRead: () => {},
        // THE FIRST LOAD (see the header): whether this sequence runs it, the hold its failure chip gives the page, and
        // the page it sees — a document whose `.calendar-header` exists while the Calendar is on screen, and its listeners.
        withFirstLoad: false, firstLoadRan: false, dismissSyncError: () => {},
        /** @type {any[]} */ chips: [], /** @type {Record<string, Function[]>} */ docListeners: {},
    };
    p.withFirstLoad = p.rng() < 2 / 3;
    p.redraw = createRedrawScheduler({
        gestureLive: () => p.gesture,
        teamViewOn: () => p.teamView,
        teamPressed: () => p.teamPressed,
        drawCalendar: () => draw(p, 'background'),
        drawTeam: () => { p.teamDraws++; if (p.teamPressed) violation(p, 5, 'a background repaint redrew Team View under a press on it'); },
        saveName: () => { p.saves++; p.nameDirty = false; },
        nameApplied: () => {},
        setTimer: (fn, ms) => { p.timers.push({ at: p.now + ms, fn }); },
    });
    // ONE function, as calendar-app.js's `_repaintAfterMonthRead` is one: the month read's waiters are a
    // Set, so a fresh closure per draw would be called once for every draw that joined the read.
    p.repaintAfterMonthRead = () => repaint(p, 'month-read');
    return p;
}

/** Every background repaint goes through the scheduler. One held in Team View is held for a press on it. @param {any} p @param {string} why */
function repaint(p, why) { if (p.redraw.repaint(why) === 'held' && p.teamView) p.teamOwed = true; }

/** The month on screen, which calendar-state.js holds and the first load reads. @param {any} p @param {number} i */
function show(p, i) { p.shown = i; setDisplayMonth(MONTHS[i].m); setDisplayYear(MONTHS[i].y); }

/**
 * `renderCalendar`: draw the month on screen, and pull its read as every render does.
 * @param {any} p @param {'background'|'press'|'first'|'swipe'} source
 */
function draw(p, source) {
    const month = MONTHS[p.shown];
    if (source === 'background') {
        p.backgroundDraws++;
        if (p.gesture) violation(p, 5, 'a background repaint drew the Calendar while a gesture was live');
        if (p.teamView) violation(p, 5, 'a background repaint drew the Calendar into Team View');
    }
    const display = decideDisplay(knowledgeOf(month.key));
    if (!hasCalendarAccess() && showsRoster(display)) violation(p, 2, `a locked Calendar drew ${month.key} as a roster (${display})`);
    p.lastDraw = { key: month.key, display };
    p.draws++;
    // calendar-app.js: "Skipped for a month the first load holds".
    p.drawing = true;
    if (!firstLoadHolds(month.y, month.m)) ensureOverridesCached(month.y, month.m, p.repaintAfterMonthRead);
    p.drawing = false;
}

/** The Calendar's head as a real page holds it: which selectors find the header is the DOM's to say. */
const HEADER_PAGE = domFrom('<div class="calendar-header"></div>').document;

/** The page the first load sees, for this sequence. @param {any} p */
function pageDocument(p) {
    const header = { appendChild: (/** @type {any} */ c) => { c.isConnected = true; p.chips.push(c); return c; } };
    /** @type {any} */ (globalThis).document = {
        hidden: false, activeElement: null, body: null,   // no body: no header watcher, the chip is a record
        getElementById: () => null,
        // A real page answers the selector (test/fake-dom.mjs); the header is there only while the Calendar is.
        querySelector: (/** @type {string} */ sel) => (p.started && !p.teamView && HEADER_PAGE.querySelector(sel) ? header : null),
        createElement: () => ({ className: '', textContent: '', disabled: false, onclick: null, isConnected: false,
            type: '', setAttribute() {}, focus() {}, remove() { this.isConnected = false; } }),
        addEventListener: (/** @type {string} */ evt, /** @type {Function} */ fn) => { (p.docListeners[evt] ??= []).push(fn); },
    };
}

/** How long the boot waits for this device's cache before painting anything (calendar-app.js). */
const CACHE_FIRST_PAINT_MS = 90;

/**
 * `startCalendarWorkspace`: the first load BEFORE the first render, with ONE repaint for both surfaces
 * (`_repaintAfterFirstLoad`), the background repaint for a return (`_repaintAfterMonthRead`) and `handleAccessLost` for a
 * refusal; then the first render, unless this device's cache has painted by the deadline; and only then the surface.
 * @param {any} p
 */
async function startWorkspace(p) {
    if (!p.withFirstLoad) { draw(p, 'first'); p.redraw.reach('surface'); return; }
    p.firstLoadRan = true;
    count('first load started');
    const load = initInitialFetch({
        isTeamViewMode: () => p.teamView,
        draw: () => repaint(p, 'first-load'),
        refetchTeamView: () => teamFetch(p),
        repaint: p.repaintAfterMonthRead,
        authReady: Promise.resolve(),
        onAccessLost: () => { count('access lost by the first load'); lose(p); },
    });
    p.dismissSyncError = load.dismissSyncError;
    const painted = await Promise.race([load.cacheSettled, new Promise(r => setTimeout(r, CACHE_FIRST_PAINT_MS))]);
    count(painted === true ? 'the cache painted first' : 'the first render painted first');
    if (!p.teamView && painted !== true) draw(p, 'first');
    p.redraw.reach('surface');
}

/** The chip on screen, where it can be pressed: an error chip, not "Updating…" or "Retrying…". @param {any} p */
function pressableChip(p) {
    return p.chips.find((/** @type {any} */ c) => c.isConnected && String(c.className).includes('sync-chip-error') && !c.disabled) ?? null;
}

/** Team View's week fetch: the shown week's month, through the SHARED month read (calendar.md → Team Week View). @param {any} p */
function teamFetch(p) {
    p.teamDraws++;
    ensureOverridesCached(MONTHS[p.shown].y, MONTHS[p.shown].m, p.repaintAfterMonthRead);
}

/**
 * Record a broken rule. Collected, not thrown: a throw inside a module's callback is caught and
 * logged by the module, and would surface as a confusing second-hand failure.
 * @param {any} p @param {number} rule @param {string} what
 */
function violation(p, rule, what) { p.violations.push(`rule ${rule}: ${what}`); }

/** Let every answer that has been given run to its end. */
const settle = () => new Promise(resolve => setImmediate(resolve));

/** Everything a stale answer must leave alone (rule 3). @param {any} p */
function observe(p) {
    return JSON.stringify({
        cache: [...rosterOverridesCache].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)),
        known: MONTHS.map(m => knowledgeOf(m.key)),
        open: hasCalendarAccess(),
        draws: p.draws, team: p.teamDraws, lock: p.lockShown, saves: p.saves,
        owed: p.redraw.owed(), timers: p.timers.length, pending: p.pending.length,
    });
}

/** Rows for each month a read covers: two invented colleagues, the read's number in the shift so two
 *  answers for one month differ. @param {any} read */
function rowsFor(read) {
    const rows = [];
    for (const m of MONTHS) {
        if (m.first > read.to || m.last < read.from) continue;
        const date = `${m.key}-${String(1 + ((read.id * 7) % 27)).padStart(2, '0')}`;
        rows.push({ memberName: 'A. Sample', date, type: 'shift', value: `0${read.id % 10}:00-1${read.id % 10}:00`, source: 'manual', note: '', createdAt: { seconds: read.id } });
        if (read.id % 3 === 0) rows.push({ memberName: 'B. Sample', date, type: 'annual_leave', value: 'AL', source: 'manual', note: '', createdAt: { seconds: read.id } });
    }
    return rows;
}

/** @param {any} read @param {string} outcome */
function deliver(read, outcome) {
    const docs = ['ok', 'from-cache', 'hit'].includes(outcome)
        ? rowsFor(read).map((d, i) => ({ id: `r${read.id}-${i}`, data: () => d })) : [];
    const snapshot = { size: docs.length, empty: docs.length === 0, forEach: (/** @type {any} */ f) => docs.forEach(f) };
    if (outcome === 'ok' || outcome === 'from-cache') read.resolve({ ...snapshot, metadata: { fromCache: outcome === 'from-cache' } });
    else if (outcome === 'hit' || outcome === 'empty') read.resolve(snapshot);
    else if (outcome === 'offline') read.reject(Object.assign(new Error('Could not reach Cloud Firestore backend.'), { code: 'unavailable' }));
    else if (outcome === 'refused') read.reject(Object.assign(new Error('Missing or insufficient permissions.'), { code: 'permission-denied' }));
    else read.reject(new Error('Failed to get documents from cache.'));
}

/** The months a read covers may be read again, whatever is still out for them (rule 8). @param {any} p @param {any} read */
function handBack(p, read) { for (const m of MONTHS) if (m.first <= read.to && m.last >= read.from) p.handedBack.set(m.key, p.readCount); }

/**
 * Answer one read, and hold rules 3 and 4 to what it did.
 * @param {any} p @param {any} read @param {string} outcome
 */
async function answer(p, read, outcome) {
    p.pending = p.pending.filter((/** @type {any} */ r) => r !== read);
    const wanted = p.open && read.epoch === p.epoch;
    const what = read.firstLoad ? `first-load ${read.kind === 'cache' ? 'cache' : read.month ? 'month' : 'window'}`
        : read.month ? 'month' : read.kind === 'cache' ? 'cache' : 'window';
    p.note = `read ${read.id} (${read.month ?? (read.kind === 'cache' ? 'cache' : 'window')}${read.firstLoad ? ', first load' : ''}, grant ${read.epoch}) ${outcome}`;
    count(`${wanted ? 'wanted' : 'stale'} ${what} ${outcome}`);
    // A read that FAILS under its own grant hands its months back for a retry, even where another read of one is out — and its
    // repaint can start that retry before this function sees the answer land. So the hand-back is noted first.
    if (wanted && read.kind === 'server' && outcome !== 'ok') handBack(p, read);
    const before = observe(p);
    const drawsBefore = p.draws, teamBefore = p.teamDraws;
    deliver(read, outcome);
    await settle();
    if (!wanted) {
        // THE FIRST LOAD HANDS ITS MONTHS OVER (`standDown`): the grant that holds the Calendar now is drawn
        // again, and that draw may ask for its month. Only the page may move; the cache, what is known,
        // access and the lock card may not.
        const strict = (/** @type {string} */ o) => { const { cache, known, open, lock } = JSON.parse(o); return JSON.stringify({ cache, known, open, lock }); };
        const after = read.firstLoad ? strict(observe(p)) : observe(p);
        if (read.firstLoad && strict(before) !== after) violation(p, 3, `first-load read ${read.id} (${read.from}…${read.to}, issued under grant ${read.epoch}) answered "${outcome}" after its access had gone, and changed the Calendar:\n      before ${strict(before)}\n      after  ${after}`);
        if (read.firstLoad) return;
        if (after !== before) violation(p, 3, `read ${read.id} (${read.from}…${read.to}, issued under grant ${read.epoch}) answered "${outcome}" after its access had gone, and changed the Calendar:\n      before ${before}\n      after  ${after}`);
        return;
    }
    if (read.month && outcome === 'ok') {
        if (knowledgeOf(read.month) !== 'authoritative') violation(p, 4, `read ${read.id} answered for ${read.month} under its own grant, and the month is "${knowledgeOf(read.month)}", not current`);
        // The first load's repaint is the scheduler's 'first-load' (calendar-app.js `_repaintAfterFirstLoad`).
        const reached = p.draws > drawsBefore || p.teamDraws > teamBefore || p.teamOwed || p.redraw.owed().repaint.includes(read.firstLoad ? 'first-load' : 'month-read');
        if (!reached) violation(p, 4, `read ${read.id} answered for ${read.month} under its own grant, and nothing on the page heard`);
    }
}

/** The scheduler's clock moves on one poll. Rule 6 is about what that tick does. @param {any} p */
async function tick(p) {
    p.now += GESTURE_POLL_MS;
    const due = p.timers.filter(t => t.at <= p.now);
    p.timers = p.timers.filter(t => t.at > p.now);
    const owed = p.redraw.owed();
    const owing = owed.name || owed.repaint.length > 0;
    const drawsBefore = p.backgroundDraws, teamBefore = p.teamDraws, teamOwed = p.teamOwed;
    const held = p.gesture || p.teamPressed;
    if (due.length && !held) p.teamOwed = false;
    for (const t of due) t.fn();
    await settle();
    if (!due.length || held) return;
    if (teamOwed && p.teamView && p.teamDraws === teamBefore) violation(p, 6, 'Team View was held for a press, and never redrawn after it');
    const left = p.redraw.owed();
    if (left.name || left.repaint.length) violation(p, 6, `a tick with no gesture live left work owed: ${JSON.stringify(left)}`);
    const expected = owing && !p.teamView ? 1 : 0;
    if (p.backgroundDraws - drawsBefore !== expected) violation(p, 6, `a tick with no gesture live drew ${p.backgroundDraws - drawsBefore} time(s) for ${expected} owed`);
    if (owing) count('held work settled');
}

/** Access granted: `grant()` in calendar-access.js — the one write, then `onEveryGrant`, then `onGranted` once. @param {any} p */
function grant(p) {
    p.open = true; p.epoch++;
    setCalendarAccess(true);
    // onEveryGrant (calendar-app.js): only once the workspace exists; Team View re-reads its week.
    if (p.redraw.reached('workspace')) { if (p.teamView) teamFetch(p); else repaint(p, 'access-returned'); }
    // onGranted, ONCE: the workspace is built and drawn.
    if (!p.started) { p.started = true; p.redraw.reach('workspace'); startWorkspace(p); }
}
/** Access lost: `handleAccessLost` — the one write, then the lock card. @param {any} p */
function lose(p) {
    p.open = false;
    if (hasCalendarAccess()) setCalendarAccess(false);
    p.lockShown++;
}

/** The failure panel's Try again: `retryMonth` in calendar-app.js. @param {any} p */
function tryAgain(p) {
    p.dismissSyncError();
    const key = MONTHS[p.shown].key;
    clearFetchedMonth(key);
    forget(key);
    p.handedBack.set(key, p.readCount);
    draw(p, 'press');
}

/**
 * The events, each with a weight. One that cannot happen now returns false and another is drawn —
 * a press needs a Calendar on screen, a swipe needs one to swipe.
 * @type {[string, number, (p: any) => (boolean|void|Promise<boolean|void>)][]}
 */
const EVENTS = [
    ['grant', 6, grant],
    ['lose', 4, p => { if (!p.open) return false; lose(p); }],
    ['answer', 26, async p => {
        if (!p.pending.length) return false;
        const read = p.pending[Math.floor(p.rng() * p.pending.length)];
        const r = p.rng();
        const outcome = read.kind === 'cache'
            ? (r < 0.5 ? 'hit' : r < 0.75 ? 'empty' : 'miss')
            : (r < 0.55 ? 'ok' : r < 0.70 ? 'from-cache' : r < 0.90 ? 'offline' : 'refused');
        await answer(p, read, outcome);
    }],
    ['tick', 12, tick],
    ['gesture starts', 5, p => {   // the swipe is wired once the first surface is up
        if (p.gesture || p.teamView || !p.open || !p.redraw.reached('surface')) return false;
        p.gesture = true;
    }],
    ['gesture ends', 5, p => {
        if (!p.gesture) return false;
        p.gesture = false;
        // Half the time the swipe commits: the new month is drawn by the swipe itself.
        if (p.rng() < 0.5) { show(p, Math.max(0, Math.min(MONTHS.length - 1, p.shown + (p.rng() < 0.5 ? -1 : 1)))); draw(p, 'swipe'); }
    }],
    ['press', 6, p => {
        if (p.gesture || p.teamView || !p.open || !p.started) return false;
        show(p, (p.shown + 1 + Math.floor(p.rng() * (MONTHS.length - 1))) % MONTHS.length);
        draw(p, 'press');
    }],
    ['name picked', 5, p => {   // the name picker is not on Team View
        if (!p.open || !p.started || p.teamView) return false;
        p.nameDirty = true;
        if (p.redraw.nameChanged() === 'held') count('name held');
    }],
    // The date turning at midnight: `if (hasOverrideAccess()) redraw.repaint('date-turned')`.
    ['date turns', 3, p => { if (!hasOverrideAccess()) return false; repaint(p, 'date-turned'); }],
    ['Team View opens', 3, p => {
        if (p.teamView || p.gesture || !p.open || !p.started) return false;
        p.teamView = true; teamFetch(p);
    }],
    // Leaving Team View draws the Calendar afresh (calendar-redraw.js rule 3).
    ['Team View closes', 3, p => { if (!p.teamView) return false; p.teamView = p.teamPressed = p.teamOwed = false; draw(p, 'press'); }],
    ['Team View pressed', 3, p => { if (!p.teamView || p.teamPressed) return false; p.teamPressed = true; }],
    ['the press ends', 3, p => { if (!p.teamPressed) return false; p.teamPressed = false; }],
    ['Try again', 3, p => {
        // calendar-app.js draws no Try again on a month the first load holds.
        if (!p.open || !p.started || p.teamView || p.gesture || firstLoadHolds(MONTHS[p.shown].y, MONTHS[p.shown].m)) return false;
        const k = knowledgeOf(MONTHS[p.shown].key);
        if (k !== 'error' && k !== 'cached') return false;   // the button is on the failure panel and the saved copy
        count('Try again');
        tryAgain(p);
    }],
    // The page back in view, or ten minutes on: `refreshIfStale` (calendar-initial-fetch.js), whose
    // `repaint` is the scheduler's 'month-read' repaint (calendar-app.js) and whose `refetchTeamView`
    // re-reads the week.
    ['page back in view', 3, p => {
        if (!p.started) return false;
        const released = releaseStaleMonths(0);
        if (!released.length) return false;
        count('months released');
        for (const key of released) p.handedBack.set(key, p.readCount);
        if (p.teamView) teamFetch(p); else p.repaintAfterMonthRead();
    }],
    // THE FIRST LOAD'S OWN EVENTS. Its clock moves (the 800 ms chip, the 10 s deadline, the retry's own
    // limits, the ten-minute check), and its chip is pressed.
    // The page back in view WHILE THE FIRST LOAD IS OUT: its own listener, which repaints from what is held.
    ['page back in view mid-load', 2, async p => {
        if (!p.firstLoadRan || !overrides._initialFetchInProgress) return false;
        count('page back in view mid-load');
        const back = () => { for (const fn of p.docListeners.visibilitychange ?? []) fn(); };
        if (p.teamView || p.gesture || !p.open || p.rng() < 0.5) return back();
        // Or: a month the load never reads is opened and answered, and the phone sleeps for twenty minutes. The clock
        // moves and no timer fires (`setTime`).
        show(p, 3);
        const month = MONTHS[3];
        draw(p, 'press');
        await settle();
        const read = p.pending.find((/** @type {any} */ r) => r.month === month.key && r.epoch === p.epoch);
        if (read) await answer(p, read, 'ok');
        if (knowledgeOf(month.key) !== 'authoritative' || !overrides._initialFetchInProgress) return;
        mock.timers.setTime(Date.now() + 20 * 60_000);
        back();
        await settle();
        count('an old month, back in view mid-load');
        if (!p.pending.some((/** @type {any} */ r) => r.month === month.key && r.epoch === p.epoch)) violation(p, 9, `${month.key}, twenty minutes old, is drawn as current with nothing out to check it`);
    }],
    ['time passes', 3, p => {
        if (!p.firstLoadRan) return false;
        const ms = p.rng() < 0.5 ? 2_000 : 10_000;
        p.note = `${ms / 1000} s`;
        count('time passes');
        // The chip's retry gives its window up at its own time limit.
        for (const r of p.pending) if (r.firstLoad && r.kind === 'server' && !r.month) handBack(p, r);
        mock.timers.tick(ms);
    }],
    ['chip pressed', 3, p => {
        if (p.gesture || p.teamView || !p.open) return false;
        const chip = pressableChip(p);
        if (!chip) return false;
        count('chip pressed');
        chip.onclick();
    }],
    // WRONG CALLERS AS WELL AS RIGHT ONES: the first load's two reads and a bare month read, asked for
    // whether or not the Calendar holds access. Locked, every one must be refused at the source (rule 1).
    ['a read is asked for', 4, p => {
        const r = p.rng();
        if (r < 0.35) fetchOverridesForRangeFromCache(WINDOW.from, WINDOW.to, []);
        else if (r < 0.7) fetchOverridesForRange(WINDOW.from, WINDOW.to).catch(() => {});
        else { const m = MONTHS[Math.floor(p.rng() * MONTHS.length)]; ensureOverridesCached(m.y, m.m, p.repaintAfterMonthRead); }
        if (!p.open) count('read asked for while locked');
    }],
];
const TOTAL_WEIGHT = EVENTS.reduce((sum, [, w]) => sum + w, 0);

/** Draw and run one event that can happen now. @param {any} p */
async function step(p) {
    for (let tries = 0; tries < 8; tries++) {
        let pick = p.rng() * TOTAL_WEIGHT;
        const event = EVENTS.find(([, w]) => (pick -= w) < 0) ?? EVENTS[EVENTS.length - 1];
        const drawsBefore = p.draws + p.teamDraws;
        if ((await event[2](p)) === false) continue;
        await settle();
        p.trace.push(`${event[0]}${p.note ? ` ${p.note}` : ''}${p.open ? '' : ' [locked]'}`);
        p.note = '';
        count(event[0]);
        if (p.draws + p.teamDraws - drawsBefore > 4) violation(p, 6, `one event ("${event[0]}") drew ${p.draws + p.teamDraws - drawsBefore} times`);
        return;
    }
    await tick(p);
    p.trace.push('tick');
}

/** The rules that hold between any two events. @param {any} p */
function checkStanding(p) {
    if (hasCalendarAccess() !== p.open) violation(p, 3, `access is ${hasCalendarAccess() ? 'held' : 'shut'}, where the events that ran leave it ${p.open ? 'held' : 'shut'}`);
    if (!p.open) {
        const known = MONTHS.filter(m => knowledgeOf(m.key) !== 'unknown');
        if (known.length) violation(p, 2, `the Calendar is locked and still knows ${known.map(m => `${m.key} (${knowledgeOf(m.key)})`).join(', ')}`);
    }
    const owed = p.redraw.owed();
    if (p.teamOwed && p.timers.length !== 1) violation(p, 6, 'Team View is held for a press with no tick waiting to settle it');
    if (p.timers.length > 1) violation(p, 6, `${p.timers.length} ticks are waiting where there is one wait`);
    if ((owed.name || owed.repaint.length) && p.timers.length !== 1) violation(p, 6, `work is held (${JSON.stringify(owed)}) with no tick waiting to settle it`);
    if (p.nameDirty && !owed.name) violation(p, 7, 'a name was picked and is neither saved nor held');
    // Rule 4's second half: the screen is never left waiting, nor left claiming more than is known.
    // Asked only where the Calendar is what the reader sees (unlocked, not Team View), nothing is held
    // for a gesture, and no read of the month on screen is still out under this grant — while one is,
    // its answer will repaint, and the screen may lag it. Any read of the first load counts as out for its
    // whole window (its cache paint is a read of all three months), and for no month outside it.
    const key = MONTHS[p.shown].key;
    const quiet = p.open && p.redraw.reached('surface') && !p.teamView && !p.gesture && !owed.name && !owed.repaint.length
        && !p.pending.some((/** @type {any} */ r) => (r.month === key || (r.firstLoad && p.shown < 3)) && r.epoch === p.epoch);
    if (quiet) {
        const k = knowledgeOf(key), shown = p.lastDraw?.display;
        if (!p.lastDraw) violation(p, 4, `the Calendar is open, with nothing out and nothing held, and nothing was drawn since it last locked`);
        else if (p.lastDraw.key !== key) violation(p, 4, `${key} is on screen and was never drawn — the last draw was ${p.lastDraw.key}`);
        else if (k === 'unknown') violation(p, 4, `${key} is on screen, unknown, and nothing is out to answer it — a wait with no end`);
        else if (shown === 'loading') violation(p, 4, `${key} is known "${k}", and the screen still says "Checking this month" with nothing out to change it`);
        else if (k === 'authoritative' && shown !== 'render') violation(p, 4, `${key} is known current, and is drawn as "${shown}"`);
        else if (shown === 'render' && k !== 'authoritative') violation(p, 4, `${key} is drawn as current and is only known "${k}" — a failed check left it looking current (F1)`);
        // A labelled copy shown as the failure panel, or the other way round, is allowed: both say the
        // month is not current, and both offer Try again.
    }
}

/** Stop a sequence that has broken a rule, saying how to replay it. @param {any} p */
function report(p) {
    if (!p.violations.length) return;
    assert.fail(`seed ${p.seed} broke ${p.violations.length === 1 ? 'a rule' : `${p.violations.length} rules`}:\n  ${p.violations.join('\n  ')}\n`
        + `  after: ${(ONLY !== null ? p.trace : p.trace.slice(-25)).join(' → ')}\n`
        + `  replay it: CALENDAR_SEQUENCE_SEED=${p.seed} node --experimental-test-module-mocks scripts/run-tests.mjs test/calendar-sequences.test.mjs`);
}

/**
 * Wind the sequence down and hold it to the closing rules: it goes quiet, nothing is owed, and a
 * Calendar that holds access shows its month as current. The recovery the page offers is pressed
 * where it offers one, because that recovery is part of what must work.
 * @param {any} p
 */
async function windDown(p) {
    p.gesture = false;
    mock.timers.tick(CACHE_FIRST_PAINT_MS); await settle();   // a boot still waiting for the cache stops waiting
    if (p.teamView) { p.teamView = p.teamPressed = p.teamOwed = false; draw(p, 'press'); await settle(); }
    for (let round = 0; round < 25; round++) {
        while (p.timers.length) await tick(p);
        while (p.pending.length) await answer(p, p.pending[0], p.pending[0].kind === 'cache' ? 'hit' : 'ok');
        if (p.timers.length || p.pending.length) continue;
        const k = knowledgeOf(MONTHS[p.shown].key);
        if (p.open && p.started && (k === 'error' || k === 'cached')) { tryAgain(p); await settle(); continue; }
        if (p.open && p.started && k !== 'authoritative') violation(p, 4, `wound down holding access, with ${MONTHS[p.shown].key} left "${k}" and nothing out to change it`);
        if (p.nameDirty) violation(p, 7, 'wound down with a picked name never saved');
        const owed = p.redraw.owed();
        if (owed.name || owed.repaint.length) violation(p, 6, `wound down still owing ${JSON.stringify(owed)}`);
        if (p.open && p.started && k === 'authoritative') count('wound down current');
        return;
    }
    violation(p, 6, 'the Calendar never went quiet: reads or ticks were still coming after 25 rounds');
}

/** @param {number} seed */
async function runSequence(seed) {
    // Each sequence starts as a freshly loaded page does — locked, nothing known, nothing cached. The
    // modules keep their state at module level, so it is put back by hand. (The previous sequence was
    // wound down, so no read of its is still out to land in this one.)
    if (hasCalendarAccess()) setCalendarAccess(false);
    rosterOverridesCache.clear();
    forget();
    storage.clear();
    setInitialFetchInProgress(false);
    // The first load's clock: fresh for every sequence, so no timer of an earlier one can fire in it.
    mock.timers.reset();
    mock.timers.enable({ apis: ['setTimeout', 'setInterval', 'Date'], now: TODAY });
    setDisplayMonth(TODAY.getMonth()); setDisplayYear(TODAY.getFullYear());
    const p = page = makePage(seed);
    pageDocument(p);
    // `setOverrideAccessLostHandler(handleAccessLost)`: a month read refused because access has gone
    // has already shut it (the one write) by the time this runs; the page puts the card up.
    setOverrideAccessLostHandler(() => { count('access lost by a refused read'); p.open = false; p.lockShown++; });
    const length = 30 + Math.floor(p.rng() * 50);
    for (let i = 0; i < length; i++) {
        await step(p);
        checkStanding(p);
        report(p);
    }
    await windDown(p);
    checkStanding(p);
    report(p);
}

test('the Calendar keeps its nine rules through thousands of random orders of its events', async (t) => {
    // The modules log a failed read. Any OTHER error they log — a listener that threw, a repaint that threw — is a fault, and
    // fails the run. Node 24, CI's runtime, writes its own warnings through console.error too: only the two KINDS this file
    // earns (module mocking is experimental, `namedExports` deprecated) pass through, to the real console.
    const unexpected = [];
    const restore = [console.error, console.warn];
    const nodeWarning = new RegExp(`^\\(node:${process.pid}\\) (?:Experimental|Deprecation)Warning: `);
    console.error = (/** @type {any[]} */ ...args) => {
        if (nodeWarning.test(String(args[0]))) { restore[0](...args); return; }
        const expected = ['[Firestore] Failed to fetch overrides for', '[Firestore] Initial override fetch failed', '[Firestore] Retry failed:'];
        if (!expected.some(e => String(args[0]).startsWith(e))) unexpected.push(args.map(String).join(' '));
    };
    console.warn = (/** @type {any[]} */ ...args) => { unexpected.push(args.map(String).join(' ')); };
    try {
        const seeds = ONLY !== null ? [ONLY] : Array.from({ length: RUNS }, (_, i) => FIRST_SEED + i);
        for (const seed of seeds) {
            await runSequence(seed);
            assert.deepEqual(unexpected, [], `seed ${seed}: a module logged an error nobody expected`);
        }
    } finally {
        [console.error, console.warn] = restore;
        setCalendarAccess(false);
        mock.timers.reset();
    }
    t.diagnostic([...seen].sort(([a], [b]) => (a < b ? -1 : 1)).map(([k, v]) => `${k}: ${v}`).join(' · '));
    if (ONLY !== null) return;

    // NOT VACUOUS. Every rule above is about something that has to HAPPEN for the rule to be tested. Floors, not exact counts:
    // the seeds may change, and these only have to show each case is still reached.
    for (const what of [
        'stale month ok', 'stale month refused', 'stale month offline', 'stale month from-cache',
        'stale window ok', 'stale cache hit',
        'wanted month ok', 'wanted month offline', 'wanted month from-cache', 'wanted window ok', 'wanted cache hit',
        'access lost by a refused read', 'held work settled', 'name held', 'Try again', 'months released',
        'read asked for while locked', 'wound down current',
        'first load started', 'wanted first-load month ok', 'wanted first-load month offline', 'wanted first-load cache hit',
        'stale first-load month ok', 'stale first-load cache hit', 'time passes', 'chip pressed', 'wanted first-load window ok',
        'the cache painted first', 'the first render painted first', 'Team View pressed',
        'access lost by the first load', 'page back in view mid-load', 'an old month, back in view mid-load',
    ]) {
        assert.ok((seen.get(what) ?? 0) >= 20, `"${what}" happened ${seen.get(what) ?? 0} time(s) across ${RUNS} sequences — too rarely for the rules about it to be tested`);
    }
});
