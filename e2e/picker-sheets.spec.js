/**
 * picker-sheets.spec.js — on a phone the PICKERS are bottom sheets too (owner, 29 Nov 2026: "Do the pickers too, with
 * the aesthetic polish and aesthetic consistency checks"): the Calendar's month picker, the dropdown lists
 * (select-sheet.js) and the date picker, each in every particular the day panel's sheet — and the Links Selector's
 * copies of the month picker and the day panel, which are the same sheets.
 *
 * 600px and narrower each rises from the bottom edge, full width, under the shared pointer-only handle whose drag
 * closes it through the lightbox's own close (sheet-drag.js); wider it is the centred dialog it was. The shape is
 * shared.css's `.lb-sheet`, one recipe for every sheet, and the decisions the drag makes are sheet-drag.test.mjs's.
 * What only a browser shows is here: where each sheet sits and that it matches the day sheet field by field, that a
 * drag away is a DISMISSAL (focus back on the control that opened it, no Back entry left, nothing picked), that a
 * short drag snaps back, that the handle is never a Tab stop nor in the accessibility tree, that the keyboard still
 * closes it, and that a pick is written exactly as before. The Calendar's day and leave sheets are rows here too, for
 * those (they each carried a copy of these tests until the test audit, 21 Dec 2026); what is theirs alone — the day
 * sheet's lift and orientation, the leave sheet's links and ✕ — stays in calendar-day-detail and calendar-leave-panel.
 */
import { test, expect, appTab, withInventedMember } from './fixtures.js';
import { atRest, isTouchProject, pressInDayPanel, scaleText, seedCalendarMember, seedSession } from './helpers.js';
import { SELECTOR_WELCOME_SEEN } from '../storage-keys.js';

const PHONE = { width: 375, height: 812 };
const DESK = { width: 1280, height: 800 };
const OPEN = 'matrix(1, 0, 0, 1, 0, 0)';

/**
 * @typedef {{ name: string, panel: string, overlay: string, grab: string, close: string, opener: string, through?: 'Period',
 *   go: (page: import('@playwright/test').Page) => Promise<void> }} Picker
 *   `close` is the one accessible close: the ✕, or the month picker's Cancel; `opener` the control focus returns to, `through` what is
 *   pressed after it, where a panel stands between
 */
/** @type {Picker[]} */
const PICKERS = [
    // Every page is Satin only, so every picker is held to the Calendar's day sheet in Satin —
    // the first two rows being the day sheet itself, and the leave sheet beside it.
    {
        name: 'the Calendar\'s day panel',
        panel: '#dayDetailContent', overlay: '#dayDetailLightbox', grab: '#dayDetailGrab', close: '#dayDetailClose',
        opener: '.calendar-day[role="button"][data-detail-iso="2026-10-15"]',
        go: async (page) => {
            await seedCalendarMember(page);
            await page.goto('/');
            await expect(page.locator('.calendar-day').first()).toBeVisible();
        },
    },
    {
        name: 'the leave panel',
        panel: '#alLightboxContent', overlay: '#alLightbox', grab: '#alLightboxGrab', close: '#alLightboxClose', opener: '#alBtn',
        go: async (page) => {
            await seedCalendarMember(page);
            await page.goto('/');
            await expect(page.locator('.calendar-day').first()).toBeVisible();
        },
    },
    {
        name: 'the month picker',
        panel: '#monthJumpCard', overlay: '#monthJumpOverlay', grab: '#monthJumpGrab', close: '#monthJumpClose', opener: '.month-year',
        go: async (page) => {
            await seedCalendarMember(page);
            await page.goto('/');
            await expect(page.locator('.calendar-day').first()).toBeVisible();
        },
    },
    // From the day panel of a payday, so focus goes home to the day (calendar-period.spec.js has the rest).
    {
        name: '“Your Period in Numbers”',
        panel: '#periodSheetContent', overlay: '#periodSheet', grab: '#periodSheetGrab', close: '#periodSheetClose',
        opener: '.calendar-day[role="button"][data-detail-iso="2026-10-23"]', through: 'Period',
        go: async (page) => {
            await seedCalendarMember(page);
            await page.goto('/');
            await expect(page.locator('.calendar-day').first()).toBeVisible();
        },
    },
    {
        name: 'the Travel sheet',
        panel: '#travelSheetContent', overlay: '#travelSheet', grab: '#travelSheetGrab', close: '#travelSheetClose', opener: '#travelBtn',
        go: async (page) => {
            await seedCalendarMember(page);
            await page.goto('/');
            await expect(page.locator('.calendar-day').first()).toBeVisible();
        },
    },
    // A dropdown list is the shared layer's: the Calendar's, as staff see it.
    {
        name: 'a dropdown list',
        panel: '.picker-sheet', overlay: '.picker-sheet-overlay', grab: '.picker-sheet .lb-sheet-grab', close: '.picker-sheet .lb-close',
        opener: '#teamMemberSelectTrigger',
        go: async (page) => {
            await seedCalendarMember(page);
            await page.goto('/');
            await expect(page.locator('#teamMemberSelectTrigger')).toBeVisible();
        },
    },
    // Admin's week picker.
    {
        name: 'the date picker',
        panel: '.dp-content', overlay: '#datePickerLightbox', grab: '#datePickerLightbox .lb-sheet-grab', close: '.dp-close', opener: '#weekNavLabel',
        go: async (page) => {
            await seedSession(page, 'G. Miller');
            await page.goto('/admin.html');
            await page.waitForSelector('.day-row', { timeout: 10000 });
        },
    },
    // The Links Selector draws the Calendar's month picker and day panel from its own copy of the markup, and both
    // are the Calendar's sheets there too. Its month opens on January 2027, the link's first month.
    {
        name: 'the Links Selector\'s month picker',
        panel: '#monthJumpCard', overlay: '#monthJumpOverlay', grab: '#monthJumpGrab', close: '#monthJumpClose', opener: '.month-year',
        go: openLinksSelector,
    },
    {
        name: 'the Links Selector\'s day panel',
        panel: '#dayDetailContent', overlay: '#dayDetailLightbox', grab: '#dayDetailGrab', close: '#dayDetailClose',
        opener: '.calendar-day[role="button"][data-detail-day^="Sunday 17"]',
        go: openLinksSelector,
    },
];

