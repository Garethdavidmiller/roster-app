// @lane hygiene
// @ts-nocheck
/**
 * paycalc-notice-order.test.mjs — the Pay page's notices open LAST, in their order, and only through
 * the safe opener: the Year to Date notice, then the Holiday Pay Premium notice (v26.22).
 *
 * Three contracts, all static, and the reason they are static is worth stating rather than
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

describe('the Pay notices queue behind everything else on the page', () => {

    test('the opener is RETURNED, not called at init', () => {
        // Calling it inside initPaycalcLightboxes puts it back in front of the forced set-password
        // overlay, which is decided after an auth round-trip while that function runs synchronously.
        // That was the behaviour until v21.91 and it is the state a "why is this returned?" cleanup
        // would restore.
        assert.match(LIGHTBOXES, /const showYtdNotice = \(function \(\) \{/,
            'paycalc-lightboxes.js should build the YTD opener');
        assert.match(LIGHTBOXES, /const showHppNotice = \(function \(\) \{/,
            'paycalc-lightboxes.js should build the premium notice\'s opener');
        assert.match(LIGHTBOXES, /return \{ openAboutLightbox, showPayNotice \}/,
            'showPayNotice — the one opener for both — must be part of the returned handle set');

        const initBody = LIGHTBOXES.slice(
            LIGHTBOXES.indexOf('export function initPaycalcLightboxes'),
            LIGHTBOXES.indexOf('return { openAboutLightbox'));
        assert.ok(!/^\s*show(?:Ytd|Hpp|Pay)Notice\(\)/m.test(initBody),
            'initPaycalcLightboxes must not open a notice itself — that is the race it was moved out of');
    });

    test('the coordinator opens them only after initPasswordForce settles', () => {
        // `initPasswordForce` returns Promise<boolean> and its own JSDoc says the value exists for
        // "the next overlay that has to queue behind this one". This is that overlay. A bare
        // `initPasswordForce(name, {});` beside a bare `showPayNotice();` reads as equivalent and
        // is not — it restores the race.
        // Assert the CHAIN, not proximity. The first version of this matched
        // `initPasswordForce(...)` within 120 characters of the opener, which a bare
        // `initPasswordForce(name, {}); showYtdNotice();` satisfied perfectly — the exact
        // regression the contract exists to stop, passing the contract. Caught by mutation.
        // A regex over `.catch(() => {})` is a nested-paren trap — the second attempt at this
        // contract failed its own baseline for exactly that. Read the span between the two calls
        // instead: chained means no statement separator crosses it.
        const from = APP.indexOf('initPasswordForce(');
        const to   = APP.indexOf('showPayNotice()');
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
        const stray = [...APP.matchAll(/(^|[;{}])\s*showPayNotice\(\)/gm)];
        assert.deepEqual(stray.map(m => m[0].trim()), [],
            'showPayNotice must be invoked ONLY from that chain, never as a statement of its own');

        const calls = [...APP.matchAll(/showPayNotice\(\)/g)];
        assert.equal(calls.length, 1, 'showPayNotice should be invoked exactly once, from that chain');
        assert.ok(!/show(?:Ytd|Hpp)Notice/.test(APP),
            'the coordinator opens the notices through showPayNotice alone — one of them called on its own skips the order');
    });

    test('each opens through openNoticeIfClear, never a bare .open()', () => {
        // The v19.53 rule. A bare `.open()` on a stacked notice runs its onClose, so it is archived
        // and flagged permanently seen by somebody who never saw it — and NOT opening leaves it
        // unflagged, so it simply returns next load. No behavioural test in the suite catches this:
        // removing `openNoticeIfClear` here leaves the e2e green, because the `_ownerPending` guard
        // covers for it. Measured by mutation on 28 Aug 2026.
        assert.equal([...LIGHTBOXES.matchAll(/return \(\) => openNoticeIfClear\(notice\)/g)].length, 2,
            'both openers — the Year to Date notice and the premium notice — must go through openNoticeIfClear');
        assert.ok(!/\bnotice\.open\(\)/.test(LIGHTBOXES),
            'a bare notice.open() archives and flags a notice nobody saw');
    });
});

// ── THE HOLIDAY PAY PREMIUM NOTICE (hpp_2526, owner 16 Nov 2026 — v26.22) ───────────────────────────
// Second in the Pay sequence. These read the wiring, as the contracts above do, and each names the
// regression an editor would make. What only a browser proves — the order across real loads, the link
// landing, the route ending in a figure, the refusals — is `e2e/paycalc-notices.spec.js` ("premium notice");
// its reader (`premiumStillToEstimate`) and its dates and link against the REAL payslip grid are
// `paycalc-hpp.test.mjs`, which can load that grid and this file cannot.
const HTML = read('./paycalc.html');
const HPP_IIFE = LIGHTBOXES.slice(LIGHTBOXES.indexOf('const showHppNotice = (function () {'),
    LIGHTBOXES.indexOf('})();', LIGHTBOXES.indexOf('const showHppNotice = (function () {')));
const HPP_MARKUP = HTML.slice(HTML.indexOf('<div id="noticeHppLightbox"'),
    HTML.indexOf('<!-- Shared-device data ownership prompt'));
/** A `const NAME = '…'` literal in the premium notice's IIFE. @param {string} name */
const hppConst = (name) => HPP_IIFE.match(new RegExp(`const ${name}\\s*=\\s*'([^']+)'`))?.[1];

