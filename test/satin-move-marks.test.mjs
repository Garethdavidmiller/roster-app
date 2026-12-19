// @lane hygiene
/**
 * satin-move-marks.test.mjs — every rule in today's stylesheets that exists only because of Satin is marked, and listed
 * here by the page whose move to Satin only (docs/SATIN_ONLY_PLAN.md, Part 2) must deal with it.
 * Run: node scripts/run-tests.mjs test/satin-move-marks.test.mjs   (part of `npm run test:hygiene`)
 *
 * Two kinds live in today's (legacy) stylesheets, and a page's move treats them oppositely:
 *   · DELETE — today's design hiding what Satin adds (`.tr-route-tags { display: none }`). Satin only, the rule must go,
 *     or the page hides its own new parts.
 *   · KEEP — Satin's own rule that happens to sit in a legacy file (the guides' door, kept off paper). It moves with its
 *     page; deleting it with the legacy rules around it would break Satin.
 * Before this test they were found by reading comments, each worded its own way. Now each carries one tag on the line
 * above it, a comment reading `SATIN-MOVE <page> delete: …` or `SATIN-MOVE <page> keep: …`, and the table below is
 * each page's checklist.
 * A page's move deletes or moves its rows, and this table loses them in the same commit.
 *
 * What it cannot see is a new such rule left untagged. It catches the two shapes every one so far has had: a selector
 * naming one of Satin's own classes (`.sp-…`), and a `display: none` / `display: contents` rule whose comment says it
 * is "the new design's" or Satin's.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

const ROOT = resolve(import.meta.dirname, '..');

/** The pages of docs/SATIN_ONLY_PLAN.md's Part 2, in its order, and its two shared steps. */
const PAGES = ['settings', 'links-selector', 'newlink', 'trains', 'operations', 'link-designer', 'guides', 'paycalc',
    'admin', 'shared', 'calendar'];

/** THE CHECKLIST: page → what its move does with each tagged rule (the rule's selector, as written). */
const EXPECTED = {
    // shared: its two (Satin's print rule for the page head, and the rail's reading sizes) stayed where they were, the
    // shared sheets' own, at its move (2.10, 15 Dec 2026). calendar: its two (today's design hiding the withheld month's
    // ghost and card) went with its move (2.11, 15 Dec 2026). Every page has moved: nothing is left to tag.
};

/** The pages that have MOVED (Part 2), by their own stylesheet: Satin's rules are the page's own there, under its body
 *  class (`body.satinsettings …`), so a `.sp-` selector in them is the page's design, not a rule left behind. */
const MOVED_SHEETS = new Set(['settings.css', 'links-selector.css', 'newlink.css', 'trains.css',
    'operations-reports.css', 'link-designer-satin.css', 'guide-shell.css',   // the Link Designer's close its fifth part since its split (19 Dec 2026)
    'paycalc-fields.css', 'admin.css',   // 2.1–2.9, 13–15 Dec 2026 (Operations' and Pay's rules end their last parts; Admin's open its first)
    'shared-cards.css',                  // 2.10, 15 Dec 2026: the shared layer's, closing shared.css's last part
    'index-loading.css']);               // 2.11, 15 Dec 2026: the Calendar's, closing index.css's last part

const MARK = /\/\*\s*SATIN-MOVE\s+(\S+)\s+(\S+?):[^]*?\*\//y;

/** Every served stylesheet at the root (the join's `*-satin.css` sheets went with Part 2). */
const sheets = readdirSync(ROOT).filter(f => f.endsWith('.css'))
    .map(f => ({ f, css: readFileSync(join(ROOT, f), 'utf8') }));

/**
 * Walk a sheet's top level and its at-rule bodies: every rule with the comment before it and its tag, if any.
 * @param {string} css
 * @returns {{ selector: string, body: string, comment: string, tag: { page: string, action: string }|null }[]}
 */
function rulesOf(css) {
    const out = [];
    /** @param {number} from @param {number} to */
    const walk = (from, to) => {
        let i = from, comment = '', tag = null;
        while (i < to) {
            if (/\s/.test(css[i])) { i++; continue; }
            if (css.startsWith('/*', i)) {
                MARK.lastIndex = i;
                const m = MARK.exec(css);
                const end = css.indexOf('*/', i) + 2;
                if (m) tag = { page: m[1], action: m[2] }; else comment = css.slice(i, end);
                i = end; continue;
            }
            const open = css.indexOf('{', i);
            if (open < 0 || open >= to) break;
            let depth = 0, j = open;
            for (; j < to; j++) {
                if (css.startsWith('/*', j)) { j = css.indexOf('*/', j) + 1; continue; }
                if (css[j] === '{') depth++;
                else if (css[j] === '}' && --depth === 0) break;
            }
            const selector = css.slice(i, open).trim().replace(/\s+/g, ' ');
            const body = css.slice(open + 1, j);
            out.push({ selector, body, comment, tag });
            // An at-rule's inner rules are walked too, unless the at-rule itself is tagged (the tag covers its block).
            if (selector.startsWith('@') && !tag) walk(open + 1, j);
            comment = ''; tag = null; i = j + 1;
        }
    };
    walk(0, css.length);
    return out;
}

const all = sheets.flatMap(({ f, css }) => rulesOf(css).map(r => ({ f, ...r })));

test('every tag names a page of the plan and an action its move takes', () => {
    for (const r of all.filter(r => r.tag)) {
        assert.ok(PAGES.includes(r.tag.page), `${r.f}: "${r.tag.page}" is not a page of docs/SATIN_ONLY_PLAN.md (${PAGES.join(', ')})`);
        assert.ok(['delete', 'keep'].includes(r.tag.action), `${r.f}: "${r.tag.action}" — a tag says delete or keep`);
    }
});

test('the checklist: each page\'s tagged rules, as its move must find them', () => {
    /** @type {Record<string, string[]>} */
    const found = {};
    for (const r of all.filter(r => r.tag)) (found[r.tag.page] ??= []).push(`${r.tag.action} ${r.selector}`);
    assert.deepEqual(found, EXPECTED, 'a tag was added, moved or removed: update EXPECTED in the same commit');
});

test('no untagged rule in today\'s stylesheets styles a part only Satin draws', () => {
    const untagged = all.filter(r => !r.tag && !r.selector.startsWith('@') && /(?<![\w-])\.sp-/.test(r.selector))
        // `body[class*="satin"]`: the shared layer's rules for every Satin page at once (the sign-in card's lead line);
        // `body.spbar`, `body.spsub`: the Calendar's (its bar, and its sub-line under the month), as its markup carries them.
        .filter(r => !(MOVED_SHEETS.has(r.f) && /^body(?:\.(?:satin[\w-]+|spbar|spsub)|\[class\*="satin"\])[\s.:#[]/.test(r.selector)))
        .map(r => `${r.f}: ${r.selector}`);
    assert.deepEqual(untagged, [], 'tag each SATIN-MOVE <page> keep (or delete) and list it in EXPECTED');
});

test('no untagged rule hides what its comment calls the new design\'s', () => {
    const untagged = all.filter(r => !r.tag && /display:\s*(none|contents)/.test(r.body)
        && /new design's|Satin's (alone|own|to show)/i.test(r.comment))
        .map(r => `${r.f}: ${r.selector}`);
    assert.deepEqual(untagged, [], 'tag each SATIN-MOVE <page> delete and list it in EXPECTED');
});
