// @ts-check
// @lane hygiene
/**
 * satin-badge-kinds.test.mjs — every shift badge Satin dresses by kind, it dresses EVERY kind.
 *
 * `shared-header.css` gives each kind of shift its badge (`.badge-early` … `.badge-unknown`). Satin re-dresses them as
 * its tile, one rule per kind, in each family that shows a badge: the day sheet's `.ddc-badge` (the end of index-loading.css) and
 * the card pages' `.shift-badge` (the Satin block that closes shared-cards.css: Admin's week AND Operations' roster review wear them, so they stayed shared when Admin's own rules moved, SATIN_ONLY_PLAN.md 2.9). A kind a family leaves out keeps TODAY'S badge inside the Satin page —
 * which is how the unreadable value's white badge with its dashed amber edge survived two Satin sweeps (the third
 * Satin check, 12 Dec 2026). So the list of kinds is read from shared-header.css, never written here.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (/** @type {string} */ f) => readFileSync(new URL(`../${f}`, import.meta.url), 'utf8');
const KINDS = [...read('shared-header.css').matchAll(/^\.(badge-[a-z]+)\s*\{/gm)].map(m => m[1])
    .filter(k => !['badge-page', 'badge-glyph'].includes(k));   // the header's page badge, not a shift's

test('shared-header.css still names the shift kinds this test reads', () => {
    for (const k of ['badge-rest', 'badge-early', 'badge-other', 'badge-unknown']) assert.ok(KINDS.includes(k), `${k} not found`);
});

// The card pages' family is read from BOTH sheets: the kinds every card page shows are shared, and Rest's is Admin's
// week alone (admin.css; elsewhere a Rest badge keeps the tile's plain default).
for (const [file, family] of [['index-loading.css', 'body.satinday .ddc-badge'], ['shared-cards.css admin.css', 'body.satinadmin .shift-badge']]) {
    test(`${family} dresses every kind of shift badge`, () => {
        const css = file.split(' ').map(read).join('\n');
        const esc = family.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        const missing = KINDS.filter(k => !new RegExp(`${esc}\\.${k}\\b`).test(css)
            && !new RegExp(`${esc.replace('\\.shift-badge', '[^{]*\\.shift-badge')}\\.${k}\\b`).test(css));
        assert.deepEqual(missing, [], `${file}: no Satin rule for ${missing.join(', ')}, so it keeps today's badge on a Satin page`);
    });
}
