// @ts-check
/**
 * notif-card-core.js — what the Settings Notifications card SAYS for each state this device can be in: its words, the
 * state it reports to the Settings summary (`notifCardWords`), and which kinds of notification it lists.
 *
 * Does NOT own: any read (notif-card.js, through notif.js, hands the facts in), or what a card state MEANS to the
 * summary (settings-status.js).
 *
 * Pure functions of plain inputs, so every platform's words are tested in Node (notif-card-core.test.mjs).
 *
 * TWO PLATFORMS, SERVED EQUALLY: every blocked-notification route is the platform's own, and none assumes Chrome. An
 * iPhone's permission is in iOS Settings under the app's Home Screen name; an installed Android app's in Settings →
 * Apps (no address bar); an Android tab's behind the address bar's site icon; a computer's is Chrome's route with a
 * pointer for other browsers, and its INSTALLED app's is that window's own menu, App info (Chrome's and Edge's help
 * pages). This module names no step it cannot verify.
 */
import { installNeed } from './settings-status.js';
import { MAIN_ADDRESS } from './mirror-move-words.js';

/**
 * The installed app's name under its icon, READ from the page's `apple-mobile-web-app-title` meta rather than written
 * here (owner decision), so the advice follows a rename and no copy holds an app name: that label is the one place the
 * station code may name the app (app-name-parity.test.mjs). `null` when missing or empty.
 * @param {{ querySelector(sel: string): { getAttribute(name: string): string|null } | null } | null | undefined} doc
 * @returns {string|null}
 */
export function homeScreenLabel(doc) {
    const label = doc?.querySelector('meta[name="apple-mobile-web-app-title"]')?.getAttribute('content')?.trim();
    return label || null;
}

/**
 * Each listed kind with its separator: " ·" after every one but the last. The separator sits inside the kind's
 * unbreakable run (settings.html), so hiding the LAST kind would otherwise leave a stray "·".
 * @param {string[]} kinds the kinds being shown, in order, with or without separators
 * @returns {string[]}
 */
export function punctuateKinds(kinds) {
    const bare = kinds.map(k => k.replace(/\s*·\s*$/, '').trim());
    return bare.map((k, i) => (i < bare.length - 1 ? `${k} ·` : k));
}

/** The browser's question still unanswered (notif.js → `stillAsking`), on the card and in the bell's panel. */
export const STILL_ASKING_LINE = 'Your browser is still asking whether to allow notifications. Choose Allow in its prompt to turn them on.';
/** After a failed subscribe. A dismissed prompt and a refusal each speak in their state's own words. */
export const ENABLE_FAILED_LINE = 'Couldn’t turn notifications on. Check your connection and try again — if it keeps failing, contact the admin.';
/** Turning them OFF failed: they are still on, so it says so. */
export const DISABLE_FAILED_LINE = 'Couldn’t turn notifications off, so they are still on. Check your connection and try again — if it keeps failing, contact the admin.';

/**
 * @typedef {object} NotifDevice
 * @property {boolean} supported  notif.js's `notifSupported()`
 * @property {'on'|'off-default'|'off-lapsed'|'denied'|'unsupported'} state  notif.js's read
 * @property {boolean} offByChoice  the member pressed Disable on this device (`notifOffByChoice`)
 * @property {boolean} ios        an iPhone or iPad
 * @property {boolean} android    an Android phone or tablet
 * @property {boolean} installed  running as the installed app
 * @property {string|null} appLabel  the name under the app's icon (`homeScreenLabel`), or null
 */

/**
 * @typedef {object} NotifWords
 * @property {'ok'|'action'|'blocked'|'n/a'} report  the card's state, for the Settings summary
 * @property {string} chip
 * @property {'plain'} [tone]   set only to stop the chip being coloured by its state (an `ok` "Off")
 * @property {string} status
 * @property {'enable'|'disable'|null} button  the one button shown, if any
 * @property {null | { text: string } | { lead: string, route: string, tail: string }} steps
 *   where a BLOCKED device allows notifications again: plain text, or a lead, a route kept on one line and a tail
 * @property {'shown'|'after-install'|'hidden'} kinds  whether the card lists what it sends: never on a device that
 *   cannot get them, and as the installed app's on an iPhone that must install first
 */

/**
 * What the drawer's bell says when tapped OFF on the GitHub Pages mirror (nav-bell.js), where notifications are never
 * turned on (notif.js says why). Settings never opens there, so this card has no mirror line of its own.
 */
export const MIRROR_OFF_LINE = `This is the app’s older address, which has closed. Turn notifications on at ${MAIN_ADDRESS.text} instead.`;

