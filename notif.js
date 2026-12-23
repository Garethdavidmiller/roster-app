// @ts-check
/**
 * notif.js — Shared Web Push notification state + subscribe/unsubscribe logic: the single source of truth for
 * the VAPID key and the push-subscription lifecycle (grep its importers; session.js loads it dynamically for
 * `releaseDevicePush`).
 *
 * Public API:
 *   notifSupported()        → boolean — push usable on this device/browser
 *   getNotifState()         → Promise<state> — reads state AND runs VAPID-rotation/persist side effects
 *   peekNotifState()        → Promise<state> — this browser's view only, no side effects (for frequent UI reads)
 *   enableNotifications({beforeSubscribe}?) → Promise<state> — requests permission at once (inside the tap), subscribes
 *   disableNotifications()  → Promise<state> — unsubscribes, removes server record
 *   notifOffByChoice()      → boolean — the member switched them off on this device (not a lapse)
 *   releaseDevicePush(ms?)  → Promise<void> — on SIGN-OUT: drop this device's server record
 *   isIOS()                 → boolean — an iPhone or iPad (iPadOS included)
 *   isStandalonePWA()       → boolean — running as the installed app, not in a browser tab (display-mode.js)
 *   onPagesMirror()         → boolean — served from the GitHub Pages mirror, not the main address
 *   state = 'on'|'off-default'|'off-lapsed'|'denied'|'unsupported'
 * A DELIBERATE OFF IS 'off-default', NOT 'off-lapsed' (to the browser both look like granted + no
 * subscription): `USER_OFF_KEY` records the choice; a successful subscribe clears it.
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

/** Record which account the server record was just saved under (null → nothing to record). */
function _rememberOwner() { const uid = currentAuthUid(); if (uid) lsSet(SUB_OWNER_KEY, uid); }

/** Did the member switch notifications off on this device (rather than lose them)? */
export function notifOffByChoice() {
    return lsGet(USER_OFF_KEY) === '1';
}
/**
 * No subscription: a lapse, unless the member chose it — or this device never had one to lose (owner
 * decision). Granted permission with no subscription is also a device granted permission once and never
 * subscribed here, which must not be told notifications "have stopped". The VAPID fingerprint is the device's
 * memory of a subscription: written only once one exists (a successful `subscribe`, or `getNotifState`
 * finding a live one), and cleared by nothing, so an absent fingerprint means nothing here was ever on. The
 * accepted cost: a wiped storage (Safari's seven-day eviction) plus a lapse reads as plain off — which still
 * offers Turn on, the one thing either member needs.
 */
const noSubState = () => (notifOffByChoice() || lsGet(VAPID_VER_KEY) === null ? 'off-default' : 'off-lapsed');

/** iOS/iPadOS, and an installed Home Screen app — both answered by display-mode.js, the one copy of
 *  each platform test; re-exported here for the modules that already ask notif.js. */
export { isIOS, isStandalone as isStandalonePWA };

/**
 * True on the GitHub Pages mirror (`garethdavidmiller.github.io/roster-app/`) rather than the main address.
 * Matched on the host alone: nothing else the app is served from ends in `github.io`. The mirror is closed
 * (mirror-move-words.js) but still serves `paycalc.html?keep=pay`, so this still decides —
 * never an install or a subscription there, which would pin a member to the address the app has moved off. One
 * copy, as `isStandalonePWA`.
 * @returns {boolean}
 */
export function onPagesMirror() {
    return /github\.io$/i.test(window.location.hostname);
}

/**
 * Whether push notifications can be used here at all. Folds in the iOS rule that Web Push only works inside a
 * Home Screen PWA — in a Safari tab the APIs are missing or silently fail, so the bell should not appear.
 * @returns {boolean}
 */
export function notifSupported() {
    if (!('Notification' in window) || !('serviceWorker' in navigator) || !('PushManager' in window)) return false;
    if (isIOS() && !isStandalone()) return false;
    return true;
}

/**
 * swReady() can pend forever when SW registration fails (e.g. private browsing on some Android builds), so
 * race it against a timeout — the Notifications card buttons never sit on "Turning on…" indefinitely.
 */
