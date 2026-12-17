// @lane hygiene
/**
 * stylesheet-ratchet.test.mjs — an already-large stylesheet may not get larger (v25.23).
 * Run: node scripts/run-tests.mjs test/stylesheet-ratchet.test.mjs   (part of `npm run test:hygiene`)
 *
 * ── WHY THIS EXISTS ─────────────────────────────────────────────────────────────────────────────
 *
 * `coordinator-ratchet.test.mjs` has held the large JS modules since August 2026, and nothing held
 * the stylesheets. The full check of 3 November 2026 measured index.css at 3,861 lines and shared.css
 * at 3,852, both still growing with every release, with no line anywhere that said "this is large
 * now, and growing it is a decision". This is that line.
 *
 * ── THE SAME MECHANISM, AND ITS RULES ───────────────────────────────────────────────────────────
 *
 * A RATCHET, not a limit — read the module ratchet's header, which argues each of these:
 *   · a cap is SET at the measured size + 50, rounded up to the next 50, so a sheet has 50–99 lines
 *     of room on the day it is set: enough for a fix, nowhere near enough for a new surface;
 *   · caps only go DOWN: when rules leave a sheet, lower its cap in the same commit, or the saving
 *     is banked as headroom and the ratchet loosens while appearing to hold;
 *   · a sheet crossing LARGE_THRESHOLD without a line here fails — becoming large is a decision.
 *
 * **The figures are written by `npm run ratchets:update`**, which lowers each cap to that rule for the
 * sheet's size and never raises one — a raise stays the deliberate edit described below.
 *
 * ── WHAT A GOOD RESPONSE LOOKS LIKE WHEN THIS FAILS ────────────────────────────────────────────
 *
 * CSS has no "extract the rule into a testable module", so the three responses are different here:
 *
 *   DELETE   — the commonest cause, and the default to look for first. A rule for a class nothing
 *              emits any more, a superseded block left beside its replacement, a comment that has
 *              become a changelog. v25.20 removed four such blocks in one pass.
 *   MOVE     — a rule in the wrong sheet: a page's rule that every page needs belongs in shared.css
 *              (and shared.css's cap goes up by what this one's comes down), or one page's rules
 *              sitting in shared.css belong in that page's sheet.
 *   RAISE    — neither: the surface is genuinely new and genuinely this sheet's. Legitimate, and
 *              DELIBERATE — say why beside the number, as the module ratchet's table does.
 */

import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { REPO_ROOT_URL, readRepoFile, countLines, LARGE_THRESHOLD, stylesheets } from '../scripts/ratchet-rules.mjs';

// Tests live in test/ but address files from the repository root (moved 24 Nov 2026). How a sheet is
// measured and LARGE_THRESHOLD (below it a stylesheet is free to grow — the same figure as the module
// ratchet's) are scripts/ratchet-rules.mjs's, shared with `npm run ratchets:update`.
/** Newline count — what `wc -l` reports, and what the caps below were measured with. */
const lines = (/** @type {string} */ f) => countLines(readRepoFile(f, REPO_ROOT_URL));

/**
 * Measured on 3 Nov 2026 with v25.22 in, + 50, rounded up to the next 50. ⚠️ THESE MAY ONLY GO DOWN.
 */
