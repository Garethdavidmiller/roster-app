// @ts-check
/**
 * warm-connections.js — open the connections a sign-in is about to use, while the member is still typing.
 *
 * WHY: a typed sign-in is two round trips to Firebase Auth, then the Calendar's first Firestore read. Each page asks
 * for these connections at load (`<link rel="preconnect">`), but a browser closes one it has not used within about ten
 * seconds, and choosing a name and typing a password takes longer. So the tap on "Sign in" paid for a fresh DNS, TCP
 * and TLS set-up first: about 0.2–0.6 s on a phone's 4G.
 *
 * WHAT: a fresh `preconnect` hint for each host when the member starts on the form (the password field gaining focus,
 * the name chosen). A hint for a connection still live costs nothing.
 *
 * NOT a request: a hint carries no credentials, so it can neither fail a sign-in nor leave anything behind.
 * `crossorigin` matches the SDKs' own requests (CORS, no credentials), or the browser would open a second, unused pool.
 */

/** The hosts a typed sign-in uses, in order: the password check and account lookup, the token, the roster. */
export const SIGN_IN_HOSTS = Object.freeze([
    'https://identitytoolkit.googleapis.com',
    'https://securetoken.googleapis.com',
    'https://firestore.googleapis.com',
]);

/** A browser keeps an unused connection about ten seconds, so warming more often adds nothing. */
export const WARM_EVERY_MS = 8000;

let _warmedAt = -Infinity;

/**
 * Re-add a `preconnect` hint for every sign-in host. Best-effort: never throws.
 * @param {Document} [doc]
 * @param {number} [now]
 * @returns {boolean} whether the hints were added this time (false inside `WARM_EVERY_MS` of the last)
 */
export function warmSignInConnections(doc = document, now = Date.now()) {
    if (now - _warmedAt < WARM_EVERY_MS) return false;
    _warmedAt = now;
    try {
        for (const href of SIGN_IN_HOSTS) {
            doc.head.querySelector(`link[data-warm="${href}"]`)?.remove();
            const link = doc.createElement('link');
            link.rel = 'preconnect';
            link.href = href;
            link.crossOrigin = 'anonymous';
            link.dataset.warm = href;
            doc.head.appendChild(link);
        }
    } catch { /* a hint is never worth an error */ }
    return true;
}

/** Tests only: forget the last warm-up. */
export function _resetWarmForTests() { _warmedAt = -Infinity; }