function swReady() {
    // The timer is cleared once the race settles — left armed, every call that found the worker
    // ready still kept an 8 s timer alive for nothing.
    /** @type {ReturnType<typeof setTimeout>|undefined} */ let timer;
    return Promise.race([
        navigator.serviceWorker.ready,
        new Promise((_, reject) => {
            timer = setTimeout(() => reject(new Error('SW not ready')), 8000);
        }),
    ]).finally(() => clearTimeout(timer));
}

/** Convert the URL-safe base64 VAPID key to the Uint8Array the Push API expects. */
function vapidKey() {
    const base64 = VAPID_PUBLIC_KEY.replace(/-/g, '+').replace(/_/g, '/');
    const padded = base64 + '='.repeat((4 - base64.length % 4) % 4);
    return Uint8Array.from(atob(padded), c => c.charCodeAt(0));
}

/**
 * How long turning notifications on — or the daily re-save in `getNotifState` — waits for the server to take
 * the record. A Firestore write settles only on the server's acknowledgement, never with no connection, so
 * without this the card, the bell and the Calendar's strip sat on "Turning on…". Past this the save counts as
 * failed. Turning on, the rollback below runs, so the 'off-lapsed' the device reports is TRUE whatever
 * becomes of the queued write: landing later, its record names an endpoint that no longer exists, and the
 * next send's 410 deletes it. The re-save rolls nothing back; its own comment says why.
 */
const SAVE_LIMIT_MS = 15_000;

/** `savePushSubscription`, refused after `SAVE_LIMIT_MS`. @param {PushSubscription} sub */
function saveWithinLimit(sub) {
    /** @type {ReturnType<typeof setTimeout>|undefined} */ let timer;
    return Promise.race([
        savePushSubscription(sub),
        new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('push/save-timeout')), SAVE_LIMIT_MS); }),
    ]).finally(() => clearTimeout(timer));
}

/** Subscribe via the service worker, persist to Firestore, record the VAPID fingerprint. */
async function subscribe() {
    const reg  = await swReady();
    const sub  = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: vapidKey() });
    try {
        await saveWithinLimit(sub);
    } catch (err) {
        // Couldn't persist the subscription (a keyless PushSubscription on some Android builds, or a
        // Firestore rejection). Roll back the BROWSER subscription so the device reads as 'off-lapsed' and
        // can retry — otherwise getSubscription() keeps returning a live sub → 'on' for ever, with no server
        // record and no pushes.
        await sub.unsubscribe().catch(() => {});
        throw err;
    }
    lsSet(VAPID_VER_KEY, VAPID_FINGERPRINT);
    lsSet(SUB_ENDPOINT_KEY, sub.endpoint);
    _rememberOwner();
    lsSet(PROMPT_DISMISSED, '1');
    lsDel(USER_OFF_KEY);   // on again — a later loss is a lapse, not the old choice
    return sub;
}

