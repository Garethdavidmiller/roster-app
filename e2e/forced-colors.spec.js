// @ts-check
/**
 * forced-colors.spec.js — WINDOWS HIGH CONTRAST, which no other lane in this repo can see.
 *
 * The app draws its own checkbox and radio (`appearance: none`, shared.css). Under
 * `forced-colors: active` the UA replaces author colours with the reader's theme — a background
 * becomes `Canvas`, a border `CanvasText` — and the checked fill and the tick's `::before` are
 * BOTH backgrounds. Before v23.67 both were forced to Canvas: a white tick on a white fill. A
 * checked box and an unchecked one painted with the same colours in the same pixel counts.
 *
 * Four reasons nothing else caught it, each of which is also why this file reads pixels:
 *   · `getComputedStyle` returns the AUTHOR value — the forcing happens at paint time — so a style
 *     assertion reads back the brand navy and calls it correct.
 *   · the visual baselines are captured with forced colours OFF.
 *   · axe has no rule for it.
 *   · every element is present, focusable and correctly labelled, so no behavioural assertion and
 *     no screen reader is affected. It is purely what the eye is shown.
 *
 * CHROMIUM ONLY, and that is the right engine rather than a gap: Windows High Contrast is a
 * Windows feature surfaced by Chromium and Edge, and Playwright's `forcedColors` emulation is
 * Chromium-only. The SHAPE of the CSS is pinned separately, in native-surface-parity.test.mjs
 * contract 13, which runs on every branch with nothing installed — so the contract survives even
 * where this spec does not run.
 *
 * **The split between the two is not redundancy, and it was established by mutation.** Deleting
 * the CSS block fails THIS spec; weakening it in any of the four ways that make it robust rather
 * than merely working — a brand token, a literal instead of a system colour, the tick drawn in the
 * fill colour, the disabled opacity left at 0.55 — passes here and fails contract 13. This spec
 * answers "can the reader see the state?"; that one answers "will it still be true on the next
 * engine?". Neither alone is the guard.
 *
 * The PNG decoder below is 25 lines of `node:zlib` rather than a dependency: the images are 20px
 * squares, and the no-install lane is a property of this repo worth not spending.
 */
import { test, expect } from './fixtures.js';
import { pressInDayPanel, seedSession, seedMemberSession, seedCalendarMember, stubPerfReads, stubUsageReads, openRosterReview, isTouchProject, pastDoubleTap } from './helpers.js';
import { SELECTOR_WELCOME_SEEN } from '../storage-keys.js';
import { CONFIG } from '../roster-data.js';
import { openInvented, savedPayslips, walkCheck } from './paycalc-helpers.js';
import zlib from 'node:zlib';

// One engine for the whole file: forced-colours emulation is Chromium's alone. The CSS's shape is pinned where it runs
// everywhere, native-surface-parity contract 13.
test.skip(({ browserName }) => browserName !== 'chromium',
    'forced-colors emulation is Chromium-only; the CSS shape is pinned in native-surface-parity contract 13');

/** The forcing took: without it every test below would pass by not testing. @param {import('@playwright/test').Page} page */
async function expectForced(page) {
    expect(await page.evaluate(() => matchMedia('(forced-colors: active)').matches),
        'the emulation did not take — this test would pass by not testing').toBe(true);
}

/** Decode a small 8-bit PNG to its raw pixels. */
function decodePNG(/** @type {Buffer} */ buf) {
    let p = 8, w = 0, h = 0, bd = 0, ct = 0; /** @type {Buffer[]} */ const idat = [];
    while (p < buf.length) {
        const len = buf.readUInt32BE(p), type = buf.toString('ascii', p + 4, p + 8);
        const data = buf.subarray(p + 8, p + 8 + len);
        if (type === 'IHDR') { w = data.readUInt32BE(0); h = data.readUInt32BE(4); bd = data[8]; ct = data[9]; }
        if (type === 'IDAT') idat.push(data);
        p += 12 + len;
    }
    if (bd !== 8 || (ct !== 6 && ct !== 2)) throw new Error(`unsupported PNG (bd=${bd} ct=${ct})`);
    const bpp = ct === 6 ? 4 : 3, raw = zlib.inflateSync(Buffer.concat(idat)), stride = w * bpp;
    const out = Buffer.alloc(h * stride);
    for (let y = 0; y < h; y++) {
        const f = raw[y * (stride + 1)];
        const line = raw.subarray(y * (stride + 1) + 1, y * (stride + 1) + 1 + stride);
        for (let x = 0; x < stride; x++) {
            const a = x >= bpp ? out[y * stride + x - bpp] : 0;
            const b = y > 0 ? out[(y - 1) * stride + x] : 0;
            const c = (x >= bpp && y > 0) ? out[(y - 1) * stride + x - bpp] : 0;
            let v = line[x];
            if (f === 1) v += a; else if (f === 2) v += b; else if (f === 3) v += (a + b) >> 1;
            else if (f === 4) {
                const pa = Math.abs(b - c), pb = Math.abs(a - c), pc = Math.abs(a + b - 2 * c);
                v += (pa <= pb && pa <= pc) ? a : (pb <= pc ? b : c);
            }
            out[y * stride + x] = v & 255;
        }
    }
    return { w, h, bpp, px: out };
}

/** Distinct RGB colours and their counts, for a small 8-bit PNG. */
function colourCounts(/** @type {Buffer} */ buf) {
    const { bpp, px: out } = decodePNG(buf);
    /** @type {Map<string, number>} */ const tally = new Map();
    for (let i = 0; i < out.length; i += bpp) {
        const k = `${out[i]},${out[i + 1]},${out[i + 2]}`;
        tally.set(k, (tally.get(k) || 0) + 1);
    }
    const sorted = [...tally.entries()].sort((x, y) => y[1] - x[1]);
    return {
        /** The whole histogram — sensitive down to one antialiased pixel. */
        all: sorted.map(([k, n]) => `${k}x${n}`).join(' '),
        /** The colour most of the control is PAINTED in. What a reader actually sees. */
        fill: sorted[0][0],
    };
}

test.describe('Windows High Contrast — the drawn checkbox and radio', () => {
    test('every state of the drawn controls is DISTINGUISHABLE under forced colours', async ({ page }) => {
        await page.goto('/');
        await page.emulateMedia({ forcedColors: 'active' });
        await expectForced(page);

        await page.evaluate(() => {
            document.body.insertAdjacentHTML('afterbegin',
                `<div id="fcProbe" style="position:fixed;top:0;left:0;z-index:99999;display:flex;gap:4px">
                   <input type="checkbox" id="fcU"><input type="checkbox" id="fcC" checked>
                   <input type="checkbox" id="fcI">
                   <input type="radio" id="fcRU"><input type="radio" id="fcRC" checked>
                   <input type="checkbox" id="fcDU" disabled>
                   <input type="checkbox" id="fcDC" checked disabled></div>`);
            /** @type {any} */ (document.getElementById('fcI')).indeterminate = true;
        });

        /** @type {Record<string, {all: string, fill: string}>} */ const seen = {};
        for (const [id, name] of /** @type {[string, string][]} */ ([
            ['#fcU', 'unchecked'], ['#fcC', 'checked'], ['#fcI', 'indeterminate'],
            ['#fcRU', 'radio unchecked'], ['#fcRC', 'radio checked'],
            ['#fcDU', 'disabled unchecked'], ['#fcDC', 'disabled checked'],
        ])) seen[name] = colourCounts(await page.locator(id).screenshot());

        // THE defect: a checked box that paints like an unchecked one. Where the FILL is supposed
        // to change, the fill is what gets asserted — and that distinction is not pedantry. The
        // first cut of this test compared whole histograms for every pair, and the broken CSS
        // PASSED the unchecked/checked case: a white tick antialiased against a white fill leaves
        // a handful of off-white pixels in the tail, so two controls a reader cannot tell apart
        // came back "different". Only `checked`/`indeterminate` — identical fill, different glyph,
        // and therefore genuinely identical when the glyph is not drawn — had teeth.
        for (const [a, b] of /** @type {[string, string][]} */ ([
            ['unchecked', 'checked'],
            ['radio unchecked', 'radio checked'],
        ])) {
            expect(seen[a].fill, `"${a}" and "${b}" are FILLED the same under forced colours — a reader cannot tell them apart`)
                .not.toBe(seen[b].fill);
        }

        // Same fill by design, so here the glyph is the whole difference and the histogram is the
        // right instrument: equal means the tick and the dash are both invisible.
        expect(seen['checked'].all, 'a checked box and an indeterminate one paint identically — the glyph is not being drawn')
            .not.toBe(seen['indeterminate'].all);
        // DISABLED is deliberately a greyed TICK on Canvas rather than a grey block — the answer
        // stays readable while the control says it cannot be changed — so its two states share a
        // fill BY DESIGN and the glyph is the whole difference. (The fill assertion above was
        // applied here first and failed on exactly that, which is the design being right and the
        // instrument being wrong.) The tick is ~67px of GrayText, not tail noise.
        expect(seen['disabled unchecked'].all, 'a disabled box does not show which way it is set')
            .not.toBe(seen['disabled checked'].all);
        expect(seen['checked'].fill, 'a disabled checked box must not be filled like an enabled one')
            .not.toBe(seen['disabled checked'].fill);

        // And the checked fill is the reader's own Highlight — not Canvas (the forcing winning),
        // and not a brand colour that survived `forced-color-adjust: none`.
        expect(seen['checked'].fill, 'the checked fill is Canvas — the forcing has won and the state is gone')
            .not.toBe(seen['unchecked'].fill);
    });
});

