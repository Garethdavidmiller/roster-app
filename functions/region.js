'use strict';

/**
 * functions/region.js — the ONE region every Cloud Function is deployed to (London, the Firebase project's own). One
 * copy, because a literal left behind in a region move would deploy that function at an address no client calls. The
 * browser's half is `FUNCTIONS_BASE` in function-url.js; the two must name the same region.
 */

const REGION = 'europe-west2';

module.exports = { REGION };
