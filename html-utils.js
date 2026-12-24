// @ts-check
/**
 * html-utils.js — escaping text for HTML. No imports, so a module that builds markup need not load the roster to make
 * it safe; roster-data.js never re-exports it.
 */

/**
 * Escape HTML special characters; use on every Firestore-sourced string bound for innerHTML. null/undefined → ''.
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
