// @ts-check
// @lane unit
/**
 * mirror-gate.test.mjs — who the GitHub Pages mirror sends to `moved.html`, where that page's button goes, and the one
 * way through (Pay Calculator figures saved at the mirror). mirror-gate.js is a CLASSIC script, so the whole file is
 * run as the browser runs it, against a fake page, and what it did to the address is read back.
 *
 * The browser end — a real computer landing on the real page — is e2e/mirror-gate.spec.js.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { DEVICE_KEYS } from '../paycalc-migrations.js';
import { MAIN_ADDRESS } from '../mirror-move-words.js';

const SOURCE = readFileSync(new URL('../mirror-gate.js', import.meta.url), 'utf8');
const MIRROR = 'garethdavidmiller.github.io';

/**
 * Run mirror-gate.js on a fake page. The gate reads no clock (its date test went at v29.75), so no case pins one.
 * `iosStandalone` is iOS's own `navigator.standalone`; `loading` runs it as a page's <head> does, before the body
 * exists, so moved.html is filled only on DOMContentLoaded.
 * @param {{ host?: string, path: string, search?: string, hash?: string, coarse?: boolean, standalone?: boolean,
 *           iosStandalone?: boolean, keys?: string[], storageThrows?: boolean, noMatchMedia?: boolean, loading?: boolean }} o
 * @returns {{ replaced: string | null, go: string | null, payShown: boolean, deskShown: boolean, phoneShown: boolean,
 *             parsed: () => void }}
 */
function run({ host = MIRROR, path, search = '', hash = '', coarse = false, standalone = false, iosStandalone, keys = [],
    storageThrows = false, noMatchMedia = false, loading = false }) {
    /** @type {string | null} */ let replaced = null;
    /** @type {string | null} */ let go = null;
    const pay = { hidden: true };
    const desk = { hidden: false };   // the markup's default: the computer's steps
    const phone = { hidden: true };
    const location = { hostname: host, pathname: path, search, hash, replace: (/** @type {string} */ u) => { replaced = u; } };
    const storage = storageThrows
        ? { get length() { throw new Error('SecurityError'); }, key: () => { throw new Error('SecurityError'); } }
        : { length: keys.length, key: (/** @type {number} */ i) => keys[i] ?? null };
    const win = {
        location, navigator: iosStandalone === undefined ? {} : { standalone: iosStandalone },
        localStorage: storage,
        matchMedia: noMatchMedia ? undefined : (/** @type {string} */ q) => ({
            matches: (q === '(pointer: coarse)' && coarse) || (q === '(display-mode: standalone)' && standalone) }),
    };
    /** @type {(() => void)[]} */ const onParsed = [];
    const document = {
        readyState: loading ? 'loading' : 'complete',
        addEventListener: (/** @type {string} */ type, /** @type {() => void} */ fn) => { if (type === 'DOMContentLoaded') onParsed.push(fn); },
        getElementById: (/** @type {string} */ id) => id === 'mmGo' ? { setAttribute: (/** @type {string} */ _a, /** @type {string} */ v) => { go = v; } }
            : id === 'mmPay' ? pay : id === 'mmDesk' ? desk : id === 'mmPhone' ? phone : null,
    };
    vm.runInNewContext(SOURCE, { window: win, document, URLSearchParams });
    return { replaced, get go() { return go; }, get payShown() { return !pay.hidden; }, get deskShown() { return !desk.hidden; },
        get phoneShown() { return !phone.hidden; }, parsed: () => onParsed.forEach(fn => fn()) };
}

test('its copies are the originals: the main address and the device-only Pay keys', () => {
    assert.match(SOURCE, new RegExp(`var MAIN = '${MAIN_ADDRESS.href.replace(/[./]/g, '\\$&')}';`));
    const copy = SOURCE.match(/var DEVICE_KEYS = \[([^\]]*)\]/);
    assert.ok(copy, 'mirror-gate.js declares DEVICE_KEYS');
    const listed = [...copy[1].matchAll(/'([^']+)'/g)].map(m => m[1]).sort();
    assert.deepEqual(listed, [...DEVICE_KEYS].sort(), 'paycalc-migrations.js → DEVICE_KEYS, every key and no other');
});

test('a computer at the mirror is sent to moved.html, carrying the page, its query and its hash', () => {
    assert.equal(run({ path: '/roster-app/' }).replaced, './moved.html?p=');
    assert.equal(run({ path: '/roster-app/index.html' }).replaced, './moved.html?p=');
    assert.equal(run({ path: '/roster-app/settings.html' }).replaced, './moved.html?p=settings.html');
    assert.equal(run({ path: '/roster-app/paycalc.html', search: '?payday=2026-12-11', hash: '#x' }).replaced,
        './moved.html?p=paycalc.html&q=payday%3D2026-12-11&h=x');
    assert.equal(run({ path: '/roster-app/fip-guide.html' }).replaced, './moved.html?p=fip-guide.html');
});