/**
 * Current notification state. Reads the synchronous permission first, then (only
 * when granted) the async active-subscription check. Performs the same silent
 * VAPID-rotation migration the other entry points do, so the bell benefits from it.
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

        // Rotate ONLY on a genuine key change: a NON-NULL stored fingerprint that DIFFERS. A null read
        // (localStorage unavailable/evicted on a budget Android, or never recorded) must NOT trigger rotation
        // — that churned unsubscribe→resubscribe on EVERY load of such a device, and a failed resubscribe
        // mid-churn silently lapsed a working device. On null keep the live subscription and (re)record the
        // fingerprint below. A rotated old-key sub whose fingerprint was ALSO evicted still self-heals via
        // fanOutPush's 410 cleanup → re-subscribe.
        const _storedFp = lsGet(VAPID_VER_KEY);
        if (_storedFp !== null && _storedFp !== VAPID_FINGERPRINT) {
            // The Push API rejects subscribe() with a NEW applicationServerKey while a subscription for the
            // OLD key exists (InvalidStateError), so the old one must be removed FIRST — a brief
            // no-subscription window. The reverse order can never succeed when the key changes: subscribe()
            // throws, the fingerprint is never recorded, and the migration retries on every state check. If
            // subscribe() now fails, getSubscription() returns null next time → 'off-lapsed', and the user
            // can re-enable. See .claude/rules/notifications.md → "VAPID fingerprint migration".
            await sub.unsubscribe().catch(e => console.warn('[Notifications] Old sub cleanup failed (non-fatal):', /** @type {{ message?: string }} */ (e).message));
            sub = await subscribe();
        } else {
            // Current key, or an unreadable/absent fingerprint: (re)record it best-effort (no-op if
            // localStorage is unavailable) so a device that CAN persist stops re-checking, without
            // ever churning one that can't.
            if (_storedFp !== VAPID_FINGERPRINT) lsSet(VAPID_VER_KEY, VAPID_FINGERPRINT);
            // Re-persist the subscription to self-heal a record fanOutPush deleted on a transient error —
            // THROTTLED to ~24h per device: getNotifState runs on EVERY calendar load, and an unconditional
            // write competed with the page's own Firestore traffic every launch.
            // UNLESS THE ENDPOINT CHANGED: the push service rotated the subscription and the service worker
            // renewed it (`pushsubscriptionchange`), so the server record names a dead endpoint until this
            // re-save.
            // …AND UNLESS THE DEVICE CHANGED HANDS: a session that ENDED without a sign-out left the record
            // owned by the last member, so the next one's targeted notices went nowhere and the last member's
            // kept arriving. The rules let the same browser take its record over (same endpoint and keys), so
            // re-save the moment the signed-in account differs.
            const lastSave = parseInt(lsGet(SUB_RESAVE_KEY) || '0', 10);
            const rotated  = lsGet(SUB_ENDPOINT_KEY) !== sub.endpoint;
            const uid      = currentAuthUid();
            const handedOn = uid !== null && lsGet(SUB_OWNER_KEY) !== uid;
            if (rotated || handedOn || !Number.isFinite(lastSave) || Date.now() - lastSave > SUB_RESAVE_MS) {
                // GUARD the self-heal save: it must NOT propagate to the outer catch, which returns
                // 'off-lapsed' — a transient failure on this best-effort re-save would mislabel a LIVE
                // subscription as lapsed. The throttle is stamped only on success, so a failed save retries
                // next load. TIME-LIMITED like the others: with no connection the write never settles, and
                // the bell and the Calendar's renewal would wait with it. At the limit it is a transient
                // failure — the subscription stays 'on', the stamp is withheld.
                try {
                    await saveWithinLimit(sub);
                    lsSet(SUB_RESAVE_KEY, String(Date.now()));
                    lsSet(SUB_ENDPOINT_KEY, sub.endpoint);
                    _rememberOwner();
                } catch (e) {
                    if (/** @type {{ message?: string }|null|undefined} */ (e)?.message === 'push/subscription-missing-keys') {
                        // STRUCTURAL failure: a keyless subscription (some Android builds) can never receive
                        // pushes. ROLL IT BACK, as the enable path does: left live, getSubscription() kept
                        // returning it, every calendar load re-ran this save→throw cycle, AND the bell
                        // (peekNotifState, no key check) showed 'on' while this said 'off-lapsed'. After the
                        // unsubscribe both surfaces read a clean 'off-lapsed', and re-enabling mints a fresh,
                        // KEYED subscription.
                        await sub.unsubscribe().catch(() => {});
                        sub = null;
                    } else {
                        // A TRANSIENT Firestore/offline error — swallow so it can't mislabel a genuinely
                        // live sub; the throttle stamp is withheld above, so it retries next load.
                        console.warn('[Notifications] Subscription re-save failed (non-fatal, will retry):', /** @type {{ message?: string }} */ (e).message);
                    }
                }
            }
        }
        return sub ? 'on' : 'off-lapsed';
    } catch (err) {
        console.warn('[Notifications] State check failed:', /** @type {{ message?: string }} */ (err).message);
        return 'off-lapsed';
    }
}

