// @ts-check
/**
 * html-utils.js — escaping text for HTML. Pure, no imports, so a module that builds markup need not load the roster
 * to make it safe.
 *
 * It lived in roster-data.js, which every page loads, and was imported from there by about thirty modules that wanted
 * nothing else from it (an outside audit of v29.65, 17 Dec 2026: roster-data.js had grown to 114 importers, many for a
 * helper like this one). Moved with every importer in the same change, and nothing re-exports it, so an import from
 * the old home fails at load rather than lingering.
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