// A CHOSEN CONTROL, ON THE REAL PAGES (v25.21)
// Every chosen tab, segment, chip and date in this app is a FILL, and a forced-colours theme
// repaints every fill as Canvas — so until v25.21 a chosen control under Windows High Contrast
// painted exactly like the one beside it. Two pages said otherwise with border rules of their own,
// and Trains' lost to a later rule on its in-card tabs, which then showed no choice at all.
// shared.css now states every choice with ONE outline in the theme's `Highlight`.
//
// What is asserted is what a reader sees: the chosen control is drawn with a ring and its unchosen
// neighbour is not. These are REAL controls on real pages, not a probe — a page rule that beats the
// shared one (an `outline: none`, a later outline of its own) is exactly what this is for. That the
// ring is the theme's `Highlight`, and no brand colour, is the CSS's shape, pinned statically in
// native-surface-parity.test.mjs.

/**
 * The pixels a control's OUTLINE paints: screenshot it, take its outline away, screenshot again, and
 * count what changed. A chosen control must lose a ring; an unchosen one must lose nothing. Measured
 * this way because the emulated theme's `Highlight` is the ENGINE's (here a translucent navy,
 * `rgba(5, 0, 73, 0.8)`, composited over whatever the forcing paints beneath it), so matching one
 * colour would test the palette rather than the page.
 * @param {import('@playwright/test').Locator} loc
 */
async function ringPixels(loc) {
    const before = decodePNG(await loc.screenshot());
    await loc.evaluate(el => /** @type {HTMLElement} */ (el).style.setProperty('outline', 'none', 'important'));
    const after = decodePNG(await loc.screenshot());
    await loc.evaluate(el => /** @type {HTMLElement} */ (el).style.removeProperty('outline'));
    if (before.w !== after.w || before.h !== after.h) throw new Error('the control changed size when its outline went');
    let n = 0;
    for (let i = 0; i < before.px.length; i += before.bpp) {
        if ([0, 1, 2].some(c => Math.abs(before.px[i + c] - after.px[i + c]) > 8)) n++;
    }
    return n;
}

/** Nothing focused, nothing hovered: either could paint a ring of its own. @param {import('@playwright/test').Page} page */
async function stillPage(page) {
    await page.mouse.move(0, 0);
    await page.evaluate(() => /** @type {HTMLElement|null} */ (document.activeElement)?.blur());
}

/**
 * Assert each pair: the chosen control is drawn with a ring, the unchosen one without.
 * @param {import('@playwright/test').Page} page
 * @param {[string, import('@playwright/test').Locator, import('@playwright/test').Locator][]} pairs
 */
async function expectRings(page, pairs) {
    await page.emulateMedia({ forcedColors: 'active' });
    await expectForced(page);
    await stillPage(page);
    for (const [name, chosen, other] of pairs) {
        await expect(chosen, `${name}: the chosen control is not on screen`).toBeVisible();
        await expect(other, `${name}: the unchosen control is not on screen`).toBeVisible();
        const on = await ringPixels(chosen), off = await ringPixels(other);
        expect(on, `${name}: the chosen control has no ring under forced colours (${on} px) — a reader cannot see the choice`)
            .toBeGreaterThan(40);
        expect(off, `${name}: an UNCHOSEN control has a ring (${off} px) — every control would read as chosen`)
            .toBeLessThan(4);
    }
}

test.describe('Windows High Contrast — a chosen control shows its choice', () => {
    test('Admin: the week picker\'s chosen day', async ({ page }) => {
        await seedSession(page, 'G. Miller');
        await page.goto('/admin.html');
        await page.waitForSelector('.day-row', { timeout: 10000 });
        await page.locator('#weekNavLabel').click();
        await expect(page.locator('.dp-content')).toBeVisible();
        // A day outside the chosen week: a day inside it is banded, and the band is a fill the theme
        // removes — which is fine, because the chosen day still says which week it is.
        await expectRings(page, [
            ['the chosen day', page.locator('.dp-day.dp-sel'),
                page.locator('.dp-day:not(.dp-sel):not(.dp-off):not(.dp-today):not(.dp-inweek)').first()],
        ]);
    });

    test('New link: a way-of-working tile and a design tab', async ({ page }, info) => {
        await seedSession(page, 'G. Miller');
        await page.goto('/newlink.html');
        const tiles = page.locator('#nlPersonaChips .nl-tile');
        await tiles.first().click();
        await expect(tiles.first()).toHaveAttribute('aria-pressed', 'true');
        /** @type {[string, import('@playwright/test').Locator, import('@playwright/test').Locator][]} */
        const pairs = [['a tile', tiles.first(), tiles.nth(1)]];
        // The design tabs exist on a phone only — a desktop shows the other two designs side by side —
        // so the mobile project is the one that reaches them. They are in the folded record.
        await page.locator('#nlDifferChevron').click();
        // …so there they MUST be reached: asked only "if visible", the tab's ring went unmeasured on every project the
        // day the tabs stopped showing, and the test still passed on its tile (test audit, 22 Dec 2026).
        if (isTouchProject(info)) await expect(page.locator('#nlWeeksTabs'), 'premise: a phone shows the design tabs').toBeVisible();
        if (await page.locator('#nlWeeksTabs').isVisible()) {
            pairs.push(['a design tab', page.locator('.nl-tab[aria-pressed="true"]').first(), page.locator('.nl-tab[aria-pressed="false"]').first()]);
        }
        await expectRings(page, pairs);
    });

    // A GUIDE'S CHOSEN SECTION (bug and regression check, 13 Nov 2026). The guides load none of shared.css, so
    // the app's ring never reached their one chosen control: the chip a tap, a link or the scroll lights,
    // by a fill the theme repaints as Canvas. guide-shell.css states the ring for them. Every guide wears the
    // shell's chip, so one guide stands for five. The unchosen chip is the one after the chosen one, so on a
    // phone, where the bar scrolls and centres the chosen chip, both are in the bar's view.
    // The theme is on BEFORE the page loads, as it is for a reader who uses one. Switched on mid-jump it reflows the
    // page (the FIP guide is 42px taller under it), and a reflow that moves the section lets go of the jump's chip
    // by design (guides.spec.js → "after a jump, a resize that moves the section hands the bar back") — so the bar
    // lit Ferries, and the chip under test had no ring because it was no longer chosen. Reduced motion as well, so
    // the jump is instant (the page reads it at load): a picture taken while the page scrolled under the sticky bar
    // came back blank, the same blank with the ring and without it.
    test('a guide: the chosen section chip', async ({ page }) => {
        await page.emulateMedia({ forcedColors: 'active', reducedMotion: 'reduce' });
        await page.goto('/fip-guide.html');
        const chosen = page.locator('.chip-bar .chip[data-target="sec-mistakes"]');
        await chosen.click();
        await page.waitForFunction(() => new Promise(resolve => { const y = scrollY; setTimeout(() => resolve(y > 0 && scrollY === y), 250); }));
        await expect(chosen).toHaveAttribute('aria-current', 'true');
        await expectRings(page, [
            ['a section chip', chosen, page.locator('.chip-bar .chip[data-target="sec-apply"]')],
        ]);
    });

    // A CHOSEN CONTROL STILL SHOWS WHERE THE KEYBOARD IS (whole-app review, Nov 2026). The chosen ring out-ranked
    // the app's focus fallback, and the theme removes every box-shadow, so on a chosen control the only change
    // focus made was the browser's own: it repaints a focused button's border in Highlight — beside a ring
    // already in Highlight. Pay's tax-year tab has no focus rule of its own, so it is the plain case.
    // WHAT IS COUNTED is the band OUTSIDE the control's box, where a focus ring goes and that border cannot
    // reach; counted inside, the border alone passed the old CSS. Its unchosen neighbour is the premise: if
    // THAT did not change, focus never landed. Every running transition is waited out before each picture —
    // the tab eases its colours, and switching the theme starts that ease.
    test('Pay: a chosen tab that takes keyboard focus shows it', async ({ page }) => {
        const settled = () => page.evaluate(() => Promise.all(document.getAnimations().map(a => a.finished.catch(() => {}))));
        await seedSession(page, 'G. Miller');
        await page.setViewportSize({ width: 1280, height: 900 });
        await page.goto('/paycalc.html');
        const chosen = page.locator('.ty-tab.active').first();
        await expect(chosen).toBeVisible();
        await page.emulateMedia({ forcedColors: 'active' });
        await expectForced(page);
        for (const [name, loc] of /** @type {Array<[string, import('@playwright/test').Locator]>} */ ([
            ['the chosen tab', chosen], ['premise: an unchosen tab', page.locator('.ty-tab:not(.active)').first()],
        ])) {
            await stillPage(page);
            await settled();
            const b = /** @type {{ x: number, y: number, width: number, height: number }} */ (await loc.boundingBox());
            const clip = { x: b.x - 8, y: b.y - 8, width: b.width + 16, height: b.height + 16 };
            // `scale: 'css'`: one image pixel per CSS pixel, so the band below is measured in the units it is
            // written in. A device picture is 2.75× on the phone project, which put the whole ring inside
            // the "box" and counted 0 px of it, whatever the CSS drew.
            const rest = decodePNG(await page.screenshot({ clip, scale: 'css' }));
            await page.keyboard.press('Shift');   // keyboard modality, so a scripted focus matches :focus-visible
            await loc.focus();
            expect(await loc.evaluate(el => el.matches(':focus-visible')), `${name}: premise — the focus is a keyboard's`).toBe(true);
            await settled();
            const focused = decodePNG(await page.screenshot({ clip, scale: 'css' }));
            // The clip puts the control's box at 8px in from each edge; a pixel ≥1px outside that box is the ring's band.
            const outside = (/** @type {number} */ x, /** @type {number} */ y) => x < 7 || y < 7 || x > rest.w - 8 || y > rest.h - 8;
            let changed = 0;
            for (let i = 0; i < rest.px.length; i += rest.bpp) {
                const k = i / rest.bpp;
                if (outside(k % rest.w, Math.floor(k / rest.w)) && [0, 1, 2].some(c => Math.abs(rest.px[i + c] - focused.px[i + c]) > 8)) changed++;
            }
            expect(changed, `${name}: focusing it drew ${changed} px of ring under forced colours — nothing shows where the keyboard is`)
                .toBeGreaterThan(40);
        }
    });
});

