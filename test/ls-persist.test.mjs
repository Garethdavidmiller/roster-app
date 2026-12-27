// @ts-check
// @lane hygiene
/**
 * ls-persist.test.mjs — ls.js, the one module that touches localStorage: the request to keep it, writing two keys or
 * neither, a move, the checked reads, and whether this browser saves at all.
 *
 * Each wrong answer has its cost. NOT ASKING when there is pay data leaves a year of figures in storage the browser may
 * evict, and nothing says so; ASKING with nothing to protect raises a Firefox question nobody can connect to what they
 * did. HALF A PAIR (Calendar hours without their roster snapshot) reads as hand-entered, for ever. And "could not read"
 * taken for "absent" once deleted the only copy.
 */
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { installMemoryStorage } from '../test-fixtures/memory-storage.mjs';

const MINE = 'myb_pc_aexample_', PAY = { [`${MINE}p24`]: 'x' };
const freshLs = () => import(`../ls.js?t=${Math.random()}`);

/**
 * ls.js, fresh, over a storage that holds `held` and misbehaves: `drops` these keys' writes and says nothing, `keeps` what it is
 * told to remove, fails one `read` ([key, which read of it, whether it throws or answers null]), or is `shut` to every access.
 * @param {Record<string, string>} [held] @param {{ drops?: string[], keeps?: boolean, read?: [string, number, 'throws'|null], shut?: boolean }} [how]
 */
async function over(held = {}, { drops = [], keeps = false, read, shut = false } = {}) {
    const { storage, store } = installMemoryStorage();
    for (const [k, v] of Object.entries(held)) store.set(k, v);
    const get = storage.getItem, set = storage.setItem;
    let reads = 0;
    storage.setItem = (k, v) => { if (!drops.includes(k)) set(k, v); };
    if (keeps) storage.removeItem = () => {};
    storage.getItem = k => {
        if (k !== read?.[0] || ++reads !== read[1]) return get(k);
        if (read[2]) throw new Error('read failed');
        return null;
    };
    const no = () => { throw new Error('SecurityError'); };
    if (shut) Object.defineProperties(storage, { length: { get: no }, key: { value: no }, getItem: { value: no }, setItem: { value: no }, removeItem: { value: no } });
    return { mod: await freshLs(), storage, left: () => Object.fromEntries(store) };
}

/** A page opens on this device: how often the browser was asked to keep its storage. `says` is its answer; null, it has no such question. */
async function openPage({ says = /** @type {boolean|Error|null} */ (false), installed = false, notifications = false, prefix = MINE } = {}) {
    const g = /** @type {any} */ (globalThis);
    g.matchMedia = (/** @type {string} */ q) => ({ matches: installed && q === '(display-mode: standalone)' });
    g.Notification = { permission: notifications ? 'granted' : 'default' };
    let asks = 0;
    const persist = async () => { asks++; if (says instanceof Error) throw says; return says; };
    Object.defineProperty(g, 'navigator', { configurable: true, value: says === null ? {} : { storage: { persist } } });
    (await freshLs()).requestPersistentStorage(prefix);
    await new Promise(r => setTimeout(r, 0));   // the answer lands, and a refusal nobody caught would fail the test
    return asks;
}

// A REFUSAL IS NOT FOR EVER (Nov 2026, the owner's decision): Chrome's likely first answer, in a tab, is a silent no.
describe('asking the browser to keep the pay figures', () => {
    const APP = { installed: true }, BELL = { notifications: true };
    for (const [what, held, opens] of /** @type {Array<[string, Record<string, string>, Array<[any, number]>]>} */ ([
        ['asked once there are figures to lose, and a refusal is not asked again while nothing has changed', PAY, [[{}, 1], [{}, 0]]],
        ['nothing of this member\'s to lose: no prompt anybody could explain', { [`other_${MINE}p24`]: 'x', myb_pc_qexample_p24: 'x', myb_selected_member: 'A. Example' }, [[{}, 0]]],
        ['a caller with no prefix cannot ask on every device', PAY, [[{ prefix: '' }, 0]]],
        ['refused in a tab, then installed: asked once more, and never again, in the app or a tab', PAY, [[{}, 1], [APP, 1], [APP, 0], [{}, 0]]],
        ['notifications allowed since can change the answer too, and neither lever forgets the other', PAY, [[APP, 1], [BELL, 1], [{ ...APP, ...BELL }, 0]]],
        ['a grant is never asked for again, whatever changes', PAY, [[{ says: true }, 1], [{ says: true, ...APP, ...BELL }, 0]]],
        ['a device that asked before Nov 2026 asked in a tab: an install still earns its ask', { ...PAY, myb_storage_persist_asked: '1' }, [[{}, 0], [APP, 1]]],
        ['a Safari with no such question is not remembered as asked: the update that brings it asks', PAY, [[{ says: null }, 0], [{}, 1]]],
        ['a browser that fails at it breaks nothing', PAY, [[{ says: new Error('nope') }, 1]]],
    ])) {
        test(what, async () => {
            await over(held);
            const asked = [];
            for (const [how] of opens) asked.push(await openPage(how));
            assert.deepEqual(asked, opens.map(([, n]) => n));
        });
    }
});