/** A row of the table by its name, so a row added above it moves nothing. @param {string} name @returns {Picker} */
const pickerNamed = (name) => /** @type {Picker} */ (PICKERS.find(p => p.name === name));

/** The Calendar's day panel's backdrop at 1280px, in Satin. @param {import('@playwright/test').Page} page */
async function deskVeil(page) {
    await page.setViewportSize(DESK);
    await page.clock.setFixedTime(new Date('2026-10-02T09:00:00Z'));
    await seedCalendarMember(page);
    await page.goto('/');
    await page.locator('.calendar-day:not(.other-month)').nth(1).click();
    await expect(page.locator('#dayDetailContent')).toHaveCSS('transform', OPEN);
    return page.locator('#dayDetailContent').evaluate(el => getComputedStyle(/** @type {Element} */ (el.parentElement)).backdropFilter);
}

/** The Links Selector, signed in, past its first visit's ? panel. @param {import('@playwright/test').Page} page */
async function openLinksSelector(page) {
    await page.addInitScript((k) => localStorage.setItem(k, '1'), SELECTOR_WELCOME_SEEN);
    await seedSession(page, 'G. Miller');
    await page.goto('/links-selector.html?proposal=MB-26-V6&line=7');
    await expect(page.locator('.month-year')).toHaveText('January 2027');
}

/** Load the picker's page at a size and open it, waiting for it to finish arriving.
 *  @param {import('@playwright/test').Page} page @param {Picker} p @param {{ width: number, height: number }} size */
async function openAt(page, p, size) {
    await page.setViewportSize(size);
    await page.clock.setFixedTime(new Date('2026-10-02T09:00:00Z'));
    await p.go(page);
    await page.locator(p.opener).click();
    if (p.through) await pressInDayPanel(page, p.through);
    await expect(page.locator(p.panel)).toHaveCSS('transform', OPEN);
}
/** Is the picker's overlay up? @param {import('@playwright/test').Page} page @param {Picker} p */
const isOpen = (page, p) => page.locator(p.overlay).evaluate(el => el.classList.contains('open'));

/** Press the handle and drag it down by `fraction` of the sheet's height, slowly when asked (a fast short drag is a
 *  flick). The finger is left down. @param {import('@playwright/test').Page} page @param {Picker} p @param {number} fraction */
async function dragHandle(page, p, fraction, { slow = false } = {}) {
    const grab = await page.locator(p.grab).boundingBox();
    const sheet = await page.locator(p.panel).boundingBox();
    if (!grab || !sheet) throw new Error('the sheet has no box');
    const x = grab.x + grab.width / 2, y = grab.y + grab.height / 2;
    await page.mouse.move(x, y);
    await page.mouse.down();
    for (let i = 1; i <= 8; i++) {
        await page.mouse.move(x, y + (sheet.height * fraction * i) / 8);
        if (slow) await page.waitForTimeout(40);   // paces the gesture; nothing waits on it
    }
    if (slow) await page.waitForTimeout(150);
    return sheet;
}

