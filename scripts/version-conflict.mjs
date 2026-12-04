// @ts-check
/**
 * version-conflict.mjs — PURE: a merge's conflict blocks in roster-data.js or service-worker.js, resolved where
 * nothing but the version, or lines `npm run generate:copies` writes, is in dispute. Used by bump-version.mjs.
 *
 * WHY (4 Dec 2026). Two sessions release in parallel, so merging main into a branch conflicts on APP_VERSION
 * almost every time. It was resolved by hand by taking one side of each WHOLE FILE (`git checkout --ours`), and
 * that silently dropped what git had already merged cleanly from the other side: a notice photo main had added
 * to the worker's precache list went, and nothing failed. Only the conflict BLOCKS are in dispute, so only they
 * are resolved here, and every line outside them is kept exactly as git merged it.
 *
 * A BLOCK IS RESOLVED ONLY WHEN THE TWO SIDES DIFFER IN NOTHING THAT MATTERS: with the APP_VERSION line and the
 * generated lines left out, they must be identical. Then this side ("ours") is kept, the caller writes the new
 * version over it, and `generate:copies` rewrites the generated lines from the source. Any other difference is a
 * real conflict the reader must decide, so the whole file is refused and nothing is written.
 *
 * GENERATED LINES are those between a `// GENERATED …` comment and its `// END GENERATED …` (the worker's module
 * list), and a single line carrying `// GENERATED` itself (the Firebase SDK version).
 */

const VERSION = /APP_VERSION = '(\d+\.\d+)'/;
const START = /^\s*\/\/ GENERATED\b/;
const END = /^\s*\/\/ END GENERATED\b/;

/**
 * @param {string} src  the file as git left it, conflict markers included
 * @returns {{ conflicted: boolean, text: string, ours: string|null, theirs: string|null, generated: boolean, refused: string|null }}
 *   ours / theirs — the version each side of the merge held (theirs: the side being merged in);
 *   generated — a generated line was in dispute, so `generate:copies` must run;
 *   refused — why a block could not be resolved (`text` is then the input, unchanged)
 */
export function resolveVersionConflicts(src) {
    const lines = src.split('\n');
    if (!lines.some(l => l.startsWith('<<<<<<< '))) return { conflicted: false, text: src, ours: null, theirs: null, generated: false, refused: null };
    /** @type {string[]} */ const out = [];
    let inGenerated = false;
    let generated = false;
    /** @type {string|null} */ let ours = null;
    /** @type {string|null} */ let theirs = null;
    for (let i = 0; i < lines.length; i++) {
        const line = lines[i];
        if (!line.startsWith('<<<<<<< ')) {
            if (START.test(line)) inGenerated = true;
            if (END.test(line)) inGenerated = false;
            out.push(line);
            continue;
        }
        /** @type {string[]} */ const a = [];
        /** @type {string[]} */ const b = [];
        let side = /** @type {'a'|'base'|'b'} */ ('a');
        let j = i + 1;
        for (; j < lines.length && !lines[j].startsWith('>>>>>>> '); j++) {
            if (lines[j].startsWith('||||||| ')) side = 'base';
            else if (lines[j] === '=======') side = 'b';
            else if (side === 'a') a.push(lines[j]);
            else if (side === 'b') b.push(lines[j]);
        }
        if (j >= lines.length) return refusal(src, `a conflict block opened at line ${i + 1} never closes`);
        // Which lines are generated, read on this side: a block can hold the region's own markers.
        let region = inGenerated;
        /** @param {string[]} side @returns {string[]} what is left to compare */
        const meaningful = (side) => {
            region = inGenerated;
            return side.filter(l => {
                if (START.test(l)) { region = true; return true; }
                if (END.test(l)) { region = false; return true; }
                if (VERSION.test(l)) return false;
                if (region || /\/\/ GENERATED\b/.test(l)) { generated = true; return false; }
                return true;
            });
        };
        const keptA = meaningful(a);
        const keptB = meaningful(b);
        if (keptA.join('\n') !== keptB.join('\n')) {
            return refusal(src, `the conflict at line ${i + 1} differs in more than the version and the generated lines — resolve it by hand`);
        }
        ours = a.map(l => VERSION.exec(l)?.[1]).find(Boolean) ?? ours;
        theirs = b.map(l => VERSION.exec(l)?.[1]).find(Boolean) ?? theirs;
        for (const l of a) {
            if (START.test(l)) inGenerated = true;
            if (END.test(l)) inGenerated = false;
            out.push(l);
        }
        i = j;
    }
    return { conflicted: true, text: out.join('\n'), ours, theirs, generated, refused: null };
}

/** @param {string} src @param {string} why */
const refusal = (src, why) => ({ conflicted: true, text: src, ours: null, theirs: null, generated: false, refused: why });
