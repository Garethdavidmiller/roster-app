// @lane hygiene
/**
 * satin-admin-rules.test.mjs — Satin's shared layer holds no rule that is Admin's alone.
 * Run: node scripts/run-tests.mjs test/satin-admin-rules.test.mjs   (part of `npm run test:hygiene`)
 *
 * Until v29.10 Admin's Satin rules lived inside the recipe every card page shares (design/satin/shared/cards.css),
 * because the recipe began as Admin's dress. They were then a folder of their own, joined straight after the recipe,
 * so that Admin's move to Satin only (docs/SATIN_ONLY_PLAN.md 2.9) could carry them across whole; since that move they
 * open admin.css. Since the shared layer's own move (2.10) the recipe is the Satin block that closes shared-cards.css,
 * which every app page loads, and this test keeps that block clean: a rule in it whose every selector names something
 * only Admin draws belongs in Admin's own sheet, which only Admin loads.
 *
 * "Only Admin draws it" is worked out, not listed: a class or id is Admin's when every served page and module that
 * mentions it is Admin's own (admin.html, admin-*.js). A name that nothing mentions (built at
 * run time) is no evidence either way and is passed over; so is a name the Calendar also uses (`.week-nav`, the shift
 * badges), which the recipe may style. A rule that styles a shared part AND Admin's (the section header and
 * `#change-shift`'s) is the recipe's and stays.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

const ROOT = resolve(import.meta.dirname, '..');
/** Satin's shared layer: the block that closes shared-cards.css (its first line is the marker below). */
const SHARED = readFileSync(join(ROOT, 'shared-cards.css'), 'utf8');
const MARK = '/* ══ THE NEW DESIGN (Satin): the layer every app page shares';
const RECIPE = SHARED.slice(SHARED.indexOf(MARK));

/** Admin's own files: the page and its modules. @param {string} f */
const isAdminFile = f => f === 'admin.html' || f.startsWith('admin-');

/** Every served page and module at the root, with its text. */
const served = readdirSync(ROOT).filter(f => /\.(html|js)$/.test(f) && f !== 'service-worker.js')
    .map(f => ({ f, text: readFileSync(join(ROOT, f), 'utf8') }));

/** The rules of a stylesheet, comments removed, each as its selector list (at-rules opened, not counted). @param {string} css */
function selectorsOf(css) {
    const text = css.replace(/\/\*[\s\S]*?\*\//g, ' ');
    const out = [];
    let cur = '';
    for (const ch of text) {
        if (ch === '{') { const s = cur.trim().replace(/\s+/g, ' '); if (s && !s.startsWith('@')) out.push(s); cur = ''; }
        else if (ch === '}' || ch === ';') cur = '';
        else cur += ch;
    }
    return out;
}

/** Split a selector list at its top-level commas. @param {string} list */
function parts(list) {
    const out = []; let depth = 0, cur = '';
    for (const ch of list) {
        if ('(['.includes(ch)) depth++;
        if (')]'.includes(ch)) depth--;
        if (ch === ',' && depth === 0) { out.push(cur.trim()); cur = ''; } else cur += ch;
    }
    out.push(cur.trim());
    return out;
}

/** The class and id names a selector part names, Satin's page classes left out. @param {string} part */
const names = part => [...part.matchAll(/(?<![\w-])([.#][A-Za-z_][\w-]*)/g)].map(m => m[1]).filter(n => !n.startsWith('.satin'));

/** @type {Map<string, boolean|null>} */
const verdicts = new Map();
/** Is this name Admin's alone? `null` when nothing mentions it. @param {string} name */
function adminOnly(name) {
    if (!verdicts.has(name)) {
        const word = new RegExp(`(?<![\\w-])${name.slice(1).replace(/[-]/g, '\\-')}(?![\\w-])`);
        const users = served.filter(({ text }) => word.test(text)).map(({ f }) => f);
        verdicts.set(name, users.length ? users.every(isAdminFile) : null);
    }
    return verdicts.get(name);
}

test('the card recipe holds no rule that styles only what Admin draws', () => {
    const misplaced = selectorsOf(RECIPE)
        .filter(list => parts(list).every(p => names(p).some(n => adminOnly(n) === true)));
    assert.deepEqual(misplaced, [], 'these rules name only Admin\'s own parts: move them to the Satin block that opens '
        + 'admin.css (so their order is unchanged: shared-cards.css loads just before it)');
});

test('premise: the check can tell Admin\'s names from shared ones, and reads the shared layer', () => {
    assert.ok(SHARED.includes(MARK), 'shared-cards.css still opens Satin\'s block with its marker');
    assert.ok(selectorsOf(RECIPE).filter(s => s.includes('body.satinadmin')).length > 100, 'the block holds the card recipe');
    assert.equal(adminOnly('.day-row'), true, 'the week grid\'s rows are Admin\'s');
    assert.equal(adminOnly('#thisWeekBtn'), true);
    assert.equal(adminOnly('.card-header'), false, 'every card page draws a section header');
    assert.equal(adminOnly('.btn-card-tips'), false);
    assert.ok(selectorsOf(readFileSync(join(ROOT, 'admin.css'), 'utf8')).filter(s => s.includes('body.satinadmin')).length > 300,
        'Admin\'s sheet holds its Satin rules');
});
