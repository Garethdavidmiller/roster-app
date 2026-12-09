// @ts-check
// @lane unit
/**
 * satin-early.test.mjs — the classic script that puts `satin-early` on <html> before the launch splash paints
 * (satin-early.js), held to satin-flag.js's own answer.
 *
 * satin-early.js asks satinWanted()'s questions in its own words, because a classic script cannot import. If the two
 * ever disagree, a phone shows a Satin splash and then today's Calendar, or today's splash and then Satin — the seam
 * the script exists to remove. So the WHOLE file is run, as the browser runs it, against a fake page for every
 * combination of the inputs, and what it did to <html> is compared with satin-flag.js's answer for the same device.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

/** @type {Map<string, string>} */
const store = new Map();
globalThis.localStorage = /** @type {any} */ ({
    getItem: (/** @type {string} */ k) => store.get(k) ?? null,
    setItem: (/** @type {string} */ k, /** @type {string} */ v) => { store.set(k, String(v)); },
    removeItem: (/** @type {string} */ k) => { store.delete(k); },
});
const { SATIN_CALENDAR_KEY, satinWanted, isPhone } = await import('../satin-flag.js');
const SOURCE = readFileSync(new URL('../satin-early.js', import.meta.url), 'utf8');

/**
 * Run satin-early.js on a fake page. @returns {boolean} whether it put the class on <html>
 * @param {{ coarse: boolean, w: number, h: number, storage?: any }} device
 */
function runEarly({ coarse, w, h, storage = globalThis.localStorage }) {
    const classes = new Set();
    const win = {
        localStorage: storage,
        matchMedia: (/** @type {string} */ q) => ({ matches: q === '(pointer: coarse)' && coarse }),
        screen: { width: w, height: h },
    };
    const document = { documentElement: { classList: { add: (/** @type {string} */ c) => classes.add(c) } } };
    vm.runInNewContext(SOURCE, { window: win, document });
    return classes.has('satin-early');
}

test('satin-early.js gives satin-flag.js\'s answer on every device, switch on and off', () => {
    const devices = [
        { coarse: true, w: 390, h: 844 }, { coarse: true, w: 844, h: 390 }, { coarse: true, w: 320, h: 568 },
        { coarse: true, w: 600, h: 960 }, { coarse: true, w: 601, h: 960 }, { coarse: true, w: 744, h: 1133 },
        { coarse: false, w: 390, h: 844 }, { coarse: false, w: 1920, h: 1080 },
    ];
    for (const value of [null, '1', '0', 'true']) {
        store.clear();
        if (value !== null) store.set(SATIN_CALENDAR_KEY, value);
        for (const d of devices) {
            const flag = satinWanted(isPhone({ matchMedia: q => ({ matches: q === '(pointer: coarse)' && d.coarse }), screen: { width: d.w, height: d.h } }));
            assert.equal(runEarly(d), flag, `switch ${value}, ${d.coarse ? 'touch' : 'mouse'} ${d.w}×${d.h}: satin-flag.js says ${flag}`);
        }
    }
    store.clear();
});

test('storage that throws (a private Safari tab) leaves today\'s splash, and no error', () => {
    const refusing = { getItem: () => { throw new Error('SecurityError'); } };
    assert.equal(runEarly({ coarse: true, w: 390, h: 844, storage: refusing }), false);
});

test('it reads the key satin-flag.js writes, and the line satin-flag.js draws', async () => {
    const { PHONE_MAX_SHORT_SIDE } = await import('../satin-flag.js');
    assert.match(SOURCE, new RegExp(`getItem\\('${SATIN_CALENDAR_KEY}'\\) === '1'`), 'the switch\'s key, exactly "1"');
    assert.match(SOURCE, new RegExp(`<= ${PHONE_MAX_SHORT_SIDE}\\b`), 'the phone\'s line');
});
