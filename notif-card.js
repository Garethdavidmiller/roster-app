// @ts-check
/**
 * notif-card.js — the Settings page's Notifications card: reads this device's state, paints it, wires its buttons.
 *
 * Does NOT own: the words or the state reported for each case (notif-card-core.js, pure), the push lifecycle and the
 * VAPID key (notif.js), or what a card state means to the summary (settings-status.js).
 *
 * ── IT RE-READS WHEN THE ANSWER CAN HAVE CHANGED ELSEWHERE ──
 * The permission is changed OUTSIDE the page, in the phone's settings. So it re-reads when the page becomes visible, on
 * a back/forward cache restore, when the browser reports the permission changed, and when another control changes the
 * setting (`myb:notif-changed`, the drawer's bell). An older read is never painted over a later one (`_gen`), nor any
 * read while a button's action is in flight; that action repaints when it ends.
 *
 * ── SETTINGS RE-REGISTERS THE DEVICE ONCE (owner decision) ──
 * Every other read here is `peekNotifState`, which writes nothing. A record released at a sign-out
 * (`releaseDevicePush`) would otherwise be saved again only by a signed-in Calendar load, and Settings could read "✓
 * On" with nothing behind it. So once the session is ready the card runs `getNotifState()` ONCE, which re-saves the
 * record when it needs it.
 *
 * ── ENABLE ASKS AT ONCE, SAVES AFTER THE SESSION, AND NEVER WAITS FOR EVER ON THE BROWSER ──
 * `savePushSubscription` names the record's owner from the account signed in AT THAT MOMENT, so the subscribe waits for
 * `sessionReady`. The PERMISSION REQUEST does not: iPhone Safari (and Firefox) show the prompt only while the tap's
 * user activation lasts. So `enableNotifications` is called before anything is awaited, with the wait as
 * `beforeSubscribe`. `Notification.requestPermission()` may never settle (Chrome's quiet prompt is easy to miss), so
 * after `askLimitMs` the button comes back with a line saying the browser is still asking. Only the ASK is bounded
 * here; the subscribe and its save have their own limits (notif.js).
 */

import { notifSupported, peekNotifState, getNotifState, enableNotifications, disableNotifications,
    notifOffByChoice } from './notif.js';
import { isIOS, isStandalone } from './display-mode.js';
import { notifCardWords, homeScreenLabel, punctuateKinds,
    STILL_ASKING_LINE, ENABLE_FAILED_LINE, DISABLE_FAILED_LINE } from './notif-card-core.js';
import { initCardCollapse } from './overlay.js';

/** How long Enable waits on an unanswered permission question before giving the button back. */
const ASK_LIMIT_MS = 15_000;

/**
 * Wire the Notifications card (settings.html, for all staff).
 *
 * @param {object} [opts]
 * @param {(state: 'ok'|'error'|'action'|'blocked'|'n/a', chip: string, tone?: 'plain') => void} [opts.onState]
 *   called whenever the card learns this device's state, so Settings can chip and count the card WITHOUT this module
 *   importing that page. `tone` only stops the chip being coloured by its state: an `ok` "Off" the member chose.
 * @param {boolean} [opts.payReminders] whether THIS member is sent the pay reminder: only CEA and CES are
 *   (`sentPayReminder`, pay-audience.js, the server's own rule)
 * @param {boolean} [opts.adminNotices] whether THIS member is an admin, sent Reset requests (`enabledAdminUids`,
 *   functions/admin-recipients.js); listed to nobody else
 * @param {boolean} [opts.errorLogNotices] whether they are the master admin, the one sent the Error Log's
 * @param {Promise<boolean>} [opts.sessionReady] the page's `sessionReady` (session.js)
 * @param {number} [opts.askLimitMs] how long Enable waits on an unanswered permission question
 * @returns {{ setOpen(open: boolean): void }} the card's collapse handle
 */