// A FILLED BUTTON KEEPS ITS SHAPE (v25.71). A button drawn by its fill alone has no shape of its own under forced
// colours: the theme repaints the fill as ButtonFace, the same as the panel around it, and the button reads as bold
// words. Measured on the PDF viewer's two Try again buttons, the page's and the file's, which were exactly that; each
// now carries a border in the theme's ButtonText (newlink.css). What is counted is the button's own outer band against
// the colour just outside it — its edge, as the eye finds it — at one image pixel per CSS pixel, so the band is
// measured in the units it is drawn in.

/**
 * Pixels of a control's outer 2px band that stand apart from the colour just outside it.
 * @param {import('@playwright/test').Page} page @param {import('@playwright/test').Locator} loc
 */
async function edgePixels(page, loc) {
    // On a desktop a failed page is taller than the window, and its button sits below it: a picture takes only what is in view.
    await loc.scrollIntoViewIfNeeded();
    const b = /** @type {{ x: number, y: number, width: number, height: number }} */ (await loc.boundingBox());
    const pad = 4;
    const clip = { x: Math.floor(b.x) - pad, y: Math.floor(b.y) - pad, width: Math.ceil(b.width) + pad * 2, height: Math.ceil(b.height) + pad * 2 };
    const img = decodePNG(await page.screenshot({ clip, scale: 'css' }));
    const at = (/** @type {number} */ x, /** @type {number} */ y) => {
        const i = (y * img.w + x) * img.bpp;
        return [img.px[i], img.px[i + 1], img.px[i + 2]];
    };
    const outside = at(1, Math.floor(img.h / 2));
    let n = 0;
    for (let y = pad; y < img.h - pad; y++) {
        for (let x = pad; x < img.w - pad; x++) {
            const band = x < pad + 2 || x >= img.w - pad - 2 || y < pad + 2 || y >= img.h - pad - 2;
            if (band && at(x, y).some((c, k) => Math.abs(c - outside[k]) > 40)) n++;
        }
    }
    return n;
}

test.describe('Windows High Contrast — a filled button keeps its shape', () => {
    test('the PDF viewer: a page\'s Try again, and the file\'s', async ({ page }) => {
        let offline = false;
        await page.route('https://myb-roster.firebaseapp.com/newlink-pack/**', (route) => offline
            ? route.abort('internetdisconnected')
            : route.fulfill({ path: decodeURIComponent(new URL(route.request().url()).pathname.slice(1)),
                contentType: 'application/pdf', headers: { 'access-control-allow-origin': '*' } }));
        // The first page drawn is refused, the way PDF.js refuses a page it cannot draw; the rest draw.
        await page.addInitScript(() => {
            const save = CanvasRenderingContext2D.prototype.save;
            let drawn = 0;
            CanvasRenderingContext2D.prototype.save = function () {
                if (drawn++ === 0) throw new Error('test: the drawing was refused');
                return save.call(this);
            };
        });
        await page.emulateMedia({ forcedColors: 'active' });
        await seedSession(page, 'G. Miller');
        await page.goto('/newlink.html');
        await expectForced(page);

        await page.locator('#nlPackList a.nl-file[data-file]').last().click();
        const pageRetry = page.locator('.pdf-viewer-page-retry').first();
        await expect(pageRetry).toBeVisible({ timeout: 20_000 });
        await stillPage(page);
        const onPage = await edgePixels(page, pageRetry);
        expect(onPage, `a page's Try again has ${onPage} px of edge under forced colours — it reads as two bold words`)
            .toBeGreaterThan(100);

        await page.locator('#pdfViewerClose').click();
        await expect(page.locator('#pdfViewer')).not.toHaveClass(/\bvisible\b/);
        offline = true;
        await page.locator('#nlPackList a.nl-file[data-file]').first().click();
        const fileRetry = page.locator('#pdfViewerRetry');
        await expect(fileRetry).toBeVisible({ timeout: 20_000 });
        await stillPage(page);
        const onFile = await edgePixels(page, fileRetry);
        expect(onFile, `the file's Try again has ${onFile} px of edge under forced colours — it reads as two bold words`)
            .toBeGreaterThan(100);
    });
});

