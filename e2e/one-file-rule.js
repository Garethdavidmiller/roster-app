// @ts-check
/**
 * one-file-rule.js — ONE FILE HAS THE ROWS, asked of the page as it runs, in every browser test that opens it through fixtures.js (not the signed-in, live and CSP
 * lanes, which have their own). one-file-rule.spec.js breaks the rule on purpose, in each browser.
 *
 * Pay's fourteen hours boxes are read and written by paycalc-hours-rows.js alone. Every fault of 1 and 2 Jan 2027 in them was another file reading, or writing,
 * half a figure for itself. A search of the source (paycalc-hours-rows.test.mjs) sees the plain ways in and misses any id kept in a variable, so each box is
 * made to say who took hold of it, or of its `classList`, whatever the test is about: the payslip check, another tab, a fill, a print. A test fails as it ends, naming
 * the file. Not heard: what happens as the page is being left.
 *
 * WHO ASKED is the first line of the stack with an address in it: this file's own lines have none, nor has a browser's (`Object.assign`), and a test's own hand
 * on the page reads `eval at`. Safari leaves out a function that ends by returning the call it makes, so one that took hold of a row that way alone is named only
 * in the other browsers.
 */

/** Runs in the page, before anything of the app's. */
export function watchRows() {
    const HOURS = /^(?:sat|sun|bh|bhOt|ot|rdw|box)[HM]$/, seen = new Set(), w = /** @type {any} */ (window);
    const took = (/** @type {string} */ what, /** @type {string[]} */ files) => {
        const line = String(new Error().stack).split('\n').find(l => /https?:\/\/|eval at/.test(l)) ?? '', file = /eval at/.test(line) ? '' : /([\w-]+\.js)/.exec(line)?.[1] ?? '';
        const said = `${what}, by ${file}`;
        if (!file || files.includes(file) || seen.has(said)) return;
        seen.add(said); (w.__tookHold ??= []).push(said);
        console.debug(`ONE FILE HAS THE ROWS: ${said} (${line.trim()}). Ask ${files[0]} for the row.`);
    };
    const real = /** @type {PropertyDescriptor} */ (Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value'));
    Object.defineProperty(HTMLInputElement.prototype, 'value', { ...real,
        get() { if (HOURS.test(this.id)) took(`#${this.id} read`, ['paycalc-hours-rows.js']); return real.get?.call(this); },
        set(v) { if (HOURS.test(this.id)) took(`#${this.id} written`, ['paycalc-hours-rows.js']); real.set?.call(this, v); } });
    const marks = /** @type {PropertyDescriptor} */ (Object.getOwnPropertyDescriptor(Element.prototype, 'classList'));
    Object.defineProperty(Element.prototype, 'classList', { ...marks, get() { if (HOURS.test(this.id)) took(`#${this.id}’s marks`, ['paycalc-hours-rows.js']); return marks.get?.call(this); } });
}

/**
 * Watch every tab of this browser. @param {import('@playwright/test').BrowserContext} context
 * @returns {Promise<() => Promise<void>>} asked once the test is over: throws if a rule was broken
 */
export async function oneFileHasTheRows(context) {
    /** @type {string[]} */ const broken = [];
    context.on('console', m => { if (m.text().startsWith('ONE FILE HAS THE ROWS')) broken.push(m.text()); });
    await context.addInitScript(watchRows);
    return async () => {
        // One word with each page, so that what it has just said is in: a page that cannot answer has gone.
        await Promise.all(context.pages().map(p => Promise.race([p.evaluate(() => 0).catch(() => 0), new Promise(r => setTimeout(r, 1000))])));
        if (broken.length) throw new Error(broken.join('\n'));
    };
}