/** The geometry every sheet shares, read off whichever is open: the panel, its handle and the bar drawn on it, and the
 *  veil behind. @param {import('@playwright/test').Page} page @param {string} panel @param {string} grab */
const shape = (page, panel, grab) => page.evaluate(([p, g]) => {
    const q = (/** @type {string} */ s) => /** @type {HTMLElement} */ (document.querySelector(s));
    const el = q(p), r = el.getBoundingClientRect(), cs = getComputedStyle(el);
    const h = q(g).getBoundingClientRect(), bar = getComputedStyle(q(g), '::before');
    const veil = getComputedStyle(/** @type {Element} */ (el.parentElement));
    return { b: Math.round(r.bottom - innerHeight), l: r.left, r: r.right - innerWidth, top: cs.borderTopLeftRadius,
        foot: cs.borderBottomLeftRadius, edge: cs.borderBottomWidth, cap: cs.maxHeight, padT: cs.paddingTop, padB: cs.paddingBottom,
        // Inside the panel's own border (the day sheet has a 1px glass edge, a white picker none): edge to edge of it.
        grab: [h.top - r.top - el.clientTop, h.left - r.left - el.clientLeft, h.width - el.clientWidth, h.height],
        bar: [bar.width, bar.height, bar.marginTop],
        dim: veil.backgroundColor, blur: veil.backdropFilter, align: veil.alignItems,
        motion: [cs.transitionProperty, cs.transitionDuration, cs.transitionTimingFunction] };
}, [panel, grab]);

/** The day sheet's shape, the family's first member, at the phone size: the Calendar's, which is Satin only since 2.11.
 *  @param {import('@playwright/test').Page} page */
async function daySheetShape(page) {
    await page.setViewportSize(PHONE);
    await page.clock.setFixedTime(new Date('2026-10-02T09:00:00Z'));
    await seedCalendarMember(page);
    await page.goto('/');
    await page.locator('.calendar-day:not(.other-month)').nth(1).click();
    await expect(page.locator('#dayDetailContent')).toHaveCSS('transform', OPEN);
    return shape(page, '#dayDetailContent', '#dayDetailGrab');
}

