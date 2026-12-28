// @lane unit
/**
 * tips-content.test.mjs — each page's CARD_TIPS is the shape its renderer reads, and every `?` has content behind it.
 *
 * The `?` on Operations → Password Reset Requests once threw (`tips.sections is not iterable`) and its panel never opened:
 * one entry, added by hand in the old flat shape beside nine that were right, in a plain object nothing looked at.
 *
 * STRUCTURAL: nothing here says whether the wording is any good. `CARD_TIPS` is IMPORTED from each page's tips module, so
 * what is checked is the object the page renders, built from the constants that module imports. Where a test needs a tip
 * built from a DIFFERENT constant, to prove the words follow it, that constant's module is replaced for one fresh import
 * (`tipsWith`), which is why this file is in the unit lane.
 */
import { test, describe, mock } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { RESET_BTN_LABEL } from '../login-markup.js';

// Tests live in test/ but address files from the repository root.
const REPO_ROOT_URL = new URL('../', import.meta.url);

/**
 * Pages that own a CARD_TIPS block, paired with the HTML whose `?` buttons consume it.
 *
 * Some tips interpolate constants (Operations' leave-file age, the master admin's name). Importing the module builds
 * each string from the module's REAL constants, so a tips string quoting the wrong number would still have to be wrong
 * about something else to pass.
 */
// FOUND, NOT LISTED (28 Nov 2026): every `*-tips.js` at the repository root is checked, so a new page's tips module
// cannot be missed by forgetting to add it here. Each is read against `<name>.html` unless it says otherwise below.
const WHERE_BUTTONS_ARE = {
    // The Calendar's one ? is drawn by Team View (calendar-team-view.js), so that file is where its button is read.
    'calendar-tips.js':       { html: 'calendar-team-view.js', noCardHeading: true },
    // The Links Selector's one ? sits on its note strip, which has no card and so no heading: its title is the panel's own.
    'links-selector-tips.js': { html: 'links-selector.html', noCardHeading: true },
    // Pay's panels are the same thing under a name of their own (HELP_CONTENT).
    'paycalc-help.js':        { html: 'paycalc.html' },
};
/** @type {Array<{ js: string, html: string, noCardHeading?: boolean }>} */
const PAGES = readdirSync(REPO_ROOT_URL).filter(f => /-tips\.js$/.test(f) || f === 'paycalc-help.js').sort()
    .map(js => ({ js, html: js.replace(/-tips\.js$/, '.html'), .../** @type {Record<string, any>} */ (WHERE_BUTTONS_ARE)[js] }));

describe('every tips module is checked', () => {
    test('the list is found from the repository, and every module in it is a page\'s, with the file its buttons are in', () => {
        // A filter that found nothing would check nothing and pass: these are the ones there are today.
        for (const js of ['admin-tips.js', 'calendar-tips.js', 'links-selector-tips.js', 'newlink-tips.js',
            'operations-tips.js', 'settings-tips.js']) {
            assert.ok(PAGES.some(p => p.js === js), `${js} is not checked`);
        }
        for (const { js, html } of PAGES) assert.ok(existsSync(new URL(html, REPO_ROOT_URL)), `${js}: no ${html} to read its ? buttons from — name it in WHERE_BUTTONS_ARE`);
        for (const js of Object.keys(WHERE_BUTTONS_ARE)) assert.ok(PAGES.some(p => p.js === js), `WHERE_BUTTONS_ARE names ${js}, which is gone`);
    });
});

const NOTIF_CARD_CORE = await import('../notif-card-core.js');

/** @type {Record<string, any>} */
const TIPS = {};
for (const { js } of PAGES) { const m = await import(`../${js}`); TIPS[js] = m.CARD_TIPS ?? m.HELP_CONTENT; }

let fresh = 0;
/**
 * A tips module's CARD_TIPS built with one of its constants replaced: the constant's module is
 * swapped for this one fresh import of the tips module, then put back.
 * @param {string} tipsFile  @param {string} constFile  @param {Record<string, unknown>} overrides
 */
async function tipsWith(tipsFile, constFile, overrides) {
    const real = await import(`../${constFile}`);
    const swap = mock.module(`../${constFile}`, { namedExports: { ...real, ...overrides } });
    try { return (await import(`../${tipsFile}?stand-in-${++fresh}`)).CARD_TIPS; }
    finally { swap.restore(); }
}

/** The `data-card` values actually wired to a `?` button. @param {string} file */
function readWiredCards(file) {
    const html = readFileSync(file, 'utf8');
    return [...html.matchAll(/class="[^"]*btn-card-tips[^"]*"[^>]*data-card="([^"]+)"/g)].map(m => m[1]);
}

const HELP_CONTENT = TIPS['paycalc-help.js'];
/** Every item's html in one entry, in order. @param {any} entry @returns {string[]} */
const helpItems = entry => entry.sections.flatMap((/** @type {any} */ s) => s.items).map((/** @type {any} */ i) => i.html);