// A GUIDE KEEPS ITS EDGES (guides check, 16 Dec 2026). Satin draws every edge on the guides as an inset box-shadow over
// `border: 0`, and the theme removes every box-shadow: the section chips were bare words, the ⤓ had no outline, and every
// card, box and pill lost its edge, the cards running into each other. guide-shell.css now gives each a thin border in the
// theme's own colours. Counted as the filled buttons above are: the control's outer band against the colour just outside.
test.describe('Windows High Contrast — a guide keeps its edges', () => {
    // A white box that is not a card: its shadow was its only edge, and Satin sets it to none, so it was white on a 98% white
    // page, on screen as well as here.
    for (const [guide, url, sels] of /** @type {Array<[string, string, string[]]>} */ ([
        ['Rangers', '/rangers-guide.html', ['.key', '.check-steps', '#rr-reported']],
        ['Railcard', '/railcard-guide.html', ['.gotchas', 'div.check', '.digital']],
        ['FIP', '/fip-guide.html', ['#country-ro', '.note-group', '.act-list']],
        ['Staff', '/staff-guide.html', ['.note-group', '.act-list']],
        ['Pay Calculator', '/paycalc-guide.html', ['.note-group']],
    ])) test(`the ${guide} guide's white boxes that are not cards: a hairline on screen, an edge under a theme`, async ({ page }) => {
        await seedSession(page);
        await page.goto(url);
        for (const sel of sels) {
            const box = page.locator(sel).first();
            expect(await box.evaluate(el => getComputedStyle(el).boxShadow), `${sel}: no hairline`).toContain('inset');
            expect(await box.evaluate(el => getComputedStyle(el).backgroundColor), `${sel}: not white`).toBe('rgb(255, 255, 255)');
            // …and nothing inside paints over it.
            expect(await box.evaluate(el => getComputedStyle(/** @type {Element} */ (el.firstElementChild)).backgroundColor), `${sel}: what is in it covers the hairline`).toBe('rgba(0, 0, 0, 0)');
        }
        await page.emulateMedia({ forcedColors: 'active' });
        await expectForced(page);
        for (const sel of sels) {
            const box = page.locator(sel).first();
            await stillPage(page);
            const n = await edgePixels(page, box);
            expect(n, `${sel} has ${n} px of edge under forced colours`).toBeGreaterThan(200);
        }
        // Words with no box on screen get no frame here either, and a run of notes is one frame with a line between two.
        const framed = await page.evaluate(() => [...document.querySelectorAll('h2.section + .rr-notes, .note-group > *')]
            .filter(el => { const s = getComputedStyle(el); return s.display !== 'none' && parseFloat(s.borderLeftWidth) > 0; }).map(el => el.textContent?.trim().slice(0, 30)));
        expect(framed, 'a frame round words that have no box of their own').toEqual([]);
    });

    test('an unchosen section chip, the ⤓ and a card', async ({ page }) => {
        await page.emulateMedia({ forcedColors: 'active' });
        await page.setViewportSize({ width: 390, height: 900 });
        await page.goto('/railcard-guide.html');
        await expectForced(page);
        await stillPage(page);
        for (const [name, loc, least] of /** @type {Array<[string, import('@playwright/test').Locator, number]>} */ ([
            ['an unchosen section chip', page.locator('.chip-bar .chip:not([aria-current])').first(), 60],
            ['the ⤓', page.locator('.sp-gdoor .btn-pdf'), 60],
            ['a railcard card', page.locator('#rc-1617'), 200],
        ])) {
            const n = await edgePixels(page, loc);
            expect(n, `${name} has ${n} px of edge under forced colours — it runs into what is round it`).toBeGreaterThan(least);
        }
    });
});

/**
 * A mark's inked pixels — those that differ from its corner, outside the mark — whether its middle is inked, and its
 * whole histogram.
 * @param {import('@playwright/test').Locator} loc
 */
async function ink(loc) {
    const buf = await loc.screenshot({ scale: 'css' });
    const { w, h, bpp, px } = decodePNG(buf);
    const bg = [px[0], px[1], px[2]];
    const inked = (/** @type {number} */ i) => [0, 1, 2].some(c => Math.abs(px[i + c] - bg[c]) > 40);
    let n = 0;
    for (let i = 0; i < w * h * bpp; i += bpp) if (inked(i)) n++;
    // A mark that crosses its middle (a fill, a bar, a stroke) inks it; a bare ring does not.
    const mid = [[w / 2 - 1, h / 2 - 1], [w / 2, h / 2 - 1], [w / 2 - 1, h / 2], [w / 2, h / 2]]
        .some(([x, y]) => inked((Math.floor(y) * w + Math.floor(x)) * bpp));
    return { n, mid, all: colourCounts(buf).all };
}

// OPERATIONS UNDER HIGH CONTRAST (drawing audit B1 and B2, 16 Dec 2026)
// The admin works Operations at a station PC, and Windows is where High Contrast lives. Satin draws nearly every
// Operations control with a background and an inset shadow on `border: 0`: the theme repaints the one as Canvas and
// drops the other, so "Upload Huddle", "Set up accounts", Reset, Set email, Skip all, the date fields and the rest
// were bare words (measured: 0 px of edge each). And every Usage and App Speed bar is a background or a gradient, so
// the theme left blank tracks — "By page" had nothing to compare. The page's first forced-colours rule (v28.82) sat
// before the `border: 0` it answered and never applied, which is why this reads PIXELS: a rule can be present,
// correct and beaten.

/** Operations as the admin, every card open, with something in each. @param {import('@playwright/test').Page} page */
async function opsEveryCardOpen(page) {
    const now = Date.parse('2026-12-16T04:00:00Z');
    await page.clock.setFixedTime(now);
    await page.addInitScript(t => {
        const w = /** @type {any} */ (window);
        w.__E2E = Object.assign(w.__E2E || {}, { authUser: true,
            docsByPath: { resetRequests: [{ id: 'T. Example', memberName: 'T. Example', requestedAt: t - 3600e3, count: 2, provisioned: true }] },
            docs: [{ id: 'e1', memberName: 'X. Tester', page: 'admin.html', message: 'TypeError', stack: 'at save (admin.js:12)', appVersion: '29.40',
                userAgent: 'Mozilla/5.0 (Linux; Android 14)', timestamp: t - 7200e3, resolved: false }] });
    }, now);
    await page.route(/getAccountSetupGaps|getSignInStats/, route => route.abort('failed'));   // hermetic
    await seedSession(page, CONFIG.ADMIN_NAMES[0]);
    await stubPerfReads(page);
    await stubUsageReads(page);
    await page.setViewportSize({ width: 375, height: 812 });
    await page.emulateMedia({ forcedColors: 'active' });
    await page.goto('/operations.html');
    await expectForced(page);
    await expect(page.locator('#resetRequestsCountChip')).toHaveText('1');
    await page.evaluate(() => {
        for (const c of document.querySelectorAll('.card')) {
            const body = c.querySelector('.card-collapsible-body');
            if (body && !body.classList.contains('open')) /** @type {HTMLElement|null} */ (c.querySelector('.card-header-toggle'))?.click();
        }
    });
    await page.locator('#accountStatusContent .acct-row-head').first().click();   // a person's row, opened to its buttons
    await expect(page.locator('#accountStatusContent .btn-acct-code').first()).toBeVisible();
    await expect(page.locator('#pageSpeedContent .speed-seg').first()).toBeVisible();
    await page.addStyleTag({ content: '*, *::before, *::after { transition: none !important; }' });
}