for (const p of PICKERS) {
    test.describe(`picker sheet: ${p.name}`, () => {
        // The handle's strip spans the top of the sheet and stands over what scrolls beneath it, so it took the top of the ✕.
        if (!p.close.endsWith('Cancel')) test('its ✕ answers from its top edge to its foot, over the handle\'s strip', async ({ page }) => {
            await openAt(page, p, PHONE);
            const answers = await page.locator(p.close).evaluate(e => {
                const r = e.getBoundingClientRect();
                return [r.top + 1, r.top + r.height / 2, r.bottom - 1].map(y => e.contains(document.elementFromPoint(r.left + r.width / 2, y)));
            });
            expect(answers, 'the top, the middle and the foot of the ✕').toEqual([true, true, true]);
        });

        test('on a phone it is a sheet on the bottom edge, full width, shaped, veiled and moving as the day sheet is', async ({ page, context }) => {
            const day = await daySheetShape(await appTab(context));
            await openAt(page, p, PHONE);
            const it = await shape(page, p.panel, p.grab);
            expect([it.b, it.l, it.r], 'not on the bottom edge, across the width').toEqual([0, 0, 0]);
            expect([it.top, it.foot, it.edge], 'top corners rounded, bottom square, no bottom border').toEqual(['24px', '0px', '0px']);
            // Chromium versions differ in how they REPORT the computed value (CI's names it
            // 'flow-end'); every spelling here means the end of the block axis — the bottom.
            expect(['flex-end', 'flow-end', 'end'], 'the overlay does not hold the sheet to the bottom').toContain(it.align);
            for (const k of /** @type {const} */ (['b', 'l', 'r', 'top', 'foot', 'edge', 'cap', 'padT', 'padB', 'grab', 'bar', 'dim', 'blur', 'motion'])) {
                expect(it[k], `${p.name}'s ${k} is not the day sheet's`).toEqual(day[k]);
            }
            await expect(page.locator(p.grab)).toBeVisible();
        });

        test('at 1280px it is the centred dialog it was, with no handle and the blurred backdrop', async ({ page, context }) => {
            // Every page wears the Calendar's backdrop in Satin, read off the Calendar's own day panel.
            const veil = await deskVeil(await appTab(context));
            await openAt(page, p, DESK);
            const g = await page.locator(p.panel).evaluate(el => {
                const r = el.getBoundingClientRect(), cs = getComputedStyle(el);
                return { cx: (r.left + r.right) / 2, vw: document.documentElement.getBoundingClientRect().width, w: r.width, foot: cs.borderBottomLeftRadius,
                    sheet: cs.getPropertyValue('--lb-sheet').trim(), veil: getComputedStyle(/** @type {Element} */ (el.parentElement)).backdropFilter };
            });
            expect(Math.abs(g.cx - g.vw / 2), 'not centred across').toBeLessThanOrEqual(1);
            expect(g.w, 'it spans the window').toBeLessThan(500);
            expect(g.foot, 'its bottom corners are squared like a sheet').not.toBe('0px');
            expect(g.sheet, 'the stylesheet calls it a sheet').toBe('');
            expect(g.veil).toBe(veil);
            await expect(page.locator(p.grab)).toBeHidden();
        });

        test('dragging the handle down past a quarter dismisses it: focus home, no Back entry, nothing picked', async ({ page }) => {
            await page.goto('/railcard-guide.html');   // where the member came from: one Back must lead back there
            await openAt(page, p, PHONE);
            const before = await page.evaluate(() => location.href + '|' + [...document.querySelectorAll('select, input[type="date"]')]
                .map(e => /** @type {HTMLInputElement} */ (e).value).join(','));
            const sheet = await dragHandle(page, p, 0.4);
            const mid = await page.locator(p.panel).evaluate(el => el.getBoundingClientRect().top);
            expect(Math.abs(mid - (sheet.y + sheet.height * 0.4)), 'the sheet does not follow the finger').toBeLessThanOrEqual(2);
            await page.mouse.up();
            await expect(page.locator(p.overlay)).toBeHidden();
            await expect.poll(() => page.evaluate((sel) => document.activeElement?.matches(sel) ?? false, p.opener),
                'focus did not come back to the control that opened it').toBe(true);
            await expect.poll(() => page.evaluate(() => history.state?.mybOverlay ?? null), 'its Back entry was left behind').toBeNull();
            await expect.poll(() => page.evaluate(() => document.body.classList.contains('lb-open')), 'the page is still locked').toBe(false);
            const after = await page.evaluate(() => location.href + '|' + [...document.querySelectorAll('select, input[type="date"]')]
                .map(e => /** @type {HTMLInputElement} */ (e).value).join(','));
            expect(after, 'a drag away picked something').toBe(before);
            await page.goBack();
            await expect(page, 'one Back leaves the page: nothing was orphaned').toHaveURL(/\/railcard-guide\.html$/);
        });

        test('a short, slow drag snaps it back, and it stays open', async ({ page }) => {
            await openAt(page, p, PHONE);
            await dragHandle(page, p, 0.1, { slow: true });
            await page.mouse.up();
            expect(await isOpen(page, p)).toBe(true);
            await expect(page.locator(p.panel), 'the sheet did not snap back').toHaveCSS('transform', OPEN);
            await page.waitForTimeout(300);   // the press that ended the drag was not taken for a tap on the handle
            expect(await isOpen(page, p)).toBe(true);
        });

        test('Tab never reaches the handle and a screen reader is never told of it; a tap on it still closes', async ({ page }) => {
            await openAt(page, p, PHONE);
            const grab = page.locator(p.grab);
            await expect(grab).toHaveAttribute('aria-hidden', 'true');
            await expect(grab).toHaveAttribute('tabindex', '-1');
            const tree = await page.locator(p.panel).ariaSnapshot();
            expect(tree.match(/button "(Close|Cancel)"/g) ?? [], 'the handle is in the accessibility tree').toHaveLength(1);
            /** @type {Array<'grab' | 'close' | ''>} */ const stops = [];
            for (let i = 0; i < 12; i++) {
                await page.keyboard.press('Tab');
                stops.push(await page.evaluate(([g, c]) => (document.activeElement?.matches(g) ? 'grab' : document.activeElement?.matches(c) ? 'close' : ''), [p.grab, p.close]));
            }
            expect(stops, 'Tab stopped on the handle').not.toContain('grab');
            expect(stops, 'the close is a Tab stop').toContain('close');
            await grab.click();
            await expect(page.locator(p.overlay)).toBeHidden();
            await expect.poll(() => page.evaluate(() => history.state?.mybOverlay ?? null)).toBeNull();
        });

        for (const key of ['Escape', 'Enter', 'Space']) {
            test(`${key === 'Escape' ? 'Escape' : `${key} on its close`} still closes it, focus goes home, and no Back entry is left`, async ({ page }) => {
                await openAt(page, p, PHONE);
                if (key !== 'Escape') await page.locator(p.close).focus();
                await page.keyboard.press(key);
                await expect(page.locator(p.overlay)).toBeHidden();
                await expect.poll(() => page.evaluate((sel) => document.activeElement?.matches(sel) ?? false, p.opener)).toBe(true);
                await expect.poll(() => page.evaluate(() => history.state?.mybOverlay ?? null)).toBeNull();
            });
        }

        test('under reduced motion it appears and goes without sliding', async ({ page }) => {
            await page.emulateMedia({ reducedMotion: 'reduce' });
            await openAt(page, p, PHONE);
            // Satin's reduced motion is 0.01ms, not 0 (a transition that never runs fires no transitionend): no slide.
            expect(await page.locator(p.panel).evaluate(el => parseFloat(getComputedStyle(el).transitionDuration))).toBeLessThan(0.001);
        });
    });
}