// The shape of its panels, and each ? having one, are the loop's at the foot of this file, with every other page's.
describe('paycalc-help.js — HELP_CONTENT', () => {
    const html = readFileSync('paycalc.html', 'utf8');

    test('every section has a short heading', () => {
        const bare = Object.entries(HELP_CONTENT).flatMap(([k, v]) => v.sections
            .map((/** @type {any} */ s, /** @type {number} */ i) => [s.heading, `${k}.sections[${i}]`])
            .filter(([h]) => typeof h !== 'string' || !h.trim() || h.length > 40).map(([, at]) => at));
        assert.deepEqual(bare, [], 'a section with no heading, or one too long to be a heading');
    });

    // The page's own ? (owner, 28 Dec 2026): it promises what the payslip check allows, and ends at a guide that exists.
    test('the page\'s own panel promises the payslip check\'s own margin, and leads to the guide', () => {
        const margin = /ROOM = Object\.freeze\(\{ bank: (\d+),/.exec(readFileSync('paycalc-check.js', 'utf8'))?.[1];
        assert.ok(margin, 'premise: the check\'s margin was found');
        assert.match(helpItems(HELP_CONTENT.page).join(' '), new RegExp(`within about £${margin}<`));
        assert.equal(HELP_CONTENT.page.guide.href, './paycalc-guide.html');
        assert.ok(existsSync(HELP_CONTENT.page.guide.href));
        assert.match(readFileSync('paycalc-guide.html', 'utf8'), new RegExp(`<title>[^<]*Pay Calculator`));
        assert.ok(html.includes('data-card="page" aria-label="Help: Pay Calculator">?</button>'));
    });

    test('the page opens its ? buttons through the shared panel, and carries that panel\'s markup', () => {
        const src = readFileSync('paycalc-lightboxes.js', 'utf8');
        const called = (/** @type {string} */ name) => new RegExp(`\\b${name}\\s+as\\s+([\\w$]+)`).exec(src)?.[1] ?? name;   // under the name it is imported by
        assert.match(src, new RegExp(`(?<![\\w$.])${called('initTipsLightbox')}\\(\\s*${called('HELP_CONTENT')}\\s*\\)`));
        for (const id of ['tipsLightbox', 'tipsLightboxContent', 'tipsLightboxClose', 'tipsLbTitle', 'tipsLbBody']) {
            assert.match(html, new RegExp(`id="${id}"`), `paycalc.html: #${id} is missing — initTipsLightbox returns early without it`);
        }
    });

    test('the contracted-hours tip reads the grade table, so it follows a change of hours', async () => {
        // It said "140 hours" by hand. Change the table, load a fresh copy of the help, and the tip
        // must say the new figure — per grade when the two grades differ.
        const { GRADES } = await import('../paycalc-calc.js');
        const tipOf = (/** @type {any} */ mod) => helpItems(mod.HELP_CONTENT.hours).find((/** @type {string} */ t) => t.startsWith('Your contract includes'));
        assert.match(tipOf({ HELP_CONTENT }), new RegExp(`${GRADES.cea.contr} hours per period`));
        const saved = [GRADES.cea.contr, GRADES.ces.contr];
        try {
            GRADES.cea.contr = 150; GRADES.ces.contr = 150;
            assert.match(tipOf(await import('../paycalc-help.js?same')), /150 hours per period.*both 150 hours/);
            GRADES.ces.contr = 147;
            assert.match(tipOf(await import('../paycalc-help.js?differ')), /CEA 150, CES 147/);
        } finally { [GRADES.cea.contr, GRADES.ces.contr] = saved; }
    });

    test('the premium panel names WHICH January pays which year, read from the tax-year table', async () => {
        // It said "a single lump sum on a January payslip every year", and a member entering 2026/27 hours
        // read that as January 2027 — whose payslip carries 2025/26's premium (paycalc.md invariant 4:
        // the first January AFTER the year ends). THIS year is the one holding today's payslip, never the newest on
        // the table: 2027/28 was offered in December 2026, and "the premium for 2027/28 comes in January 2029" was
        // then the answer to a member entering 2026/27.
        const { TAX_YEARS } = await import('../paycalc-calc.js');
        const { currentTaxYear } = await import('../paycalc-periods.js');
        const words = helpItems(HELP_CONTENT.hpp).join(' ');
        const cur = currentTaxYear(), prev = TAX_YEARS[TAX_YEARS.indexOf(cur) - 1];
        assert.ok(cur.hppPaidJan > Number(cur.label.slice(0, 4)) + 1, 'premise: a year\'s premium is paid the January after it ends');
        assert.match(words, new RegExp(`premium for ${cur.label} comes on your January ${cur.hppPaidJan} payslip`));
        assert.match(words, new RegExp(`January ${prev.hppPaidJan} payslip carries the premium for ${prev.label}`));
        assert.doesNotMatch(words, /a January payslip<\/strong> every year/);
        // The sentence moves on the day the year does, not when the table grows.
        for (const [day, now, was] of /** @type {const} */ ([['2026-12-23', '2026/27', '2025/26'], ['2027-03-13', '2027/28', '2026/27']])) {
            mock.timers.enable({ apis: ['Date'], now: new Date(`${day}T09:00:00`) });
            try {
                const said = helpItems((await import(`../paycalc-help.js?${day}`)).HELP_CONTENT.hpp).join(' ');
                assert.match(said, new RegExp(`payslip carries the premium for ${was}.*the premium for ${now} comes on`), day);
            } finally { mock.timers.reset(); }
        }
    });

    // THE WORDS AGAINST THE PAGE AND THE PAYSLIP (the pop-up check, 27 Dec 2026). Each of these had drifted from one of them.
    const tip = (/** @type {string} */ panel, /** @type {RegExp} */ about) => {
        const found = helpItems(HELP_CONTENT[panel]).map(h => h.replace(/<[^>]+>/g, '').replace(/&nbsp;/g, ' ')).filter(h => about.test(h));
        assert.equal(found.length, 1, `premise: one ${panel} tip is about ${about}`);
        return found[0];
    };

    test('a pay question goes to Resources or your manager, never to "payroll"', () => {
        const all = Object.values(HELP_CONTENT).flatMap(helpItems).join(' ');
        assert.doesNotMatch(all, /(contact|ask|call|speak to) payroll/i);
        assert.match(tip('settings', /^Tax code:/), /ask Resources or your manager/);
    });

    test('a payslip line is named as the payslip prints it, on both kinds of payslip', async () => {
        const { nameOf } = await import('../paycalc-check-names.js');
        for (const kind of /** @type {const} */ (['hours', 'plain'])) {
            assert.ok(tip('settings', /^Student loan:/).includes(`“${nameOf('sl', kind)}”`), `the student loan tip does not say “${nameOf('sl', kind)}”`);
        }
        // Whether a plan number is printed is not on record, so the tip may not promise one.
        assert.match(tip('settings', /^Student loan:/), /If it prints a plan number/);
        // With no Hours column nothing else marks a back-pay line.
        assert.match(tip('backpay', /may not be one line/), /no Hours column, each of those lines ends in “\(Back Pay\)”/);
    });

    test('the hours panel names the rows, boxes and cards as the page does', () => {
        const shown = html.replace(/<span aria-hidden="true">[^<]*<\/span>/g, '').replace(/&nbsp;/g, ' ');
        const said = { 'From your calendar': tip('hours', /special shifts for the payslip/), 'Boxing Day Working': tip('hours', /Boxing Day 3×/), 'Check Your Payslip': tip('hours', /When the payslip arrives/) };
        for (const [name, words] of Object.entries(said)) {
            assert.match(shown, new RegExp(`>\\s*${name}<`), `paycalc.html no longer shows “${name}”`);
            assert.ok(words.includes(name), `the tip does not name “${name}”: ${words.slice(0, 90)}`);
        }
        // Sunday's row says so too: 26 December is Boxing Day Working whatever the day, and in 2027 it is a Sunday.
        assert.match(tip('hours', /^A Sunday you worked/), /except on 26 December, which is Boxing Day Working/);
    });

    test('the premium panel does not say every estimate comes from the payslips entered', () => {
        // The rough estimate reads Year to Date pay, and a finished year with no hours entered starts on it.
        assert.doesNotMatch(helpItems(HELP_CONTENT.hpp).join(' '), /estimate builds up/);
    });
});

// AN iPAD GETS THE iPHONE'S STEPS (`isIOS`, display-mode.js), so words only an iPhone was named in were read on an iPad
// beside a Notifications card that says "iPhone or iPad" (the pop-up check, 27 Dec 2026).
test('Settings, Pay and their guides name the iPad wherever they speak to an iPhone', () => {
    const spoken = {
        ...Object.fromEntries(['settings.html', 'paycalc.html', 'staff-guide.html', 'paycalc-guide.html'].map(f => [f, readFileSync(f, 'utf8').replace(/<!--[^]*?-->/g, '')])),
        'settings-tips.js': JSON.stringify(TIPS['settings-tips.js']), 'paycalc-help.js': JSON.stringify(HELP_CONTENT),
    };
    for (const [file, words] of Object.entries(spoken)) assert.deepEqual(words.replace(/<[^>]+>/g, '').match(/iPhone(?! or iPad).{0,40}/g) ?? [], [], file);
    assert.match(spoken['settings.html'], /On an iPhone or iPad/);
    assert.match(spoken['paycalc.html'], /On an iPhone or iPad/);
});

// WHAT OPERATIONS' RESET QUEUE QUOTES (Nov 2026 review)
// The queue's hint quoted "ask the admin to reset my password" while the sign-in link reads "Can’t get
// in? Ask the admin to reset your password" — a quote nobody could find on the screen it names. Both
// the hint and the ? panel are held to the link's own words, imported from the card's markup (login-markup.js).
describe('operations — the reset queue quotes the sign-in link as it reads', () => {
    const link = RESET_BTN_LABEL.replace(/<[^>]+>/g, '');

    test('the card hint quotes the link\'s opening words', () => {
        const hint = /<span class="hint">Staff who selected “([^”]+)”/.exec(readFileSync('operations.html', 'utf8'))?.[1];
        assert.ok(hint && link.startsWith(hint), `operations.html quotes "${hint}"; the link reads "${link}"`);
    });

    test('the ? panel quotes the link in full', () => {
        const first = TIPS['operations-tips.js']['reset-requests'].sections[0].items[0].html;
        assert.equal(/“([^”]+)”/.exec(first)?.[1], link);
    });
});

// WHAT OPERATIONS' DOCUMENT CARDS PROMISE (whole-app check, 17 Nov 2026)
// Three lines told the admin something the app does not do. The Huddle header said staff open "today's"
// — the ☰ link opens the newest Huddle by its date, whichever day that is. The ? panel said a Word Huddle
// is "displayed inside the app" — one whose converted page is over the cap, or uploaded while the
// converter couldn’t be reached, has no page to show, and opens in Microsoft's Word viewer. And an old
// Newsletter's sign-out line sent the admin to "the Calendar with #newsletter on the end of its address":
// a developer's words, for a link that opens the NEWEST issue, not the one just filed. The reset queue's
// panel title also wore an emoji, the only Operations panel title that did.
describe('operations — the document cards promise only what the app does', () => {
    const tips = TIPS['operations-tips.js'];

    test('the Huddle header says staff open the latest, not today\'s', () => {
        // Since Operations' move to Satin only (2.5) the hint shares its line with the section's datum (`.sp-hintline`).
        const hint = /Daily Huddle<\/h2>\s*(?:<div class="sp-hintline"><span class="card-year-chip[^"]*" id="\w+"><\/span>)?<span class="hint">(.*)<\/span>(?:<\/div>)?\s*<\/div>/
            .exec(readFileSync('operations.html', 'utf8'))?.[1];
        assert.ok(hint, 'premise: the Daily Huddle card\'s header hint was found');
        assert.match(hint, /the latest/);
        assert.doesNotMatch(hint, /today|tomorrow/i);
    });

    test('the Word line says when a Word Huddle is not shown inside the app', async (t) => {
        // The app's half, run: what the Huddle card uploads beside a Word file (`extraArgs`, its page or null), and how a
        // file with no page opens. The upload engine and Firestore's module are stand-ins; the conversion rule is the real one.
        /** @type {any} */ let card;
        const swaps = [mock.module('../doc-upload.js', { namedExports: { initDocUploadCard: (/** @type {any} */ cfg) => { card = cfg; } } }),
            mock.module('../firebase-client.js', { namedExports: { uploadHuddle: null, getLatestHuddle: null, getHuddleFiledOn: null } })];
        const g = /** @type {any} */ (globalThis);
        t.after(() => { swaps.forEach(s => s.restore()); delete g.window; delete g.document; delete g.mammoth; });
        (await import('../huddle.js')).initHuddleUpload({ currentUser: null, askToConfirm: async () => true });
        const upload = () => card.transform({ name: 'plan.docx', type: '', size: 6, arrayBuffer: async () => new ArrayBuffer(6) }, { setBtnText: () => {} });
        const converted = (/** @type {string} */ page) => { g.mammoth = { convertToHtml: async () => ({ value: page }) }; g.window = { mammoth: g.mammoth }; return upload(); };
        assert.deepEqual(await converted('<p>plan</p>'), { extraArgs: ['<p>plan</p>'] }, 'CONTROL: a page of ordinary size is kept');
        assert.deepEqual(await converted('x'.repeat(200_001)), { extraArgs: [null] }, 'premise: a converted page over the cap is dropped');
        t.mock.method(console, 'error', () => {}); t.mock.method(console, 'warn', () => {});
        g.window = {}; g.document = { createElement: () => ({}), head: { appendChild: (/** @type {any} */ script) => script.onerror() } };
        assert.deepEqual(await upload(), { extraArgs: [null] }, 'premise: a converter that cannot be reached uploads the file with no page');
        const { resolveDocumentOpenUrl } = await import('../storage-utils.js');
        const file = 'https://firebasestorage.googleapis.com/v0/b/myb-roster.firebasestorage.app/o/huddles%2Fx.docx?alt=media';
        assert.match(resolveDocumentOpenUrl({ signed: null, stored: file, fileType: 'docx', storagePath: 'huddles/x.docx' })?.url ?? '',
            /^https:\/\/view\.officeapps\.live\.com\//, 'premise: a Word file with no page opens in the Office viewer');
        const word = tips['daily-huddle'].sections.flatMap((/** @type {any} */ s) => s.items)
            .map((/** @type {any} */ i) => i.html).find((/** @type {string} */ h) => /\.docx/.test(h)) ?? '';
        assert.match(word, /too large to convert/);
        assert.match(word, /converter couldn’t be reached/);
        assert.match(word, /Word viewer/);
    });

    test('an old Newsletter\'s sign-out line names no address to type', async () => {
        const { NEWSLETTER_CARD } = await import('../operations-tips.js');
        const old = NEWSLETTER_CARD.whereToCheck('2020-01-06');
        assert.doesNotMatch(old, /#|address|Calendar/);
        assert.match(old, /upload it again/);
    });

    test('the Usage panel names whose devices the server leaves out, whichever admin is reading', async () => {
        const { CONFIG } = await import('../roster-data.js');
        const line = tips.usage.sections.flatMap((/** @type {any} */ s) => s.items).map((/** @type {any} */ i) => i.html)
            .find((/** @type {string} */ h) => h.includes('Notifications on')) ?? '';
        assert.match(line, new RegExp(`${CONFIG.MASTER_ADMIN}’s devices are left out\\.$`));
    });

    test('no panel title wears an emoji — the card\'s header carries it', () => {
        const worn = Object.entries(tips).filter(([, v]) => /\p{Extended_Pictographic}/u.test(v.title)).map(([k, v]) => `${k}: ${v.title}`);
        assert.deepEqual(worn, []);
    });
});

// WHAT SETTINGS SAYS YOU WILL GET (Nov 2026 review)
// The Notifications card lists the kinds of notification a member agrees to; its ? panel lists them
// again. The card gained "Timetable changes" at v24.97 (retired 14 Dec 2026) and the panel did not, under a comment insisting
// it named every kind. Each list is held to the other: every kind on the card is named in the panel's
// "What you'll get", and the panel names nothing the card does not. The panel's name must END with the
// card's, which allowed a short form on the card; since 17 Nov 2026 it gives the two documents their
// whole names too ("Weekly Retail Circular", "Marylebone Newsletter" — CLAUDE.md's canonical terms).
// A kind may carry an id and `hidden` (the pay reminder, shown only to those it is sent to).
describe('settings — the ? panel names the notifications the card lists', () => {
    const card = [...readFileSync('settings.html', 'utf8').matchAll(/<span class="notif-kind"[^>]*>([^<]+?)(?: ·)?<\/span>/g)]
        .map(m => m[1].trim());
    const got = TIPS['settings-tips.js'].notifications.sections.find((/** @type {any} */ s) => /get/.test(s.heading ?? ''));
    const named = (got?.items ?? []).map((/** @type {any} */ i) => /<strong>([^<]+)<\/strong>/.exec(i.html)?.[1] ?? '');

    test('premise: both lists were found', () => {
        assert.ok(card.length >= 4, `settings.html: found ${card.length} .notif-kind spans`);
        assert.ok(named.length >= 4, 'settings-tips.js: no "What you\'ll get" section in the notifications tips');
    });
    test('every kind on the card is in the panel', () => {
        const missing = card.filter(k => !named.some(n => n.endsWith(k)));
        assert.deepEqual(missing, [], `the card lists ${missing.join(', ')}; the ? panel does not`);
    });
    test('the panel names nothing the card does not', () => {
        const extra = named.filter(n => !card.some(k => n.endsWith(k)));
        assert.deepEqual(extra, [], `the ? panel lists ${extra.join(', ')}; the card does not`);
    });
});

// THE PAY REMINDER SAYS WHO IT REACHES (whole-app check, 10 Nov 2026)
// Since contracts-b-3 the server sends it only to the grades the Pay Calculator prices, and the panel
// still promised it to everybody — a Dispatcher or a manager agreed to a reminder that never comes.
// The grades are read from the server's own list, so the panel and the send cannot part.
const REMINDED = (() => {
    const server = readFileSync('functions/pay-reminder.js', 'utf8');
    // By the name the module EXPORTS it under: its own variable may be called anything.
    const exported = /\bmodule\.exports\s*=\s*\{[^}]*\bPAY_REMINDER_GRADES\b(?:\s*:\s*([\w$]+))?/.exec(server);
    const list = exported && new RegExp(`\\bconst\\s+${exported[1] ?? 'PAY_REMINDER_GRADES'}\\s*=\\s*Object\\.freeze\\(\\s*\\[([^\\]]*)\\]`).exec(server)?.[1];
    return [...(list ?? '').matchAll(/(['"])(\w+)\1/g)].map(m => m[2].toUpperCase());
})();

describe('settings — the ? panel says who the pay reminder is for', () => {
    const grades = REMINDED;
    const got = TIPS['settings-tips.js'].notifications.sections.find((/** @type {any} */ s) => /get/.test(s.heading ?? ''));
    const item = (got?.items ?? []).map((/** @type {any} */ i) => String(i.html)).find((/** @type {string} */ h) => h.startsWith('<strong>Pay reminder</strong>')) ?? '';

    test('premise: the server\'s grades and the panel\'s item were found', () => {
        assert.ok(grades.length > 0, 'functions/pay-reminder.js: PAY_REMINDER_GRADES was not found');
        assert.ok(item, 'settings-tips.js: no Pay reminder item in "What you\'ll get"');
    });
    test('the item names every grade the server sends it to', () => {
        for (const g of grades) assert.match(item, new RegExp(`\\b${g}\\b`), `the panel promises the reminder without saying it is for ${g} colleagues: ${item}`);
    });
});

// …AND SO DOES EVERY OTHER PLACE THAT PROMISES IT (whole-app check, 17 Nov 2026)
// The ? panel was put right on 10 Nov; the card's subtitle and list, its two status lines, the Calendar's
// notification strip and the Staff Guide still promised the reminder to everybody. A page that knows the
// member shows it only to a member it is sent to — the card's pay pieces start hidden, and notif-card.js and
// calendar-notif-prompt.js show them (each driven in its own tests: e2e/settings.spec.js and
// calendar-notif-prompt.test.mjs) — and a page that cannot know, the guide, says who it is for.
describe('the pay reminder is promised only to the grades it is sent to, everywhere', () => {
    const settings = readFileSync('settings.html', 'utf8').replace(/<span class="keep-whole">([^<]*)<\/span>/g, '$1');
    const guide = readFileSync('staff-guide.html', 'utf8').replace(/\s+/g, ' ');
    const grades = REMINDED;
    // The guide's Notifications box, from its heading to the END OF THE BOX and no further (test audit, 22 Dec 2026).
    // The pattern this replaces (`…(?:<[^>]+>[^<]*)*?Settings`) was meant to stop at the first "Settings" and ran on
    // for 3,400 characters, into the Admin Guide: with "(CEA and CES)" moved out of the line and into the next
    // heading, the guide promised the reminder to everybody and both tests below passed.
    const guideLine = /<strong>Notifications<\/strong>(?:(?!<\/div>).)*/.exec(guide)?.[0] ?? '';

    test('premise: the guide\'s notifications line was found, and is that box alone', () => {
        assert.match(guideLine, /Settings/, 'the line sends the reader to Settings');
        assert.doesNotMatch(guideLine, /<h[1-6]\b|<div\b/, 'the line has run on past its own box');
    });

    test('premise: the server still sends it to some grades and not all', () => {
        assert.deepEqual(grades, ['CEA', 'CES']);
    });
    // Held as STRUCTURE, not as the sentence (29 Nov 2026): the subtitle's wording moved three times in a
    // fortnight and each move broke an exact match that guarded none of it. What is guarded is that the
    // words naming the pay reminder sit inside an element that starts hidden, and that nothing outside
    // it names the reminder — so rewording the subtitle passes, and promising the reminder to all fails.
    test('Settings: the subtitle\'s and the list\'s pay pieces start hidden — the page shows them to those it is sent to', () => {
        const piece = (/** @type {string} */ id) => new RegExp(`<span\\b[^>]*\\bid="${id}"[^>]*>([^<]*)</span>`).exec(settings);
        for (const id of ['notifHintPay', 'notifKindPay']) {
            const m = piece(id);
            assert.ok(m, `settings.html: no #${id} — the page has nothing to show to those the reminder is sent to`);
            assert.match(m[0], /^<span\b[^>]*\shidden[\s>]/, `#${id} must start hidden: notif-card.js shows it to those it is sent to`);
            assert.match(m[1], /pay reminder/i, `#${id} is the pay piece, so it names the reminder`);
        }
        const hint = [...settings.matchAll(/<span class="hint">((?:[^<]|<span\b[^>]*>[^<]*<\/span>)*)<\/span>/g)]
            .map(m => m[1]).find(h => h.includes('id="notifHintPay"'));
        assert.ok(hint, 'premise: the Notifications card\'s subtitle, which holds #notifHintPay, was found');
        const shownToAll = hint.replace(/<span\b[^>]*\shidden[^>]*>[^<]*<\/span>/g, '').replace(/<[^>]+>/g, '');
        assert.doesNotMatch(shownToAll, /\bpay\b/i, `the subtitle promises the pay reminder to everybody: "${shownToAll}"`);
    });
    // Since 22 Nov 2026 the status lines name no kind at all: they point at the list above them, which is
    // the member's own (the pay reminder shown only to those it is sent to; the one-off timetable change was
    // listed until its reminder went, retired 14 Dec 2026). A line that named the pay reminder would promise it to everybody again. Driven
    // through the real `notifCardWords` for every device it can meet (29 Nov 2026), rather than read as
    // two exact literals from its source — which broke on every rewording and could not see a new state.
    test('Settings: the status lines promise nothing the member\'s own list does not', () => {
        const { notifCardWords, STILL_ASKING_LINE, ENABLE_FAILED_LINE, DISABLE_FAILED_LINE, MIRROR_OFF_LINE } = NOTIF_CARD_CORE;
        const kinds = [...settings.matchAll(/<span class="notif-kind"[^>]*>([^<]+?)(?: ·)?<\/span>/g)].map(m => m[1].trim());
        assert.ok(kinds.length >= 6 && kinds.includes('Pay reminder'), `premise: the card's list was read (${kinds.join(', ')})`);
        /** @type {string[]} */ const lines = [STILL_ASKING_LINE, ENABLE_FAILED_LINE, DISABLE_FAILED_LINE, MIRROR_OFF_LINE];
        let pointsAtList = 0;
        for (const state of /** @type {const} */ (['on', 'off-default', 'off-lapsed', 'denied', 'unsupported']))
            for (const offByChoice of [false, true]) for (const installed of [false, true])
                for (const [ios, android] of [[true, false], [false, true], [false, false]]) {
                    const w = /** @type {any} */ (notifCardWords({ supported: state !== 'unsupported', state, offByChoice, ios, android,
                        installed, appLabel: 'Home Label' }));
                    const said = [w.status, w.steps?.text, w.steps?.lead, w.steps?.route, w.steps?.tail]
                        .filter(Boolean).join(' ');
                    lines.push(said);
                    if (/listed above/.test(said)) pointsAtList++;
                }
        for (const said of lines) {
            assert.doesNotMatch(said, /pay cut-off|pay reminder/i, `a status line names the pay reminder, which only some members are sent: ${said}`);
            for (const k of kinds) assert.ok(!said.toLowerCase().includes(k.toLowerCase()), `a status line names "${k}" instead of pointing at the list: ${said}`);
        }
        assert.ok(pointsAtList > 0, 'premise: the on and off lines point at the list above, rather than naming its kinds');
    });
    test('the Staff Guide, which cannot know who reads it, says whom the reminder is for', () => {
        const line = guideLine;
        // The line names the reminder (the next test holds it to the card's words for it), so it must say who gets one.
        assert.match(line, /pay reminder/i, 'premise: the guide\'s line promises the pay reminder');
        for (const g of grades) assert.match(line, new RegExp(`\\b${g}\\b`), `the guide promises it without saying it is for ${g}: ${line}`);
    });
    // ONE WORDING (owner, 26 Nov 2026): the card, the Calendar's strip and the guide. The guide had drifted from
    // it, and promised "a timetable change" with no end, which Settings stopped listing once its one reminder had gone
    // — so from the day after, the guide promised a notification nobody was sent (4 Dec 2026).
    // Held to the card's OWN words, read from the card, so a rewording there moves this with it — the pay piece
    // included (5 Dec 2026), which says when the reminder comes instead of naming "the pay reminder" unexplained.
    test('the Staff Guide promises in the card\'s words, and no timetable change it cannot date', () => {
        const hint = [...settings.matchAll(/<span class="hint">((?:[^<]|<span\b[^>]*>[^<]*<\/span>)*)<\/span>/g)]
            .map(m => m[1]).find(h => h.includes('id="notifHintPay"')) ?? '';
        const pay = /<span\b[^>]*\bid="notifHintPay"[^>]*>([^<]*)<\/span>/.exec(hint)?.[1]?.replace(/^, and /, '');
        assert.ok(pay, `premise: the card's pay piece was read ("${hint}")`);
        // The subtitle says "new documents" (Satin 1.1: two lines at most); which documents is the card's list.
        const documents = ['Daily Huddle', 'Weekly Retail Circular', 'Marylebone Newsletter'];
        for (const d of documents) assert.ok(settings.includes(`data-kind="${d}"`), `premise: the card lists the ${d}`);
        const line = guideLine.replace(/<[^>]+>/g, '');
        for (const said of [...documents, pay]) assert.ok(line.toLowerCase().includes(said.toLowerCase()),
            `the guide's notifications line has drifted from the card's: no "${said}" in: ${line}`);
        assert.doesNotMatch(line, /timetable/i, `the guide promises a timetable change, which Settings lists only until its reminder is sent: ${line}`);
    });
    test('Settings names the two documents by their whole names', () => {
        // Each kind carries its name for the new design's chip (data-kind, settings.html), and the same whole name as its text.
        assert.match(settings, /<span class="notif-kind" data-kind="Weekly Retail Circular"[^>]*>Weekly Retail Circular ·<\/span> <span class="notif-kind" data-kind="Marylebone Newsletter"[^>]*>Marylebone Newsletter ·<\/span>/);
    });
});

// THE iPHONE INSTALL STEPS: ONE WORDING (Dec 2026)
// Three pages give them, and two named Safari and where its toolbar sits — wrong in every other iPhone browser, and in
// Safari itself from iOS 26. settings.html states the rule: name the CONTROL, never the browser or the position.
test('the iPhone install steps say where Share is in one wording, and never where on the screen or in which browser', () => {
    const steps = {
        'settings.html': /<li>(Tap <strong>Share<[^]*?)<\/li>/, 'staff-guide.html': /<div class="install-os">(iPhone[^]*?)<\/div>\s*<\/div>/,
        'moved.html (iPhone)': /data-device="ios" hidden>(Share is [^<]*)</, 'moved.html (either phone)': /data-device="other">(On an iPhone:[^<]*?) On Android/,
    };
    for (const [where, re] of Object.entries(steps)) {
        const said = re.exec(readFileSync(where.split(' ')[0], 'utf8'))?.[1].replace(/<[^>]+>/g, '').replace(/&nbsp;/g, ' ') ?? '';
        assert.match(said, /Share\b.* — on iOS 26 or later it is under •••/, `${where}: "${said}"`);
        assert.doesNotMatch(said, /Safari|Chrome|\b(bottom|top)\b/, `${where}: "${said}"`);
    }
});

// WHAT THE WORK EMAIL IS FOR (Nov 2026 review)
// CLAUDE.md's wording convention: the email is for "account recovery", and "Self-service recovery isn't
// available yet. For now, ask the admin if you forget your password." The card says exactly that; its ?
// panel kept the roadmap promise the convention replaced ("one day you can reset your own password by
// email. That is not built yet"). The panel is held to the card's own sentence.
describe('settings — the Work Email ? panel says what the card says the email is for', () => {
    const html = readFileSync('settings.html', 'utf8').replace(/\s+/g, ' ');
    const sentence = /Self-service recovery isn’t available yet\. For now, ask the admin if you forget your password/.exec(html)?.[0];
    const tip = TIPS['settings-tips.js']['work-email'].sections.flatMap((/** @type {any} */ s) => s.items)
        .map((/** @type {any} */ i) => i.html.replace(/<[^>]+>/g, '')).join(' ');

    test('premise: the card states the convention', () => {
        assert.ok(sentence, 'settings.html: the Work Email card no longer carries the convention\'s sentence');
    });
    test('the panel names account recovery and carries the card\'s sentence', () => {
        assert.match(tip, /account recovery/);
        assert.ok(sentence && tip.includes(sentence), `the Work Email ? panel reads: ${tip}`);
    });
    test('and makes no roadmap promise', () => {
        assert.doesNotMatch(tip, /one day|not built yet|coming soon/i);
    });
});

// …AND NEITHER DO THE CARD AND THE GUIDE (whole-app check, 17 Nov 2026)
// The card's explainer added "saving your email means it will be ready when it is", and the Staff Guide
// "worth adding now, ready for when it is" and "the surname default is on its way out": undated promises
// a reader takes as a plan. The convention states what works today, and both now say exactly that.
describe('the work email and password lines state today, and promise nothing', () => {
    const settings = readFileSync('settings.html', 'utf8').replace(/\s+/g, ' ');
    const guide = readFileSync('staff-guide.html', 'utf8').replace(/\s+/g, ' ');

    test('the card and the guide both give today\'s route', () => {
        assert.match(settings, /Self-service recovery isn’t available yet\. For now, ask the admin if you forget your password\./);
        // The guide writes its apostrophe as an entity, curly like the card's (5 Dec 2026).
        assert.match(guide, /Self-service recovery isn&rsquo;t available yet\. For now, ask the admin if you forget your password\./);
    });
    test('neither makes an undated promise', () => {
        for (const [where, text] of [['settings.html', settings], ['staff-guide.html', guide]]) {
            assert.doesNotMatch(text, /ready (?:for )?when it is|on its way out|coming soon/i, `${where} promises a future it does not date`);
        }
    });
});

// WHO CAN SEE THE SAVED EMAIL IS SAID OF THE EMAIL (18 Nov 2026)
// The 17 Nov wording put "…ask the admin if you forget your password." straight before "Only you and the
// admin can see it", so the nearest noun was the password — which nobody can see, as the Password card's
// own ? panel says. The card, its ? panel and the Staff Guide name the email, so the "it" has nothing to
// attach to.
describe('who can see the saved work email is said of the email, never of the password', () => {
    const settings = readFileSync('settings.html', 'utf8').replace(/\s+/g, ' ');
    const guide = readFileSync('staff-guide.html', 'utf8').replace(/\s+/g, ' ');
    const tip = TIPS['settings-tips.js']['work-email'].sections.flatMap((/** @type {any} */ s) => s.items)
        .map((/** @type {any} */ i) => i.html.replace(/<[^>]+>/g, '')).join(' ');

    for (const [where, text] of [['the Work Email card', settings], ['its ? panel', tip], ['the Staff Guide', guide]]) {
        test(`${where} names the email`, () => {
            assert.match(text, /Only you and the admins can see this email\b/);
            assert.doesNotMatch(text, /Only you and the admins can see it\b/, 'an "it" here reads as the password');
        });
    }
});

// THE DAY PANEL'S "CHANGED" LINE (whole-app check, 17 Nov 2026)
// The guide said a changed day shows "what your manager recorded instead", and members record their own
// leave and absence — the guide says so itself a little further down.
describe('the Staff Guide does not say only a manager changes a day', () => {
    const guide = readFileSync('staff-guide.html', 'utf8').replace(/\s+/g, ' ');
    test('premise: the guide says members record their own leave and absence', () => {
        assert.match(guide, /You can record leave and absence for <strong>yourself<\/strong>/);
    });
    test('the day panel line says what was recorded, not who recorded it', () => {
        assert.match(guide, /<strong>✓ As rostered<\/strong> if it still matches your pattern, or what was recorded instead/);
        assert.doesNotMatch(guide, /what your manager recorded instead/);
    });
});

for (const { js, html, noCardHeading } of PAGES) {
    describe(`${js} — tips content`, () => {
        const tips = TIPS[js];

        test('every entry has a title and a non-empty sections ARRAY', () => {
            const broken = Object.entries(tips)
                .filter(([, v]) => !v || typeof v.title !== 'string' || !Array.isArray(v.sections) || !v.sections.length)
                .map(([k, v]) => `${k} (sections: ${JSON.stringify(v && v.sections)})`);
            assert.deepEqual(broken, [],
                `${js}: these entries do not match the shape tips-lightbox.js renders:\n  ` +
                broken.join('\n  ') +
                '\nThe renderer does `for (const section of tips.sections)`, so a flat ' +
                '`{ title, items }` throws "tips.sections is not iterable" the moment the ? is tapped.');
        });

        test('every section carries an items array, and every item an icon + html', () => {
            const broken = [];
            for (const [key, v] of Object.entries(tips)) {
                (v.sections || []).forEach((sec, i) => {
                    if (!Array.isArray(sec.items) || !sec.items.length) {
                        broken.push(`${key}.sections[${i}] has no items array`);
                        return;
                    }
                    sec.items.forEach((item, j) => {
                        // Present AND not blank, as the Pay Calculator's panels are held above (test audit, 22 Dec
                        // 2026): an item with `icon: ''` and `html: ''` passed, and draws an empty row in the panel.
                        if (typeof item.icon !== 'string' || !item.icon.trim() || typeof item.html !== 'string' || !item.html.trim()) {
                            broken.push(`${key}.sections[${i}].items[${j}] is missing icon/html`);
                        }
                    });
                });
            }
            assert.deepEqual(broken, [], `${js}:\n  ${broken.join('\n  ')}`);
        });

        test(`every ? button in ${html} has content behind it`, () => {
            // The other half of the same failure: a button whose key is absent hits the renderer's
            // `if (!tips) return`, so it throws nothing and does nothing — a silently dead control,
            // which is harder to notice than a crash.
            const missing = readWiredCards(html).filter(k => !(k in tips));
            assert.deepEqual(missing, [],
                `${html}: ? button(s) with no CARD_TIPS entry: ${missing.join(', ')}. The panel opens ` +
                'to nothing — the button is inert rather than broken, so no error is ever reported.');
        });

        test(`every entry in ${js} is reachable from a ? button`, () => {
            const wired = new Set(readWiredCards(html));
            const orphans = Object.keys(tips).filter(k => !wired.has(k));
            assert.deepEqual(orphans, [],
                `${js}: CARD_TIPS entries no button can open: ${orphans.join(', ')}. Either the card ` +
                'lost its ? button or the key was renamed on one side only.');
        });

        // HOUSE STYLE, AS RENDERED (lightbox review R2, Nov 2026)
        // Visible copy uses ’ and “ ”, and a straight quote had drifted into four of these modules (36
        // apostrophes and 4 double quotes) because nothing looked. Read as the lightbox shows it, tags
        // stripped, so an attribute's own quotes (an href) are not counted.
        test(`no tip in ${js} shows a straight apostrophe or double quote`, () => {
            const straight = [];
            for (const [key, v] of Object.entries(tips)) {
                const texts = [v.title, ...v.sections.flatMap((/** @type {any} */ s) => [s.heading ?? '', ...s.items.map((/** @type {any} */ i) => i.html)])];
                for (const t of texts.map(h => String(h).replace(/<[^>]+>/g, ''))) {
                    if (/[A-Za-z]'[A-Za-z]|"/.test(t)) straight.push(`${key}: ${t.slice(0, 80)}`);
                }
            }
            assert.deepEqual(straight, [], `${js}: use ’ for an apostrophe and “ ” for quotes in visible copy`);
        });

        // A panel title is the dialog's aria-label (tips-lightbox.js), so an emoji there is read out before
        // the title; the card's header carries the emoji. And the title is the card's heading, so the
        // panel a reader opens is named as the card they opened it from ("Weekly Roster upload" was not).
        // Team Week View has no card, so no h2 to match: its title is the view's own name, checked with no emoji below.
        if (!noCardHeading) test(`every panel title in ${js} is its card's heading, with no emoji`, () => {
            const page = readFileSync(html, 'utf8');
            const wrong = [];
            for (const m of page.matchAll(/class="[^"]*btn-card-tips[^"]*"[^>]*data-card="([^"]+)"/g)) {
                const h2 = [...page.slice(0, m.index).matchAll(/<h2[^>]*>([\s\S]*?)<\/h2>/g)].pop()?.[1] ?? '';
                const heading = h2.replace(/<span aria-hidden="true">[^<]*<\/span>/g, '').replace(/<[^>]+>/g, '').replace(/&nbsp;/g, ' ').trim();
                const title = tips[m[1]]?.title ?? '';
                if (/\p{Extended_Pictographic}/u.test(title) || title !== heading) wrong.push(`${m[1]}: title “${title}”, card “${heading}”`);
            }
            assert.deepEqual(wrong, []);
        });
    });
}

// THE LEAVE SHEET'S AGE LIMIT IS THE FILE'S OWN CONSTANT (R2-19)
// "14 days" was typed twice in the panel while al-leave-file.js holds LEAVE_FILE_MAX_AGE_DAYS. Built
// with a stand-in, the panel must say the stand-in in both places.
describe('operations-tips.js — the leave sheet panel reads LEAVE_FILE_MAX_AGE_DAYS', () => {
    test('both of its age lines follow the constant', async () => {
        const text = JSON.stringify((await tipsWith('operations-tips.js', 'al-leave-file.js', { LEAVE_FILE_MAX_AGE_DAYS: 21 }))['annual-leave-sheet']);
        assert.equal(text.match(/more than 21 days old/g)?.length, 2, text);
        assert.doesNotMatch(text, /\b14 days\b/);
    });
});

test('admin-tips.js — the rest and days-in-a-row line follows the rules Save applies', async () => {
    const text = JSON.stringify(await tipsWith('admin-tips.js', 'admin-shift-rules.js', { LIMIT_WORDS: { rest: '11 hours’ rest', run: '9 days in a row', shift: '10 hours' } }));
    assert.match(text, /less than <strong>11 hours’ rest<\/strong>.*more than <strong>9 days in a row<\/strong>.*longer than <strong>10 hours<\/strong>/);
});

// THE LEAVE SHEET'S SAVE SAYS WHAT IT WRITES OVER (30 Nov 2026)
// The panel said the Save "never writes over a shift or work recorded there" after the Save had begun to ask
// before writing leave over a shift or an absence (al-leave-plan.js → `isShiftQuestion`, `isAbsenceQuestion`).
describe('operations-tips.js — the leave sheet panel says what the Save never writes over, and what it asks first', () => {
    test('never over work — RDW, an Other day or a Spare turn — and asks before a shift or an absence', () => {
        const items = TIPS['operations-tips.js']['annual-leave-sheet'].sections.flatMap((/** @type {any} */ s) => s.items.map((/** @type {any} */ i) => i.html));
        const adds = items.find((/** @type {string} */ h) => h.includes('<strong>adds</strong>'));
        assert.ok(adds, 'the Save’s first line is there');
        assert.match(adds, /never writes over work recorded there — RDW, an Other day or a Spare turn — and it asks before writing over a shift or an absence/);
        assert.doesNotMatch(items.join(' '), /never writes over a shift/, 'no line may say a shift is never written over');
    });
});

// ADMIN'S AND OPERATIONS' PANELS AGAINST THE SCREEN (help audit, 27 Dec 2026). Each line below named a control that is not
// there, or left out the case a colleague would be looking at. What the app does is read from the app, never restated.
describe('admin-tips.js and operations-tips.js — each line says what the screen does today', () => {
    const lines = (/** @type {any} */ panel) => panel.sections.flatMap((/** @type {any} */ s) => s.items.map((/** @type {any} */ i) => i.html));
    const one = (/** @type {any} */ panel, /** @type {RegExp} */ about) => {
        const found = lines(panel).filter((/** @type {string} */ h) => about.test(h));
        assert.equal(found.length, 1, `one line about ${about}`);
        return found[0];
    };
    const admin = TIPS['admin-tips.js'], ops = TIPS['operations-tips.js'];
    /** A Sunday some member's base roster has as Spare, and one with a shift. */
    const sundays = async () => {
        const { teamMembers, getBaseShift } = await import('../roster-data.js');
        for (const m of teamMembers.filter(t => !t.hidden)) {
            const all = Array.from({ length: 53 }, (_, i) => new Date(2026, 11, 27 + 7 * i));
            const spare = all.find(d => getBaseShift(m, d) === 'SPARE'), shift = all.find(d => /\d/.test(getBaseShift(m, d)));
            if (spare && shift) return { m, spare, shift };
        }
        return assert.fail('premise: somebody has both a Spare Sunday and a Sunday shift');
    };

    test('Several days at once: the folded bar is named before the buttons inside it', () => {
        const label = />([^<]+)<\/button>/.exec(readFileSync('admin.html', 'utf8').split('id="bulkBarToggle"')[1])?.[1] ?? '';
        const line = one(admin['change-shift'], /Mon–Fri/);
        assert.ok(label && line.includes(`<strong>${label}</strong>`), `the bar reads "${label}"; the line is: ${line}`);
        assert.ok(line.indexOf(label) < line.indexOf('Mon–Fri'));
    });
    test('the rest rule: who can save past it, with the button\'s own words, and what nobody can', async () => {
        const { CONFIG } = await import('../roster-data.js');
        const { canOverride, LIMIT_WORDS } = await import('../admin-shift-rules.js');
        const button = /yes: '([^']+)'/.exec(readFileSync('admin-app.js', 'utf8').split('askOverride:')[1])?.[1];
        const line = one(admin['change-shift'], /anybody else needs to ask/);
        assert.ok(line.includes(`only ${CONFIG.MASTER_ADMIN} can save it, with <strong>${button}</strong>`), line);
        assert.equal(canOverride(['length']), false, 'premise: too long by the clock is refused to everybody');
        assert.ok(line.includes(`longer than <strong>${LIMIT_WORDS.shift}</strong> by the clock can’t be saved by anybody`), line);
    });
    test('a rostered Sunday in a range: both cards say it becomes a rest day, a Spare one too', async () => {
        const { rangeSundayCorrections, sundayShiftWords } = await import('../admin-al-projection.js');
        const { formatISO } = await import('../date-format.js');
        const { m, spare, shift } = await sundays();
        const both = [spare, shift].map(formatISO);
        assert.deepEqual(rangeSundayCorrections({ dates: both, memberObj: m }), both, 'premise: both are set as rest days');
        for (const card of ['annual-leave', 'sick-days']) {
            const line = one(admin[card], /set as a rest day/);
            assert.match(line, /a shift or a (<strong>)?Spare(<\/strong>)? day on a Sunday/, card);
            assert.match(line, /already saved as worked/, card);
        }
        assert.doesNotMatch(sundayShiftWords(1), /shift/, 'the preview counts Spare Sundays too, so it may not call each one a shift');
    });
    test('Christmas leave and the Boxing Day in lieu: not on a Sunday', async () => {
        const { isChristmasDueByPattern } = await import('../christmas-leave.js');
        const due = (/** @type {number} */ year) => isChristmasDueByPattern(new Date(year, 11, 26), '08:00-16:30');
        assert.deepEqual([due(2026), due(2027)], [true, false], 'premise: 26 December 2027 is a Sunday, and nobody is due at work on it');
        assert.match(one(admin['annual-leave'], /shown on leave there automatically/), /From 2026, unless the day is a Sunday, .* costs nothing\./);
        assert.match(one(admin['annual-leave'], /earns one day of leave in lieu/), /in lieu, unless the day is a Sunday/);
    });
    test('Saved Changes: the leave sheet\'s and the new-line leave are not called hand-entered', () => {
        for (const f of ['al-leave-plan.js', 'al-line-move.js']) assert.match(readFileSync(f, 'utf8'), /source: 'manual'/, `premise: ${f} writes what the list shows untagged`);
        const line = one(admin['saved-changes'], /Everything else/);
        assert.match(line, /by hand, or by the admin in Operations \(leave from the clerks’ sheet, or moved to a new line\)/);
        assert.match(line, /for the admin to decide/, 'a manager reads this panel and never sees the review');
    });
    test('the Weekly Roster line names the button by the word it always carries', () => {
        // Its label counts: "Save 5 changes" (operations-roster-upload.js).
        assert.match(readFileSync('operations-roster-upload.js', 'utf8'), /`Save \$\{writes\} change/);
        const line = one(ops['weekly-roster'], /write the ticked days/);
        assert.match(line, /<strong>Save<\/strong>/);
        assert.doesNotMatch(line, /Save changes/);
    });
    test('the leave sheet says its Save sets the allowance too, and which people\'s leave it keeps', async () => {
        const { allowanceSetWords, REMOVAL_WORDS } = await import('../al-leave-words.js');
        assert.match(allowanceSetWords(/** @type {any} */ ({ year: 2026, sheet: 30, app: 32 })), /the Save sets the app’s figure to the sheet’s/);
        assert.match(one(ops['annual-leave-sheet'], /the Save also sets/), /sets the app’s figure to the sheet’s/);
        assert.match(one(ops['annual-leave-sheet'], /<strong>Undo this Save<\/strong>/), /any allowance it set/);
        assert.ok(REMOVAL_WORDS['no-totals'].startsWith('Kept'));
        assert.match(one(ops['annual-leave-sheet'], /also <strong>removes<\/strong>/), /no row of totals/);
    });
    test('Booked leave on a new line: “To mention” names all three kinds the card draws', async () => {
        const { movePills } = await import('../al-line-move-words.js');
        const none = { back: [], add: [], leaving: [], marked: [], held: [], beside: [], costs: [] };
        for (const kind of ['held', 'beside', 'costs']) assert.equal(movePills(/** @type {any} */ ({ ...none, [kind]: ['2030-03-12'] }))[0]?.text, '1 day to mention', kind);
        const line = one(ops['line-move'], /<strong>To mention<\/strong>/);
        for (const kind of [/something else recorded/, /right next to a holiday/, /cost nothing on the old line and costs a day on the new one/]) assert.match(line, kind);
    });
    test('the Error Log says one row can be several reports, as its button does', async () => {
        const { groupClientErrors } = await import('../client-errors.js');
        assert.equal(groupClientErrors(/** @type {any} */ ([{ id: '1', page: 'p', message: 'm' }, { id: '2', page: 'p', message: 'm' }])).length, 1);
        assert.match(one(ops['error-log'], /<strong>one row<\/strong>/), /<strong>✓&nbsp;Resolve all 3<\/strong>/);
    });
    test('Staff Login and the reset queue name the logins Set up accounts resets (sign-in audit E6, 13 Nov 2026)', () => {
        assert.match(one(ops['staff-login'], /<strong>resets<\/strong>/), /<strong>disabled<\/strong>.*<strong>no permissions<\/strong>/);
        assert.match(one(ops['reset-requests'], /“Account disabled”/), /the account is switched off.*their surname as the password/);
    });
    test('the three documents are opened from ☰, on whichever page the reader is', () => {
        for (const card of ['daily-huddle', 'weekly-circular', 'newsletter']) assert.doesNotMatch(one(ops[card], /open it from/), /Calendar/, card);
    });
    test('the Newsletter says when ☰ offers an issue, and when it stops (owner, 14 Nov 2026)', () => {
        assert.match(one(ops.newsletter, /six weeks<\/strong> from its date/), /then hides until the next upload/);
        assert.match(readFileSync('operations.html', 'utf8'), /id="newsletterUploadHint">PDF or Word — staff open it from <span role="img" aria-label="Menu">☰<\/span> for six weeks after its date</);
    });
    test('a file no longer in use loses its link, and gets no new one', () => {
        assert.match(one(ops['document-links'], /old copies stop working/), /every file in use a new link.*just loses its link/);
    });
});

// EACH READER'S OWN PANELS (settings-tips.js → `cardTipsFor`). The Install panel talked of Pay Calculator figures to people with no
// Pay Calculator (27 Dec 2026), and the Work Email one names Chiltern's domain only to those held to it.
describe('settings-tips.js — what each reader is told', () => {
    const says = (/** @type {any} */ panel) => JSON.stringify(panel.sections);
    test('no Pay Calculator: nothing about pay figures in the Install panel, and every other line kept', async () => {
        const { CARD_TIPS, cardTipsFor } = await import('../settings-tips.js');
        const tips = cardTipsFor({ anyDomainEmail: false, payFigures: false });
        assert.match(says(CARD_TIPS.install), /Pay Calculator/, 'premise: the panel does talk about pay');
        assert.doesNotMatch(says(tips.install), /pay/i);
        assert.equal(tips.install.sections[0].items.length, CARD_TIPS.install.sections[0].items.length - 1);
        assert.equal(tips['work-email'], CARD_TIPS['work-email']);
    });
    test('an address on any domain, and nothing different for everybody else', async () => {
        const { CARD_TIPS, cardTipsFor } = await import('../settings-tips.js');
        const tips = cardTipsFor({ anyDomainEmail: true, payFigures: true });
        assert.match(says(tips['work-email']), /whole work email address/);
        assert.doesNotMatch(says(tips['work-email']), /Chiltern work email/);
        assert.equal(tips.install, CARD_TIPS.install);
        assert.equal(cardTipsFor({ anyDomainEmail: false, payFigures: true }), CARD_TIPS);
    });
});