/**
 * What the card says for this device in this state.
 *
 * A DEVICE THAT CANNOT GET THEM IS NOT PROMISED ANY. An iPhone in a browser gets no push until the app is on its Home
 * Screen, so its chip says "Home Screen first" and the list is the installed app's. Whether installing is the answer is
 * `installNeed`'s (settings-status.js), which the Install card reads too, so the two cannot disagree, and the line here
 * is A POINTER, NOT A SECOND COPY of that card's steps (owner-approved). Any other device without push says why.
 * @param {NotifDevice} d
 * @returns {NotifWords}
 */
export function notifCardWords(d) {
    if (!d.supported || d.state === 'unsupported') {
        if (installNeed({ ios: d.ios, installed: d.installed }).steps) {
            const then = d.appLabel
                ? `Then find ${d.appLabel} (the name under its icon) on your Home Screen, open it and turn notifications on there.`
                : 'Then open the roster from your Home Screen (find it by the name under its icon) and turn notifications on there.';
            return { report: 'n/a', chip: 'Home Screen first', button: null, steps: null, kinds: 'after-install',
                status: `On iPhone or iPad, notifications work only in the app on your Home Screen — see “Install on this device” below. ${then}` };
        }
        // On the Home Screen with no push: an iOS from before Web Push (16.4).
        return { report: 'n/a', chip: 'Not available', button: null, steps: null, kinds: 'hidden',
            status: d.ios && d.installed
                ? 'Notifications need iOS 16.4 or later. Update in Settings →\u00a0General →\u00a0Software Update.'
                : 'This browser can’t show notifications from the roster — try a recent Chrome, Edge or Firefox.' };
    }

    if (d.state === 'on') {
        return { report: 'ok', chip: '✓ On', button: 'disable', steps: null, kinds: 'shown',
            status: 'Notifications are on for this device — you’ll get each one listed above.' };
    }
    if (d.state === 'off-lapsed') {
        return { report: 'action', chip: 'Off', button: 'enable', steps: null, kinds: 'shown',
            status: 'Notifications were on but have stopped. Select “Turn on notifications” to start them again.' };
    }
    if (d.state === 'denied') {
        // BLOCKED, not off: the browser will not ask again, so the card says where it IS fixed, not "tap Enable".
        return { report: 'blocked', chip: 'Blocked', button: null, kinds: 'shown',
            status: 'Notifications are blocked on this device, so this page can’t turn them on. To allow them:',
            steps: blockedSteps(d) };
    }
    if (d.offByChoice) {
        // Switched off HERE, on purpose: `ok` to the summary, but not good news, so the chip is not green.
        return { report: 'ok', chip: 'Off', tone: 'plain', button: 'enable', steps: null, kinds: 'shown',
            status: 'Notifications are off on this device. Select “Turn on notifications” to start them again.' };
    }
    return { report: 'action', chip: 'Off', button: 'enable', steps: null, kinds: 'shown',
        status: 'Select “Turn on notifications” to get the ones listed above.' };
}

/**
 * Where a blocked device allows notifications again: the platform's own route (see the header).
 * @param {NotifDevice} d
 * @returns {{ text: string } | { lead: string, route: string, tail: string }}
 */
function blockedSteps(d) {
    // An installed app's permission is under the name under its icon; Android's `short_name` is the same name.
    const app = d.appLabel ? `${d.appLabel} (the name under its icon)` : 'this app by the name under its icon';
    if (d.ios) {
        return { text: `On iPhone or iPad: open Settings →\u00a0Notifications, find ${app}, and turn on Allow Notifications.${COME_BACK}` };
    }
    // The INSTALLED app has no address bar, on a phone or a computer.
    if (d.android && d.installed) return { text: `On Android: open your phone’s Settings →\u00a0Apps, find ${app}, and turn on Notifications.${COME_BACK}` };
    // NO LINE STARTS "→": a no-break space before the arrow, and the route whole on one line where it fits.
    if (d.installed) {
        return { lead: 'In the app’s own window: open the menu at the top right (⋮ or …)\u00a0→ ', route: 'App info →\u00a0Settings',
            tail: `, and turn on Notifications.${COME_BACK}` };
    }
    // In a tab the icon is DESCRIBED, not named: newer Chromes draw two sliders, older ones a padlock.
    const icon = 'the icon at the left of the address bar (a padlock or two sliders)\u00a0→ ', route = 'Site settings →\u00a0Notifications →\u00a0Allow';
    return d.android
        ? { lead: `On Android: tap ${icon}`, route, tail: `.${COME_BACK}` }
        : { lead: `In Chrome: click ${icon}`, route, tail: `. In another browser, look in its settings for this site’s notifications.${COME_BACK}` };
}

/** The card re-reads the permission when the page is visible again (notif-card.js), so no reload is needed. */
const COME_BACK = ' Then come back to this page — it updates by itself.';