// A PICK ON THE SHEET IS WRITTEN EXACTLY AS BEFORE: the select's value and its `change` (the Calendar redraws for the
// member), the date input's value and its `change` (Admin's week moves), Go to month's month.
test('picker sheet: a name picked on the phone sheet sets the member, and the face follows', async ({ page }) => {
    await openAt(page, pickerNamed('a dropdown list'), PHONE);
    const row = page.locator('.picker-sheet .picker-opt:not(.is-current):not(:disabled)').first();
    const name = (await row.locator('.picker-opt-name').innerText()).trim();
    await page.evaluate(() => {
        /** @type {any} */ (window).__changes = 0;
        document.getElementById('teamMemberSelect')?.addEventListener('change', () => { /** @type {any} */ (window).__changes++; });
    });
    await row.click();
    await expect(page.locator('.picker-sheet-overlay')).toBeHidden();
    await expect(page.locator('#teamMemberSelectTrigger .fieldpick-face')).toHaveText(name);
    expect(await page.locator('#teamMemberSelect').evaluate(s => /** @type {HTMLSelectElement} */ (s).selectedOptions[0]?.textContent?.trim())).toBe(name);
    expect(await page.evaluate(() => /** @type {any} */ (window).__changes)).toBe(1);
    await expect(page.locator('#teamMemberSelectTrigger')).toBeFocused();
});

test('picker sheet: a day picked on the phone date sheet moves Admin’s week, as before', async ({ page }) => {
    await openAt(page, pickerNamed('the date picker'), PHONE);
    const day = page.locator('.dp-day[data-iso="2026-10-20"]');
    await day.click();
    await expect(page.locator('#datePickerLightbox')).toBeHidden();
    await expect.poll(() => page.locator('#fieldDate').inputValue()).toBe('2026-10-20');
    await expect(page.locator('#weekNavLabel')).toContainText('18');
});

test('picker sheet: a month tapped on the phone sheet moves the Calendar there, in one tap', async ({ page }) => {
    await openAt(page, pickerNamed('the month picker'), PHONE);
    await page.locator('#monthJumpNext').click();
    await page.locator('#monthJumpGrid').getByRole('button', { name: 'March 2027' }).click();
    await expect(page.locator('#monthJumpOverlay')).toBeHidden();
    await expect(page.locator('.month-year')).toContainText('March 2027');
});

// THE YEAR'S TWELVE MONTHS ARE A THUMB'S (27 Dec 2026): 44px each, in even rows that span the sheet inside its 20px sides, three to
// a row on the 360px phone up to 1.15× text and fewer past it, and never a name wider than its own button or a column that stands out.
test('picker sheet: the twelve months are equal 44px buttons in even rows, at a phone, a computer and larger text', async ({ page }) => {
    await openAt(page, pickerNamed('the month picker'), PHONE);
    const rows = () => page.evaluate(() => {
        const card = /** @type {Element} */ (document.getElementById('monthJumpCard')).getBoundingClientRect();
        /** @type {Map<number, Array<{ l: number, r: number, w: number, h: number, over: number }>>} */ const by = new Map();
        for (const e of document.querySelectorAll('.month-jump-month')) {
            const r = e.getBoundingClientRect(), top = Math.round(r.top);
            by.set(top, [...(by.get(top) ?? []), { l: Math.round(r.left - card.left), r: Math.round(card.right - r.right), w: Math.round(r.width), h: r.height, over: e.scrollWidth - e.clientWidth }]);
        }
        return [...by.values()];
    });
    for (const [where, k, size, across] of /** @type {Array<[string, number, { width: number, height: number }, number]>} */ ([
        ['phone', 1, PHONE, 3], ['phone at 1.15×', 1.15, PHONE, 3], ['small phone', 1, { width: 320, height: 568 }, 3], ['phone at 1.3×', 1.3, PHONE, 2], ['computer', 1, DESK, 3]])) {
        await page.setViewportSize(size);
        await openAt(page, pickerNamed('the month picker'), size);
        if (k !== 1) await scaleText(page, k);
        for (const row of await rows()) {
            expect(row.map(c => c.over), `${where}: a name wider than its button`).toEqual(row.map(() => 0));
            expect(row, `${where}: months to a row`).toHaveLength(across);
            expect([row[0].l, row[row.length - 1].r], `${where}: the row spans the card`).toEqual([20, 20]);
            for (const c of row) { expect(c.h).toBeGreaterThanOrEqual(44); expect(Math.abs(c.w - row[0].w), `${where}: uneven`).toBeLessThanOrEqual(1); }
        }
    }
});

