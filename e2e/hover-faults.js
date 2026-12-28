// @ts-check
/**
 * hover-faults.js — the one check that a control answers a mouse as Satin says it must (SATIN_DESIGN_LANGUAGE.md §7.1:
 * "the thing's own colour a shade deeper, never a new one").
 *
 * It reads what is PAINTED, because that is where every one of these broke: Satin's resting rule (`body.satinX .y`)
 * out-ranked an older `.y:hover`, so the hover did nothing — or the older rule out-ranked Satin's and painted a colour from
 * the design before it (a gold Save on a navy bar, a white arrow on a white tile). Both are cascades, and every rule is
 * there to be read in the file, so no test of the stylesheet's text saw either.
 *
 * Shared by hover.spec.js (Admin, Settings, the Calendar, Pay, the Links Selector, New CEA Link and the pop-ups), operations-drawing.spec.js,
 * guides.spec.js and satin-pages.spec.js. Chromium with a fine pointer only: skip it on a touch project (`isTouchProject`).
 *
 * WHAT IT CANNOT SEE: a mark that is not drawn in the control's own `color` — a child's (an SVG's stroke, a tile inside the
 * button) or a pseudo-element's (Pay's ‹ ›, whose own words are transparent). Those are compared with nothing here; a test
 * of such a control measures the mark itself (satin-pages.spec.js, "the arrows are quiet"). Nor a ground that is a picture
 * or a gradient: the ground is the first SOLID fill behind the control.
 */
import { expect } from './fixtures.js';

/** Transitions off, so a read straight after the pointer moves is what it settles on. @param {import('@playwright/test').Page} page */
export const still = page => page.addStyleTag({ content: '*, *::before, *::after { transition: none !important; }' });

/**
 * What a hover may change, as painted, and the fill and ink as OKLab numbers.
 * @param {import('@playwright/test').Locator} loc
 */
const look = loc => loc.evaluate(el => {
    const cs = getComputedStyle(el);
    const ctx = /** @type {OffscreenCanvasRenderingContext2D} */ (new OffscreenCanvas(1, 1).getContext('2d', { willReadFrequently: true }));
    /** One colour — or several laid one over the next, the first at the bottom — as it is painted. @param {...string} colours */
    const lab = (...colours) => {
        ctx.clearRect(0, 0, 1, 1);
        for (const colour of colours) { ctx.fillStyle = colour; ctx.fillRect(0, 0, 1, 1); }
        const [r, g, b, alpha] = ctx.getImageData(0, 0, 1, 1).data;
        const [R, G, B] = [r, g, b].map(v => { const c = v / 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; });
        const [l, m, s] = [0.4122 * R + 0.5363 * G + 0.0515 * B, 0.2119 * R + 0.6807 * G + 0.1074 * B, 0.0883 * R + 0.2817 * G + 0.63 * B].map(Math.cbrt);
        const A = 1.978 * l - 2.4286 * m + 0.4506 * s, Z = 0.0259 * l + 0.7828 * m - 0.8087 * s;
        return { alpha: alpha / 255, light: 0.2105 * l + 0.7936 * m - 0.0041 * s, chroma: Math.hypot(A, Z), hue: Math.atan2(Z, A) * 180 / Math.PI };
    };
    // What a see-through control stands on: the first solid fill behind it (a row on an orange tile deepens in orange).
    let ground = null, groundColour = '';
    for (let up = el.parentElement; up && !ground; up = up.parentElement) { groundColour = getComputedStyle(up).backgroundColor; const f = lab(groundColour); if (f.alpha > 0.99) ground = f; }
    // What the control's WORDS are read against: its own fill laid over that ground — which is the fill itself when it is
    // solid, the ground tinted when it is see-through (a row, a chip on navy), and the ground alone when it has none (a link).
    const behind = ground ? lab(groundColour, cs.backgroundColor) : null;
    return { painted: `${cs.backgroundColor} | ${cs.color} | ${cs.boxShadow} | ${cs.textDecorationLine} ${cs.textDecorationThickness}`, fill: lab(cs.backgroundColor), ground, behind, ink: lab(cs.color) };
});

