// @ts-check
// EVERY STATE OF EVERY PAGE: NO PAPER WITH NOTHING ON IT (owner, 25 Dec 2026), NO ACT WIDER THAN ITS JOB AND NOTHING CUT OFF (26 Dec
// 2026). Every state in satin-states.js, on the reference phone (360×780, SATIN_DESIGN_LANGUAGE.md §0.4 step 5), on a computer, and on a
// larger phone at 1.3× text: fails on anything satin-space.js or satin-words.js reports, and on satin-lone.js → `stretchedActs`.
// …AND NO MEANING SHOWN IN GREY (owner, 26 Dec 2026; satin-colour.js), read once at the phone's size: the paint is one for all three.
// …AND NO PART UNLIKE ITS OWN KIND (owner, 27 Dec 2026; satin-kinds.js), at every size.
// The guide's rules were strict enough; what HELD them was narrower: eight screens at one size, and never a button.
import { test, expect } from './fixtures.js';
import { STATES } from './satin-states.js';
import { deadSpace } from './satin-space.js';
import { stretchedActs } from './satin-lone.js';
import { wordFaults } from './satin-words.js';
import { greyMeanings } from './satin-colour.js';
import { oddOnesOut } from './satin-kinds.js';
import { colourTokens } from '../experiments/livery/colour-census.mjs';
import { atRest, isTouchProject, scaleText } from './helpers.js';

const TOKENS = colourTokens();
/** States that name a kind of day in a label: "no meaning in grey" is an answer only where one was read. */
const NAMED = /^(admin-(week|editing|bulk|saved)|ops-review|calendar-day-leave|pay)$/;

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
        test.skip(!isTouchProject(info), 'one project walks every state, at each size below');
        test.setTimeout(90_000);
        const PHONE = { width: 360, height: 780 }, LARGER = { width: 412, height: 915 }, COMPUTER = { width: 1366, height: 900 };
        await page.setViewportSize(PHONE);
        await open(page);
        /** @type {string[]} */ const found = [];
        let acts = 0, read = 0, parts = 0;
        for (const { size, text } of [{ size: PHONE, text: 1 }, { size: COMPUTER, text: 1 }, { size: LARGER, text: 1.3 }]) {
            await page.setViewportSize(size);
            if (text !== 1) await scaleText(page, text);
            const at = `${size.width}px wide at ${text}× text`;
            // From the top: a bar that stays put is measured in its place, not where a scroll left it.
            await page.evaluate(() => scrollTo(0, 0));
            const space = await settled(page);
            // "Nothing found" is only an answer where something was measured.
            expect(space.surveyed, `${state}, ${at}: premise: painted boxes were measured`).toBeGreaterThan(0);
            for (const f of space) found.push(`${at}: ${f.kind} ${f.box} — ${f.detail}`);
            if (size === PHONE && text === 1) {
                const grey = await page.evaluate(greyMeanings, TOKENS);
                if (NAMED.test(state)) expect(grey.surveyed, `${state}: premise: the day kinds it names were read`).toBeGreaterThan(0);
                for (const f of grey.found) found.push(`a meaning in grey: “${f.text}” (${f.el}) wears nothing of ${f.want}'s colour (SATIN §3.4 rule 8; the colour plan, §0)`);
            }
            const odd = await page.evaluate(oddOnesOut);
            parts += odd.surveyed;
            for (const f of odd.found) found.push(`${at}: ${f}`);
            const wide = await page.evaluate(stretchedActs);
            acts += wide.surveyed;
            for (const f of wide.found) found.push(`${at}: stretched act ${f.el} “${f.text}” — ${f.side}px of nothing each side of its words, in ${f.width}px`);
            const words = await page.evaluate(wordFaults);
            read += words.surveyed;
            for (const f of words.found) found.push(`${at}: ${f}`);
            // …AND NOTHING CUT OFF: a box that hides what overflows it, holding more than it shows, is words no scroll reaches (26 Dec 2026).
            // Not a table: it grows to hold its rows, and Safari reads one a header row too tall after a change of width.
            for (const cut of await page.evaluate(() => [...document.body.querySelectorAll(':not(table)')].filter(e => { const b = e.getBoundingClientRect(); return b.height > 60 && b.width > 60 && e.scrollHeight - e.clientHeight > 4
                && /hidden|clip/.test(getComputedStyle(e).overflowY) && e.checkVisibility({ opacityProperty: true, visibilityProperty: true }); }).map(e => `${e.id || e.className}: ${e.scrollHeight}px of content in ${e.clientHeight}px`))) found.push(`${at}: cut short — ${cut}`);
        }
        expect(acts, `${state}: premise: buttons were measured`).toBeGreaterThan(0);
        expect(parts, `${state}: premise: controls were compared with their own kind`).toBeGreaterThan(0);
        expect(read, `${state}: premise: words were read`).toBeGreaterThan(0);
        expect(found, `${state}: paper with nothing on it (e2e/satin-space.js says what each kind means; a stretched act: SATIN §0.1, Acts)`).toEqual([]);
    });
}
