// @ts-check
/**
 * function-url.js — the ONE address of the app's Cloud Functions, as the browser calls them.
 *
 * Owns: `FUNCTIONS_BASE` (region and project) and `functionUrl(name)`. Timeouts, tokens and errors are each caller's.
 *
 * Never write the address anywhere else: a missed copy after a region move fails only when that button is pressed.
 * Every name passed here is checked against the deployed export list (`function-url-parity`,
 * test/functions-surface.test.mjs). The server's half of the region is `REGION` in functions/region.js. No DOM, no
 * imports.
 */

/** The deployed Functions' origin: region `europe-west2` (London), project `myb-roster`. */
export const FUNCTIONS_BASE = 'https://europe-west2-myb-roster.cloudfunctions.net';

/**
 * The HTTPS address of one deployed Cloud Function.
 * @param {string} name  the exported name in functions/index.js, e.g. `'getDocumentUrl'`
 * @returns {string}
 */
export function functionUrl(name) {
    return `${FUNCTIONS_BASE}/${name}`;
}
