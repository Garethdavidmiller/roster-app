// @ts-check
/**
 * doc-stamps.mjs — THE documents that carry a version stamp, how each stamp is found, and which are behind the
 * latest 0.10 milestone (CLAUDE.md → "Documentation update policy").
 *
 * One table, read by both gates: sw-asset-check.test.mjs (CI) over the tree, and githooks/pre-commit over the
 * commit as staged. Each kept its own copy until 18 Dec 2026, and pre-commit-parity.test.mjs held the two equal
 * — WHICH documents, and the pattern for each — because they had drifted twice: at v22.47 the hook's paths
 * did not follow a move into docs/ (four of five documents went unchecked, silently), and at v23.27 a row
 * renamed in CI's copy left the hook refusing every commit.
 *
 * A document that cannot be read, or whose stamp cannot be found, is reported as behind — never skipped: a
 * check that passes without looking is how the v22.47 move disabled four fifths of it in silence.
 */
import { hundredths } from './version-claims.mjs';

/** @typedef {{ file: string, re: RegExp, label: string }} DocStamp */

/** @type {readonly DocStamp[]} */
export const DOC_STAMPS = Object.freeze([
    // CLAUDE.md states the MILESTONE, not the current version — its row is labelled "Documentation milestone"
    // for that reason. It used to say "Current app version" and carry the exact figure, which rotted on every
    // release (23.23 while the app shipped 23.24, 23.25, 23.26) because bumping a doc row is not part of shipping.
    { file: 'CLAUDE.md',                    re: /Documentation milestone[^`]*`(\d+\.\d+)`/, label: '"Documentation milestone" line' },
    { file: 'docs/OPERATIONS_REFERENCE.md', re: /Last updated:[^\n]*?v(\d+\.\d+)/,       label: '"Last updated" header' },
    { file: 'docs/KNOWN_LIMITATIONS.md',    re: /Last updated:[^\n]*?v(\d+\.\d+)/,       label: '"Last updated" header' },
    { file: 'docs/ROADMAP.md',              re: /Last updated:[^\n]*?v(\d+\.\d+)/,       label: '"Last updated" header' },
]);

/**
 * The latest 0.10 milestone at or below `appVersion`, and every stamped document behind it — each named with
 * why. `read` returns a document's text, or null when it cannot be read.
 * @param {(file: string) => string|null} read @param {string} appVersion  NN.NN (anything else throws)
 * @returns {{ milestone: string, stale: string[] }}
 */
export function staleStamps(read, appVersion) {
    const floor = Math.floor(hundredths(appVersion) / 10) * 10;
    const stale = [];
    for (const { file, re, label } of DOC_STAMPS) {
        const text = read(file);
        if (text == null) { stale.push(`${file} (not readable — is it still at that path?)`); continue; }
        const m = re.exec(text);
        if (!m) { stale.push(`${file} (no version stamp found: its ${label})`); continue; }
        if (!/^\d+\.\d{2}$/.test(m[1])) { stale.push(`${file} (v${m[1]} is not two decimals)`); continue; }
        if (hundredths(m[1]) < floor) stale.push(`${file} (v${m[1]})`);
    }
    return { milestone: `v${(floor / 100).toFixed(2)}`, stale };
}