// Its standalone read is display-mode.js's (a classic script cannot import it): the media query, then iOS's own flag,
// which only `true` sets. Asked of a device with no coarse pointer, where it alone decides between the two lists.
test('its standalone read is display-mode.js\'s: the media query, then iOS\'s own flag', () => {
    const shown = (/** @type {object} */ o) => { const r = run({ path: '/roster-app/moved.html', ...o }); return [r.deskShown, r.phoneShown]; };
    assert.deepEqual(shown({ standalone: true }), [false, true], 'the media query');
    assert.deepEqual(shown({ iosStandalone: true }), [false, true], 'iOS\'s flag, where the media query says no');
    assert.deepEqual(shown({ iosStandalone: false }), [true, false], 'a Safari tab on a Mac');
    assert.deepEqual(shown({ iosStandalone: /** @type {any} */ ('true') }), [true, false], 'only `true` itself is the flag');
});

test('in a page\'s head, before the body is parsed, moved.html is filled once the page is', () => {
    const r = run({ path: '/roster-app/moved.html', search: '?p=settings.html', keys: ['myb_pc_x'], coarse: true, loading: true });
    assert.deepEqual([r.go, r.payShown, r.deskShown], [null, false, true], 'nothing to fill yet: the markup\'s defaults stand');
    r.parsed();
    assert.deepEqual([r.go, r.payShown, r.deskShown, r.phoneShown], ['https://myb-roster.web.app/settings.html', true, false, true]);
});

test('every device at the mirror is sent to moved.html, whatever its clock reads — never the main address', () => {
    assert.equal(run({ path: '/roster-app/settings.html', coarse: true }).replaced, './moved.html?p=settings.html', 'a phone or tablet');
    assert.equal(run({ path: '/roster-app/', standalone: true, coarse: true }).replaced, './moved.html?p=', 'the home-screen app');
    assert.equal(run({ path: '/roster-app/index.html', standalone: true }).replaced, './moved.html?p=', 'the installed app on a computer');
    assert.equal(run({ path: '/roster-app/settings.html', noMatchMedia: true }).replaced, './moved.html?p=settings.html', 'pointer unknown');
    assert.equal(run({ path: '/roster-app/settings.html' }).replaced, './moved.html?p=settings.html', 'a computer');
    assert.equal(run({ host: 'myb-roster.web.app', path: '/settings.html', coarse: true }).replaced, null, 'the main address');
    assert.equal(run({ host: 'localhost', path: '/settings.html', coarse: true }).replaced, null);
    // A device whose clock is wrong (before the closing) is sent too: the gate asks the address, never the date.
    assert.doesNotMatch(SOURCE.replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, ''), /\bDate\b/, 'mirror-gate.js reads no clock');
});

test('a phone holding Pay figures still has the one way through, and moved.html offers it', () => {
    const figures = ['myb_pc_hours_2026-12-11'];
    assert.equal(run({ path: '/roster-app/paycalc.html', search: '?keep=pay', keys: figures, coarse: true }).replaced, null);
    assert.equal(run({ path: '/roster-app/paycalc.html', search: '?keep=pay', keys: figures, standalone: true, coarse: true }).replaced, null, 'the installed app');
    assert.notEqual(run({ path: '/roster-app/paycalc.html', search: '?keep=pay', coarse: true }).replaced, null, 'not without figures');
    const moved = run({ path: '/roster-app/moved.html', search: '?p=paycalc.html', keys: figures, coarse: true });
    assert.equal(moved.replaced, null, 'a phone stays on moved.html');
    assert.equal(moved.payShown, true);
    assert.equal(moved.go, 'https://myb-roster.web.app/paycalc.html');
});

test('moved.html shows a computer the bookmark steps, and a phone, a tablet or the installed app the phone steps', () => {
    const deskSees = run({ path: '/roster-app/moved.html' });
    assert.deepEqual([deskSees.deskShown, deskSees.phoneShown], [true, false], 'a computer');
    for (const [what, o] of /** @type {const} */ ([['a phone', { coarse: true }], ['the installed app', { standalone: true, coarse: true }],
        ['the installed app on a computer', { standalone: true }], ['pointer unknown', { noMatchMedia: true }]])) {
        const r = run({ path: '/roster-app/moved.html', ...o });
        assert.equal(r.replaced, null, `${what}: stays`);
        assert.deepEqual([r.deskShown, r.phoneShown], [false, true], what);
    }
    // The markup's own default, for the page before any script runs: the computer's list shown, the phone's hidden.
    const html = readFileSync(new URL('../moved.html', import.meta.url), 'utf8');
    assert.match(html, /<div class="mm-how" id="mmDesk">\s*<h2 class="mm-steps-head">Then update your bookmark<\/h2>/);
    assert.match(html, /<div class="mm-how" id="mmPhone" hidden>\s*<h2 class="mm-steps-head">Then set it up on your phone<\/h2>/);
    const phoneList = html.slice(html.indexOf('id="mmPhone"'), html.indexOf('</div>', html.indexOf('id="mmPhone"')));
    assert.deepEqual([...phoneList.matchAll(/<strong class="mm-step-title">([^<]+)<\/strong>/g)].map(m => m[1]),
        ['Open the new address', 'Add it to your home screen, then sign in there', 'Turn notifications on', 'Delete the old app from your home screen']);
    assert.doesNotMatch(html, /nothing changes yet|on a computer\./, 'nothing that is false from Friday');
});

