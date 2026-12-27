// @ts-check
/**
 * notif.js — Web Push state and subscribe/unsubscribe: the one owner of the client's VAPID key and the
 * push-subscription lifecycle. session.js loads it dynamically for `releaseDevicePush`.
 *
 * Public API (state = 'on'|'off-default'|'off-lapsed'|'denied'|'unsupported'):
 *   notifSupported()        → push usable on this device/browser
 *   getNotifState()         → reads state AND runs the VAPID-rotation and re-save side effects
 *   peekNotifState()        → this browser's view only, no side effects (for frequent UI reads)
 *   enableNotifications({beforeSubscribe, stillAsking}?) → requests permission at once (inside the tap), then subscribes
 *   disableNotifications()  → unsubscribes, removes the server record
 *   notifOffByChoice()      → the member switched them off on this device (not a lapse)
 *   releaseDevicePush(ms?)  → on SIGN-OUT: drop this device's server record
 *   onPagesMirror()
 * A DELIBERATE OFF IS 'off-default', NOT 'off-lapsed' (to the browser both are granted with no subscription):
 * `USER_OFF_KEY` records the choice; a successful subscribe clears it.
 */

import { savePushSubscription, deletePushSubscription, currentAuthUid } from './firebase-client.js';
import { lsGet, lsSet, lsDel } from './ls.js';
import { NOTIF_PROMPT_DONE } from './storage-keys.js';
import { isIOS, isStandalone } from './display-mode.js';

const VAPID_PUBLIC_KEY  = 'BDycpNlvciF7kfUv3yxSQ0iRzWdi3BDZipNf-vk7QYaOSsbbIgb5FRSW9GrJlZJlmThoyQrbK0t9sd3hEdmhgSg';
const VAPID_VER_KEY     = 'myb_vapid_ver';
const VAPID_FINGERPRINT = VAPID_PUBLIC_KEY.slice(0, 12);
const PROMPT_DISMISSED  = NOTIF_PROMPT_DONE;
const SUB_RESAVE_KEY    = 'myb_push_resave_at';   // throttle for the periodic subscription re-save
const SUB_RESAVE_MS     = 86400000;               // at most one keep-alive re-save per ~24h/device
const SUB_ENDPOINT_KEY  = 'myb_push_saved_endpoint'; // the endpoint the server record was last saved for
const SUB_OWNER_KEY     = 'myb_push_saved_owner';    // the uid the server record was last saved under
const USER_OFF_KEY      = 'myb_notif_user_off';   // device-level: the member pressed Disable here

/** Did the member switch notifications off on this device, rather than lose them? */
export function notifOffByChoice() {
    return lsGet(USER_OFF_KEY) === '1';
}
/**
 * No subscription: a lapse, unless the member chose it or this device never had one to lose (owner decision). A device
 * granted permission once and never subscribed must not be told notifications "have stopped". The VAPID fingerprint is
 * the device's memory of a subscription: written only once one exists and cleared by nothing, so an absent one means
 * nothing here was ever on. The accepted cost: a wiped storage plus a lapse reads as off, which still offers Turn on.
 */
const noSubState = () => (notifOffByChoice() || lsGet(VAPID_VER_KEY) === null ? 'off-default' : 'off-lapsed');

/**
 * On the GitHub Pages mirror rather than the main address? Matched on the host alone: nothing else the app is served
 * from ends in `github.io`. The mirror is closed but still serves `paycalc.html?keep=pay`, so this still decides: never
 * an install or a subscription there, which would pin a member to the address the app has left.
 * @returns {boolean}
 */
export function onPagesMirror() {
    return /github\.io$/i.test(window.location.hostname);
}

/**
 * Can push be used here at all? On iOS, Web Push works only inside a Home Screen PWA; in a Safari tab the APIs are
 * missing or silently fail, so the bell should not appear.
 * @returns {boolean}
 */
export function notifSupported() {
    if (!('Notification' in window) || !('serviceWorker' in navigator) || !('PushManager' in window)) return false;
    if (isIOS() && !isStandalone()) return false;
    return true;
}

/**
 * `p`, given up on after `ms`: rejects with `late`, or resolves undefined where there is no `late`.
 * @template T @param {Promise<T>} p @param {number} ms @param {string} [late] @returns {Promise<T|undefined>}
 */
