// @lane unit
// link-designer-generator-targets.test.mjs — the generator card's target table and its saved staffing setups,
// driven through the REAL module: its listeners, its state and the sentences it writes.
//
// Until Nov 2026 this module had no unit test, because it imports the Firebase client, and every
// defect the whole-app review found in it was a SEQUENCE — two keystrokes, a setup changed between
// two reads, a press during a write that cannot finish — which neither the pure rules it renders
// (`link-designer-target-sets.test.mjs`) nor a one-edit e2e could reach. Three imports are replaced, so this
// file needs module mocks (the test:unit lane): the Firebase client by a small in-memory server that
// records every write and runs the real setups store's transactions, the overlay's dialogs by
// scripted answers, and the select sheet by nothing. The DOM is plain objects that keep their
// listeners, so a test fires the events a designer would.
import { test, describe, mock, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { domFrom } from './fake-dom.mjs';

// ── localStorage, for `ls.js` (each design's working table is remembered there) ────────────────────
const stored = new Map();
globalThis.localStorage = /** @type {any} */ ({
    getItem: (/** @type {string} */ k) => (stored.has(k) ? stored.get(k) : null),
    setItem: (/** @type {string} */ k, /** @type {string} */ v) => { stored.set(k, String(v)); },
    removeItem: (/** @type {string} */ k) => { stored.delete(k); },
});

// ── the DOM: one stand-in per id, keeping its listeners ───────────────────────────────────────────
/** @type {Map<string, any>} */
let els = new Map();
function el(/** @type {string} */ id) {
    if (!els.has(id)) {
        /** @type {Record<string, Function[]>} */ const listeners = {};
        // The classes KEPT, not discarded: a total over the link's lines is said by a class alone (`gen-total-over`).
        /** @type {Set<string>} */ const classes = new Set();
        const put = (/** @type {string} */ name, /** @type {boolean} */ on) => { if (on) classes.add(name); else classes.delete(name); };
        els.set(id, {
            id, value: '', max: '', hidden: false, disabled: false, textContent: '', innerHTML: '', className: '',
            dataset: {}, listeners,
            classList: { toggle: (/** @type {string} */ name, /** @type {boolean} */ on = !classes.has(name)) => put(name, on),
                add: (/** @type {string} */ name) => put(name, true), remove: (/** @type {string} */ name) => put(name, false),
                contains: (/** @type {string} */ name) => classes.has(name) },
            addEventListener(/** @type {string} */ type, /** @type {Function} */ fn) { (listeners[type] ||= []).push(fn); },
            setAttribute() {}, closest() { return null; }, querySelector() { return null; }, querySelectorAll() { return []; },
        });
    }
    return els.get(id);
}
globalThis.document = /** @type {any} */ ({ getElementById: el, querySelectorAll: () => [] });
/** Fire an event at an element, awaiting each listener the way the browser would not need to. */
async function fire(/** @type {string} */ id, /** @type {string} */ type, event = {}) {
    for (const fn of el(id).listeners[type] ?? []) await fn(event);
}
/** A count box in the table, as the delegated listeners on the tbody receive it. */
function countBox(/** @type {number} */ slot, /** @type {string} */ cls, /** @type {string} */ value) {
    return {
        value, dataset: { slot: String(slot), class: cls }, classList: { toggle() {} },
        closest(/** @type {string} */ sel) { return sel === '.gen-slot-count' ? this : null; },
    };
}
/** A row's time select, as the delegated change listener receives it. */
const timeSelect = (/** @type {number} */ slot, /** @type {string} */ value) => ({
    value, dataset: { slot: String(slot) },
    closest(/** @type {string} */ sel) { return sel === '.gen-slot-time' ? this : null; },
});
/** A row's remove button, drawn in a real DOM (test/fake-dom.mjs) so `closest` answers as a browser's does. */
const removeButton = (/** @type {number} */ slot) => /** @type {Element} */ (domFrom(
    `<table><tbody><tr><td><button class="gen-remove-btn" data-slot="${slot}" type="button"></button></td></tr></tbody></table>`,
).document.querySelector('.gen-remove-btn'));
/** Let the queued promise chains (a list read, a save) run to the end. */
const settle = () => new Promise(r => setImmediate(r));

// ── the server: the setups collection, every write that reached it, and how it misbehaves ──────────
const server = {
    /** @type {Map<string, any>} */ sets: new Map(),
    clock: 1,
    /** @type {Array<{op: string, id?: string, payload?: any}>} */ writes: [],
    /** `addDoc` never settles — the SDK's behaviour offline, where it resolves only on the server's ack. */
    hangAdd: false,
    /** @type {any} an error every transaction throws */ txFails: null,
    /** @type {Promise<void>|null} a write is HELD here until the test releases it — a slow connection */ gate: null,
    /** `getDocs` fails, as a list read on a dropped connection does */ readFails: false,
};
const stamp = () => { const n = ++server.clock; return { toMillis: () => n }; };
const SIEXAMPLE = { name: 'Winter', createdBy: 'S. Siexample', updatedBy: 'S. Siexample', spareLines: 5,
    slots: [{ time: '06:20-14:20', weekday: 3, sat: 2, sun: 1 }, { time: '15:25-23:55', weekday: 3, sat: 2, sun: 1 }] };
const MINE = { name: 'Spring', createdBy: 'M. Roexample', updatedBy: 'M. Roexample', spareLines: 4,
    slots: [{ time: '07:15-15:45', weekday: 2, sat: 1, sun: 1 }] };

mock.module('../firebase-client.js', { namedExports: {
    db: {},
    COLLECTIONS: { linkTargetSets: 'linkTargetSets' },
    collection: () => ({ path: 'linkTargetSets' }),
    doc: (/** @type {any} */ _db, /** @type {string} */ _path, /** @type {string} */ id) => ({ id }),
    serverTimestamp: () => 'SERVER_TS',
    getDocs: async () => server.readFails ? Promise.reject(new Error('read failed')) : ({
        forEach: (/** @type {Function} */ fn) => { for (const [id, data] of server.sets) fn({ id, data: () => data }); },
    }),
    addDoc: (/** @type {any} */ _col, /** @type {any} */ payload) => {
        server.writes.push({ op: 'add', payload });
        if (server.hangAdd) return new Promise(() => {});
        const id = `new-${server.writes.length}`;
        return Promise.resolve(server.gate).then(() => {
            server.sets.set(id, { ...payload, updatedAt: stamp() });
            return { id };
        });
    },
    runTransaction: async (/** @type {any} */ _db, /** @type {Function} */ fn) => {
        await server.gate;
        if (server.txFails) throw server.txFails;
        /** @type {Function[]} */ const commit = [];
        await fn({
            get: async (/** @type {any} */ ref) => ({ exists: () => server.sets.has(ref.id), data: () => server.sets.get(ref.id) }),
            set: (/** @type {any} */ ref, /** @type {any} */ payload) => commit.push(() => {
                server.writes.push({ op: 'set', id: ref.id, payload });
                server.sets.set(ref.id, { ...payload, updatedAt: stamp() });
            }),
            delete: (/** @type {any} */ ref) => commit.push(() => {
                server.writes.push({ op: 'delete', id: ref.id });
                server.sets.delete(ref.id);
            }),
        });
        for (const c of commit) c();
    },
    writeWithClaimRetry: (/** @type {Function} */ fn) => fn(),
} });

/** What the dialogs answer, and what they were asked. `promptAt`, when set, answers a prompt with a
 *  promise the test resolves itself — a name the designer is still typing. */
const dialogs = { confirm: true, /** @type {string|null} */ prompt: null, /** @type {string[]} */ asked: [], prompted: 0,
    /** @type {null | (() => Promise<string|null>)} */ promptAt: null };
mock.module('../overlay.js', { namedExports: {
    confirmDialog: async (/** @type {any} */ o) => { dialogs.asked.push(o.message); return dialogs.confirm; },
    promptDialog: () => { dialogs.prompted++; return dialogs.promptAt ? dialogs.promptAt() : Promise.resolve(dialogs.prompt); },
    createLightbox: () => ({}),
} });
mock.module('../select-sheet.js', { namedExports: { enhanceSelect: () => {} } });

const { createTargetPanel, customShiftRefusal } = await import('../link-designer-generator-targets.js');

/** A fresh card for M. Roexample (not the admin), with the setups list read and on screen. */
async function openCard() {
    els = new Map();
    el('genSpareLines').max = '25';
    const panel = createTargetPanel({
        getActiveDesignId: () => 'd1', currentUser: 'M. Roexample', isAdmin: false,
        sessionReady: Promise.resolve(), buildShiftOptions: () => '', defaultSlotTime: '06:20-14:20',
    });
    await settle();
    return panel;
}
/** Pick a setup in the picker, as the select's change does. */
async function pick(/** @type {string} */ id) {
    el('genSetSelect').value = id;
    await fire('genSetSelect', 'change');
}
const hint = () => String(el('genSetHint').textContent);
/** The table as this device remembers it. */
const remembered = () => JSON.parse(stored.get('myb_links_gen_d1') ?? 'null');

beforeEach(() => {
    stored.clear();
    server.sets = new Map([['W', { ...SIEXAMPLE, updatedAt: stamp() }], ['S', { ...MINE, updatedAt: stamp() }]]);
    server.writes = []; server.hangAdd = false; server.txFails = null; server.gate = null; server.readFails = false;
    dialogs.confirm = true; dialogs.prompt = null; dialogs.asked = []; dialogs.prompted = 0; dialogs.promptAt = null;
});

// ── WHERE THE TABLE IS, relative to the setup it came from (whole-app review, Nov 2026) ─────────────
describe('the sets row says where the table is relative to the setup', () => {
    test('a second edit after Use setup still reads as changed — not as never loaded', async () => {
        // Each edit refreshed the row and THEN cleared the setup's id with the name, so the first
        // keystroke read "You have changed the table since loading it" and the second "Press Use
        // setup to bring these shift times into the table", offering to load it over the work.
        await openCard();
        await pick('W');
        await fire('genSetLoadBtn', 'click');
        assert.match(hint(), /still matches it/);
        await fire('genSlotRows', 'input', { target: countBox(0, 'weekday', '7') });
        assert.match(hint(), /You have changed the table since loading it/, 'first edit');
        await fire('genSlotRows', 'input', { target: countBox(0, 'weekday', '72') });
        assert.match(hint(), /You have changed the table since loading it/, 'second edit');
        assert.doesNotMatch(hint(), /Press Use setup/);
        await fire('genSpareLines', 'input', { target: Object.assign(el('genSpareLines'), { value: '6' }) });
        assert.match(hint(), /You have changed the table since loading it/, 'an edit of another kind');
        // The NAME still drops on an edit (header rule 2): the note must not call this the setup.
        assert.equal(remembered().setName, '');
        assert.equal(remembered().setId, 'W', 'the setup it came from is remembered with the table');
    });

    test('typed back to the setup\'s own numbers, it matches again', async () => {
        await openCard();
        await pick('W');
        await fire('genSetLoadBtn', 'click');
        await fire('genSlotRows', 'input', { target: countBox(0, 'weekday', '7') });
        await fire('genSlotRows', 'input', { target: countBox(0, 'weekday', '3') });
        assert.match(hint(), /still matches it/);
    });

    test('"still matches" is asked of the setup as it stands now, not of the copy taken at load', async () => {
        // The owner overwrote the setup; this page re-read the list. The table was untouched here,
        // so "you have changed the table" would be false too — and would offer Save changes, pushing
        // the old numbers over the new. Use setup is the true next step.
        const panel = await openCard();
        await pick('W');
        await fire('genSetLoadBtn', 'click');
        assert.match(hint(), /still matches it/, 'premise: loaded and matching');
        server.sets.set('W', { ...SIEXAMPLE, slots: [{ time: '06:20-14:20', weekday: 9, sat: 9, sun: 9 }], updatedAt: stamp() });
        await fire('genSetRetryBtn', 'click');
        await settle();
        await pick('W');
        assert.doesNotMatch(hint(), /still matches/, `the table is ${JSON.stringify(panel.getTable().slots)}`);
        assert.doesNotMatch(hint(), /You have changed the table/);
        assert.match(hint(), /Press Use setup/);
        dialogs.asked = [];
        await fire('genSetLoadBtn', 'click');
        assert.deepEqual(dialogs.asked, [], 'nothing was changed here, so Use setup does not ask');
        assert.deepEqual(panel.getTable().slots, [{ time: '06:20-14:20', weekday: 9, sat: 9, sun: 9 }]);
        assert.match(hint(), /still matches it/);
    });

    test('deleting the setup the table came from stops the row and the stored stamp naming it', async () => {
        await openCard();
        await pick('S');
        await fire('genSetLoadBtn', 'click');
        await fire('genSlotRows', 'input', { target: countBox(0, 'weekday', '5') });
        assert.equal(remembered().setId, 'S', 'premise: the edited table remembers its setup');
        await fire('genSetDeleteBtn', 'click');
        assert.deepEqual(server.writes.map(w => w.op), ['delete']);
        assert.equal(remembered().setId, '', 'a deleted setup is no longer where the table came from');
        assert.equal(remembered().setName, '');
    });
});

// ── A SETUP WRITE THAT CANNOT FINISH (whole-app review, Nov 2026) ───────────────────────────────────
// Firestore settles `addDoc` only when the server acknowledges it, so offline the Save as new press
// went quiet — no setup, no message — and a second press passed the duplicate-name check against the
// unchanged list and queued a second setup of the same name. The two transaction paths do fail
// offline, and said "check you're signed in", which names the wrong cause.
describe('a setup write that cannot finish', () => {
    /** Navigator's own answer, which Node does not give: undefined reads as online. */
    const setOnline = (/** @type {boolean|undefined} */ on) =>
        Object.defineProperty(globalThis.navigator, 'onLine', { value: on, configurable: true });
    beforeEach(() => setOnline(undefined));

    test('offline, Save as new says so before asking for a name, and writes nothing', async () => {
        await openCard();
        setOnline(false);
        dialogs.prompt = 'Summer';
        await fire('genSetSaveAsBtn', 'click');
        assert.equal(dialogs.prompted, 0, 'no name is asked for a save that cannot happen');
        assert.deepEqual(server.writes, []);
        assert.match(hint(), /offline/i);
        assert.doesNotMatch(hint(), /signed in/);
    });

    test('a second press while a save is on its way starts no second setup', async () => {
        const panel = await openCard();
        await pick('S');   // M. Roexample's own, so Use setup, Save changes and Delete are all on offer
        for (const id of ['genSetLoadBtn', 'genSetSaveBtn', 'genSetDeleteBtn', 'genSetSaveAsBtn']) {
            assert.equal(el(id).disabled, false, `premise: ${id} is on offer before the write`);
        }
        server.hangAdd = true;
        dialogs.prompt = 'Summer';
        void el('genSetSaveAsBtn').listeners.click[0]();   // never settles, as offline
        await settle();
        assert.equal(server.writes.length, 1, 'premise: the first write is on its way');
        assert.match(hint(), /Saving “Summer”/, 'the press says what it is doing');
        for (const id of ['genSetLoadBtn', 'genSetSaveBtn', 'genSetDeleteBtn', 'genSetSaveAsBtn']) {
            assert.equal(el(id).disabled, true, `${id} is held while the write is on its way`);
        }
        // A count typed meanwhile re-asks the row's question; the write keeps its own line.
        await fire('genSlotRows', 'input', { target: countBox(0, 'sun', '2') });
        assert.match(hint(), /Saving “Summer”/, 'an edit during the write does not paint over what it is doing');
        const table = JSON.stringify(panel.getTable());
        void el('genSetSaveAsBtn').listeners.click[0]();
        await el('genSetDeleteBtn').listeners.click[0]();
        await el('genSetSaveBtn').listeners.click[0]();
        await el('genSetLoadBtn').listeners.click[0]();
        await settle();
        assert.equal(dialogs.prompted, 1, 'a press during the write asks for no second name');
        assert.deepEqual(dialogs.asked, [], 'and Delete or Save changes asks nothing');
        assert.equal(server.writes.length, 1, 'and nothing else is written');
        assert.equal(JSON.stringify(panel.getTable()), table, 'nor does Use setup replace the table being saved');
    });

    test('no write starts while another is on its way, even from a name asked for before it began', async () => {
        // Two presses, each waiting for a name before either write began; the answers come one after
        // the other, the second while the first write is on its way.
        await openCard();
        server.hangAdd = true;
        /** @type {Function[]} */ const answer = [];
        dialogs.promptAt = () => new Promise(r => answer.push(r));
        const press = el('genSetSaveAsBtn').listeners.click[0];
        void press(); void press();
        await settle();
        assert.equal(answer.length, 2, 'premise: both presses are waiting for a name');
        answer[0]('Summer');
        await settle();
        assert.equal(server.writes.length, 1, 'premise: the first write is on its way');
        answer[1]('Autumn');
        await settle();
        assert.equal(server.writes.length, 1, 'the second name, answered during the write, starts nothing');
    });

    test('offline, Save changes and Delete say so before asking anything, and write nothing', async () => {
        await openCard();
        await pick('S');
        setOnline(false);
        await fire('genSetSaveBtn', 'click');
        assert.match(hint(), /offline — overwriting “Spring”/);
        await fire('genSetDeleteBtn', 'click');
        assert.match(hint(), /offline — deleting “Spring”/);
        assert.deepEqual(dialogs.asked, [], 'no confirm is shown for a write that cannot happen');
        assert.deepEqual(server.writes, []);
    });

    test('an offline failure of Save changes or Delete names the connection, not the sign-in', async () => {
        await openCard();
        server.txFails = Object.assign(new Error('Failed to get document because the client is offline.'), { code: 'unavailable' });
        await pick('S');
        await fire('genSetSaveBtn', 'click');
        assert.match(hint(), /offline/i, 'Save changes');
        assert.doesNotMatch(hint(), /signed in/);
        assert.equal(el('genSetSaveBtn').disabled, false, 'the buttons are released once the write has failed');
        await fire('genSetDeleteBtn', 'click');
        assert.match(hint(), /offline/i, 'Delete');
        assert.doesNotMatch(hint(), /signed in/);
        assert.deepEqual(server.writes, []);
    });

    test('Save changes on a setup deleted meanwhile says deleted, not changed', async () => {
        await openCard();
        await pick('S');
        server.sets.delete('S');
        await fire('genSetSaveBtn', 'click');
        assert.match(hint(), /“Spring” was deleted/);
        assert.doesNotMatch(hint(), /changed by someone else/);
        assert.deepEqual(server.writes, [], 'and nothing recreated it');
    });
});

// ── THE BOX SHOWS WHAT THE TABLE HOLDS (whole-app review, Nov 2026) ─────────────────────────────────
// The handlers keep a whole, non-negative count and cap the cover weeks, and left the typed text in
// the box: 99 cover weeks on screen over a table holding 25, -3 or 2.7 over 0 or 2. Written back when
// the typing ends (`change`), so the box never fights a keystroke (`input` leaves it alone).
describe('a number box shows what the table holds once the typing is over', () => {
    test('cover weeks over the cap', async () => {
        const panel = await openCard();
        const box = Object.assign(el('genSpareLines'), { value: '99' });
        await fire('genSpareLines', 'input', { target: box });
        assert.equal(panel.getTable().spareLines, 25, 'premise: the table holds the capped figure');
        assert.equal(box.value, '99', 'while typing, the box is left alone');
        await fire('genSpareLines', 'change', { target: box });
        assert.equal(box.value, '25');
    });

    test('a negative or a fractional headcount', async () => {
        const panel = await openCard();
        for (const [typed, held] of [['-3', '0'], ['2.7', '2']]) {
            const box = countBox(0, 'sat', typed);
            await fire('genSlotRows', 'input', { target: box });
            assert.equal(String(panel.getTable().slots[0].sat), held, `premise: ${typed} is held as ${held}`);
            assert.equal(box.value, typed, 'while typing, the box is left alone');
            await fire('genSlotRows', 'change', { target: box });
            assert.equal(box.value, held, `${typed} is shown as ${held}`);
        }
    });
});

// ── A CUSTOM… TIME THE PROMPT REFUSES SAYS WHY (17 Nov 2026) ─────────────────────────────────────────
// The grid's Custom… explained a refused time from the start; the generator's closed exactly as Cancel did, so
// "0930-1730" — a phone keypad has no colon — vanished with nothing said. One sentence serves both now.
describe('a Custom… shift time in the table', () => {
    test('a refused time says why on the card and changes nothing; an accepted one clears it; Cancel says nothing', async () => {
        const panel = await openCard();
        const before = JSON.stringify(panel.getTable().slots);
        dialogs.prompt = '0930-1730';
        await fire('genSlotRows', 'change', { target: timeSelect(0, '__custom__') });
        assert.equal(el('genError').textContent, customShiftRefusal('0930-1730'));
        assert.match(String(el('genError').textContent), /^“0930-1730” wasn’t used — /);
        assert.equal(JSON.stringify(panel.getTable().slots), before, 'nothing was applied');

        dialogs.prompt = '09:30-17:30';
        await fire('genSlotRows', 'change', { target: timeSelect(0, '__custom__') });
        assert.equal(panel.getTable().slots[0].time, '09:30-17:30');
        assert.equal(el('genError').textContent, '', 'the refusal is answered, so it goes');

        dialogs.prompt = null;   // Cancel
        await fire('genSlotRows', 'change', { target: timeSelect(0, '__custom__') });
        assert.equal(el('genError').textContent, '', 'a cancel explains nothing');
        assert.equal(panel.getTable().slots[0].time, '09:30-17:30');
    });

    test('an accepted time clears only its own refusal, never a refusal from Build', async () => {
        await openCard();
        const built = 'Can\'t generate — these targets leave no room for rest days.';
        el('genError').textContent = built;
        dialogs.prompt = '07:00-15:00';
        await fire('genSlotRows', 'change', { target: timeSelect(0, '__custom__') });
        assert.equal(el('genError').textContent, built);
    });
});

// ── ONE TABLE PER DESIGN AND PER PROPOSAL, and the table follows the working copy to a new key ──────────
describe('each working copy keeps its own table', () => {
    /** A card whose active id the test moves, as the coordinator's does. @param {{ id: string|null }} active */
    async function openFor(active) {
        els = new Map();
        el('genSpareLines').max = '25';
        const panel = createTargetPanel({ getActiveDesignId: () => active.id, currentUser: 'M. Roexample', isAdmin: false,
            sessionReady: Promise.resolve(), buildShiftOptions: () => '', defaultSlotTime: '06:20-14:20' });
        await settle();
        return panel;
    }
    const spareOf = (/** @type {string} */ key) => JSON.parse(stored.get(key) || 'null')?.spareLines;

    test('a proposal\'s tuning is stored under the proposal, never under the key a new design starts from', async () => {
        const active = { id: /** @type {string|null} */ ('proposal-v6') };
        await openFor(active);
        await fire('genSpareLines', 'input', { target: Object.assign(el('genSpareLines'), { value: '9' }) });
        assert.equal(spareOf('myb_links_gen_proposal-v6'), 9);
        assert.equal(stored.get('myb_links_gen_unsaved'), undefined, 'the unsaved key — every proposal\'s, once — is untouched');
    });

    test('a build on a proposal brings its table to the new unsaved design; a first save moves it onto the new id', async () => {
        const active = { id: /** @type {string|null} */ ('proposal-v6') };
        stored.set('myb_links_gen_unsaved', JSON.stringify({ slots: [], spareLines: 3 }));   // left by another session
        const panel = await openFor(active);
        await fire('genSpareLines', 'input', { target: Object.assign(el('genSpareLines'), { value: '9' }) });
        active.id = null;                 // built as a new design
        panel.adopt('proposal-v6');
        assert.equal(spareOf('myb_links_gen_unsaved'), 9, 'the table built from, not the other session\'s');
        assert.equal(spareOf('myb_links_gen_proposal-v6'), 9, 'and the proposal keeps its own');
        active.id = 'd7';                 // its first save
        panel.adopt(null);
        assert.equal(spareOf('myb_links_gen_d7'), 9);
        assert.equal(stored.get('myb_links_gen_unsaved'), '', 'moved, not copied');
    });

    test('a proposal with no table of its own clears the key it hands over, so no other table shows', async () => {
        const active = { id: /** @type {string|null} */ ('proposal-lc') };
        stored.set('myb_links_gen_unsaved', JSON.stringify({ slots: [], spareLines: 3 }));
        const panel = await openFor(active);
        active.id = null;
        panel.adopt('proposal-lc');
        assert.equal(stored.get('myb_links_gen_unsaved'), '');
    });
});

// ── A SAVE THAT LANDS LATE (generator audit, 16 Dec 2026) ───────────────────────────────────────────
// Nothing holds the picker or the table while a setup write is out, so by the time it lands the table on
// screen can be edited — or be another design's altogether. What the landing may claim is about the table
// AS SENT, from the design it was sent from.
describe('a setup save that lands after the table has moved on', () => {
    /** Hold every write until the returned function is called. */
    const hold = () => { /** @type {() => void} */ let release = () => {}; server.gate = new Promise(r => { release = r; }); return release; };

    test('another design opened meanwhile is not stamped with the setup, and its row does not say "changed"', async () => {
        const active = { id: 'd1' };
        const tuned = { slots: [{ time: '09:00-17:00', weekday: 9, sat: 1, sun: 0 }], spareLines: 3,
            source: 'default', ver: 'x', setName: '', setId: '' };
        els = new Map();
        el('genSpareLines').max = '25';
        const panel = createTargetPanel({ getActiveDesignId: () => active.id, currentUser: 'M. Roexample', isAdmin: false,
            sessionReady: Promise.resolve(), buildShiftOptions: () => '', defaultSlotTime: '06:20-14:20' });
        await settle();
        await pick('S');
        await fire('genSetLoadBtn', 'click');
        await fire('genSlotRows', 'input', { target: countBox(0, 'weekday', '7') });
        const sent = JSON.stringify(panel.getTable());
        const release = hold();
        const saving = fire('genSetSaveBtn', 'click');
        await settle();
        // Meanwhile: design d2, whose table this device remembers, untouched by anyone.
        stored.set('myb_links_gen_d2', JSON.stringify({ ...tuned, source: 'edited' }));
        active.id = 'd2';
        panel.refreshForDesign();
        release(); await saving; await settle();
        const d2 = JSON.parse(stored.get('myb_links_gen_d2'));
        assert.equal(d2.setId, '', 'd2 never loaded the setup');
        assert.doesNotMatch(hint(), /You have changed the table/, 'nobody changed d2\'s table');
        dialogs.asked = [];
        await fire('genDefaultBtn', 'click');
        assert.doesNotMatch(dialogs.asked.join(' '), /changed the table since loading it/, 'and the reset does not say so either');
        // The design it WAS sent from is stamped: its table is the setup again, by name.
        const d1 = JSON.parse(stored.get('myb_links_gen_d1'));
        assert.equal(JSON.stringify({ slots: d1.slots, spareLines: d1.spareLines }), sent, 'premise: d1 holds what was sent');
        assert.equal(d1.setId, 'S');
        assert.equal(d1.setName, 'Spring');
    });

    test('an edit made while the save is out drops the setup\'s name and keeps its id (header rule 2)', async () => {
        await openCard();
        await pick('S');
        await fire('genSetLoadBtn', 'click');
        await fire('genSlotRows', 'input', { target: countBox(0, 'weekday', '7') });
        const release = hold();
        const saving = fire('genSetSaveBtn', 'click');
        await settle();
        await fire('genSlotRows', 'input', { target: countBox(0, 'weekday', '8') });
        release(); await saving; await settle();
        assert.equal(remembered().setName, '', 'the numbers on screen are not the setup any more');
        assert.equal(remembered().setId, 'S');
        assert.match(hint(), /You have changed the table since loading it/);
    });
});

// ── A REFUSAL THE PAGE ALREADY KNEW IS GIVEN BEFORE THE QUESTION (generator audit, 16 Dec 2026) ─────
describe('a table no setup may hold is refused before anything is asked', () => {
    test('Save changes refuses without asking "Overwrite?", and Save as new without asking for a name', async () => {
        await openCard();
        await pick('S');
        await fire('genSetLoadBtn', 'click');
        // A time picked from a design that holds a night (an import keeps one, flagged): the select offers it.
        await fire('genSlotRows', 'change', { target: timeSelect(0, '22:00-06:00') });
        dialogs.asked = [];
        await fire('genSetSaveBtn', 'click');
        assert.deepEqual(dialogs.asked, [], 'no "Overwrite?" for a save that is refused');
        assert.match(hint(), /“22:00-06:00” can't go in a staffing setup/);
        dialogs.prompt = 'Summer';
        await fire('genSetSaveAsBtn', 'click');
        assert.equal(dialogs.prompted, 0, 'no name is asked for, only to be thrown away');
        assert.match(hint(), /“22:00-06:00” can't go in a staffing setup/);
        // An empty table, the refusal the rules would otherwise have given as "check you're signed in".
        await fire('genSlotRows', 'click', { target: removeButton(0) });
        await fire('genSetSaveBtn', 'click');
        assert.deepEqual(dialogs.asked, []);
        assert.match(hint(), /at least one shift row/);
        assert.deepEqual(server.writes, [], 'and the rules were never asked');
    });
});

// ── WHAT A REMEMBERED TABLE MAY BE (header rule 3; generator audit, 16 Dec 2026) ───────────────────
describe('a remembered table is kept, retired or refused', () => {
    const DESIGNED = { slots: [{ time: '09:00-17:00', weekday: 9, sat: 1, sun: 0 }], spareLines: 3 };

    test('a DEFAULT stored under an older version is retired; the same table edited is kept', async () => {
        stored.set('myb_links_gen_d1', JSON.stringify({ ...DESIGNED, source: 'default', ver: 'old', setName: '', setId: '' }));
        let panel = await openCard();
        assert.notDeepEqual(panel.getTable().slots, DESIGNED.slots, 'an app-stored default from an older release gives way');
        stored.set('myb_links_gen_d1', JSON.stringify({ ...DESIGNED, source: 'edited', ver: 'old', setName: '', setId: '' }));
        panel = await openCard();
        assert.deepEqual(panel.getTable().slots, DESIGNED.slots, 'a designer\'s edit is kept whatever its version');
    });

    test('its cover weeks come back as the count stored — and an old per-day count as its largest, so no cover week is lost', async () => {
        // The count is the link's cover weeks: read back as anything else, every reload of a tuned table changes the link
        // the next Build makes. Handing back `!t.spareLines` passed every test (gap check, 22 Dec 2026).
        stored.set('myb_links_gen_d1', JSON.stringify({ ...DESIGNED, source: 'edited', ver: 'old', setName: '', setId: '' }));
        let panel = await openCard();
        assert.deepEqual(panel.getTable().slots, DESIGNED.slots, 'premise: this is the remembered table, not the default');
        assert.equal(panel.getTable().spareLines, 3);
        assert.equal(el('genSpareLines').value, '3', 'and the box shows it');
        // the shape stored before there was one count: a count per day, read as the largest of the three
        stored.set('myb_links_gen_d1', JSON.stringify({ slots: DESIGNED.slots, spare: { weekday: 2, sat: 4, sun: 1 } }));
        panel = await openCard();
        assert.deepEqual(panel.getTable().slots, DESIGNED.slots, 'premise: the older shape is still accepted');
        assert.equal(panel.getTable().spareLines, 4);
        assert.equal(el('genSpareLines').value, '4');
    });

    test('a NIGHT time refuses the whole memory, as it refuses a saved setup', async () => {
        const night = { ...DESIGNED, slots: [...DESIGNED.slots, { time: '22:00-06:00', weekday: 1, sat: 0, sun: 0 }],
            source: 'edited', ver: 'old', setName: '', setId: '' };
        stored.set('myb_links_gen_d1', JSON.stringify(night));
        const panel = await openCard();
        assert.ok(!panel.getTable().slots.some((/** @type {any} */ s) => s.time === '22:00-06:00'), 'no night time reaches the table');
    });
});

// ── A DAY'S TOTAL OVER THE LINK'S LINES IS MARKED (gap check, 22 Dec 2026) ─────────────────────────────
describe('the totals row', () => {
    test('marks a day whose people outnumber the link\'s lines, and only that day', async () => {
        // The mark is a class alone (red, link-designer-tools.css), and this file's elements threw every class away, so
        // marking the days that FIT instead (`<=`) passed here and in the browser lanes, which never name it.
        const panel = await openCard();
        await fire('genSlotRows', 'input', { target: countBox(0, 'weekday', '20') });
        await fire('genSlotRows', 'input', { target: countBox(1, 'weekday', '20') });
        /** @type {Record<string, any>} */ const want = { weekday: panel.getTable().spareLines, sat: panel.getTable().spareLines, sun: panel.getTable().spareLines };
        for (const sl of /** @type {any[]} */ (panel.getTable().slots)) { want.weekday += sl.weekday; want.sat += sl.sat; want.sun += sl.sun; }
        const drawn = [['weekday', 'genTotWeekday'], ['sat', 'genTotSat'], ['sun', 'genTotSun']].map(([cls, id]) =>
            ({ cls, text: el(id).textContent, over: el(id).classList.contains('gen-total-over') }));
        assert.deepEqual(drawn, ['weekday', 'sat', 'sun'].map(cls => ({ cls, text: `${want[cls]} / 26`, over: want[cls] > 26 })));
        assert.deepEqual(drawn.map(d => d.over), [true, false, false], 'premise: the weekday is over, the weekend is not');
        // …and typed back to exactly the link's lines, the mark goes: a full day is not an overfull one
        await fire('genSlotRows', 'input', { target: countBox(1, 'weekday', '1') });
        const others = want.weekday - 20 - 20 + 1;
        await fire('genSlotRows', 'input', { target: countBox(0, 'weekday', String(26 - others)) });
        assert.equal(el('genTotWeekday').textContent, '26 / 26', 'premise: every line is in use that day, and no more');
        assert.equal(el('genTotWeekday').classList.contains('gen-total-over'), false);
    });
});

// ── A FAILED RE-READ KEEPS THE LAST GOOD LIST (whole-app review, Nov 2026) ───────────────────────────
describe('a failed re-read of the setups', () => {
    test('Use setup, Save changes and Delete are held against a list that is not known, and released by a good read', async () => {
        // "A control armed against an unknown list is how a designer overwrites a set the picker never showed them"
        // (refreshSetControls). No test read a button there: Use setup held only when BOTH the setup and the list were
        // missing (`!set && !list.usable`) passed every lane (gap check, 22 Dec 2026).
        await openCard();
        await pick('S');   // M. Roexample's own, so Save changes and Delete are theirs to press
        const held = () => ['genSetLoadBtn', 'genSetSaveBtn', 'genSetDeleteBtn'].map(id => el(id).disabled);
        assert.deepEqual(held(), [false, false, false], 'premise: all three on offer for their own setup, on a good list');
        server.readFails = true;
        await fire('genSetRetryBtn', 'click');
        assert.deepEqual(held(), [true, true, true], 'held while the list is being read again');
        await settle();
        assert.deepEqual(held(), [true, true, true], 'and held once that read has failed');
        assert.equal(el('genSetRetryBtn').hidden, false, 'with the way to try again');
        assert.equal(el('genSetSaveAsBtn').disabled, false, 'Save as new needs nothing from the list, and is the way to keep the table');
        server.readFails = false;
        await fire('genSetRetryBtn', 'click');
        await settle();
        assert.deepEqual(held(), [false, false, false], 'a good read gives them back');
    });

    test('with no setup chosen, Use setup, Save changes and Delete are not on offer', async () => {
        server.sets = new Map();
        await openCard();
        assert.equal(el('genSetSelect').value, '', 'premise: nothing is chosen');
        assert.deepEqual(['genSetLoadBtn', 'genSetSaveBtn', 'genSetDeleteBtn', 'genSetSaveAsBtn'].map(id => el(id).disabled), [true, true, true, false]);
    });

    test('keeps the list it had, so Save as new still refuses a name already taken', async () => {
        await openCard();
        server.readFails = true;
        await fire('genSetRetryBtn', 'click');
        await settle();
        dialogs.prompt = 'Spring';
        await fire('genSetSaveAsBtn', 'click');
        assert.deepEqual(server.writes, [], 'a second "Spring" was not written');
        assert.match(hint(), /Spring/);
    });
});
