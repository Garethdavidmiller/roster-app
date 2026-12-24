// @lane hygiene
// @ts-nocheck
/**
 * paycalc-notice-order.test.mjs — the Pay page's notices open LAST, in their order, and only through
 * the safe opener: the Holiday Pay Premium notice (v26.22), alone since the Year to Date notice before it was
 * retired (20 Dec 2026).
 *
 * All static, and the reason they are static is worth stating rather than
 * apologising for. The rule they protect is about the ORDER two overlays reach the screen, and one
 * of those overlays — the forced set-password block — cannot be made to appear in the e2e suite:
 * `password-force.js` reads `passwordStatus` and fails open, and the hermetic Firebase stub cannot
 * produce the un-migrated `named` state that makes it show. Measured, not assumed (a probe on
 * 28 Aug 2026 got `pwForce: false` with every marker set). So the behavioural route is closed and
 * these read the wiring instead.
 *
 * That is a weaker test than driving the browser, and it is stronger than the alternative, which is
 * nothing. Each contract below is mutation-verified, and each names the regression a future editor
 * would actually make — every one of them looks like a tidy-up.
 *
 * The ownership-prompt half of the ordering IS covered behaviourally, in
 * `e2e/paycalc-notices.spec.js` → "the data-ownership prompt opens for legacy data, and alone".
 */

import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

// Tests live in test/ but address files from the repository root (moved 24 Nov 2026).
const REPO_ROOT_URL = new URL('../', import.meta.url);

const read = (/** @type {string} */ p) => readFileSync(new URL(p, REPO_ROOT_URL), 'utf8');
const APP        = read('./paycalc-app.js');
const LIGHTBOXES = read('./paycalc-lightboxes.js');

/** What `src` calls `name`: an import, or a key taken out of an object, may be given another. @param {string} src @param {string} name */
const localName = (src, name) => new RegExp(`(?:\\bimport|\\bconst)\\s*\\{[^{}]*\\b${name}(?:\\s+as\\s+|\\s*:\\s*)([\\w$]+)[^{}]*\\}`).exec(src)?.[1] ?? name;

