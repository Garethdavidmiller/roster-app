// @ts-check
/**
 * html-utils.js — escaping text for HTML. Pure, no imports, so a module that builds markup need not load the roster
 * to make it safe.
 *
 * Its own module, not roster-data.js, so the many modules that want only this need not import the roster. Nothing
 * re-exports it from roster-data.js, so an import from there fails at load rather than lingering.
 */

/**
 * Escape HTML special characters; use on every Firestore-sourced string bound for innerHTML. null/undefined →
 * ''.
 * @param {string|null|undefined} str
 * @returns {string}
 */
export function escapeHtml(str) {
    if (str == null) return '';
    return String(str)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');   // also escape ' — defence-in-depth for any single-quoted attribute interpolation
}