function within(p, ms, late) {
    /** @type {ReturnType<typeof setTimeout>|undefined} */ let timer;
    const limit = new Promise((/** @type {(v?: undefined) => void} */ resolve, reject) => {
        timer = setTimeout(() => (late ? reject(new Error(late)) : resolve()), ms);
    });
    return Promise.race([p, limit]).finally(() => clearTimeout(timer));
}

/**
 * `serviceWorker.ready` pends for ever when SW registration fails (e.g. private browsing on some Android builds), so it
 * is given a limit, or the buttons sit on "Turning on…".
 */
const swReady = () => /** @type {Promise<ServiceWorkerRegistration>} */ (within(navigator.serviceWorker.ready, 8000, 'SW not ready'));

/** Convert the URL-safe base64 VAPID key to the Uint8Array the Push API expects. */
function vapidKey() {
    const base64 = VAPID_PUBLIC_KEY.replace(/-/g, '+').replace(/_/g, '/');
    const padded = base64 + '='.repeat((4 - base64.length % 4) % 4);
    return Uint8Array.from(atob(padded), c => c.charCodeAt(0));
}

/**
 * How long turning on, or `getNotifState`'s re-save, waits for the server to take the record: a Firestore write never
 * settles with no connection. Past this the save counts as failed. Turning on, the rollback below then makes the
 * 'off-lapsed' reported TRUE whatever becomes of the queued write: landing later, its record names a dead endpoint, and
 * the next send's 410 deletes it. The re-save rolls nothing back; its own comment says why.
 */
const SAVE_LIMIT_MS = 15_000;

/**
 * Save the server record, and note what was saved: the next check then has nothing to save again.
 * @param {PushSubscription} sub
 */
async function saveRecord(sub) {
    await within(savePushSubscription(sub), SAVE_LIMIT_MS, 'push/save-timeout');
    lsSet(SUB_RESAVE_KEY, String(Date.now()));
    lsSet(SUB_ENDPOINT_KEY, sub.endpoint);
    const uid = currentAuthUid();
    if (uid) lsSet(SUB_OWNER_KEY, uid);
}

/**
 * Subscribe via the service worker, persist to Firestore, record the VAPID fingerprint. The browser asks its own push
 * service for the subscription, which can go unanswered, so that has the save's limit too. One made after it is kept:
 * the member asked for it, and the next `getNotifState` saves its record.
 */
async function subscribe() {
    const reg  = await swReady();
    const sub  = /** @type {PushSubscription} */ (await within(reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: vapidKey() }), SAVE_LIMIT_MS, 'push/subscribe-timeout'));
    try {
        await saveRecord(sub);
    } catch (err) {
        // Not persisted (a keyless PushSubscription on some Android builds, or a Firestore rejection). Roll back the
        // BROWSER subscription so the device reads 'off-lapsed' and can retry, or it reads 'on' for ever with no server
        // record and no pushes.
        await sub.unsubscribe().catch(() => {});
        throw err;
    }
    lsSet(VAPID_VER_KEY, VAPID_FINGERPRINT);
    lsSet(PROMPT_DISMISSED, '1');
    lsDel(USER_OFF_KEY);   // a later loss is a lapse, not the old choice
    return sub;
}

/**
 * Current notification state, with the side effects: the VAPID-rotation migration and the self-healing re-save.
 * @returns {Promise<'on'|'off-default'|'off-lapsed'|'denied'|'unsupported'>}
 */
