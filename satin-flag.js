// @ts-check
/**
 * satin-flag.js — the switch for TRYING the Satin design: on the Calendar first, then on every page that was designed
 * (owner, 7 Dec 2026: "make the rest of the currently designed work live") — Admin, Settings, the Links Selector, the
 * menu and pop-ups every page shares, the sign-in screens and the guides. First the admin's alone (owner, 7 Dec 2026: "a
 * toggle in settings that for now only I will see"), then everybody's (owner, 7 Dec 2026: "put the satin switch button
 * in settings for everyone"). Staff never meet the word "Satin": the card calls it the new design.
 *
 * Owns: whether this device has the switch on, and who may have it at all.
 *
 * THE SWITCH LIVES ON THE DEVICE, not in the account (owner's choice): one `localStorage` key, read through ls.js, so it
 * needs no Firestore rule, no deploy order and nothing anyone else's device can see. Off is the absence of the key.
 *
 * ANYBODY SIGNED IN MAY HAVE IT, each for their own device: Settings shows the card to every signed-in member, and the
 * Calendar asks the same question before it loads anything. It is not a security boundary: Satin changes how the
 * Calendar LOOKS, never what it shows or who may see it (CALENDAR_DATA.md is untouched).
 *
 * EVERY DEVICE (owner, 9 Dec 2026: "create the app for larger screen sizes"): first phones only — the design was drawn
 * and measured at a phone's width (owner, 7 Dec 2026: "only apply satin to phones for now") — and now a tablet and a
 * computer too, with a layout of their own from 600px (livery-desk-satin.css: the room, the menu as a rail, the dock).
 */
import { lsGet, lsSet, lsDel } from './ls.js';

/** The device key. Its value is '1' when the switch is on; off removes it. */
export const SATIN_CALENDAR_KEY = 'myb_satin_calendar';

/**
 * May this person have the switch? Anybody signed in (the Calendar opens to nobody else).
 * @param {string|null|undefined} name the signed-in name
 * @returns {boolean}
 */
export function satinAllowed(name) {
    return !!name;
}

/** Is the switch on, on this device? @returns {boolean} */
export function satinCalendarOn() {
    return lsGet(SATIN_CALENDAR_KEY) === '1';
}

/** Turn the switch on or off on this device. @param {boolean} on */
export function setSatinCalendar(on) {
    if (on) lsSet(SATIN_CALENDAR_KEY, '1');
    else lsDel(SATIN_CALENDAR_KEY);
}

/**
 * Should a page wear Satin on this device? The switch on. The person is not asked: the switch can only be turned on by
 * somebody signed in (Settings), and a page's SIGN-IN screen wears the design too, before anybody is.
 * @returns {boolean}
 */
export function satinWanted() {
    return satinCalendarOn();
}

/**
 * Is this a Windows computer? Its own emoji (Segoe UI Emoji) are flat outlines beside the rounded, shaded ones every
 * phone draws, so the new design brings its own set there (livery-emoji-satin.css). Asked of the browser's own platform
 * where it says one, else of its user-agent string — both name Windows plainly; nothing else does.
 * @param {{ userAgent?: string, userAgentData?: { platform?: string } }} [nav]
 * @returns {boolean}
 */
export function isWindows(nav = globalThis.navigator) {
    const platform = nav?.userAgentData?.platform;
    return platform ? platform === 'Windows' : /Windows/.test(nav?.userAgent ?? '');
}

/**
 * Draw the app's emoji in Noto Color Emoji on Windows (owner, 9 Dec 2026: "on Windows the default looks very poor").
 * The class puts the family in front of the system's; the font files download only for an emoji a page draws.
 * @param {Document} [doc]
 * @param {Parameters<typeof isWindows>[0]} [nav]
 * @param {(nav: any) => void} [warm] what fetches the set for offline (warmEmojiFont; a test passes a recorder)
 */
export function emojiOnWindows(doc = document, nav = globalThis.navigator, warm = warmEmojiFont) {
    if (!isWindows(nav)) return;
    doc.documentElement.classList.add('sp-win');
    warm(nav);
}