export function initNotificationsCard({ onState, payReminders = false, adminNotices = false, errorLogNotices = false, sessionReady = Promise.resolve(false),
    askLimitMs = ASK_LIMIT_MS } = {}) {
    const statusMsg  = /** @type {HTMLElement|null} */ (document.getElementById('notifStatusMsg'));
    const enableBtn  = /** @type {HTMLButtonElement|null} */ (document.getElementById('notifEnableBtn'));
    const disableBtn = /** @type {HTMLButtonElement|null} */ (document.getElementById('notifDisableBtn'));
    const deniedMsg  = /** @type {HTMLElement|null} */ (document.getElementById('notifDeniedMsg'));

    // Before the support check, because the subtitle shows on every device.
    for (const id of ['notifHintPay', 'notifKindPay']) {
        const el = document.getElementById(id);
        if (el) el.hidden = !payReminders;
    }
    for (const [id, sent] of /** @type {const} */ ([['notifKindResetRequests', adminNotices], ['notifKindErrorLog', errorLogNotices]])) {
        const el = document.getElementById(id);
        if (el) el.hidden = !sent;
    }
    const shownKinds = [...document.querySelectorAll('#notifKinds .notif-kind')].filter(el => !(/** @type {HTMLElement} */ (el)).hidden);
    punctuateKinds(shownKinds.map(el => el.textContent ?? '')).forEach((text, i) => { shownKinds[i].textContent = text; });

    const collapse = initCardCollapse('notifToggleHeader', 'notifBody', 'notifChevron');

    /** The device facts the words need, besides the state. @returns {Omit<import('./notif-card-core.js').NotifDevice, 'state'>} */
    const device = () => ({
        supported: notifSupported(), offByChoice: notifOffByChoice(), ios: isIOS(),
        android: /Android/i.test(navigator.userAgent), installed: isStandalone(),
        appLabel: homeScreenLabel(document),
    });

    /** Say whether, and as whose, the card lists what it sends. @param {'shown'|'after-install'|'hidden'} how */
    const showKinds = (how) => {
        const list = document.getElementById('notifKinds');
        if (list) list.hidden = how === 'hidden';
        const lead = document.getElementById('notifKindsLead');
        if (lead) lead.textContent = how === 'after-install' ? 'In the Home Screen app, you’ll get:' : 'You’ll get:';
    };

    if (!notifSupported()) {
        const words = notifCardWords({ ...device(), state: 'unsupported' });
        if (statusMsg) statusMsg.textContent = words.status;
        if (enableBtn)  enableBtn.hidden  = true;
        if (disableBtn) disableBtn.hidden = true;
        showKinds(words.kinds);
        // Not a to-do and not a fault: it must neither nag nor hold back a complete summary.
        onState?.(words.report, words.chip);
        return collapse;
    }

    // REPORT BEFORE BAILING: `unknown` outranks every answer in the summary, so a silent return froze Settings on
    // "Checking your settings…". Missing markup means nothing was learnt, so not `n/a`, which would claim otherwise.
    if (!statusMsg || !enableBtn || !disableBtn || !deniedMsg) {
        onState?.('error', 'Couldn’t check');
        return collapse;
    }
    const _statusMsg  = /** @type {HTMLElement} */ (statusMsg);
    const _enableBtn  = /** @type {HTMLButtonElement} */ (enableBtn);
    const _disableBtn = /** @type {HTMLButtonElement} */ (disableBtn);
    const _deniedMsg  = /** @type {HTMLElement} */ (deniedMsg);

    /** Paint one state. @param {'on'|'off-default'|'off-lapsed'|'denied'|'unsupported'} state */
    function paint(state) {
        const words = notifCardWords({ ...device(), state });
        _enableBtn.disabled  = false;
        _disableBtn.disabled = false;
        _enableBtn.textContent  = 'Turn on notifications';
        _disableBtn.textContent = 'Turn off notifications';
        _enableBtn.hidden  = words.button !== 'enable';
        _disableBtn.hidden = words.button !== 'disable';
        _statusMsg.textContent = words.status;
        const steps = words.steps;
        if (!steps) {
            _deniedMsg.replaceChildren();
            _deniedMsg.hidden = true;
        } else {
            if ('text' in steps) _deniedMsg.textContent = steps.text;
            else _deniedMsg.replaceChildren(steps.lead,
                Object.assign(document.createElement('span'), { className: 'nav-path', textContent: steps.route }), steps.tail);
            _deniedMsg.hidden = false;
        }
        showKinds(words.kinds);
        onState?.(words.report, words.chip, words.tone);
    }

    /**
     * FOCUS STAYS ON THE CARD (owner decision). The button pressed is disabled and then hidden, which drops focus to
     * `<body>`. Only then does it go to whichever button now shows: a member who has moved on keeps their place. A card
     * with neither (blocked) leaves it; the status line, a live region, says what happened.
     */
    function keepFocus() {
        if (document.activeElement && document.activeElement !== document.body) return;
        const next = [_disableBtn, _enableBtn].find(b => !b.hidden && !b.disabled);
        next?.focus();
    }

    let _gen = 0;          // the newest read started; an older one that lands later is not painted
    let _busy = false;     // a button's action is in flight — it repaints when it ends
    /** the enable in flight, which a second tap waits on rather than repeating @type {{ settled: boolean, result: Promise<string> }|null} */
    let _enabling = null;
    /** @param {() => Promise<any>} [read] */
    async function refresh(read = peekNotifState) {
        const gen = ++_gen;
        const state = await read();
        if (gen !== _gen || _busy) return;
        paint(state);
    }
    const safeRefresh = (/** @type {() => Promise<any>} */ read = peekNotifState) =>
        refresh(read).catch(err => console.warn('[Notifications] Refresh error:', err));

    // Changed elsewhere (see the header).
    document.addEventListener('myb:notif-changed', () => safeRefresh());
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') safeRefresh(); });
    window.addEventListener('pageshow', (e) => { if (/** @type {PageTransitionEvent} */ (e).persisted) safeRefresh(); });
    try {
        navigator.permissions?.query({ name: /** @type {PermissionName} */ ('notifications') })
            .then(status => status.addEventListener('change', () => safeRefresh()))
            .catch(() => { /* no Permissions API for notifications here; the other three still re-read */ });
    } catch { /* a browser whose query throws synchronously */ }

    _enableBtn.addEventListener('click', async () => {
        _busy = true;
        _enableBtn.disabled = true;
        _enableBtn.textContent = 'Turning on…';
        // NOTHING IS AWAITED BEFORE THIS CALL, which asks for permission inside the tap (see the header).
        // ONE ENABLE AT A TIME: past the ask limit the button comes back with the first enable still running, so a
        // second tap waits on that one rather than starting a second request, subscribe and save.
        if (!_enabling) {
            const enabling = { settled: false, result: Promise.resolve(/** @type {string} */ ('off-lapsed')) };
            enabling.result = enableNotifications({ beforeSubscribe: () => Promise.resolve(sessionReady) })
                .catch(err => { console.warn('[Notifications] Enable failed:', err); return 'off-lapsed'; })
                .finally(() => { enabling.settled = true; if (_enabling === enabling) _enabling = null; });
            _enabling = enabling;
        }
        const enabling = _enabling;
        const run = enabling.result;
        const timer = setTimeout(() => {
            // The ASK alone is bounded. Answered later, the enable still finishes and repaints the card.
            if (enabling.settled || Notification.permission !== 'default') return;
            _busy = false;
            safeRefresh().then(() => { if (!enabling.settled) _statusMsg.textContent = STILL_ASKING_LINE; });
        }, askLimitMs);
        const result = await run;
        clearTimeout(timer);
        _busy = false;
        await safeRefresh();
        // A failed subscribe must not leave the card as it was, as if the tap had not landed.
        if (result === 'off-lapsed') _statusMsg.textContent = ENABLE_FAILED_LINE;
        keepFocus();
    });

    _disableBtn.addEventListener('click', async () => {
        _busy = true;
        _disableBtn.disabled = true;
        _disableBtn.textContent = 'Turning off…';
        const result = await disableNotifications().catch(err => { console.warn('[Notifications] Disable failed:', err); return 'on'; });
        _busy = false;
        await safeRefresh();
        if (result === 'on') _statusMsg.textContent = DISABLE_FAILED_LINE;
        keepFocus();
    });

    safeRefresh();
    // Once per open, signed in: re-save this device's record (see the header), then paint.
    Promise.resolve(sessionReady)
        .then(ok => (ok ? safeRefresh(getNotifState) : undefined))
        .catch(err => console.warn('[Notifications] Re-registration failed:', err));
    return collapse;
}