/**
 * Read-only state from THIS BROWSER alone — the same five values, with no Firestore read or write, no
 * (re/un)subscribe, no VAPID migration — for frequent UI reads (the drawer bell, the Settings card). It says
 * 'on' where getNotifState() would act: a subscription under an OLD VAPID key, or one with no server record
 * behind it. A keyless subscription is 'off-lapsed', rollback left to getNotifState(), which runs on a named
 * Calendar load (calendar-notif-prompt.js) and each Settings open (notif-card.js).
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
        // A keyless subscription (some Android builds) can never receive a push: 'off-lapsed', not 'on',
        // matching getNotifState's structural check. Peek stays side-effect-free; getNotifState does the
        // rollback, on the next signed-in Calendar load or Settings open (notif-card.js).
        if (sub.getKey && (!sub.getKey('p256dh') || !sub.getKey('auth'))) return 'off-lapsed';
        return 'on';
    } catch (err) {
        console.warn('[Notifications] State peek failed:', /** @type {{ message?: string }} */ (err).message);
        return 'off-lapsed';
    }
}

/**
 * Turn notifications on: request permission if not yet asked, then subscribe. 'denied' if blocked;
 * 'off-default' on the GitHub Pages mirror (`onPagesMirror`), where nothing is asked.
 * THE PERMISSION REQUEST IS MADE BEFORE ANYTHING IS AWAITED: call straight from the tap, with no `await`
 * first — iPhone Safari (and Firefox) honour `requestPermission()` only while the tap's activation lasts.
 * Anything needed before the record is SAVED (Settings' session, since `savePushSubscription` names the
 * signed-in owner) goes in `beforeSubscribe`, awaited after permission.
 * @param {object} [opts]
 * @param {() => Promise<unknown>} [opts.beforeSubscribe] awaited after permission is granted and
 *   before the subscription is made and saved. A rejection is ignored, as the card's wait always was.
 * @returns {Promise<'on'|'off-default'|'off-lapsed'|'denied'|'unsupported'>}
 */
export async function enableNotifications({ beforeSubscribe } = {}) {
    return _announce(await _enableNotifications(beforeSubscribe));
}

/**
 * Tell every other notification control on the page what the setting is now: the drawer's bell and the
 * Settings card each repaint only themselves, else turning off with the bell leaves the card on "✓ On" until a
 * reload. Listeners re-read the state rather than trusting `detail`, which is there for logs.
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
    // NEVER TURNED ON AT THE PAGES MIRROR (owner decision). A subscription made there belongs to the
    // mirror's origin, which has closed, and a member who also turns them on at the main address gets every
    // broadcast twice (`fanOutPush` sends to both records). Refused HERE, at the one function every turn-on
    // goes through, so no caller can reopen it. 'off-default' — off, nothing changed — which every caller
    // reads as needing no failure message. Before the permission request, so the browser is never asked (nor
    // PROMPT_DISMISSED set). Turning OFF is untouched, so a device subscribed there earlier can still switch
    // them off.
    if (onPagesMirror()) return 'off-default';
    try {
        // Synchronous up to here: the request below is still inside the caller's tap (see above).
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
    lsSet(USER_OFF_KEY, '1');   // a CHOICE — read back as off, never as "stopped"
    try {
        const reg = await swReady();
        const sub = await reg.pushManager.getSubscription();
        if (sub) {
            const { endpoint } = sub;
            await sub.unsubscribe();
            // STARTED, NOT AWAITED: a Firestore delete resolves only on the server's acknowledgement, so
            // offline the control sat on "Turning off…". The browser subscription is already gone, which
            // stops the notices; the record is tidied when the connection returns, or by the server's next
            // send (a 410 deletes it).
            deletePushSubscription(endpoint).catch(() => {});
        }
    } catch (err) {
        // STILL ON, and said: "off" over a browser still subscribed goes on receiving, and the choice kept would hide a
        // later real lapse. 'on' without asking the service worker again, which may be what failed.
        console.warn('[Notifications] Disable failed:', /** @type {{ message?: string }} */ (err).message);
        lsDel(USER_OFF_KEY);
        if (Notification.permission === 'granted') return 'on';
    }
    return Notification.permission === 'denied' ? 'denied' : 'off-default';
}

