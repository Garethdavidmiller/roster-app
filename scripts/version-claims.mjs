// @ts-check
/**
 * version-claims.mjs — which version numbers other branches already hold, so `npm run bump` never
 * hands out one somebody else has taken (owner, 29 Nov 2026: "do number 2").
 *
 * ── WHY ──────────────────────────────────────────────────────────────────────────────────────────
 *
 * Two branches on one version merge without a conflict and ship a byte-identical service worker,
 * so no device updates (CLAUDE.md → Version bumping; the v22.29 incident). CI's version job only
 * compared a branch with MAIN, so two open pull requests on the same number both passed until the
 * first merged — and on 29 Nov 2026 two sessions did exactly that (27.47, twice), caught only by a
 * by-hand check. This module is the early half of the fix: the bump refuses a number another branch
 * holds, and names the next free one. The other half is CI's (e2e.yml → version): a pull request
 * fails while ANY other open one holds its number, earlier or later (since v27.58), because a branch
 * can be pushed without a bump.
 *
 * ── WHAT COUNTS AS HELD ──────────────────────────────────────────────────────────────────────────
 *
 * Every branch on the remote except this one and main: the number in its `roster-data.js`. A merged
 * branch that was never deleted holds a number at or below main's, which no bump can want anyway,
 * so it costs nothing to count. An abandoned branch above main holds its number until it is deleted
 * — a gap in the version space, which is the rule working (CLAUDE.md), never a reason to reuse it.
 *
 * Pure: no git, no file system. `bump-version.mjs` reads the branches and hands them in.
 */

/**
 * "25.07" → 2507: both parts are integers, the one ordering every reader of a version agrees on. THE one
 * reading of a version as a number (the hook's doc-stamp step and sw-asset-check.test.mjs read it through
 * doc-stamps.mjs). Anything but NN.NN throws: "25.7" is 25.07 to the service worker and was 25.70 to the
 * hook's own copy, so a version the readers disagree on is refused rather than read (whole-app check, 18 Dec 2026).
 * @param {string} v
 */
export const hundredths = (v) => {
    if (!/^\d+\.\d{2}$/.test(v)) throw new Error(`version ${JSON.stringify(v)} is not two decimals (NN.NN)`);
    const [whole, frac] = v.split('.');
    return Number(whole) * 100 + Number(frac);
};

/** 2507 → "25.07". @param {number} h */
const fromHundredths = (h) => `${Math.floor(h / 100)}.${String(h % 100).padStart(2, '0')}`;

/**
 * The smallest version above both `current` and `main` that no other branch holds.
 * @param {{ current: string, main: string|null, held: Map<string, string[]> }} a
 * @returns {string}
 */
export function nextFree({ current, main, held }) {
    let h = Math.max(hundredths(current), main ? hundredths(main) : 0) + 1;
    while (held.has(fromHundredths(h))) h++;
    return fromHundredths(h);
}

/**
 * Why `wanted` may not be claimed, or null when it may. Only the two refusals the branches can
 * answer: the format and "above the current version" are the bump script's own checks.
 * @param {{ wanted: string, current: string, main: string|null, held: Map<string, string[]> }} a
 *   `held`: version → the branches holding it, this branch and main left out
 * @returns {string|null}
 */
export function claimRefusal({ wanted, current, main, held }) {
    const next = nextFree({ current, main, held });
    if (main && hundredths(wanted) <= hundredths(main)) {
        return `main is already at ${main}, so ${wanted} would not reach a single device. The next free number is ${next}.`;
    }
    const holders = held.get(wanted);
    if (holders?.length) {
        return `${wanted} is already held by ${holders.join(', ')}. Two releases on one number ship the same `
            + `service worker, and no device updates. The next free number is ${next}.`;
    }
    return null;
}

/**
 * Group branch versions into what `claimRefusal` reads, leaving out this branch and main.
 * @param {{ branches: Array<{ name: string, version: string|null }>, here: string|null }} a
 * @returns {{ main: string|null, held: Map<string, string[]> }}
 */
export function heldVersions({ branches, here }) {
    /** @type {Map<string, string[]>} */ const held = new Map();
    let main = null;
    for (const { name, version } of branches) {
        if (!version || !/^\d+\.\d{2}$/.test(version)) continue;
        if (name === 'main') { main = version; continue; }
        if (name === here) continue;
        held.set(version, [...(held.get(version) ?? []), name]);
    }
    return { main, held };
}
