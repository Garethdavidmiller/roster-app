// @ts-check
// app-version.js — the release number, in a file of its own: a release rewrites this and service-worker.js, whose cache
// is named for it, and no file that decides anything. Imports nothing.
//
// No ?v= query strings carry it: freshness is Cache-Control: no-cache (firebase.json) and that cache's name.

/** Single source of truth for the app version. `npm run bump next` writes it, never by hand. */
export const APP_VERSION = '31.77';
