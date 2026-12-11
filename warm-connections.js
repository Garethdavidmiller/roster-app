// @ts-check
/**
 * warm-connections.js — open the connections a sign-in is about to use, while the member is still typing.
 *
 * WHY (the sign-in audit, 11 Dec 2026): a typed sign-in is two round trips to Firebase Auth, then the
 * Calendar's first Firestore read. Each page asks for these connections at load (`<link rel="preconnect">`
 * in the head), but a browser closes a connection it has not used within about ten seconds, and picking a
 * grade, a name and typing a password takes longer than that. So the tap on "Sign in" paid for a fresh
 * DNS, TCP and TLS set-up first: about 0.2–0.6 s on a phone's 4G, before the first byte of the sign-in.
 *
 * WHAT: a fresh `preconnect` hint for each host, added when the member starts on the form (the password
 * field gaining focus, the name chosen). A hint the browser already holds a live connection for costs
 * nothing; one it had dropped is opened again. At most once in `WARM_EVERY_MS`, so a member moving between
 * fields does not churn the head.
 *
 * NOT a request: a hint carries no credentials and sends nothing to the hosts beyond the connection itself,
 * so it can neither fail a sign-in nor leave anything behind. `crossorigin` matches the SDKs' own requests
 * (CORS, no credentials), or the browser would open a second, unused pool.
 */

/** The hosts a typed sign-in uses, in order: the password check and account lookup, the token, the roster. */
export const SIGN_IN_HOSTS = Object.freeze([
    'https://identitytoolkit.googleapis.com',
    'https://securetoken.googleapis.com',
    'https://firestore.googleapis.com',
]);

/** A browser keeps an unused connection about ten seconds; warming more often than this adds nothing. */
export const WARM_EVERY_MS = 8000;

let _warmedAt = -Infinity;

/**
 * Re-add a `preconnect` hint for every sign-in host. Best-effort and side-effect-free: never throws.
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