test.describe('Windows High Contrast — Operations', () => {
    test('every act and every field keeps its edge', async ({ page }) => {
        await opsEveryCardOpen(page);
        await page.locator('#huddleFileInput').setInputFiles({ name: 'huddle.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4 x') });
        await stillPage(page);
        const faults = [];
        for (const sel of ['#huddleUploadBtn', '#huddleUploadCard .huddle-file-label', '#huddleUploadCard .date-trigger', '#rosterTypeTrigger', '#docLinksCheckBtn',
            '#authSetupBtn', '#accountStatusContent .btn-acct-code', '#accountStatusContent .email-set-btn', '#accountStatusContent .acct-status-list', '#resetRequestsContent .btn-rr-clear',
            '.error-actions .btn-action', '#pageSpeedContent .speed-toggle-btn:not(.speed-toggle-btn--on)']) {
            const loc = page.locator(sel).first();
            await expect(loc, `premise: "${sel}" is on screen`).toBeVisible();
            const n = await edgePixels(page, loc);
            if (n <= 100) faults.push(`${sel}: ${n} px of edge`);
        }
        expect(faults, `under forced colours these read as bare words:\n  ${faults.join('\n  ')}`).toEqual([]);
    });

    test('a chosen month still reads as chosen beside its edged neighbour', async ({ page }) => {
        await opsEveryCardOpen(page);
        await expectRings(page, [['App Speed\'s month', page.locator('#pageSpeedContent .speed-toggle-btn--on'),
            page.locator('#pageSpeedContent .speed-toggle-btn:not(.speed-toggle-btn--on)')]]);
    });

    test('the roster review\'s acts keep their edge too', async ({ page }) => {
        await page.setViewportSize({ width: 375, height: 812 });
        await seedSession(page, CONFIG.ADMIN_NAMES[0]);
        await openRosterReview(page);
        await page.emulateMedia({ forcedColors: 'active' });
        await stillPage(page);
        const faults = [];
        for (const sel of ['.roster-skip-all-btn', '.roster-download-pdf', '.roster-choice-btn:not(.is-chosen)', '#rosterApplyBtn', '.roster-cancel-btn']) {
            const loc = page.locator(sel).first();
            await expect(loc, `premise: "${sel}" is on screen`).toBeVisible();
            const n = await edgePixels(page, loc);
            if (n <= 100) faults.push(`${sel}: ${n} px of edge`);
        }
        expect(faults, `under forced colours these read as bare words:\n  ${faults.join('\n  ')}`).toEqual([]);
    });

    test('the Usage and App Speed bars keep their ink, and quick, a moment and slow are three shapes', async ({ page }) => {
        await opsEveryCardOpen(page);
        await stillPage(page);
        /** The share of a box's pixels that are the theme's ink (CanvasText: far from Canvas). @param {import('@playwright/test').Locator} loc */
        const inkShare = async loc => {
            await loc.scrollIntoViewIfNeeded();
            const { w, h, bpp, px } = decodePNG(await loc.screenshot({ scale: 'css' }));
            const canvas = await page.evaluate(() => { const d = document.createElement('div'); d.style.cssText = 'background:Canvas'; document.body.append(d);
                const c = getComputedStyle(d).backgroundColor.match(/\d+/g)?.map(Number) || [255, 255, 255]; d.remove(); return c; });
            let n = 0;
            for (let i = 0; i < w * h * bpp; i += bpp) if ([0, 1, 2].some(c => Math.abs(px[i + c] - canvas[c]) > 100)) n++;
            return n / (w * h);
        };
        const usage = await inkShare(page.locator('#usageContent .usage-bar-row .usage-bar-fill').first());
        expect(usage, `a Usage bar is ${Math.round(usage * 100)}% ink — blank under forced colours`).toBeGreaterThan(0.6);
        const faults = [];
        /** @type {Record<string, string>} */ const paint = {};
        for (const tone of ['good', 'ok', 'bad']) {
            const seg = page.locator(`#pageSpeedContent .speed-seg--${tone}`).filter({ visible: true }).first();
            await expect(seg, `premise: App Speed draws a "${tone}" band`).toBeVisible();
            const share = await inkShare(seg);
            paint[tone] = share.toFixed(2);
            if (share < 0.2) faults.push(`the "${tone}" band is ${Math.round(share * 100)}% ink`);
            const key = page.locator(`#pageSpeedContent .speed-dot--${tone}`).filter({ visible: true }).first();
            await expect(key, `premise: the legend draws a "${tone}" dot`).toBeVisible();
            const k = await inkShare(key);
            if (k < 0.2) faults.push(`the legend's "${tone}" dot is ${Math.round(k * 100)}% ink`);
        }
        expect(faults, faults.join('\n')).toEqual([]);
        // Three SHAPES: solid, a hatch, a cross-hatch — told apart by how much of each is ink, the theme having taken the colour.
        expect(new Set(Object.values(paint)).size, `the three bands paint alike: ${JSON.stringify(paint)}`).toBe(3);
        expect(Number(paint.good), 'quick is the solid one').toBeGreaterThan(Number(paint.ok));
    });
});

// THE CALENDAR (the Calendar drawing audit, 16 Dec 2026: D3). Satin drew five things with fills and shadows alone, and the
// theme took each: the ☰ was an invisible focusable button (on a phone the only way to the drawer, sign-out and the
// documents), Today painted like any other day, the day and leave sheets had no edge on the page, the shift card and the
// day panel's buttons ("Who’s on with me" among them) read as words, and the next month's filler days took every real day's border. index-loading.css →
// "WINDOWS HIGH CONTRAST — the Calendar's own" draws each in the theme's colours.
//
// What is counted is what the THING draws: the same patch of screen with the thing's edge (or ring) taken off by a style
// rule, and the pixels that changed — so a theme with any palette passes, and a rule that stops reaching fails.

/**
 * Pixels of the screen round `loc` that change when `off` (a style rule) is applied — what the rule's property draws.
 * @param {import('@playwright/test').Page} page @param {import('@playwright/test').Locator} loc @param {string} off
 */
async function drawnBy(page, loc, off) {
    await loc.scrollIntoViewIfNeeded();
    const b = /** @type {{ x: number, y: number, width: number, height: number }} */ (await loc.boundingBox());
    const vp = /** @type {{ width: number, height: number }} */ (page.viewportSize());
    const x = Math.max(0, Math.floor(b.x) - 5), y = Math.max(0, Math.floor(b.y) - 5);
    const clip = { x, y, width: Math.min(vp.width, Math.ceil(b.x + b.width) + 5) - x, height: Math.min(vp.height, Math.ceil(b.y + b.height) + 5) - y };
    const shot = async () => decodePNG(await page.screenshot({ clip, scale: 'css', animations: 'disabled' }));
    const before = await shot();
    const tag = await page.addStyleTag({ content: off });
    const after = await shot();
    await tag.evaluate(el => el.remove());
    let n = 0;
    for (let i = 0; i < before.px.length; i += before.bpp) {
        if ([0, 1, 2].some(c => Math.abs(before.px[i + c] - after.px[i + c]) > 40)) n++;
    }
    return n;
}