/** Are a look's words too near what is behind them to read? Unknown (nothing solid behind) is not "unreadable".
 *  @param {{ ink: { alpha: number, light: number }, behind: { light: number }|null }} l */
const unreadable = l => l.ink.alpha > 0.5 && !!l.behind && Math.abs(l.ink.light - l.behind.light) < 0.3;

/** The angle between two hues, 0–180. @param {number} a @param {number} b */
const apart = (a, b) => { const d = Math.abs(a - b) % 360; return d > 180 ? 360 - d : d; };

/**
 * Hover each control and say which did not change, which changed to something that is not its own colour a shade deeper,
 * and which CHOSEN one changed at all.
 * @param {import('@playwright/test').Page} page
 * @param {string[]} answers selectors that must change under the pointer
 * @param {string[]} chosen selectors that must NOT
 */
export async function hoverFaults(page, answers, chosen = []) {
    const faults = [];
    for (const [sel, must] of /** @type {[string, boolean][]} */ ([...answers.map(s => [s, true]), ...chosen.map(s => [s, false])])) {
        const loc = page.locator(sel).first();
        await expect(loc, `premise: "${sel}" is on screen`).toBeVisible();
        await loc.scrollIntoViewIfNeeded();
        await page.mouse.move(0, 0);
        const before = await look(loc);
        // AT REST TOO: Account status's one navy act was white words on a white button until the mouse was over it (28 Dec 2026).
        // Not on a gradient, which this cannot see: the picker's today is gold on a navy disc.
        if (unreadable(before) && !await loc.evaluate(el => getComputedStyle(el).backgroundImage.includes('gradient'))) faults.push(`${sel}: its words cannot be read before the pointer reaches it (${before.painted})`);
        await loc.hover();
        const after = await look(loc);
        if (!must) {
            if (after.painted !== before.painted) faults.push(`${sel}: a chosen control was repainted under the pointer (${before.painted} → ${after.painted})`);
            continue;
        }
        const moved = `(${before.painted} → ${after.painted})`;
        if (after.painted === before.painted) { faults.push(`${sel}: no hover (${before.painted})`); continue; }
        // A SHADE DEEPER. A solid fill stays solid and never goes lighter; a see-through one (a row, a chip on navy) may gain.
        if (after.fill.alpha < before.fill.alpha - 0.01) faults.push(`${sel}: its fill is lost under the pointer ${moved}`);
        else if (before.fill.alpha > 0.99 && after.fill.light > before.fill.light + 0.004) faults.push(`${sel}: paler under the pointer, not deeper ${moved}`);
        // ITS WORDS STAY READABLE: navy deepened under a navy mark is a blank disc (Admin's week arrows, once their fill went pale).
        if (after.ink.alpha > 0.5 && after.fill.alpha > 0.99 && Math.abs(after.ink.light - after.fill.light) < 0.3) faults.push(`${sel}: its words are lost under the pointer ${moved}`);
        // …AND THROUGH A SEE-THROUGH FILL, OR NONE. The line above asks only of a solid fill, so a link whose words took the
        // page's colour, or a row whose tint went dark under dark words, passed. Asked against what is behind the words
        // (`behind`), and only where they could be read at rest: a control whose own colour is not what it draws with (a
        // mark on a child's disc) is no nearer its ground under the pointer than away from it.
        else if (after.fill.alpha <= 0.99 && unreadable(after) && !unreadable(before)) faults.push(`${sel}: its words are lost under the pointer, against what is behind them ${moved}`);
        // NEVER A NEW COLOUR. The hover's hue is the fill's own (or what it stands on), or the ink's where that has none (a white
        // button in navy words).
        const under = before.fill.alpha > 0.5 ? before.fill : before.ground;
        const own = under && under.chroma > 0.008 ? under : before.ink;
        if (after.fill.alpha > 0.5 && after.fill.chroma > 0.02 && own.chroma > 0.02 && apart(after.fill.hue, own.hue) > 45) faults.push(`${sel}: a new colour under the pointer ${moved}`);
    }
    await page.mouse.move(0, 0);
    return faults;
}
