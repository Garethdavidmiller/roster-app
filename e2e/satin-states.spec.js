// @ts-check
// EVERY STATE OF EVERY PAGE: NO PAPER WITH NOTHING ON IT (owner, 25 Dec 2026: "Does the design guide require tightening on
// white space?"). Its rules were strict enough; what HELD them was narrower than the rule: the blocking check read eight
// screens at 375px and normal text, and the survey that reads every state only printed. Seven gaps stood where nothing
// looked: a card's foot under a shut fold, a pop-up's title over its first section, a card opening on nothing. This walks
// the survey's own list (satin-states.js) on the reference phone (412×915, SATIN_DESIGN_LANGUAGE.md §0.4 step 5) at
// normal text and at Android's largest, 1.3×, and fails on anything satin-space.js reports.
import { test, expect } from './fixtures.js';
import { STATES } from './satin-states.js';
import { deadSpace } from './satin-space.js';
import { atRest, isTouchProject, scaleText } from './helpers.js';

/** What the screen holds once two readings 250ms apart agree: a sheet still sliding is measured where it lands. @param {import('@playwright/test').Page} page */
async function settled(page) {
    let last = '';
    for (let tries = 0; tries < 16; tries++) {
        await atRest(page);
        const space = await deadSpace(page);
        const now = JSON.stringify([space.surveyed, ...space.map(f => `${f.kind} ${f.box} ${f.detail}`)]);
        if (now === last) return space;
        last = now;
        await page.waitForTimeout(250);
    }
    throw new Error('the screen never came to rest: two readings in a row never agreed');
}

for (const [state, open] of Object.entries(STATES)) {
    test(`satin states: no paper with nothing on it — ${state}`, async ({ page }, info) => {
        test.skip(!isTouchProject(info), 'this measures the phone\'s layout');
        test.setTimeout(90_000);
        await page.setViewportSize({ width: 412, height: 915 });
        await open(page);
        /** @type {string[]} */ const found = [];
        for (const text of [1, 1.3]) {
            if (text !== 1) await scaleText(page, text);
            // From the top: a bar that stays put is measured in its place, not where a scroll left it.
            await page.evaluate(() => scrollTo(0, 0));
            const space = await settled(page);
            // "Nothing found" is only an answer where something was measured.
            expect(space.surveyed, `${state} at ${text}×: premise: painted boxes were measured`).toBeGreaterThan(0);
            for (const f of space) found.push(`at ${text}× text: ${f.kind} ${f.box} — ${f.detail}`);
        }
        expect(found, `${state}: paper with nothing on it (e2e/satin-space.js says what each kind means)`).toEqual([]);
    });
}