/** How many pieces the Noto set is cut into (fonts/noto-emoji/noto-emoji-0…9.woff2) — one per @font-face in
 * livery-emoji-satin.css; satin-flag.test.mjs holds the two equal. */
export const NOTO_EMOJI_SUBSETS = 10;

/**
 * The Noto set's ADDRESSES, every piece, resolved against this module (the Pages mirror serves under /roster-app/).
 * @returns {string[]}
 */
export function notoEmojiUrls() {
    return Array.from({ length: NOTO_EMOJI_SUBSETS }, (_, i) => new URL(`./fonts/noto-emoji/noto-emoji-${i}.woff2`, import.meta.url).href);
}

/**
 * Fetch every piece of the Noto set once the page is idle, so it works OFFLINE (owner, 10 Dec 2026: "work offline").
 * The browser fetches a piece only when a page draws one of ITS emoji, and the service worker keeps a font only once
 * something has asked for it — so without this, a Windows computer that went offline drew any emoji it had not yet met
 * in Segoe, the look the set exists to replace. Asking for each piece puts it in the service worker's cache-first font
 * cache; on a later load the same requests are answered from that cache, without the network.
 *
 * Windows only, by the caller: a phone draws its own emoji and never downloads these 208 KB. Skipped where the browser
 * says it is offline (there is nothing to fetch) or the person asked to save data. Best-effort: a failure is the same
 * as not warming, and the system's emoji are still the fallback in the @font-face stack.
 * @param {{ onLine?: boolean, connection?: { saveData?: boolean } }} [nav]
 * @param {(cb: () => void) => void} [whenIdle]
 * @param {(url: string) => Promise<unknown>} [get]
 */
export function warmEmojiFont(nav = globalThis.navigator, whenIdle = idle, get = url => fetch(url)) {
    if (nav?.onLine === false || nav?.connection?.saveData) return;
    whenIdle(() => { for (const url of notoEmojiUrls()) get(url).catch(() => {}); });
}

/** After the page has settled: requestIdleCallback where there is one (Safari has none), else a few seconds. @param {() => void} cb */
function idle(cb) {
    if (typeof globalThis.requestIdleCallback === 'function') globalThis.requestIdleCallback(cb, { timeout: 8000 });
    else setTimeout(cb, 4000);
}

/**
 * TRANSITIONAL: the splash waits only because Satin is dressed over today's Calendar; it goes when Satin is its only
 * design (owner, 10 Dec 2026).
 * Run `fn` once the new design has dressed the page — at once where it is not worn, or already dressed; at most `maxMs`
 * later however it goes, so nothing waits on the design for good.
 *
 * THE CALENDAR'S SPLASH WAITS FOR IT (the speed audit, 10 Dec 2026). On a return visit every file comes from the
 * phone's cache at once, and the Calendar's own module graph holds the main thread until ~1.25s on a phone-speed CPU:
 * Satin's dress, though downloaded by 0.13s, could not run until then, and the month the page had already drawn
 * jumped as it was dressed (a layout shift of 0.48 on every return). The Satin splash is already up from the first
 * frame (satin-early.js), so it now stays up until the dress is on — a tenth to three tenths of a second more of the
 * splash, and the month appears once, where it will stay. `satin-early` on <html> says the design is worn; the
 * dress marks <body> with `data-satin-page` as it starts, and dresses in that same task (satin-calendar.js), so the
 * mark's arrival means the dress is done.
 * @param {() => void} fn
 * @param {{ doc?: Document, maxMs?: number }} [o]
 */
export function afterSatinDressed(fn, { doc = document, maxMs = 3000 } = {}) {
    const body = doc.body;
    if (!body || !doc.documentElement.classList.contains('satin-early') || body.dataset.satinPage) { fn(); return; }
    let done = false;
    const go = () => {
        if (done) return;
        done = true;
        seen.disconnect();
        clearTimeout(timer);
        fn();
    };
    const seen = new MutationObserver(() => { if (body.dataset.satinPage) go(); });
    seen.observe(body, { attributes: true, attributeFilter: ['data-satin-page'] });
    const timer = setTimeout(go, maxMs);
}