export async function getNotifState() {
    if (!notifSupported()) return 'unsupported';

    const perm = Notification.permission;
    if (perm === 'denied') return 'denied';
    if (perm !== 'granted') return 'off-default';

    try {
        const reg = await swReady();
        /** @type {PushSubscription|null} */
        let sub   = await reg.pushManager.getSubscription();
        if (!sub) return noSubState();

        // Rotate ONLY on a genuine key change: a NON-NULL stored fingerprint that DIFFERS. A null read (localStorage
        // unavailable or evicted) must NOT rotate: it churned unsubscribe→resubscribe on EVERY load of such a device,
        // and one failed resubscribe silently lapsed a working one. A rotated sub whose fingerprint was ALSO evicted
        // still self-heals through fanOutPush's 410 cleanup.
        const _storedFp = lsGet(VAPID_VER_KEY);
        if (_storedFp !== null && _storedFp !== VAPID_FINGERPRINT) {
            // The old subscription goes FIRST: the Push API rejects subscribe() with a NEW key while one for the OLD
            // key exists (InvalidStateError), so the reverse order can never succeed and would retry on every check.
            // If subscribe() now fails, the next read is 'off-lapsed' and the user can re-enable.
            // .claude/rules/notifications.md → "VAPID fingerprint migration".
            await sub.unsubscribe().catch(e => console.warn('[Notifications] Old sub cleanup failed (non-fatal):', /** @type {{ message?: string }} */ (e).message));
            sub = await subscribe();
        } else {
            // Current key, or an absent fingerprint: (re)record it, a no-op where localStorage is unavailable.
            if (_storedFp !== VAPID_FINGERPRINT) lsSet(VAPID_VER_KEY, VAPID_FINGERPRINT);
            // Re-save to self-heal a record fanOutPush deleted on a transient error, THROTTLED to once in ~24h per
            // device, because this runs on EVERY calendar load.
            // UNLESS THE ENDPOINT CHANGED: the service worker renewed a rotated subscription
            // (`pushsubscriptionchange`), so the server record names a dead endpoint until this re-save.
            // …AND UNLESS THE DEVICE CHANGED HANDS: a session that ENDED without a sign-out left the record owned by
            // the last member, whose targeted notices would keep arriving here. The rules let the same browser take its
            // record over (same endpoint and keys), so re-save the moment the signed-in account differs.
            const lastSave = parseInt(lsGet(SUB_RESAVE_KEY) || '0', 10);
            const rotated  = lsGet(SUB_ENDPOINT_KEY) !== sub.endpoint;
            const uid      = currentAuthUid();
            const handedOn = uid !== null && lsGet(SUB_OWNER_KEY) !== uid;
            if (rotated || handedOn || !Number.isFinite(lastSave) || Date.now() - lastSave > SUB_RESAVE_MS) {
                // A failure here must NOT reach the outer catch, whose 'off-lapsed' would mislabel a LIVE subscription.
                // The throttle is stamped only on success, so a failed save retries next load. TIME-LIMITED: with no
                // connection the write never settles, and the bell and the Calendar's renewal would wait with it.
                try {
                    await saveRecord(sub);
                } catch (e) {
                    if (/** @type {{ message?: string }|null|undefined} */ (e)?.message === 'push/subscription-missing-keys') {
                        // STRUCTURAL failure: a keyless subscription (some Android builds) can never receive pushes.
                        // ROLL IT BACK, or every load repeats this save→throw. After it every surface reads
                        // 'off-lapsed', and re-enabling mints a fresh, KEYED subscription.
                        await sub.unsubscribe().catch(() => {});
                        sub = null;
                    } else {
                        // TRANSIENT: swallowed, and the withheld throttle stamp makes it retry next load.
                        console.warn('[Notifications] Subscription re-save failed (non-fatal, will retry):', /** @type {{ message?: string }} */ (e).message);
                    }
                }
            }
        }
        return sub ? 'on' : 'off-lapsed';
    } catch (err) {
        console.warn('[Notifications] State check failed:', /** @type {{ message?: string }} */ (err).message);
        return noSubState();   // never "have stopped" to a device that never had them
    }
}

/**
 * Read-only state from THIS BROWSER alone: the same five values with no Firestore access, no (re/un)subscribe and no
 * VAPID migration, for frequent UI reads (the drawer bell, the Settings card). It says 'on' where getNotifState() would
 * act: a subscription under an OLD VAPID key, or one with no server record behind it.
 * @returns {Promise<'on'|'off-default'|'off-lapsed'|'denied'|'unsupported'>}
 */
export async function peekNotifState() {
    if (!notifSupported()) return 'unsupported';

    const perm = Notification.permission;
    if (perm === 'denied') return 'denied';
    if (perm !== 'granted') return 'off-default';

    try {
        const reg = await swReady();
        /** @type {PushSubscription|null} */
        const sub = await reg.pushManager.getSubscription();
        if (!sub) return noSubState();
        // A keyless subscription can never receive a push, so not 'on'. getNotifState does the rollback, on the next
        // signed-in Calendar load (calendar-notif-prompt.js) or Settings open (notif-card.js).
        if (sub.getKey && (!sub.getKey('p256dh') || !sub.getKey('auth'))) return 'off-lapsed';
        return 'on';
    } catch (err) {
        console.warn('[Notifications] State peek failed:', /** @type {{ message?: string }} */ (err).message);
        return noSubState();
    }
}

/** The turn-on in flight. @type {Promise<'on'|'off-default'|'off-lapsed'|'denied'|'unsupported'>|null} */
let _enabling = null;