// Held sideways the card scrolled to its chosen month, and the ✕ lay on the year's arrow: four across, it fits whole.
test('picker sheet: on a phone held sideways the month chooser fits without scrolling, its ✕ clear of the year', async ({ page }) => {
    for (const size of [{ width: 780, height: 360 }, { width: 667, height: 375 }, { width: 568, height: 320 }]) {
        await openAt(page, pickerNamed('the month picker'), size);
        expect(await page.evaluate(() => {
            const card = /** @type {Element} */ (document.getElementById('monthJumpCard')), box = (/** @type {string} */ id) => /** @type {Element} */ (document.getElementById(id)).getBoundingClientRect();
            return [Math.max(0, card.scrollHeight - card.clientHeight - parseFloat(getComputedStyle(card).paddingBottom)), box('monthJumpNext').top >= box('monthJumpClose').bottom];
        }), `${size.width}×${size.height}: [hidden, its blank foot aside; the ✕ clear of the arrow]`).toEqual([0, true]);
    }
});

// A scroll bar the card's full height stood out past its round corner on a computer (27 Dec 2026): it stops short of both.
test('picker sheet: with a mouse, a long list\'s scroll bar stops short of the card\'s round corners', async ({ page }) => {
    test.skip(isTouchProject(test.info()), 'a phone\'s scroll bar is drawn over the list and vanishes');
    await openAt(page, pickerNamed('a dropdown list'), DESK);
    expect(await page.locator('.picker-sheet').evaluate(e => {
        const card = getComputedStyle(e), track = getComputedStyle(e, '::-webkit-scrollbar-track');
        return [card.scrollbarWidth, track.marginTop, track.marginBottom, parseFloat(track.marginTop) >= parseFloat(card.borderTopRightRadius)];
    })).toEqual(['auto', '24px', '24px', true]);
});

// A LONG LIST WITH A SEARCH BOX KEEPS ITS HEIGHT WHILE IT FILTERS (iPhone audit, 7 Nov 2026, carried onto the sheet):
// a sheet that shrank with its list would drop the box and its matches towards the keyboard.
test('picker sheet: filtering a long list leaves the sheet, and its search box, where they were', async ({ page }) => {
    await openAt(page, pickerNamed('a dropdown list'), PHONE);
    const at = () => page.evaluate(() => ({
        sheet: Math.round(/** @type {Element} */ (document.querySelector('.picker-sheet')).getBoundingClientRect().top),
        box: Math.round(/** @type {Element} */ (document.querySelector('.picker-sheet .picker-search-input')).getBoundingClientRect().top),
    }));
    const before = await at();
    await page.locator('.picker-sheet .picker-search-input').fill('zzz');
    await expect(page.locator('.picker-empty')).toBeVisible();
    expect(await at(), 'the sheet or its box moved as the list shrank').toEqual(before);
});