test('the one way through: the Pay page asked for with keep=pay, by a browser holding figures here', () => {
    const figures = ['myb_pc_hours_2026-12-11'];
    assert.equal(run({ path: '/roster-app/paycalc.html', search: '?keep=pay', keys: figures }).replaced, null);
    assert.equal(run({ path: '/roster-app/paycalc.html', search: '?a=1&keep=pay', keys: figures }).replaced, null);
    // Not without figures, not on another page, not with a look-alike parameter.
    assert.notEqual(run({ path: '/roster-app/paycalc.html', search: '?keep=pay' }).replaced, null);
    assert.notEqual(run({ path: '/roster-app/paycalc.html', search: '?keep=pay', keys: [...DEVICE_KEYS] }).replaced, null,
        'the device\'s own flags are not figures');
    assert.notEqual(run({ path: '/roster-app/settings.html', search: '?keep=pay', keys: figures }).replaced, null);
    assert.notEqual(run({ path: '/roster-app/paycalc.html', search: '?keep=payx', keys: figures }).replaced, null);
    assert.notEqual(run({ path: '/roster-app/paycalc.html', search: '?keep=pay', storageThrows: true }).replaced, null,
        'storage that cannot be read holds nothing to move');
});

test('moved.html points its button at the same page at the main address, and shows the Pay box only to a browser with figures', () => {
    const plain = run({ path: '/roster-app/moved.html', search: '?p=settings.html' });
    assert.equal(plain.replaced, null);
    assert.equal(plain.go, 'https://myb-roster.web.app/settings.html');
    assert.equal(plain.payShown, false);
    const pay = run({ path: '/roster-app/moved.html', search: '?p=paycalc.html&q=payday%3D2026-12-11&h=x', keys: ['myb_pc_x'] });
    assert.equal(pay.go, 'https://myb-roster.web.app/paycalc.html?payday=2026-12-11#x');
    assert.equal(pay.payShown, true);
    assert.equal(run({ path: '/roster-app/moved.html' }).go, 'https://myb-roster.web.app/');
});

test('only a plain file name is carried: nothing in the address steers the button off the main address', () => {
    for (const p of ['//evil.example/x.html', 'https://evil.example/', '../x.html', 'a/b.html', 'x.html?y', 'moved.html', 'index.html']) {
        const r = run({ path: '/roster-app/moved.html', search: '?p=' + encodeURIComponent(p) });
        assert.equal(r.go, 'https://myb-roster.web.app/', p);
    }
});

test('moved.html sends anyone it is not for back to the page they asked for, at the address they are on', () => {
    assert.equal(run({ host: 'myb-roster.web.app', path: '/moved.html', search: '?p=settings.html&h=x' }).replaced, './settings.html#x');
    assert.equal(run({ host: 'localhost', path: '/moved.html', search: '?p=paycalc.html&q=a%3D1', coarse: true }).replaced, './paycalc.html?a=1');
    assert.equal(run({ host: 'myb-roster.web.app', path: '/moved.html', standalone: true }).replaced, './', 'the installed app at the main address');
});

test('every page the app serves loads the gate in its head, before any stylesheet or module', async () => {
    const { APP_PAGES, GUIDE_PAGES, NOTICE_PAGES } = await import('../scripts/app-pages.mjs');
    for (const { file } of [...APP_PAGES, ...GUIDE_PAGES, ...NOTICE_PAGES]) {
        const html = readFileSync(new URL('../' + file, import.meta.url), 'utf8');
        const head = html.slice(0, html.indexOf('</head>'));
        const at = head.indexOf('<script src="./mirror-gate.js"></script>');
        assert.ok(at > 0, `${file}: loads mirror-gate.js in its head`);
        const firstCss = head.indexOf('rel="stylesheet"');
        const firstModule = head.search(/<script type="module"|rel="modulepreload"/);
        assert.ok(firstCss === -1 || at < firstCss, `${file}: the gate comes before the first stylesheet`);
        assert.ok(firstModule === -1 || at < firstModule, `${file}: the gate comes before the first module`);
    }
});