describe('the Pay notices queue behind everything else on the page', () => {

    test('the opener is RETURNED, not called at init', () => {
        // Calling it inside initPaycalcLightboxes puts it back in front of the forced set-password
        // overlay, which is decided after an auth round-trip while that function runs synchronously.
        // That was the behaviour until v21.91 and it is the state a "why is this returned?" cleanup
        // would restore.
        const init = LIGHTBOXES.slice(LIGHTBOXES.search(/\bexport function initPaycalcLightboxes\b/));
        const returned = /\breturn\s*\{[^{}]*\bshowPayNotice\b(?:\s*:\s*([\w$]+))?[^{}]*\}/.exec(init);
        assert.ok(returned, 'showPayNotice — the one opener for the page\'s notices — must be part of the returned handle set');
        const opener = returned[1] ?? 'showPayNotice', show = localName(LIGHTBOXES, 'showPremiumNotice');
        const built = new RegExp(`\\bconst\\s+${opener}\\s*=\\s*\\(\\)\\s*=>\\s*\\{?\\s*${show}\\(\\s*\\{([^{}]*)\\}\\s*\\)`).exec(init);
        assert.ok(built, 'paycalc-lightboxes.js should build the page\'s one opener');
        // Never over a card a link opened (any `#…`), nor on the load the data-ownership prompt goes up.
        const held = /\bheld:\s*([\w$]+)/.exec(built[1])?.[1];
        const asks = new RegExp(`\\bconst\\s+${held}\\s*=\\s*window\\.location\\.hash\\s*!==\\s*(?:''|"")\\s*\\|\\|\\s*([\\w$]+)\\s*;`).exec(init);
        assert.ok(held && asks, 'the notice is not held on a load that a link sent to a card');
        assert.match(init, new RegExp(`\\bconst\\s+${asks[1]}\\s*=\\s*${localName(LIGHTBOXES, 'hasPendingLegacyMigration')}\\(`), 'nor on the load the ownership prompt goes up');
        assert.match(built[1], new RegExp(`\\bopenPremiumCard:\\s*${localName(LIGHTBOXES, 'showPremiumCard')}\\b`), 'its button opens the premium card');

        const calls = [...LIGHTBOXES.matchAll(new RegExp(`(?<![\\w$.])(?:${opener}|${show})\\s*\\(`, 'g'))].length;
        assert.equal(calls, 1, 'initPaycalcLightboxes must not open a notice itself — that is the race it was moved out of');
    });

    test('the coordinator opens them only after initPasswordForce settles', () => {
        // A bare `initPasswordForce(name, {});` beside a bare `showPayNotice();` reads as equivalent and
        // is not — it restores the race. So assert the CHAIN, not proximity: read the span between the
        // two calls, and chained means no statement separator crosses it.
        const opener = localName(APP, 'showPayNotice');
        const from = APP.search(new RegExp(`\\b${localName(APP, 'initPasswordForce')}\\s*\\(`));
        const to   = APP.search(new RegExp(`\\b${opener}\\s*\\(\\s*\\)`));
        assert.ok(from > -1 && to > from,
            'expected initPasswordForce to appear before showPayNotice in paycalc-app.js');
        const between = APP.slice(from, to);
        assert.ok(!between.includes(';'),
            'a `;` between initPasswordForce and showPayNotice means they are two statements, not a '
            + 'chain — the notices then race the overlay they are supposed to queue behind. Found:\n'
            + between.trim());
        assert.match(between, /\.(?:then|finally)\(/,
            'showPayNotice must hang off the initPasswordForce promise (.then/.finally)');

        // And nowhere else: a statement-level call is the same race by another route.
        const stray = [...APP.matchAll(new RegExp(`(^|[;{}])\\s*${opener}\\s*\\(\\s*\\)`, 'gm'))];
        assert.deepEqual(stray.map(m => m[0].trim()), [],
            'showPayNotice must be invoked ONLY from that chain, never as a statement of its own');

        const calls = [...APP.matchAll(new RegExp(`\\b${opener}\\s*\\(\\s*\\)`, 'g'))];
        assert.equal(calls.length, 1, 'showPayNotice should be invoked exactly once, from that chain');
        assert.ok(!/show(?:Ytd|Hpp)Notice/.test(APP),
            'the coordinator opens the notices through showPayNotice alone — one of them called on its own skips the order');
    });
});

// ── THE HOLIDAY PAY PREMIUM NOTICE (paycalc-notice.js) ─────────────────────────────────────────────
// Who it is for and what answers it are driven in notice-engine.test.mjs; its dates against the REAL payslip grid in
// paycalc-hpp.test.mjs; the order across real loads, and the route ending in a figure, in e2e/paycalc-notices.spec.js.
const HTML = read('./paycalc.html');
const ROW = read('./paycalc-notice.js');

describe('the Holiday Pay Premium notice', () => {
    test('nothing of it is left in the page: the card is built when it opens', () => {
        assert.doesNotMatch(HTML, /noticeHpp|noticeYtd/);
        assert.doesNotMatch(LIGHTBOXES, /noticeHpp|showYtdNotice/);
    });

    test('its words name the page\'s own controls, as the page names them', () => {
        // A member follows the notice by matching its words to the screen, so the labels it quotes
        // are the labels the page wears — a radio renamed, or a card retitled, strands them.
        // Read as WORDS, each label from its own element (29 Nov 2026): the card headings were matched as markup, and
        // a `&nbsp;` added to keep "Year to Date" on one line broke the check while every word stayed the same.
        const words = (/** @type {string} */ html) => html.replace(/<[^>]+>/g, '').replace(/&nbsp;|\u00a0/g, ' ').replace(/\s+/g, ' ').trim();
        /** A card's heading, found from the card's id: the emoji screen readers skip, and the name. @param {string} id */
        const heading = (id) => {
            const at = HTML.indexOf(`id="${id}"`);
            assert.ok(at > -1, `premise: #${id} is on the page`);
            const h2 = HTML.slice(at).match(/<h2\b[^>]*>([\s\S]*?)<\/h2>/)?.[1] ?? '';
            const icon = /<span\b[^>]*aria-hidden="true"[^>]*>([\s\S]*?)<\/span>/;
            return { emoji: words(h2.match(icon)?.[1] ?? ''), name: words(h2.replace(icon, '')) };
        };
        const hppHead = heading('hppCard');
        const hppCard = { ...hppHead, name: hppHead.name.replace(/\s*\(HPP\)$/, '') };   // the notice names it without its initials
        assert.deepEqual(hppCard, { emoji: '🏖️', name: 'Holiday Pay Premium' });
        const button = words(ROW.match(/\bgo:\s*\{\s*label:\s*(['"])(.+?)\1\s*\}/)?.[2] ?? '');
        assert.equal(button, `Open ${hppCard.emoji} ${hppCard.name} &rarr;`, 'the button names the card it opens, by its header');
        const quoted = [...ROW.matchAll(/<strong\b[^>]*>([\s\S]*?)<\/strong>/g)].map(m => words(m[1]));
        for (const line of ['Taxable Pay', 'Holiday Pay Premium']) assert.ok(quoted.includes(line), `the payslip line, by its exact name (paycalc.md): ${line}`);
    });
});