/** How long a tap waits on the browser's own question before its button is given back. */
const ASK_LIMIT_MS = 15_000;

/**
 * Turn notifications on: request permission if not yet asked, then subscribe. 'denied' if blocked; 'off-default' on the
 * GitHub Pages mirror (`onPagesMirror`), where nothing is asked.
 * THE PERMISSION REQUEST IS MADE BEFORE ANYTHING IS AWAITED: call straight from the tap, with no `await` first. iPhone
 * Safari (and Firefox) honour `requestPermission()` only while the tap's activation lasts. Anything needed before the
 * record is SAVED (Settings' session: `savePushSubscription` names the signed-in owner) goes in `beforeSubscribe`.
 * IT MAY NEVER SETTLE: Chrome's quiet prompt is easy to miss, and an unanswered question has no end. So each tap is told
 * once, after `ASK_LIMIT_MS`, and gives its button back; a later tap waits on the same question, never asks a second.
 * Only the ASK is bounded here: the subscribe and its save have their own limits.
 * @param {object} [opts]
 * @param {() => Promise<unknown>} [opts.beforeSubscribe] awaited after permission is granted, before the subscription
 *   is made and saved. A rejection is ignored.
 * @param {() => void} [opts.stillAsking] the browser's question is still unanswered at the limit
 * @returns {Promise<'on'|'off-default'|'off-lapsed'|'denied'|'unsupported'>}
 */
export function enableNotifications({ beforeSubscribe, stillAsking } = {}) {
    const timer = setTimeout(() => { if (Notification.permission === 'default') stillAsking?.(); }, ASK_LIMIT_MS);
    _enabling ??= _enableNotifications(beforeSubscribe).then(_announce).finally(() => { _enabling = null; });
    return _enabling.finally(() => clearTimeout(timer));
}

/**
 * Tell every other notification control on the page: the bell and the Settings card each repaint only themselves.
 * Listeners re-read the state rather than trusting `detail`, which is there for logs.
 * @template T
 * @param {T} state
 * @returns {T}
 */
function _announce(state) {
    if (typeof document !== 'undefined') document.dispatchEvent(new CustomEvent('myb:notif-changed', { detail: { state } }));
    return state;
}

/**
 * @param {(() => Promise<unknown>)} [beforeSubscribe] see `enableNotifications`
 * @returns {Promise<'on'|'off-default'|'off-lapsed'|'denied'|'unsupported'>}
 */
async function _enableNotifications(beforeSubscribe) {
    if (!notifSupported()) return 'unsupported';
    // NEVER TURNED ON AT THE PAGES MIRROR (owner decision). A subscription made there belongs to the mirror's origin,
    // which has closed, and a member subscribed at both addresses gets every broadcast twice. Refused HERE, at the one
    // function every turn-on goes through, and before the permission request, so the browser is never asked.
    // 'off-default' (off, nothing changed) needs no failure message. Turning OFF is untouched, so a device subscribed
    // there earlier can still switch them off.
    if (onPagesMirror()) return 'off-default';
    try {
        // Synchronous up to here, so the request is still inside the caller's tap.
        const perm = Notification.permission === 'granted'
            ? 'granted'
            : await Notification.requestPermission();
        if (perm !== 'granted') {
            lsSet(PROMPT_DISMISSED, '1');
            return perm === 'denied' ? 'denied' : 'off-default';
        }
        if (beforeSubscribe) await Promise.resolve().then(beforeSubscribe).catch(() => undefined);
        await subscribe();
        return 'on';
    } catch (err) {
        console.warn('[Notifications] Enable failed:', /** @type {{ message?: string }} */ (err).message);
        return 'off-lapsed';
    }
}

/**
 * Turn notifications off — unsubscribe locally and remove the server record. 'on': the browser would not let go.
 * @returns {Promise<'on'|'off-default'|'denied'|'unsupported'>}
 */
export async function disableNotifications() { return _announce(await _disableNotifications()); }

