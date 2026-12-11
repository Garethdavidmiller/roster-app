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
 * Run mirror-gate.js on a fake page.
 * @param {{ host?: string, path: string, search?: string, hash?: string, coarse?: boolean, standalone?: boolean,
 *           keys?: string[], storageThrows?: boolean, noMatchMedia?: boolean }} o
 * @returns {{ replaced: string | null, go: string | null, payShown: boolean }}
 */
function run({ host = MIRROR, path, search = '', hash = '', coarse = false, standalone = false, keys = [],
    storageThrows = false, noMatchMedia = false }) {
    /** @type {string | null} */ let replaced = null;
    /** @type {string | null} */ let go = null;
    const pay = { hidden: true };
    const location = { hostname: host, pathname: path, search, hash, replace: (/** @type {string} */ u) => { replaced = u; } };
    const storage = storageThrows
        ? { get length() { throw new Error('SecurityError'); }, key: () => { throw new Error('SecurityError'); } }
        : { length: keys.length, key: (/** @type {number} */ i) => keys[i] ?? null };
    const win = {
        location, navigator: {},
        localStorage: storage,
        matchMedia: noMatchMedia ? undefined : (/** @type {string} */ q) => ({
            matches: (q === '(pointer: coarse)' && coarse) || (q === '(display-mode: standalone)' && standalone) }),
    };
    const document = {
        readyState: 'complete',
        addEventListener: () => {},
        getElementById: (/** @type {string} */ id) => id === 'mmGo' ? { setAttribute: (/** @type {string} */ _a, /** @type {string} */ v) => { go = v; } }
            : id === 'mmPay' ? pay : null,
    };
    vm.runInNewContext(SOURCE, { window: win, document, URLSearchParams });
    return { replaced, go, payShown: !pay.hidden };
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

test('its standalone read is display-mode.js\'s: the media query, then iOS\'s own flag', () => {
    assert.match(SOURCE, /matchMedia\('\(display-mode: standalone\)'\)\.matches\)\s*\|\| \/\*\* @type \{\{ standalone\?: boolean \}\} \*\/ \(\/\*\* @type \{unknown\} \*\/ \(window\.navigator\)\)\.standalone === true/);
});

test('a phone, a tablet, the installed app and the main address keep the app', () => {
    assert.equal(run({ path: '/roster-app/settings.html', coarse: true }).replaced, null, 'a phone or tablet');
    assert.equal(run({ path: '/roster-app/settings.html', standalone: true }).replaced, null, 'the home-screen app');
    assert.equal(run({ host: 'myb-roster.web.app', path: '/settings.html' }).replaced, null, 'the main address');
    assert.equal(run({ host: 'localhost', path: '/settings.html' }).replaced, null);
    assert.equal(run({ path: '/roster-app/settings.html', noMatchMedia: true }).replaced, null, 'pointer unknown: kept as a phone');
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
    assert.equal(run({ path: '/roster-app/moved.html', search: '?p=paycalc.html&q=a%3D1', coarse: true }).replaced, './paycalc.html?a=1');
    assert.equal(run({ path: '/roster-app/moved.html', standalone: true }).replaced, './');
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