const CAPS = {
    // 3950 → 3600 (8 Nov 2026, at 3,502): changelog comments cut to their reasons, dead and duplicated
    // rules out.
    // Held at 3600 on 16 Nov 2026, at 3,599 of 3,600: six comments that had become a changelog were cut to
    // their reasons (3,591). The nine lines are kept as room for the next fix rather than taken as a cut,
    // because a sheet at its cap fails on a one-line comment — next time something LEAVES, bring this down.
    // 3600 → 3550 (16 Nov 2026, at 3,493): comments that had become a changelog cut to their reasons; no rule
    // changed (the sheet with its comments stripped is identical).
    // 3550 → 3609 (25 Nov 2026, at 3,453), MOVED, not grown: the About panel's Tips section (`.lightbox-tips`,
    // `.lightbox-tip` and its keyboard-only and touch-only rows, `.lightbox-tip-key`) came here from shared.css,
    // index.html being its only user; raised by the 59 lines it gained, and shared.css's cap came down.
    // 3609 → 3573 (29 Nov 2026, at 3,572), MOVED out: the phone sheet's recipe (`.lb-sheet` — shape, handle, dim, slide)
    // went to shared.css when the pickers became sheets too, and shared.css's cap went up by the same 36 lines.
    // 3573 → 3550 (29 Nov 2026): reset after a comment trim (3,496 measured), measured + 50, rounded up.
    // 3550 → 900 (3 Dec 2026, at 835), SPLIT, not cut: at 3,549 of 3,550 every fix cost a comment, so the sheet was
    // cut at its component borders, with no rule changed, into the seven files below, each capped by the rule
    // (measured + 50, rounded up). A page links all seven in order (STYLESHEET_PARTS, scripts/app-pages.mjs).
    'index.css':          785,   // the Calendar's chrome, controls, prompt strips, month grid and legend
    'index-layouts.css':  400,   // desktop, tablet, short-window and phone-on-its-side layouts
    'index-team.css':     600,   // Team Week View and its "On with" card
    'index-print.css':    450,   // paper: the month and Team View
    'index-panels.css':   700,   // the splash, About's Tips, the day panel and the leave panel
    'index-viewers.css':  450,   // the Huddle viewer, the Circular/Newsletter viewer and the month jump
    // 450 → 1150 (15 Dec 2026, at 1,059), MOVED, not grown: the Calendar's move to Satin only (docs/SATIN_ONLY_PLAN.md 2.11)
    // brought its Satin part home — the 699 lines of index-satin.css, which is deleted — to the end of the page's last part,
    // so the cascade is unchanged; the legacy declarations Satin replaced on both pages that load the sheet (the Calendar and
    // the Links Selector) left index.css, -layouts, -team, -print and -panels, and the first three caps came down. Measured + 50,
    // rounded up.
    // 1150 → 1165 (17 Dec 2026): MOVED, not grown — the Calendar check's skip link and pointer rules are Satin's, so they
    // came here from index.css (satin-move-marks.test.mjs), and index.css's cap came down by the same 15.
    'index-loading.css':  1165,  // loading, withheld and stored-copy states, lock cards, boot skeleton, workspace gate; then Satin's rules
    // 3950 → 3850 (Nov 2026, at 3,781): comments that had become a changelog went back to the reason they
    // left, stale claims were corrected, and the drawer pills' nine colour pairs and the sheet's four ✕
    // colours became one block each.
    // 3850 → 3849 (13 Nov 2026, at 3,849): the dialog's option row (`confirmWithOption`) came in at its cap, and two
    // of the dialog's own comments that had become a changelog made the room — the ceiling follows the sheet down.
    // 3849 → 3800 (16 Nov 2026, at 3,709): thirty-one comments that had become a changelog cut to their reasons;
    // no rule changed (the sheet with its comments stripped is identical).
    // 3800 → 3830 (22 Nov 2026, at 3,826), a deliberate RAISE: the card header's larger-text rule (an em
    // container query, the shared header's own — every card page draws it), the app header's gap, the hint's
    // `text-wrap` and the gold-wash token pair three pages had each copied. The sheet was at 3,799 of 3,800.
    // 3830 → 3855 (24 Nov 2026, at 3,851), MOVED, not grown: the refusal card's parts came here from paycalc.css
    // when Admin gained one too (`.role-card`), and paycalc.css's cap came down by the same 25 lines.
    // 3855 → 3764 (25 Nov 2026, at 3,764), MOVED out: blocks one page uses went to that page's sheet — the
    // About panel's Tips section to index.css, `.help-btn` and `.lightbox-privacy` to paycalc.css (91 lines);
    // those two caps went up by what each gained. At the measured size: the room the sheet had is spent.
    // 3764 → 3772 (26 Nov 2026, at 3,772), a deliberate RAISE of eight lines: the Tips panel's "What these words mean"
    // link (glossary.js), which every page's ? panel can draw, so it can live nowhere else; and the glossary row's
    // button reset in the drawer, one selector added to the circular, newsletter and App Notices rule.
    // 3772 → 3776 (26 Nov 2026, at 3,776), a RAISE of four lines from the polish review: the picker chevron's own
    // size on the sign-in card, the refusal footer's even wrap, the tips' even wrap —
    // each a rule on a shared surface (the sign-in card, the Tips panel, the card header), so it can live nowhere else.
    // 3786 → 3789 (27 Nov 2026, at 3,789), a RAISE of three lines: the drawer's document rows' latest date
    // (doc-dates.js), which every page's drawer draws, so it can live nowhere else.
    // 3789 → 3791 (27 Nov 2026): the Links Selector's drawer pill and its hover, beside every other page's pill.
    // 3791 → 3793 (27 Nov 2026, at 3,793), a RAISE of two lines: the sub-page header's badge shrinking to its emoji
    // when the app's name would be cut (`fitHeaderBadge`), a rule on every sub-page's header, so it can live nowhere else.
    // 3793 → 3796 (28 Nov 2026, at 3,796), a RAISE of three lines: the Links Selector notice's sky-blue badge, its App
    // Notices section colour and that colour's on-navy token — a notice and the drawer's archive, so nowhere else.
    // 3796 → 3832 (29 Nov 2026, at 3,829), MOVED, not grown: the phone sheet's recipe came here from index.css (36
    // lines; that cap came down by them) for the five sheets on every page; the pickers' own sheet rules and the
    // fade drawn in a sheet's ground were paid for by cutting the picker and date-picker comments to their reasons.
    // 3832 → 3875 (29 Nov 2026, at 3,875), MOVED: the status strip Settings and Operations now share (owner: "why are
    // the two messages at the top not consistent") came here from settings.css, which lost 39 lines, and operations.css 18.
    // 3875 → 3850 (29 Nov 2026): reset after a comment trim (3,777 measured), measured + 50, rounded up.
    // 3870 → 3885 (2 Dec 2026, at 3,881), a RAISE of fifteen: the history notice's 📜 History section (its sepia token,
    // its on-navy twin, the badge and the App Notices colour) and the notice photo, its credit and a link in a notice's
    // prose (`.notice-photo`, `.notice-main a`) — notices and the drawer's archive, so nowhere else.
    // 3885 → 600 (3 Dec 2026, at 526), SPLIT, not cut: at 3,881 of 3,885 every fix cost a comment, so the sheet was
    // cut at its component borders, with no rule changed, into the seven files below, each capped by the rule
    // (measured + 50, rounded up). Every page links all seven in order (STYLESHEET_PARTS, scripts/app-pages.mjs).
    // A rule moving between two of them moves its lines from one cap to the other, as between any two sheets.
    'shared.css':          600,   // the tokens: every page's colours, type, corners, motion, sizes, layers
    'shared-base.css':     500,   // the reset, the app-drawn controls and OS surfaces, December's background (temporary), utilities
    // 2.10 (15 Dec 2026, docs/SATIN_ONLY_PLAN.md): the shared layer moved to Satin only, and the legacy declarations Satin
    // replaced on every page left the overlays (1,163 → 1,056), the drawer (787 → 638) and the sign-in card (391 → 370);
    // those caps came down. shared-satin.css (cap 800) went: its rules close shared-cards.css, where the sheet was
    // linked, so the cascade is unchanged — MOVED, not grown; measured + 50, rounded up.
    'shared-overlays.css': 1150,  // lightbox base, bottom sheets, dialog, About, pickers, date picker, page badge, notices
    'shared-header.css':   300,   // the sub-pages' header and the shift-type badges
    'shared-nav.css':      700,   // the nav drawer
    'shared-login.css':    450,   // the sign-in card and the boot placeholder
    'shared-cards.css':    1250,  // the card components: header system, buttons, Tips, notes; then Satin's shared layer
    // 3776 → 3786 (27 Nov 2026): the Pages mirror's desktop line, a new surface on every page and the sign-in card.
    // 2700 → 2650 (Nov 2026, at 2,574): the week grid's five-column template and the two blocks that
    // restated the stacked one over it became one rule; dead and inert rules out (css-admin-ops-15).
    // 2650 → 2600 (16 Nov 2026 (tidy-up), at 2,506): comments that had become a changelog cut to their reasons.
    // 2600 → 500 (4 Dec 2026, at 450), SPLIT, not cut: cut at its component borders, with no rule changed, into
    // the seven files below, each capped by the rule (measured + 50, rounded up). The page links all seven in
    // order (STYLESHEET_PARTS, scripts/app-pages.mjs).
    // 500 → 900 (15 Dec 2026, at 817), MOVED, not grown: Admin's move to Satin only (docs/SATIN_ONLY_PLAN.md 2.9) brought
    // its Satin rules home — the 350 lines design/satin/join-satin.py joined into shared-satin.css, whose cap comes down
    // by the same — to the START of the page's first part, where they keep their place in the cascade. Measured + 50,
    // rounded up. Its legacy rules stayed at the shared layer's move (step 10).
    'admin.css':          900,   // Satin's rules; then the frame: layout, cards, member bar, "Recording for", leave banner, week navigation
    'admin-bulk.css':     300,   // the bulk bar
    'admin-grid.css':     650,   // the week grid, the change preview, feedback, the over-allowance question, the toast
    'admin-saved.css':    300,   // Saved Changes
    'admin-leave.css':    600,   // the leave and absence cards: range picker, year chips, recorded dates, leave year
    'admin-layouts.css':  500,   // touch sizes, the unsaved banner, the widths, paper, the header badge and page colour
    'admin-staged.css':   300,   // the header leave chip, the Unsaved bar, All staff, Other day controls, the receipt
    // 2650 → 2150 (22 Nov 2026, at 2,074): comments that had become a changelog cut to their reasons; no rule
    // changed (the sheet with its comments stripped is identical).
    // 2150 → 2350 (14 Dec 2026, at 2,302): moved, not grown — link-designer-satin.css's 218 lines became the page's own
    // at its move to Satin only (docs/SATIN_ONLY_PLAN.md 2.6), and that file was deleted.
    'link-designer.css':      2350,
    // 2150 → 2300 (14 Nov 2026, at 2,244), a deliberate RAISE: the Annual Leave sheet card is a new
    // surface and this page's alone — a summary, a fold per person, chips and day rows, in 112 compact
    // lines; the Save's questions, boxes and receipt brought it to 2,288 (v26.13). A dead-rule sweep
    // found nothing to delete first: every class the sheet styles is emitted, the speed-* and al-sheet-*
    // modifiers by template.
    // 2300 → 2250 (16 Nov 2026 (tidy-up), at 2,159): comments that had become a changelog cut to their reasons.
    // 2250 → 300 (4 Dec 2026, at 242), SPLIT, not cut: at 2,169 of 2,250, cut at its component borders with no rule
    // changed into the six files below, each capped by the rule (measured + 50, rounded up); the page links all six
    // in order (STYLESHEET_PARTS, scripts/app-pages.mjs). The one comment dropped said the file was all the page's CSS.
    // All six brought DOWN (16 Dec 2026, the Operations drawing audit): 79 rules and 339 declarations that Satin's rules
    // restated were deleted, each measured idle in every state and the page compared pixel for pixel before and after;
    // measured + 50, rounded up (172, 364, 248, 367, 170 and 766 lines).
    'operations.css':          250,   // the frame, the needs-attention strip, the Huddle upload card
    'operations-roster.css':   450,   // the roster upload card
    'operations-review.css':   300,   // the roster review's rows, the form inputs, the widths
    'operations-accounts.css': 450,   // work email, account status, account setup, error log, reset requests
    'operations-leave.css':    250,   // the Annual Leave sheet card
    // Moved, not grown (SATIN_ONLY_PLAN.md 2.5, 13 Dec 2026): the page's last part brought Operations' Satin part home — the
    // 368 lines of operations-satin.css, which is deleted — at its end, so the cascade is the one it had. 922, + 50, rounded up.
    'operations-reports.css':   850,  // Usage and App Speed, the attention strip's place, then Operations' Satin rules
    // 2100 → 1950 on 8 Nov 2026, brought DOWN (2,099 measured lines to 1,891): changelog comments cut
    // to their reasons, and rules that shared.css's `.hidden` or an identical twin already set.
    // 1950 → 1925 (24 Nov 2026, at 1,890): the refusal card's parts moved to shared.css (`.role-card`), Admin's too.
    // 1925 → 1969 (25 Nov 2026, at 1,941), MOVED, not grown: `.help-btn` and `.lightbox-privacy` came here from
    // shared.css, this page being the only user of both; raised by the 44 lines it gained.
    // 1969 → 1950 (29 Nov 2026): reset after a comment trim (1,899 measured), measured + 50, rounded up.
    // 1950 → 300 (4 Dec 2026, at 208), SPLIT, not cut: at 1,850 of 1,950, cut at its component borders with no rule
    // changed into the six files below, each capped by the rule (measured + 50, rounded up); the page links all six
    // in order (STYLESHEET_PARTS, scripts/app-pages.mjs).
    'paycalc.css':             300,   // the page's tokens, the shared recipes it leans on, the period selector
    'paycalc-result.css':      350,   // the result card, the content cards, the ? panels, Show more
    'paycalc-hours.css':       600,   // the hours rows, the refusal card, the no-storage state, About
    'paycalc-layouts.css':     350,   // the widths, paper, the Year to Date notice, reduced motion
    'paycalc-panels.css':      400,   // converter, collapsibles, tax-year tabs, ticks, take-home bar, roster suggestion
    // 350 → 800 (15 Dec 2026, at 715), MOVED, not grown: the Pay Calculator's move to Satin only (docs/SATIN_ONLY_PLAN.md
    // 2.8) brought its Satin part home — the 454 lines of paycalc-satin.css, which is deleted — to the end of the page's last
    // part, so the cascade is unchanged. Measured + 50, rounded up. Its legacy rules stayed at the shared layer's move (step 10).
    'paycalc-fields.css':      800,   // field utilities, Back up, refusals, Fill the year, the comparison; then Satin's rules
    // NEW on 18 Nov 2026, at 913, a deliberate RAISE: a phone's larger text — container queries in em that keep
    // the Day control, the weekday totals and a station's card on the screen (css-tokens.md → "Larger text"). The
    // surface is this sheet's alone. A dead-rule sweep found nothing to delete first: every class the sheet styles
    // is emitted, the -- modifiers by template. The block's general argument went to the rules doc, not twice.
    // 1000 → 1300 (13 Dec 2026, at 1,224), MOVED, not grown: Trains' move to Satin only (docs/SATIN_ONLY_PLAN.md 2.4)
    // brought its Satin part home — the 238 lines of trains-satin.css, which is deleted — and two rules of today's design
    // that hid Satin's parts went. Measured + 50, rounded up. Its legacy rules stayed at the shared layer's move (step 10).
    'trains.css':     1300,
    // NEW at 1000 (13 Dec 2026, at 945), MOVED, not grown: New CEA Link's move to Satin only (docs/SATIN_ONLY_PLAN.md
    // 2.3) brought its Satin part home — the 203 lines of newlink-satin.css, which is deleted — so the page loads one sheet
    // of 945 lines where it loaded two of 742 and 203. Measured + 50, rounded up. Its legacy rules stayed at the
    // shared layer's move (step 10), which took only the shared sheets'.
    'newlink.css':    1000,
};