describe('the Holiday Pay Premium notice comes second, and only to the member it is for', () => {

    test('the one opener asks the Year to Date notice first', () => {
        // `openNoticeIfClear` would leave the second unflagged if both were due, so the ORDER here is
        // which one a member sees first. Swapped, the premium notice could jump the queue on a load
        // where its own Year to Date check were ever loosened.
        assert.match(LIGHTBOXES, /const showPayNotice = \(\) => \{ if \(!lsAvailable\(\)\) return; showYtdNotice\(\); showHppNotice\(\); \};/,
            'showPayNotice must call the Year to Date opener, then the premium one');
    });

    test('it waits for the Year to Date notice, read as it is WIRED', () => {
        // Read once at wiring, before the lightbox exists, so it can never be due on the load the
        // Year to Date notice is answered — the Calendar's FOLLOWS rule. A check at OPEN time would
        // see the flag that notice's close had just set, and open the second straight after it.
        // …OR for that notice's END (App Notices review, 24 Nov 2026): its flag alone waits for ever once
        // the Year to Date notice's code is deleted, on a device that never saw it. The browser half of
        // this — the code removed, the premium notice still arriving — is e2e/paycalc-notices.spec.js → "still
        // comes once the Year to Date notice's code is gone".
        const follows = HPP_IIFE.indexOf('if (!lsGet(NOTICE_YTD_KEY) && !isNoticeExpired(YTD_NOTICE_DATE, YTD_NOTICE_DAYS)) return noop;');
        assert.ok(follows > -1, 'the premium notice must wait for NOTICE_YTD_KEY, or for that notice\'s own end');
        assert.match(LIGHTBOXES, /const NOTICE_DATE = YTD_NOTICE_DATE;/,
            'and that end must be the one the Year to Date notice itself expires on');
        assert.match(LIGHTBOXES, /isNoticeExpired\(NOTICE_DATE, YTD_NOTICE_DAYS\)/,
            'with the same number of days');
        assert.ok(follows < HPP_IIFE.indexOf('createLightbox('), 'and decide it before the lightbox is built');
        assert.ok(!/=>\s*\{?[^}]*NOTICE_YTD_KEY/.test(HPP_IIFE.slice(HPP_IIFE.indexOf('createLightbox('))),
            'never re-read at open time');
    });

    test('a link to a card, the ownership prompt, and a reader it is not for each keep it shut', () => {
        assert.match(HPP_IIFE, /if \(window\.location\.hash\) return noop;/,
            'any #fragment is a card a link opened: the notice must never cover it, and stays unflagged');
        assert.match(HPP_IIFE, /if \(_ownerPending\) return noop;/,
            'the data-ownership prompt goes first on its load');
        // Not theirs ('none') or already done ('done') keeps it shut — and UNFLAGGED. NOTICE_HPP_KEY is
        // the DEVICE's flag, so setting it for one member's answer would take the notice from the next
        // member signed in on that phone. e2e/paycalc-notices.spec.js runs that shared phone.
        assert.match(HPP_IIFE, /if \(!ty \|\| premiumStillToEstimate\(ty\) !== 'open'\) return noop;/,
            'a member it is not for, or who has done it, is kept out by premiumStillToEstimate');
        const reader = HPP_IIFE.split('\n').find(l => l.includes('premiumStillToEstimate(ty)')) ?? '';
        assert.ok(!reader.includes('lsSet'), `a per-member answer must never set the device's flag: ${reader.trim()}`);
        assert.equal(hppConst('TAX_YEAR'), '2025/26', 'the year whose premium the January 2027 payslip carries');
    });

    test('it runs from its posting day to 15 January, and its expiry flags it unseen', () => {
        assert.equal(hppConst('NOTICE_DATE'), '16 Nov 2026');
        assert.match(HPP_IIFE, /const STARTS\s*=\s*new Date\(2026, 10, 16\);/,
            'STARTS is the posting day, local midnight — a clock set before it cannot raise the notice');
        assert.match(HPP_IIFE, /if \(Date\.now\(\) < STARTS\.getTime\(\)\) return noop;/);
        assert.equal(hppConst('LAST_DAY'), '15 Jan 2027', 'owner, 20 Dec 2026 — paycalc-hpp.test.mjs holds it to the January payslip\'s cut-off');
        assert.match(HPP_IIFE,
            /if \(isNoticeExpired\(LAST_DAY, 1\) && !lsGet\(NOTICE_HPP_KEY\)\) \{ lsSet\(NOTICE_HPP_KEY, '1'\); return noop; \}/,
            'offered the whole of its last day, and flagged unseen from the next midnight');
        assert.match(HPP_MARKUP, /<div class="notice-date">Posted 16 November 2026<\/div>/,
            'the markup posts it the day the code does');
    });

    test('every answer is final: the ✕ and the link each set the flag — and there is no Not now', () => {
        // A one-off, like the Calendar's live notices. The link leaves the page, so a close that
        // never runs cannot be what flags it; and it is archived as it OPENS for the same reason.
        assert.match(HPP_IIFE, /onClose: markDone,/);
        // …and the link leaves by REPLACING the notice's history entry (overlay.js `followLinkOutOf`),
        // flagged first, for the click the browser follows itself (a new tab, a link to this page).
        // Already on that payslip (the Calendar's pay jump), the link only names a card: it closes the
        // notice and opens the card in place — e2e/paycalc-notices.spec.js → "already on that payslip".
        assert.match(HPP_IIFE, /getElementById\('noticeHppGo'\)\?\.addEventListener\('click', ev => \{\s*const e = [^;]+;\s*markDone\(\);\s*if \(followLinkOutOf\(notice, e\)\) return;/);
        // No "Not now" (owner, 9 Dec 2026): it did exactly what the ✕ does, so the card offered one answer twice.
        assert.doesNotMatch(HPP_IIFE, /noticeHppLater/);
        assert.match(HPP_IIFE, /onOpen: \(\) => \{\s*archiveNotice\(\{\s*id:\s*'hpp_2526',/,
            'archived to App Notices as it opens, under its id');
        assert.match(HPP_IIFE, /section: 'Pay',/);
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
        const at = HTML.indexOf('id="hppModeYtd"');
        const label = at > -1 ? HTML.slice(HTML.lastIndexOf('<label', at), HTML.indexOf('</label>', at)) : '';
        const radio = words(label.match(/class="hpp-mode-text"[^>]*>([\s\S]*?)<\/span>/)?.[1] ?? '');
        assert.ok(radio, 'premise: the rough-estimate radio is on the page');
        const quoted = [...HPP_MARKUP.matchAll(/<strong\b[^>]*>([\s\S]*?)<\/strong>/g)].map(m => words(m[1]));
        assert.ok(quoted.includes(radio), `the notice must quote the radio exactly: "${radio}"`);
        const ytdCard = heading('payslipCard');
        const hppHead = heading('hppCard');
        const hppCard = { ...hppHead, name: hppHead.name.replace(/\s*\(HPP\)$/, '') };   // the notice names it without its initials
        assert.deepEqual(ytdCard, { emoji: '📊', name: 'Year to Date Figures' });
        assert.deepEqual(hppCard, { emoji: '🏖️', name: 'Holiday Pay Premium' });
        assert.ok(quoted.includes(`${ytdCard.emoji} ${ytdCard.name}`), 'the Year to Date card, by its header');
        assert.ok(quoted.includes(`${hppCard.emoji} ${hppCard.name}`), 'the premium card, by its header');
        assert.ok(quoted.includes('Taxable Pay'), 'the payslip line, by its exact name (paycalc.md)');
        // One title, three places: the dialog's name, its heading and its App Notices entry.
        const title = HPP_MARKUP.match(/<div class="lightbox-app-name">([^<]+)<\/div>/)?.[1];
        assert.ok(title);
        assert.ok(HPP_MARKUP.includes(`aria-label="${title}"`), 'the dialog is named by its title');
        assert.ok(HPP_IIFE.includes(`title:   '${title}'`), 'App Notices files it under the same title');
    });
});
