// @ts-check
/**
 * click-once.js — A BOUNDED CLICK WITH AN IN-PAGE FALLBACK THAT NEVER CLICKS TWICE.
 *
 * `clickInView` (helpers.js) bounds Playwright's click at five seconds and, when that throws, clicks the
 * element in-page instead (its comments say why the bound exists). The flaw this file closes: a TIMED-OUT
 * `click()` does not mean the click never happened. The action's five seconds cover the actionability wait
 * AND the dispatch, so on a loaded runner the wait can end at 4.99s, the click land, and the action still
 * throw. The fallback then clicked a second time.
 *
 * Measured on CI WebKit (mobile-safari, 18 Dec 2026, admin-rest-day-swap.spec.js "the save refuses an
 * unaccepted rest day even when the row never warned"): "element is visible, enabled and stable" at
 * +4955ms, "performing click action" at +4998ms, Timeout at +5004ms — and the very next read of the button
 * said aria-pressed="true". The fallback pressed it again. The button is a TOGGLE (the rest-day warning's
 * "Use a leave day"), so the second press took the acceptance back, Save refused the day, and the test read
 * as an app race when the app had done exactly what two taps ask. Retried, it passed.
 *
 * So the fallback runs only when no real click reached the page. A TRUSTED `click` is watched for on the
 * document, in the capture phase. Playwright's own hit-target check stops a misdirected click at the window
 * before it reaches the document, so only a delivered click is counted, and the in-page `el.click()` is
 * untrusted, so it never counts itself.
 *
 * AND NEVER ON A CONTROL NOBODY COULD PRESS. An in-page `el.click()` reaches a button that is folded away, under a bar
 * or in an `inert` week as if it were in plain sight, so a test that pressed Save this way would pass with Save covered.
 * The fallback is for a click lost to a scroll or a slow runner: otherwise it refuses, and says what is wrong.
 *
 * It imports nothing, so `test/click-once.test.mjs` runs it on a bare checkout (helpers.js imports
 * `@playwright/test` at module scope; touch-projects.js's header has the same boundary).
 */

/**
 * The slice of a Playwright Locator this needs.
 * @typedef {{
 *   page: () => { evaluate: (fn: (arg: string) => any, arg: string) => Promise<any> },
 *   click: (o: { timeout: number }) => Promise<void>,
 *   evaluate: (fn: (el: any) => any) => Promise<any>,
 * }} ClickTarget
 */

/**
 * Click `locator` through Playwright, bounded at `timeout`; if that throws and no click reached the page,
 * click it in-page instead, if a person could. Exactly one click either way.
 * @param {ClickTarget} locator
 * @param {{ timeout?: number }} [opts]
 */
export async function clickOnce(locator, { timeout = 5000 } = {}) {
    const page = locator.page();
    const token = `civ-${Date.now()}-${Math.random().toString(36).slice(2)}`;
    await page.evaluate(armClickWatch, token);
    try {
        await locator.click({ timeout });
    } catch (err) {
        // A page that navigated on the click cannot be asked, and has plainly been clicked.
        const landed = await page.evaluate(clickLanded, token).catch(() => true);
        const why = landed ? '' : await locator.evaluate(pressIfReachable);
        if (why) throw new Error(`the control could not be pressed: ${why}`, { cause: err });
    } finally {
        await page.evaluate(disarmClickWatch, token).catch(() => {});
    }
}

/**
 * In page: press `el`, unless it is not shown, is greyed out, or a finger on its middle would land on something else.
 * Off screen, nothing is on top of it.
 * @param {any} el @returns {string} '' once pressed, else what is wrong
 */
export function pressIfReachable(el) {
    if (!el.checkVisibility() || el.disabled) return 'it is not shown, or is greyed out';
    const held = el.closest('[inert]');
    const box = el.getBoundingClientRect();
    const top = held ?? el.ownerDocument.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2);
    if (held || (top && !el.contains(top) && !top.contains(el) && !el.closest('label')?.contains(top))) {
        return `${held ? 'an inert ' : ''}<${top.tagName.toLowerCase()} id="${top.id}" class="${top.getAttribute('class') ?? ''}"> is in the way`;
    }
    el.click();
    return '';
}

/** In page: start recording whether a TRUSTED click reaches the document, under `token`. @param {string} token */
export function armClickWatch(token) {
    const w = /** @type {any} */ (globalThis);
    const seen = (w.__clickInView ??= {});
    const doc = w.document;
    seen[token] = false;
    /** @param {Event} ev */
    const on = (ev) => {
        if (!(token in seen)) { doc.removeEventListener('click', on, true); return; }
        if (ev.isTrusted) seen[token] = true;
    };
    doc.addEventListener('click', on, true);
}

/**
 * In page: did a trusted click arrive? One Playwright dispatched just before its timeout fired can still be
 * on its way into the page, so a "no" is asked again once after a short wait.
 * @param {string} token
 * @returns {Promise<boolean>}
 */
export async function clickLanded(token) {
    const seen = /** @type {any} */ (globalThis).__clickInView ?? {};
    if (!seen[token]) await new Promise(r => setTimeout(r, 250));
    return !!seen[token];
}

/** In page: stop recording under `token` (its listener removes itself on the next click). @param {string} token */
export function disarmClickWatch(token) {
    delete /** @type {any} */ (globalThis).__clickInView?.[token];
}