/** @returns {Promise<'on'|'off-default'|'denied'|'unsupported'>} */
async function _disableNotifications() {
    if (!notifSupported()) return 'unsupported';
    lsSet(USER_OFF_KEY, '1');   // a CHOICE: read back as off, never as "stopped"
    try {
        const reg = await swReady();
        const sub = await reg.pushManager.getSubscription();
        if (sub) {
            const { endpoint } = sub;
            await sub.unsubscribe();
            // STARTED, NOT AWAITED: offline a Firestore delete never resolves. The browser subscription is already
            // gone, which stops the notices; the record goes when the connection returns, or on the next send's 410.
            deletePushSubscription(endpoint).catch(() => {});
        }
    } catch (err) {
        // STILL ON, and said: "off" over a browser still subscribed goes on receiving, and the choice kept would hide a
        // later real lapse. The service worker is not asked again, as it may be what failed.
        console.warn('[Notifications] Disable failed:', /** @type {{ message?: string }} */ (err).message);
        lsDel(USER_OFF_KEY);
        if (Notification.permission === 'granted') return 'on';
    }
    return Notification.permission === 'denied' ? 'denied' : 'off-default';
}

/** How much longer than its time box sign-out waits for the browser to NAME its subscription. */
const SUB_LOOKUP_GRACE_MS = 1000;

/**
 * On SIGN-OUT, while still signed in: delete this device's `pushSubscriptions` record. Its `owner` is the signed-in
 * uid, and TARGETED notices (a reset request naming a colleague, "the admin reset your password") go to every device
 * that uid owns: on a shared device, to whoever came next.
 * A CONFIRMED delete keeps the browser subscription, so the device keeps its setting: the throttle is cleared and the
 * next `getNotifState()` (a named Calendar load, or Settings — owner decision) re-saves it as whoever is signed in.
 * Until then the bell (`peekNotifState`) may show "on" without a record.
 * WHERE THE RECORD CANNOT BE DELETED (only its owner may, and the Calendar's member card appears exactly when the
 * identity is gone), the browser subscription is dropped instead: the next send gets a 410 and the server deletes the
 * record. The next person re-enables, which is right for a device being handed over.
 * Best-effort and TIME-BOXED: a delete unconfirmed at the bound is treated as refused. THE COST: on poor signal a
 * member signing out of their OWN phone may come back to "off-lapsed" and re-enable. Accepted: that is visible and
 * recoverable; a departed member's notices on a shared device are neither.
 * @param {number} [timeoutMs]
 * @returns {Promise<void>}
 */
export async function releaseDevicePush(timeoutMs = 1500) {
    lsDel(SUB_RESAVE_KEY);
    lsDel(SUB_ENDPOINT_KEY);
    lsDel(SUB_OWNER_KEY);
    // Never granted: no subscription to release, and no service worker worth waiting on.
    if (!notifSupported() || Notification.permission !== 'granted') return;
    /** @type {PushSubscription|null} */
    let sub = null;
    let released = false;
    // The lookup on its own: local to the browser, so it may be waited on past the time box (below).
    const found = (async () => (await swReady()).pushManager.getSubscription())();
    const work = (async () => {
        sub = await found;
        if (!sub) { released = true; return; }
        try {
            await deletePushSubscription(sub.endpoint);
            released = true;
        } catch (e) {
            console.warn('[Notifications] Sign-out could not delete the record — dropping the subscription:', /** @type {{ message?: string }|null|undefined} */ (e)?.message);
            await sub.unsubscribe();
            released = true;
        }
    })().catch(e => console.warn('[Notifications] Sign-out release failed (non-fatal):', /** @type {{ message?: string }|null|undefined} */ (e)?.message));
    await within(work, timeoutMs);
    // THE TIME BOX EXPIRED BEFORE THE BROWSER NAMED THE SUBSCRIPTION (a service worker slow to wake): the page is about
    // to leave with nothing in hand to drop. So wait a little longer for the lookup alone, which needs no network.
    // (`work` awaits `found` first, so `sub` is set by the time this wait ends.)
    if (!sub && !released) await within(found.catch(() => null), SUB_LOOKUP_GRACE_MS);
    // THE TIME BOX EXPIRED WITH A SUBSCRIPTION IN HAND AND ITS RECORD NOT CONFIRMED GONE. A delete still in flight
    // cannot be trusted to land: the sign-out that follows takes away the identity the rule needs, and the departing
    // member's targeted notices would keep arriving here. So drop the browser subscription, as a refused delete does.
    // Bounded too: a sign-out must not wait on a browser that will not answer.
    if (sub && !released) {
        const dropping = /** @type {PushSubscription} */ (sub).unsubscribe()
            .catch(e => console.warn('[Notifications] Sign-out could not drop the subscription:', /** @type {{ message?: string }|null|undefined} */ (e)?.message));
        await within(dropping, 500);
    }
}