// Not VERIFIED is not the same as not LANDED: a write can succeed under a read-back that fails, on either key.
describe('lsSetBothVerified — two keys or neither', () => {
    const A = { a: 'old-a' }, AB = { ...A, b: 'old-b' };
    for (const [what, held, how, saved, left] of /** @type {Array<[string, Record<string, string>, any, boolean, Record<string, string>]>} */ ([
        ['both land', A, {}, true, { a: 'new-a', b: 'new-b' }],
        ['B will not go: A is put back to what it held', A, { drops: ['b'] }, false, A],
        ['…and to nothing where it held nothing, not to an empty string', {}, { drops: ['b'] }, false, {}],
        ['A will not go: B is never written on its own', {}, { drops: ['a'] }, false, {}],
        ['neither will go, nor go back: never called saved', A, { drops: ['a', 'b'] }, false, A],
        ['B lands and its read-back blips: both are put back', AB, { read: ['b', 2, null] }, false, AB],
        ['…and a B that held nothing is removed', A, { read: ['b', 2, null] }, false, A],
        ['A lands and its read-back throws: it is put back, and B is untouched', AB, { read: ['a', 2, 'throws'] }, false, AB],
        ['an old value that cannot be read: nothing is written, for there would be nothing to restore', AB, { read: ['b', 1, 'throws'] }, false, AB],
    ])) {
        test(what, async () => {
            const { mod, left: now } = await over(held, how);
            assert.deepEqual([mod.lsSetBothVerified('a', 'new-a', 'b', 'new-b'), now()], [saved, left]);
        });
    }
});

// "Never delete source data until the destination has been read back", and never call a move done with both copies there.
describe('lsMove — the source goes only once the destination holds it', () => {
    for (const [what, held, how, args, moved, left] of /** @type {Array<[string, Record<string, string>, any, any[], boolean, Record<string, string>]>} */ ([
        ['moved', { old: 'v' }, {}, ['old', 'new', 'v'], true, { new: 'v' }],
        ['with no value given, what the source holds', { old: 'v' }, {}, ['old', 'new'], true, { new: 'v' }],
        ['a source holding nothing moves nothing, and is not a finished move', {}, {}, ['old', 'new'], false, {}],
        ['nor does a value of null', {}, {}, ['old', 'new', null], false, {}],
        ['a source that will not go: both kept, and not finished', { old: 'v' }, { keeps: true }, ['old', 'new', 'v'], false, { old: 'v', new: 'v' }],
        ['a destination that will not take it: the only copy stays', { old: 'v' }, { drops: ['new'] }, ['old', 'new', 'v'], false, { old: 'v' }],
    ])) {
        test(what, async () => {
            const { mod, left: now } = await over(held, how);
            assert.deepEqual([mod.lsMove(...args), now()], [moved, left]);
        });
    }

    test('a verified write of a number is read back as the text storage keeps', async () => {
        const { mod, left } = await over();
        assert.deepEqual([mod.lsSetVerified('n', 5), left()], [true, { n: '5' }]);
    });
});

describe('absent and unreadable are different answers', () => {
    test('a value, an absent key, and a read that throws', async () => {
        const { mod } = await over({ a: '1' }, { read: ['a', 2, 'throws'] });
        assert.deepEqual(['a', 'missing', 'a'].map(mod.lsGetChecked), [{ ok: true, value: '1' }, { ok: true, value: null }, { ok: false, value: null }]);
    });

    test('a list of keys, an empty one, and one that throws part-way', async () => {
        const { mod, storage } = await over({ a: '1', b: '2' });
        assert.deepEqual([mod.lsKeysChecked(), mod.lsKeys()], [{ ok: true, keys: ['a', 'b'] }, ['a', 'b']]);
        storage.key = i => { if (i === 1) throw new Error('SecurityError'); return 'a'; };
        assert.deepEqual([mod.lsKeysChecked(), mod.lsKeys()], [{ ok: false, keys: [] }, []], 'a half-read list passed as the whole list');
        assert.deepEqual((await over()).mod.lsKeysChecked(), { ok: true, keys: [] });
    });

    test('storage shut to every access: each call answers, none throws, nobody is asked, and it is said once', async (t) => {
        const warn = t.mock.method(console, 'warn', () => {});
        const { mod } = await over({}, { shut: true });
        mod.lsSet('a', '1'); mod.lsDel('a');
        assert.deepEqual([mod.lsGet('a'), mod.lsKeys(), mod.lsSetBothVerified('a', '1', 'b', '2'), mod.lsAvailable()], [null, [], false, false]);
        assert.equal(warn.mock.callCount(), 1, 'a line per call buries the console');
        assert.match(String(warn.mock.calls[0].arguments[0]), /localStorage unavailable/);
        assert.equal(await openPage(), 0);
    });
});

// Pay promised "Saved automatically as you type" over storage that kept nothing (the iPhone audit, 7 Nov 2026).
describe('lsAvailable — a write that reads back, or not available', () => {
    test('working storage says yes, and leaves nothing behind for a scan of the device to count', async () => {
        const { mod, left } = await over(PAY);
        assert.deepEqual([mod.lsAvailable(), left()], [true, PAY]);
    });

    test('reads that work prove nothing: a full quota throws on the write, and a write can be dropped without a word', async () => {
        const { mod, storage } = await over(PAY);
        for (const setItem of [() => { throw new Error('QuotaExceededError'); }, () => {}]) {
            storage.setItem = setItem;
            assert.deepEqual([mod.lsGet(`${MINE}p24`), mod.lsAvailable()], ['x', false]);
        }
    });
});