describe('an already-large stylesheet may not get larger', () => {
    for (const [file, cap] of Object.entries(CAPS)) {
        test(`${file} stays within ${cap} lines`, () => {
            const n = lines(file);
            assert.ok(n <= cap,
                `${file} is ${n} lines, over its ${cap}-line cap.\n\n`
                + 'Look first for rules nothing emits any more, then for rules in the wrong sheet. If the\n'
                + 'growth is a genuinely new surface that belongs here, raise the cap deliberately and\n'
                + 'say why beside it. (This file\'s header has the three responses.)');
        });
    }

    test('every large stylesheet is IN the table — a new one is a decision, not an accident', () => {
        const untracked = stylesheets()
            .filter(f => !(f in CAPS) && lines(f) > LARGE_THRESHOLD);
        assert.deepEqual(untracked, [],
            `these stylesheets have crossed ${LARGE_THRESHOLD} lines and are not capped:\n  `
            + untracked.map(f => `${f} (${lines(f)})`).join('\n  '));
    });

    test('and the caps are not quietly generous', () => {
        // GUARD THE GUARD — a cap far above its sheet enforces nothing. 200 lines is well past the
        // next-50 rounding, so it can only mean rules left and the cap did not come down with them.
        const slack = Object.entries(CAPS)
            .map(([f, cap]) => [f, cap - lines(f)])
            .filter(([, gap]) => Number(gap) > 200)
            .map(([f, gap]) => `${f} has ${gap} lines of slack — lower its cap`);
        assert.deepEqual(slack, [], 'a cap has drifted above its sheet:\n  ' + slack.join('\n  '));
    });

    test('every capped sheet exists', () => {
        for (const f of Object.keys(CAPS)) assert.ok(lines(f) > 0, `${f} is capped but missing or empty`);
    });
});