// NOR ON A PHONE HELD SIDEWAYS, where each is a centred dialog (design review, Dec 2026): seven of these were masked, and the
// page's bottom bar showed through the panel's foot. Read as painted: the panel's last rows are its own colour.
for (const p of PICKERS) {
    test(`short screen: ${p.name} fades into itself, and the page never shows through its foot`, async ({ page }) => {
        await openAt(page, p, { width: 667, height: 150 });
        await page.locator(p.panel).evaluate(el => { el.scrollTop = 0; });   // the month chooser opens at its chosen month
        await expect(page.locator(p.panel), 'premise: there is more below').toHaveClass(/\bhas-more\b/);
        await atRest(page);
        // Read as well as painted: one drawn as wide as an icon column passes wherever no words cross the foot.
        const w = await page.locator(p.panel).evaluate(el => { const c = getComputedStyle(el); return { fade: parseFloat(getComputedStyle(el, '::after').width), inner: el.clientWidth - parseFloat(c.paddingLeft) - parseFloat(c.paddingRight) }; });
        expect(w.fade, 'the fade spans the panel’s content').toBeGreaterThanOrEqual(w.inner - 1);
        const box = /** @type {NonNullable<Awaited<ReturnType<import('@playwright/test').Locator['boundingBox']>>>} */ (await page.locator(p.panel).boundingBox());
        const shot = await page.screenshot({ clip: { x: box.x + 40, y: box.y + box.height - 4, width: box.width - 80, height: 3 } });
        const off = await page.evaluate(async ({ png, panel }) => {
            const bytes = Uint8Array.from(atob(png), c => c.charCodeAt(0));
            const img = await createImageBitmap(new Blob([bytes], { type: 'image/png' }));
            const cx = /** @type {CanvasRenderingContext2D} */ (Object.assign(document.createElement('canvas'), { width: img.width, height: img.height }).getContext('2d', { willReadFrequently: true }));
            cx.fillStyle = getComputedStyle(/** @type {Element} */ (document.querySelector(panel))).backgroundColor;
            cx.fillRect(0, 0, 1, 1);
            const ground = [...cx.getImageData(0, 0, 1, 1).data];
            cx.drawImage(img, 0, 0);
            const d = cx.getImageData(0, 0, img.width, img.height).data;
            let worst = 0;
            for (let i = 0; i < d.length; i += 4) worst = Math.max(worst, ...[0, 1, 2].map(c => Math.abs(d[i + c] - ground[c])));
            return worst;
        }, { png: shot.toString('base64'), panel: p.panel });
        expect(off, 'the furthest a pixel of the foot is from the panel’s own colour, of 255 (masked: over 200)').toBeLessThanOrEqual(40);
    });
}

// …AND ONLY WORDS ARE "MORE": a panel whose last few hidden pixels are its own blank foot greyed its last button for nothing.
test('short screen: a panel with only its blank foot below the fold is not faded', async ({ page }) => {
    const p = pickerNamed('the leave panel');
    await openAt(page, p, { width: 667, height: 700 });
    const panel = page.locator(p.panel);
    const tall = await panel.evaluate(el => el.scrollHeight), foot = await panel.evaluate(el => parseFloat(getComputedStyle(el).paddingBottom));
    expect(foot, 'premise: a foot deeper than the watcher’s 2px').toBeGreaterThan(12);
    const to = async (/** @type {number} */ px) => {
        await panel.evaluate((el, h) => { el.style.maxHeight = `${h}px`; }, px);
        await page.evaluate(() => { window.dispatchEvent(new Event('resize')); });
    };
    await to(tall - foot + 4);
    await expect(panel).not.toHaveClass(/\bhas-more\b/);
    await to(tall - foot - 20);
    await expect(panel, 'the last button is cut: that is more').toHaveClass(/\bhas-more\b/);
});

// MORE BELOW FADES INTO THE SHEET, NOT THROUGH IT: the shared mask makes a panel's last 32px transparent, which on a
// sheet standing on the bottom edge showed the page through it (a long list at 320px). On a sheet the fade is drawn in
// the sheet's own ground instead.
test('picker sheet: a long list’s "more below" fade is the sheet’s own colour, never a window onto the page', async ({ page }) => {
    await openAt(page, pickerNamed('a dropdown list'), { width: 320, height: 640 });
    await expect(page.locator('.picker-sheet')).toHaveClass(/\bhas-more\b/);
    const g = await page.locator('.picker-sheet').evaluate(el => ({
        mask: getComputedStyle(el).maskImage, fade: getComputedStyle(el, '::after').backgroundImage, pos: getComputedStyle(el, '::after').position,
        ground: getComputedStyle(el).backgroundColor,
    }));
    expect(g.mask).toBe('none');
    expect(g.pos).toBe('sticky');
    // Into the sheet's OWN ground, whatever it is: white in today's design, Satin's paper (`--surface`) since the shared
    // layer's move to Satin only. The colour is read off the sheet, so a fade that forks from it fails.
    expect(g.fade.startsWith('linear-gradient(rgba(0, 0, 0, 0), '), `a fade from clear: ${g.fade}`).toBe(true);
    expect(g.fade.endsWith(`, ${g.ground})`), `the fade (${g.fade}) ends in the sheet's ground, ${g.ground}`).toBe(true);
});