test.describe('Windows High Contrast — the Calendar', () => {
    test('the ☰, Today, the sheets\' edges, the shift card, the day panel\'s buttons and the filler days', async ({ page }) => {
        await page.clock.setFixedTime(new Date('2026-12-16T09:00:00Z'));
        await page.setViewportSize({ width: 375, height: 812 });
        await seedCalendarMember(page);
        await page.emulateMedia({ forcedColors: 'active' });
        await page.goto('/');
        await expectForced(page);
        await expect(page.locator('.calendar-day.today')).toBeVisible();
        await stillPage(page);

        // The ☰: its three bars cross the button's middle, and the button has an edge.
        const burger = await ink(page.locator('#navMenuBtn'));
        expect(burger.mid, 'the ☰ draws nothing across its middle under forced colours — an invisible button').toBe(true);
        expect(burger.n, `the ☰ has ${burger.n} px of ink`).toBeGreaterThan(60);

        // Today is ringed, and an ordinary day is not.
        const grid = page.locator('.calendar-grid').first();
        const today = await drawnBy(page, grid, 'body .calendar-day.today { outline: none !important; }');
        expect(today, `Today has ${today} px of ring under forced colours — it paints like any other day`).toBeGreaterThan(100);
        const others = await drawnBy(page, grid, '.calendar-day:not(.today) { outline: none !important; }');
        expect(others, `an ordinary day has ${others} px of ring — every day would read as today`).toBeLessThan(4);
        const key = await drawnBy(page, page.locator('.legend-color.today'), '.legend-color.today { border-style: none !important; }');
        expect(key, `the legend's Today key has ${key} px under forced colours — a blank key`).toBeGreaterThan(20);

        // The filler days keep no edge, so they do not read as days of this month.
        const filler = await edgePixels(page, page.locator('.calendar-day.other-month').first());
        expect(filler, `a filler day has ${filler} px of edge under forced colours — it reads as a day of this month`).toBeLessThan(4);

        // The day sheet, its shift card and its list of ways on.
        await page.locator('.calendar-day[data-detail-iso="2026-12-21"][data-detail-worked-times]').click();   // a worked day: it offers "Who’s on with me"
        const sheet = page.locator('#dayDetailContent');
        await expect(sheet).toHaveCSS('transform', 'matrix(1, 0, 0, 1, 0, 0)');
        await stillPage(page);
        const edge = await drawnBy(page, sheet, '#dayDetailContent { border-style: none !important; }');
        expect(edge, `the day sheet has ${edge} px of edge under forced colours — it stands on the page with none`).toBeGreaterThan(200);
        const card = await drawnBy(page, page.locator('#dayDetailShift'), '.day-detail-shift { border-style: none !important; }');
        expect(card, `the shift card has ${card} px of edge under forced colours`).toBeGreaterThan(200);
        const onWithBtn = page.locator('#dayDetailTeamBtn');
        await expect(onWithBtn).toBeVisible();
        const list = await drawnBy(page, page.locator('#dayDetailActions'), '.day-detail-actions { border-style: none !important; }');
        expect(list, `the list "Who’s on with me" stands in has ${list} px of edge under forced colours — a button that reads as words`).toBeGreaterThan(200);

        // The "On with" card it opens is no box in Satin — a hairline under it, which the theme keeps.
        await onWithBtn.click();
        const onWith = page.locator('#tvOnWith');
        await expect(onWith).toBeVisible();
        await stillPage(page);
        const hairline = await drawnBy(page, onWith, '.tv-onwith { border-style: none !important; }');
        expect(hairline, `the On-with card's hairline has ${hairline} px under forced colours`).toBeGreaterThan(100);

        // Team View's today column, back on this week.
        await page.locator('#tvBackToNow').click();
        await expect(page.locator('.team-table thead .tv-today-col')).toBeVisible();
        await stillPage(page);
        const head = await drawnBy(page, page.locator('.team-table thead .tv-today-col'), '.team-table thead .tv-today-col { border-style: none !important; }');
        expect(head, `Team View's today head has ${head} px of ring under forced colours`).toBeGreaterThan(40);
        const column = await drawnBy(page, page.locator('.team-table').first(),
            '.team-table tbody td.tv-today-col::before, .team-table tbody td.tv-today-col::after { display: none !important; }');
        expect(column, `Team View's today column has ${column} px of band under forced colours`).toBeGreaterThan(100);

        // The leave sheet (the bar's AL opens it from Team View as from the month).
        await page.locator('#alBtn').click();
        const leave = page.locator('#alLightboxContent');
        await expect(leave).toHaveCSS('transform', 'matrix(1, 0, 0, 1, 0, 0)');
        await stillPage(page);
        const leaveEdge = await drawnBy(page, leave, '#alLightboxContent { border-style: none !important; }');
        expect(leaveEdge, `the leave sheet has ${leaveEdge} px of edge under forced colours`).toBeGreaterThan(200);
    });

    test('the menu\'s panels: About, App Notices and the Glossary each keep their edge, and so does the card in each', async ({ page }, info) => {
        await seedMemberSession(page);
        await seedCalendarMember(page);
        await page.addInitScript(() => localStorage.setItem('myb_app_notices', JSON.stringify([{ id: 'beatles-2026', title: 'A title', section: 'History', date: '16 Dec 2026', body: 'Its words.', archivedAt: Date.now() }])));
        await page.clock.setFixedTime(new Date('2026-12-16T09:00:00Z'));
        await page.emulateMedia({ forcedColors: 'active' });
        await page.goto('/');
        await expectForced(page);
        await expect(page.locator('.calendar-day.today')).toBeVisible();
        for (const [way, panel, card] of [['#navPanelBrand', '#iconLightboxContent', '.lightbox-rows'], ['.nav-panel-link--notices', '#navNoticesContent', '.notices-item'], ['.nav-panel-link--glossary', '#tipsLightboxContent', '.tips-lb-list']]) {
            if (isTouchProject(info)) await page.locator('#navMenuBtn').click();
            await page.locator(way).click();
            const box = page.locator(panel);
            await expect(box).toHaveCSS('transform', 'matrix(1, 0, 0, 1, 0, 0)');
            await stillPage(page);
            for (const [what, sel] of [[box, panel], [box.locator(card).first(), card]]) {
                const edge = await drawnBy(page, /** @type {import('@playwright/test').Locator} */ (what), `${panel}${sel === panel ? '' : ` ${sel}`} { border-style: none !important; }`);
                expect(edge, `${sel} has ${edge} px of edge under forced colours — it stands on the page with none`).toBeGreaterThan(200);
            }
            await page.keyboard.press('Escape');
            await expect(box).toBeHidden();
        }
    });

    test('Your Period in Numbers: the chosen tab is ringed, and a figure still awaited is not shown', async ({ page }) => {
        await page.clock.setFixedTime(new Date(2026, 10, 24, 9, 0));   // four days after a payday, in its month
        await seedMemberSession(page, 'G. Miller');
        await page.goto('/');
        await page.locator('.calendar-day:not(.other-month)[data-detail-iso="2026-11-20"]').click();
        await pressInDayPanel(page, 'Period');
        await expect(page.locator('#periodSheet')).toHaveClass(/\bopen\b/);
        await expectRings(page, [['a tab', page.locator('.pn-tab[aria-pressed="true"]'), page.locator('.pn-tab[aria-pressed="false"]').first()]]);

        // `transparent` is a colour like any other to the theme, so a ghost read as the base roster's own hours: a number
        // nobody has checked, and no word for it while it waits.
        const figures = ['#periodSheetHours', '.pn-n', '#periodSheetRows td'];
        const inked = async (/** @type {string} */ sel) => drawnBy(page, page.locator(sel).first(), `${sel} { visibility: hidden !important; }`);
        for (const sel of figures) expect(await inked(sel), `premise: ${sel} is drawn once it is known`).toBeGreaterThan(8);
        await page.evaluate(() => { /** @type {any} */ (window).__E2E.docsHeld = true; });
        await page.locator('.pn-tab', { hasText: 'Year to' }).click();
        await expect(page.locator('#periodSheetBody')).toHaveAttribute('aria-busy', 'true');
        await stillPage(page);
        for (const sel of figures) expect(await inked(sel), `${sel} can be read under forced colours before it is known`).toBeLessThan(4);
    });
});

// PAY'S STATES UNDER A FORCED-COLOURS THEME (evolution plan, Release 10). Satin draws Pay's tiles and chips as a tint in an
// inset shadow, and the theme drops both: the take-home, each lump's tile, the check's verdict, Year to Date's well and
// chips and the welcome's list were loose words. And the three kinds of hours box — typed, the calendar's and kept (gold),
// the calendar's and not yet saved (gold, dashed) — were two: gold is a colour, and the theme has none. paycalc-fields.css
// → "EVERY TILE AND CHIP KEEPS ITS EDGE" gives each tile a 1px edge in the reader's text colour, and the kept calendar
// figure a double edge beside the dash. Counted as the Calendar's are (`drawnBy`): the same patch with the edge's style
// changed, and the pixels that moved.
test.describe('Windows High Contrast — Pay\'s states keep their edges', () => {
    test('the three kinds of hours box, the calendar row not saved, and every tile and chip', async ({ page }) => {
        // 19 Dec 2026, a first visit (the welcome's list): the 18 Dec payslip in hand (the check), its calendar figures shown
        // and not saved; 2025/26 saved for a premium estimate, 2026/27 to July for back pay.
        await openInvented(page, { name: 'H. Contrastexample', clock: '2026-12-19T09:00:00Z', payday: '2026-12-18',
            size: { width: 1366, height: 900 }, setup: false, seed: { ...savedPayslips(37, 49), ...savedPayslips(50, 54) } });
        await page.emulateMedia({ forcedColors: 'active' });
        await expectForced(page);
        const box = (/** @type {string} */ id) => page.locator(`#${id}`);
        await expect(box('satH'), 'premise: the calendar\'s Saturday, not saved').toHaveClass(/roster-suggested.*roster-unsaved|roster-unsaved.*roster-suggested/);
        await expect(box('otH'), 'premise: Overtime is a plain box').not.toHaveClass(/roster-suggested/);
        const asPlain = '.hhmm-field input:not([type="checkbox"]):not([type="radio"]) { border-style: solid !important; border-width: 1.5px !important; }';
        await stillPage(page);
        const plain = await drawnBy(page, box('otH'), asPlain);
        expect(plain, 'premise: a typed box already wears the plain edge — the rule changes nothing there').toBeLessThan(10);
        const dashed = await drawnBy(page, box('satH'), asPlain);
        expect(dashed, `the calendar's figure not saved differs from a typed one by ${dashed} px — its dash is gone`).toBeGreaterThan(20);
        const row = await drawnBy(page, page.locator('.roster-row--unsaved').first(), '.roster-row--unsaved { border-style: none !important; }');
        expect(row, `the calendar row not saved has ${row} px of edge`).toBeGreaterThan(200);

        // Typing anything into the payslip keeps the calendar's figures with it (paycalc.md, "Viewing a payslip never saves
        // it"): the Saturday is now the calendar's AND kept — a third edge, neither the typed one nor the dash.
        await box('otH').fill('1');
        await box('otH').blur();
        await expect(box('satH')).not.toHaveClass(/roster-unsaved/);
        await expect(box('satH')).toHaveClass(/roster-suggested/);
        await stillPage(page);
        const kept = await drawnBy(page, box('satH'), asPlain);
        expect(kept, `the calendar's figure, kept, differs from a typed one by ${kept} px — gold was all that told them apart`).toBeGreaterThan(20);

        // Every tile and chip: its edge, taken off by a style rule, moves pixels.
        await walkCheck(page, 'DDSS');
        for (const t of ['#hppCardToggle', '#backPayCardToggle', '#payslipCardToggle']) await page.locator(t).click();
        await box('ytdPay').fill('20000');
        await box('ytdTax').fill('2500');
        await box('ytdTax').blur();
        for (const [what, sel] of /** @type {Array<[string, string]>} */ ([
            ['the take-home tile', '.result-net'], ['the check\'s line in hand', '.pck-line--now'], ['its two answers', '.pck-line--now .pck-seg button'], ['a line\'s mark', '.pck-line--same .pck-mark'],
            ['the welcome\'s list', '#setupDefaults'], ['the premium\'s tile', '#hppCardBody > .hpp-result'],
            ['the back pay\'s tile', '#backPayTotal'], ['Year to Date\'s status chip', '#ytdStatusChip'],
            ['Year to Date\'s well', '#payslipCardBody > .field:has(.field-pair)'],
        ])) {
            const loc = page.locator(sel).first();
            await expect(loc, `premise: ${what} is on screen`).toBeVisible();
            await stillPage(page);
            const edge = await drawnBy(page, loc, `${sel} { border-style: none !important; }`);
            expect(edge, `${what} has ${edge} px of edge under forced colours — loose words on the page`).toBeGreaterThan(40);
        }

        // WHERE EACH POUND GOES: the bar's parts were fills alone, so it and its key drew nothing. A pattern each, the key's square
        // the same one, so no two parts look alike.
        const parts = await page.locator('#payBreakLegend .pbl-dot').evaluateAll(dots => dots.map(d => [...d.classList].find(c => c.startsWith('pbb-')) ?? ''));
        expect(parts, 'premise: a payslip with four parts').toEqual(['pbb-pension', 'pbb-tax', 'pbb-ni', 'pbb-net']);
        await page.locator('#payBreakLegend').scrollIntoViewIfNeeded();
        await stillPage(page);
        const looks = [];
        for (const part of parts) looks.push(colourCounts(await page.locator(`#payBreakLegend .${part}`).screenshot({ scale: 'css' })).all);
        expect(new Set(looks).size, `the key's squares: ${looks.join(' | ')}`).toBe(4);
        for (const part of parts) {
            const drawn = await drawnBy(page, page.locator('#payBreakBar'), `#payBreakBar .${part} { visibility: hidden !important; }`);
            expect(drawn, `${part} has ${drawn} px on the bar under forced colours`).toBeGreaterThan(40);
        }
    });
});