/** How much longer sign-out waits, past `releaseDevicePush`'s time box, for the browser to NAME its subscription. */
const SUB_LOOKUP_GRACE_MS = 1000;

/**
 * On SIGN-OUT, while still signed in: delete this device's `pushSubscriptions` record. Its `owner` is the
 * signed-in uid, and TARGETED notices (a reset request naming a colleague, "the admin reset your password")
 * go to every device that uid owns — on a shared device, to whoever came next.
 * A CONFIRMED delete keeps the browser subscription (the device keeps its setting): the throttle is cleared
 * and the next `getNotifState()` (a named Calendar load, or Settings — owner decision) re-saves
 * it as whoever is signed in. The bell (`peekNotifState`) writes nothing, so it may show "on" without a
 * record until then.
 * UNLESS THE RECORD CANNOT BE DELETED: only its owner may, and the Calendar's member card appears exactly
 * when the identity is gone, so that delete was always refused. Then the browser subscription is dropped: the
 * next send gets a 410 and the server deletes the record (`sendTargetedPush`/`fanOutPush`). The next person
 * re-enables — right for a device being handed over.
 * Best-effort and TIME-BOXED: a delete unconfirmed at the bound is treated as refused. THE COST, stated: on
 * poor signal a member signing out of their OWN phone may come back to "off-lapsed" and re-enable. Accepted:
 * that is visible and recoverable; a departed member's notices on a shared device are neither.
 * @param {number} [timeoutMs]
 * @returns {Promise<void>}
 */
export async function releaseDevicePush(timeoutMs = 1500) {
    lsDel(SUB_RESAVE_KEY);
    lsDel(SUB_ENDPOINT_KEY);
    lsDel(SUB_OWNER_KEY);
    // Never granted → there is no subscription to release, and no service worker worth waiting on.
    if (!notifSupported() || Notification.permission !== 'granted') return;
    /** The browser subscription, once found, and whether its server record is known to be gone. */
    /** @type {PushSubscription|null} */
    let sub = null;
    let released = false;
    // The lookup on its own: local to the browser, no network, so it may be waited on past the time box (below).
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
    /** @type {ReturnType<typeof setTimeout>|undefined} */
    let timer;
    await Promise.race([work, new Promise(r => { timer = setTimeout(r, timeoutMs); })]);
    clearTimeout(timer);
    // THE TIME BOX EXPIRED BEFORE THE BROWSER NAMED THE SUBSCRIPTION (a service worker slow to wake): nothing is in
    // hand to drop, and the page is about to leave, taking the still-running lookup with it. So wait for the lookup
    // alone, a little longer — it needs no network — and drop what it names, below. (`work` awaits `found` first,
    // so `sub` is set by the time this wait ends.)
    if (!sub && !released) {
        /** @type {ReturnType<typeof setTimeout>|undefined} */
        let t1;
        await Promise.race([found.catch(() => null), new Promise(r => { t1 = setTimeout(r, SUB_LOOKUP_GRACE_MS); })]);
        clearTimeout(t1);
    }
    // THE TIME BOX EXPIRED WITH A SUBSCRIPTION IN HAND AND ITS RECORD NOT CONFIRMED GONE. Walking away would
    // leave the record owned by the person signing out AND the browser subscribed — on a slow network the
    // departing member's targeted notices would keep arriving on a device they had left. A delete still in
    // flight cannot be trusted to land: the sign-out that follows takes away the identity the rule needs. So
    // drop the browser subscription, as a refused delete does; the next send 410s and the server deletes the
    // record. Bounded too: a sign-out must not wait on a browser that will not answer.
    if (sub && !released) {
        const dropping = /** @type {PushSubscription} */ (sub).unsubscribe()
            .catch(e => console.warn('[Notifications] Sign-out could not drop the subscription:', /** @type {{ message?: string }|null|undefined} */ (e)?.message));
        /** @type {ReturnType<typeof setTimeout>|undefined} */
        let t2;
        await Promise.race([dropping, new Promise(r => { t2 = setTimeout(r, 500); })]);
        clearTimeout(t2);
    }
}