// ── THE KEYS A NATIVE LIST ANSWERS TO (laptop and desktop audit, 27 Dec 2026): the app draws its own, and only Tab moved in it ──
/** The row the keyboard is on, of how many, and whether it is whole between the heading that stays and the panel's foot. @param {import('@playwright/test').Page} page */
const rowAt = (page) => page.evaluate(() => {
    const a = /** @type {HTMLElement} */ (document.activeElement), rows = [...document.querySelectorAll('.picker-opt')], r = a.getBoundingClientRect();
    const [head, panel] = ['.picker-top', '.picker-sheet'].map(s => /** @type {Element} */ (document.querySelector(s)).getBoundingClientRect());
    return { row: rows.indexOf(a), of: rows.length, clear: r.top >= head.bottom - 1 && r.bottom <= panel.bottom + 1 };
});
test('picker sheet: by keyboard alone ↓ opens a list, arrows, Home and End move in it, a letter searches it and Enter picks', async ({ page }) => {
    const invented = await withInventedMember(page, { name: 'Q. Quillfeather' });
    await pickerNamed('a dropdown list').go(page);
    await page.setViewportSize({ width: 640, height: 325 });   // 200% zoom on a small laptop: the panel is hardly taller than its heading
    await page.locator('#teamMemberSelectTrigger').focus();
    await page.keyboard.press('ArrowDown');
    await expect(page.locator('.picker-sheet-overlay.open')).toBeVisible();
    await atRest(page);
    const lands = async (/** @type {string} */ key, /** @type {number} */ row, why = key) => { await page.keyboard.press(key); await expect.poll(() => rowAt(page), { message: why }).toEqual({ row, of, clear: true }); };   // polled: Safari scrolls to a newly focused row on a timer of its own, after the key
    const chosen = page.locator('.picker-opt.is-current');
    expect(await chosen.evaluate(r => r.getBoundingClientRect().top - /** @type {Element} */ (document.querySelector('.picker-top')).getBoundingClientRect().bottom), 'the chosen row opens under the heading').toBeGreaterThanOrEqual(0);
    const first = await chosen.evaluate(r => [...document.querySelectorAll('.picker-opt')].indexOf(r)), { of } = await rowAt(page);
    await lands('ArrowDown', first + 1, '↓ goes on from the chosen row');
    await lands('ArrowUp', first);
    await lands('End', of - 1);
    await lands('ArrowDown', of - 1, 'the last row is the last');
    for (const up of [2, 3, 4, 5]) await lands('ArrowUp', of - up, 'a row reached from below clears the heading');
    await lands('Home', 0);
    await page.keyboard.type('quill');
    await expect(page.locator('.picker-sheet .picker-search-input'), 'the first letter was lost, or did not reach the box').toHaveValue('quill');
    await page.keyboard.press('ArrowDown');
    await expect(page.locator('.picker-opt:focus')).toContainText(invented);
    await page.keyboard.press('Enter');
    await expect(page.locator('.picker-sheet-overlay.open')).toHaveCount(0);
    await expect(page.locator('#teamMemberSelect option:checked')).toHaveText(invented);
    await expect(page.locator('#teamMemberSelectTrigger'), 'the keyboard is back on the box').toBeFocused();
});

test('picker sheet: in a short list, with no search box, a letter goes to the next row that starts with it', async ({ page }) => {
    await seedSession(page);
    await page.goto('/operations.html');
    await page.locator('#rosterUploadToggleHeader').click();
    await page.locator('#rosterTypeTrigger').press('ArrowUp');
    await expect(page.locator('.picker-sheet-overlay.open')).toBeVisible();
    const names = await page.locator('.picker-opt').allTextContents();
    const D = names.findIndex(n => n.startsWith('D'));
    expect(D, 'premise: a row starts with D').toBeGreaterThan(-1);
    await page.keyboard.press('d');
    await expect(page.locator('.picker-opt').nth(D)).toBeFocused();
    await page.keyboard.press('z');
    await expect(page.locator('.picker-opt').nth(D), 'no such row: it stays').toBeFocused();
    const C = names.flatMap((n, i) => n.startsWith('C') ? [i] : []);
    expect(C.length, 'premise: two rows start with C').toBe(2);
    for (const row of [...C, C[0]]) { await page.keyboard.press('c'); await expect(page.locator('.picker-opt').nth(row), 'the letter again goes to the next, and round').toBeFocused(); }
    await page.setViewportSize({ width: 640, height: 200 });
    await page.keyboard.press('End');
    for (let row = names.length - 2; row >= 0; row--) { await page.keyboard.press('ArrowUp'); await expect.poll(() => rowAt(page), 'a row reached from below clears the heading').toEqual({ row, of: names.length, clear: true }); }
});