// THE CARD PAGES AND THE CALENDAR'S OWN BUTTONS (the stylesheet audit, 22 Dec 2026). Satin gives a button a fill on `border: 0`, and
// the theme drops the fill: Admin's Save, type pills, day rows, ✎ and ✕, both buttons on the Unsaved bar, every act on
// Settings, New CEA Link's names, tiles and "Back to…", and the Calendar's arrows, leave links and Try again were loose
// words. And the ☰ was a blank circle on every page but the Calendar, whose repair named the Calendar alone. Each edge is
// taken off by a style rule and the pixels that moved are counted (`drawnBy`), so a border another rule removes fails here.
test.describe('Windows High Contrast — the card pages keep their buttons', () => {
    /**
     * Each selector's first visible element has an edge of its own.
     * @param {import('@playwright/test').Page} page @param {string[]} sels
     */
    async function expectEdges(page, sels) {
        /** @type {string[]} */ const faults = [];
        for (const sel of sels) {
            const loc = page.locator(sel).first();
            await expect(loc, `premise: "${sel}" is on screen`).toBeVisible();
            await loc.scrollIntoViewIfNeeded();
            await stillPage(page);
            // By a mark of its own, at a weight no page rule has: the selector is the page's, and a list of them would not be.
            await loc.evaluate(el => el.setAttribute('data-fc-probe', ''));
            const n = await drawnBy(page, loc, '[data-fc-probe]:not(#_):not(#_) { border-style: none !important; }');
            await loc.evaluate(el => el.removeAttribute('data-fc-probe'));
            if (n < 40) faults.push(`${sel}: ${n} px of edge`);
        }
        expect(faults, 'under forced colours these read as loose words').toEqual([]);
    }
    /** The ☰ draws its bars. @param {import('@playwright/test').Page} page */
    async function expectBurger(page) {
        await stillPage(page);
        expect((await ink(page.locator('#navMenuBtn'))).mid, 'the ☰ draws nothing across its middle — a blank circle').toBe(true);
    }
    const openCards = (/** @type {import('@playwright/test').Page} */ page) => page.evaluate(() => {
        for (const c of document.querySelectorAll('.card')) {
            const body = c.querySelector('.card-collapsible-body');
            if (body && !body.classList.contains('open')) /** @type {HTMLElement|null} */ (c.querySelector('.card-header-toggle'))?.click();
        }
    });
    test.beforeEach(async ({ page }) => {
        await page.emulateMedia({ forcedColors: 'active' });
        await page.setViewportSize({ width: 1100, height: 1000 });   // under 1200px, where the ☰ is
    });

    test('Admin: the ☰, both Saves, the pills, the day rows, ✎ and ✕, and the picker', async ({ page }) => {
        test.slow();   // a screenshot pair for each of twenty controls
        await page.clock.setFixedTime(new Date('2026-12-10T09:00:00Z'));
        await page.addInitScript(() => { const w = /** @type {any} */ (window); w.__E2E = Object.assign(w.__E2E || {}, { docs: [
            { id: 'a', memberName: 'G. Miller', date: '2026-12-08', type: 'shift', value: '06:20-14:50', note: '' },
            { id: 'b', memberName: 'G. Miller', date: '2026-12-21', type: 'annual_leave', value: 'AL', note: '' }] }); });
        await seedMemberSession(page);
        await page.goto('/admin.html');
        await page.waitForSelector('.day-row');
        await expectForced(page);
        await expectBurger(page);
        await openCards(page);
        await page.locator('#bulkBarToggle').click();
        await page.locator('#day-cb-2026-12-10').check({ force: true });
        await page.locator('.day-row[data-date="2026-12-10"] .pill-other').click();
        await page.locator('#alBookedToggle').click();
        await expectEdges(page, ['#prevWeekBtn', '.btn-bulk-select', '#bulkApplyBtn', '#saveBtn', '#stagedSaveBtn', '#stagedDiscardBtn',
            '.day-row:not(.active):not(.has-override)', '.day-row[data-date="2026-12-08"]', '.day-row.active', '.day-row[data-date="2026-12-10"] .type-pill-btn:not(.active)', '.day-row[data-date="2026-12-10"] .other-flavour-btn',
            '#alRpFrom', '#alRpPrev', '#alBookedBody .btn-period-delete', '.override-card', '.btn-edit', '.btn-delete', '#showAllOverridesBtn']);
        await page.locator('.override-selectall input').check({ force: true });
        await expectEdges(page, ['.btn-bulk-delete', '#fieldMemberTrigger']);
        // TODAY in the picker is a navy disc, which this mode does not draw: it is ringed instead.
        await expectEdges(page, ['#alRpGrid .rp-day.rp-today']);
        // A CHOSEN RANGE: its fill is dropped, and every day of it is outlined in the theme's own choice colour (shared-base.css).
        const day = (/** @type {number} */ n) => page.locator('#alRpGrid .rp-day:not(.rp-filler)').nth(n - 1);
        await day(15).click();
        await day(18).click();
        await stillPage(page);
        for (const [n, chosen] of /** @type {[number, boolean][]} */ ([[14, false], [15, true], [16, true], [18, true], [19, false]])) {
            await day(n).evaluate(el => el.setAttribute('data-fc-probe', ''));
            const px = await drawnBy(page, day(n), '[data-fc-probe]:not(#_):not(#_) { outline-style: none !important; }');
            await day(n).evaluate(el => el.removeAttribute('data-fc-probe'));
            expect(px > 40, `day ${n} ${chosen ? 'is chosen and has no ring' : 'is not chosen and has one'} (${px} px)`).toBe(chosen);
        }
        // The message after a delete, and its Undo: a navy box and a white button, both of them fills.
        const bin = page.locator('.btn-delete').first();
        await bin.click();
        await pastDoubleTap(page);
        await bin.click();
        await expectEdges(page, ['#saveToast', '.toast-act']);
        await page.locator('#weekNavLabel').click();
        await expectEdges(page, ['.dp-nav-btn', '.dp-quick-btn']);
    });

    test('Settings: the ☰, and a navy act and a quiet one', async ({ page }) => {
        await seedMemberSession(page);
        await page.goto('/settings.html');
        await expect(page.locator('#workEmailSaveBtn')).toBeAttached();
        await expectForced(page);
        await expectBurger(page);
        await openCards(page);
        await expectEdges(page, ['#workEmailSaveBtn', 'a.btn-action.btn-secondary']);
    });

    test('the sign-in card: Sign in, and with a code Set password and sign in', async ({ page }) => {
        await page.goto('/settings.html');
        await expect(page.locator('#loginSubmit')).toBeVisible();
        await expectForced(page);
        await expectEdges(page, ['#loginSubmit', '#loginUseCode']);
        await page.locator('#loginUseCode').click();
        await expectEdges(page, ['#loginCodeSubmit']);
    });

    test('the sign-in card that asks for "Try again" gives that button an edge', async ({ page }) => {
        await page.addInitScript(() => {
            /** @type {any} */ (window).__E2E = { failSignIn: true };
            Object.defineProperty(Navigator.prototype, 'onLine', { configurable: true, get: () => false });
            localStorage.setItem('myb_auth_nodefault_G. Miller', String(Date.now() - 60_000));
        });
        await seedSession(page, 'G. Miller');
        await page.goto('/settings.html');
        await expect(page.locator('.login-lead')).toBeVisible({ timeout: 20_000 });
        await expectForced(page);
        await page.evaluate(() => /** @type {HTMLElement} */ (document.activeElement)?.blur());   // it opens focused, and the ring is not its edge
        await expectEdges(page, ['.login-lead']);
    });

    test('the Calendar\'s name picker, and the Links Selector\'s line picker, start and way to New CEA Link', async ({ page }) => {
        await page.addInitScript(k => localStorage.setItem(k, '1'), SELECTOR_WELCOME_SEEN);
        await seedCalendarMember(page);
        await page.goto('/index.html');
        await expect(page.locator('#teamMemberSelectTrigger')).toBeVisible();
        await expectForced(page);
        await expectEdges(page, ['#teamMemberSelectTrigger']);
        await seedSession(page);
        await page.goto('/links-selector.html');
        await expect(page.locator('#selectorViewYear')).toBeVisible();
        await expectEdges(page, ['.sp-choice > .control-group--stacked', '#selectorOnward', '#selectorStartBtn']);
    });

    test('New CEA Link: an unchosen tile and tab, and the way back', async ({ page }) => {
        await seedSession(page);
        await page.goto('/newlink.html');
        await expect(page.locator('.nl-tile').first()).toBeVisible();
        await expectForced(page);
        await expectBurger(page);
        await openCards(page);
        await page.locator('.nl-tile').first().click();
        await expectEdges(page, ['.nl-tile[aria-pressed="false"]', '.nl-back', '.nl-files', '.nl-side']);
        await page.setViewportSize({ width: 700, height: 1000 });   // one proposal's weeks at a time, so its tabs
        await expectEdges(page, ['.nl-tab[aria-pressed="false"]']);
    });

    test('New CEA Link: the film\'s Play triangle, and the line of parts beneath it', async ({ page }) => {
        await seedSession(page);
        await page.goto('/newlink.html');
        await expect(page.locator('#nlFilmPlay')).toBeVisible();
        await expect(page.locator('.nl-stop')).toHaveCount(6);
        await expectForced(page);
        await expectEdges(page, ['.nl-film-card']);
        const triangle = await drawnBy(page, page.locator('.nl-film-mark'), '.nl-film-mark::before { visibility: hidden !important; }');
        expect(triangle, `the Play triangle has ${triangle} px under forced colours`).toBeGreaterThan(40);
        const stop = page.locator('.nl-stop').nth(2);
        const dot = await drawnBy(page, stop, '.nl-stop::after { visibility: hidden !important; }');
        expect(dot, `a part's dot has ${dot} px under forced colours`).toBeGreaterThan(40);
        const line = await drawnBy(page, stop, '.nl-stop::before { visibility: hidden !important; }');
        expect(line, `the line between the parts has ${line} px under forced colours`).toBeGreaterThan(40);
        const played = await drawnBy(page, stop, '.nl-stop::after { background: ButtonText !important; }');
        expect(played, 'a part still to come is a ring, not the full dot of one played').toBeGreaterThan(8);
    });

    test('the Calendar: the month\'s arrows, the leave panel\'s, and Team View\'s', async ({ page }) => {
        await page.clock.setFixedTime(new Date('2026-12-16T09:00:00Z'));
        await seedCalendarMember(page);
        await page.goto('/');
        await expect(page.locator('.calendar-day.today')).toBeVisible();
        await expectForced(page);
        await expectEdges(page, ['#prevMonth', '#nextMonth']);
        await page.locator('#alBtn').click();
        await expect(page.locator('#alLightbox.open')).toBeVisible();
        await expectEdges(page, ['#alLbPrevYear', '.al-lb-actions', '.al-lb-card']);
        await page.keyboard.press('Escape');
        await page.locator('#teamViewBtn').click();
        await expectEdges(page, ['#tvPrevWeek']);
    });

    test('the Calendar: Try again on a month, and on leave, that could not be read', async ({ page }) => {
        await seedCalendarMember(page);
        await page.addInitScript(() => { const w = /** @type {any} */ (window); (w.__E2E = w.__E2E || {}).failGetDocs = true; });
        await page.goto('/');
        await expectEdges(page, ['.calendar-pending-retry']);
        await page.locator('#alBtn').click();
        await expectEdges(page, ['#alLbRetry']);
    });

    // A pop-up's own acts outrank the shared edge, which left "Yes, it's mine" and "No — delete it" as two loose lines.
    test('Pay: the two answers of a pop-up', async ({ page }) => {
        await openInvented(page, { name: 'H. Contrastexample', clock: '2026-12-19T09:00:00Z', payday: '2026-12-18', size: { width: 412, height: 915 } });
        await page.emulateMedia({ forcedColors: 'active' });
        await page.evaluate(() => document.getElementById('dataOwnerLightbox')?.classList.add('open', 'visible'));
        await expectEdges(page, ['#dataOwnerMine', '#dataOwnerFresh']);
    });
});

