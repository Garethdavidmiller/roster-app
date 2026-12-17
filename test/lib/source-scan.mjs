// @ts-check
/**
 * test/lib/source-scan.mjs — THE SHARED HALF OF THE "NEVER IN THE SOURCE" TESTS (16 Dec 2026).
 *
 * Many parity tests have one shape: read every served module, strip its comments, and fail on a pattern that must not
 * be there, except where an exemption names the file and says why. Each wrote the loop, the listing and the exemption
 * check again, and the copies drifted: one checked that its exemptions were still used and another did not, so an
 * exemption could outlive the code it excused and quietly excuse the next offender.
 *
 * WHAT STAYS IN EACH TEST, ON PURPOSE: its own comment stripper (they differ, and each difference is argued: whether a
 * `//` inside a string or a URL is code), its patterns, its messages and its reasons. Those are the test's argument;
 * this file only runs it. A test that moves here must keep every assertion and every message it had.
 *
 * A helper here, not a test: the lane runner reads `*.test.mjs`, and this file has none.
 */
import { readFileSync, readdirSync } from 'node:fs';

/** The repository root, as a URL. */
export const ROOT = new URL('../../', import.meta.url);

/** A file at a repository-relative path. @param {string} file @returns {string} */
export const read = (file) => readFileSync(new URL(file, ROOT), 'utf8');

/**
 * The served browser modules: every root `.js` but the tool configs. Derived from the directory, so a module is
 * covered the day it lands. @returns {string[]}
 */
export const servedModules = () => readdirSync(ROOT)
    .filter(f => f.endsWith('.js') && !/^(eslint\.config|playwright|pw-)/.test(f));

/**
 * @typedef {{ re: RegExp, label: string }} Refusal  a pattern that must not be in the code, and what to call it
 */

/**
 * Scan files for refused patterns. An exemption is keyed `<file>:<label>` and carries its reason; one that excuses
 * nothing any more is reported as STALE, so it cannot outlive the code it was written for. Each use comes back with
 * the text it matched, so a test words its own message as it always has.
 * @param {{ files: string[], code: (file: string) => string, refusals: Refusal[], allow?: Record<string, string> }} scan
 * @returns {{ found: Array<{ file: string, label: string, matches: string[] }>, stale: string[] }}
 */
export function refusedUses({ files, code, refusals, allow = {} }) {
    /** @type {Array<{ file: string, label: string, matches: string[] }>} */ const found = [];
    const used = new Set();
    for (const file of files) {
        const src = code(file);
        for (const { re, label } of refusals) {
            const matches = [...src.matchAll(new RegExp(re.source, re.flags.includes('g') ? re.flags : re.flags + 'g'))].map(m => m[0]);
            if (!matches.length) continue;
            const key = `${file}:${label}`;
            if (key in allow) used.add(key); else found.push({ file, label, matches });
        }
    }
    return { found, stale: Object.keys(allow).filter(k => !used.has(k)) };
}

/**
 * THE PATTERN STILL HAS TEETH: every shipped form it was written against is caught, and every lookalike is not. A
 * regex edit that stopped matching would otherwise leave its test green while guarding nothing.
 * @param {RegExp} re  @param {{ caught: string[], passed?: string[] }} samples
 * @returns {string[]}  each sample the pattern answers wrongly
 */
export function teethProblems(re, { caught, passed = [] }) {
    const once = new RegExp(re.source, re.flags.replace('g', ''));
    return [...caught.filter(s => !once.test(s)).map(s => `no longer caught: ${s}`),
            ...passed.filter(s => once.test(s)).map(s => `wrongly flagged: ${s}`)];
}
