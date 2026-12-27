// @ts-check
/**
 * new-link-start.mjs — newlink-config.js with an EXAMPLE start day, for a suite that tests what the Links Selector does
 * with a start and not which day it is: `mock.module('../newlink-config.js', { namedExports: await withExampleStart() })`,
 * before the modules that read it. So agreeing or moving the real day (`START_DAY`) breaks no test of the arithmetic.
 * The real setting is held by newlink-config.test.mjs.
 */

/** The example: a Sunday in January 2027. */
export const EXAMPLE_START = '2027-01-17';

/**
 * Every export of newlink-config.js, its start replaced by the example.
 * @param {boolean} [agreed] whether the example is an agreed day: the pages say it has started only then
 */
export async function withExampleStart(agreed = false) {
    const real = await import(new URL('../newlink-config.js?real', import.meta.url).href);
    return { ...real, START_DAY: EXAMPLE_START, START_DAY_CONFIRMED: agreed, STARTS: agreed ? EXAMPLE_START : EXAMPLE_START.slice(0, 7),
        startQualifier: (/** @type {boolean} */ confirmed = agreed, /** @type {string|undefined} */ today = undefined) => real.startQualifier(confirmed, today) };
}