// A FOLDED LIST KEEPS ITS EDGE AND THE LINES BETWEEN ITS ROWS (Satin 1.1, 22 Dec 2026): both are shadows, which forced
// colours drop — twelve section names loose on Operations' page, and nothing to say where one ends.
test('high contrast: folded sections keep their list\'s edge and the lines between them', async ({ page }) => {
    await page.emulateMedia({ forcedColors: 'active' });
    await seedSession(page, CONFIG.ADMIN_NAMES[0]);
    await page.goto('/operations.html');
    const rows = page.locator('.is-folded');
    await expect(rows.first()).toBeVisible();
    await expectForced(page);
    for (const [what, sel] of /** @type {const} */ ([['the first of a list', '.is-folded-first'], ['the last', '.is-folded-last:not(.is-folded-first)']])) {
        const edge = await drawnBy(page, page.locator(sel).first(), '.is-folded { border-style: none !important; }');
        expect(edge, `${what} has ${edge} px of edge under forced colours`).toBeGreaterThan(200);
    }
});

// The address with no page (404.html) draws its card by a fill and a shadow, and its one way on by a fill: a theme that drops both left bare words (1 Jan 2027).
test('high contrast: the “not here” page keeps its card\'s edge and its button\'s', async ({ page }) => {
    await page.emulateMedia({ forcedColors: 'active' });
    await page.goto('/404.html');
    await expectForced(page);
    for (const part of ['.nf-card', '.nf-go']) expect(await page.locator(part).evaluate(el => { const s = getComputedStyle(el); return `${s.borderTopStyle} ${s.borderTopWidth}`; }), part).toBe('solid 1px');
});
