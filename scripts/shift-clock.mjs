// shift-clock.mjs — runs a Node process as if it were a later date, still ticking.
//
// Loaded with `node --import ./scripts/shift-clock.mjs`, it moves `new Date()` and `Date.now()` to the moment in
// TEST_NOW (an ISO date), and leaves every Date built from an explicit value alone. Without TEST_NOW it does nothing.
//
// What it is for (owner, 29 Nov 2026): finding the tests and code that break when the date moves on, before it
// does. On 29 Nov 2026 a sweep with it found a test that would have failed from 1 January 2027 and another from 2028.
// date-ahead.yml runs the unit and Functions tests under it every week, at the next New Year and three months on.
//
// Only the Node clock moves: a browser test's page keeps the real date, so the browser lanes are not run this way.

const target = process.env.TEST_NOW ? Date.parse(process.env.TEST_NOW) : NaN;
if (process.env.TEST_NOW && Number.isNaN(target)) throw new Error(`shift-clock: TEST_NOW is not a date: ${process.env.TEST_NOW}`);
if (!Number.isNaN(target)) {
    const RealDate = Date;
    const delta = target - RealDate.now();
    /** A Date whose "now" is TEST_NOW, moving forward in real time. */
    class ShiftedDate extends RealDate {
        /** @param {...any} args */
        constructor(...args) {
            if (args.length === 0) super(RealDate.now() + delta);
            else super(...(/** @type {[any]} */ (args)));
        }
        static now() { return RealDate.now() + delta; }
    }
    globalThis.Date = /** @type {DateConstructor} */ (/** @type {unknown} */ (ShiftedDate));
}
