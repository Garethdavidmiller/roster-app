// @ts-check
// shift-clock.mjs — runs a Node process as if it were a later date, still ticking.
//
// Loaded with `node --import ./scripts/shift-clock.mjs`, it moves `new Date()`, `Date.now()` and `Date()` (called
// without `new`, which returns a string) to the moment in TEST_NOW (an ISO date), and leaves every Date built from an
// explicit value alone. Without TEST_NOW it does nothing; a TEST_NOW that is not a date, an empty one included, throws at
// load. For `npm test`, give NODE_OPTIONS the whole path ($PWD/scripts/…): the tests start Node in other folders, where
// `./` finds nothing.
//
// What it is for (owner, 29 Nov 2026): finding the tests and code that break when the date moves on, before it
// does. On 29 Nov 2026 a sweep with it found a test that would have failed from 1 January 2027 and another from 2028.
// date-ahead.yml runs the unit, Functions and phone browser tests under it every week, at the next New Year and three months on.
//
// A BROWSER TEST'S PAGE HAS A CLOCK OF ITS OWN: e2e/fixtures.js sends `moveClock` into every page it opens, by the same
// `clockDelta`, so the test and its page agree. Until 1 Jan 2027 only Node's moved, and a browser test that failed in every week
// whose Monday is a rest day was found by reading, two days before it would have held every release.
//
// WHAT IT DOES NOT MOVE — do not rely on these under a shifted clock (each still reads the real date, or is not a
// ShiftedDate):
//   · `Intl.DateTimeFormat().format()` with NO argument: Intl reads the engine's own clock, not the global `Date`.
//     Pass a date (`fmt.format(new Date())`) and it moves.
//   · code run in a `vm` context (the sw-* suites run service-worker.js that way): a context has its own `Date`.
//   · a Date made outside this module's `Date` — `structuredClone(date)`, `fs.statSync(…).mtime`, a Date from a
//     native addon or another realm — is the engine's real Date, so it FAILS `instanceof Date` while the clock is
//     shifted. Compare with `Object.prototype.toString.call(x) === '[object Date]'` where that matters.
//   · `process.hrtime`, `performance.now()` and timers: they measure intervals, which do not move. (`performance.timeOrigin`
//     is a moment, and does.)

// Set but empty is refused too: a workflow step that lost its value would run every test at today's date, and pass.
const target = Date.parse(process.env.TEST_NOW ?? '');
if (process.env.TEST_NOW !== undefined && Number.isNaN(target)) throw new Error(`shift-clock: TEST_NOW is not a date: ${process.env.TEST_NOW}`);

/** How far this process's clock is moved, in milliseconds: 0 without TEST_NOW. */
export const clockDelta = Number.isNaN(target) ? 0 : target - Date.now();

/**
 * Move "now", here, by `delta`. SELF-CONTAINED, every name inside it its own: Playwright sends its SOURCE to the page.
 * @param {number} delta
 */
export function moveClock(delta) {
    const RealDate = Date;
    /** A Date whose "now" is moved, and goes forward in real time. */
    class ShiftedDate extends RealDate {
        /** @param {...any} args */
        constructor(...args) {
            if (args.length === 0) super(RealDate.now() + delta);
            else super(...(/** @type {[any]} */ (args)));
        }
        static now() { return RealDate.now() + delta; }
    }
    // The process's start as a wall-clock moment, so `performance.timeOrigin + performance.now()` is still "now".
    Object.defineProperty(performance, 'timeOrigin', { value: performance.timeOrigin + delta, configurable: true });
    // A class cannot be CALLED, but `Date()` must be callable: it returns the current moment as a string. The Proxy
    // answers that call, and passes `new`, the statics, `prototype` and `instanceof` through to the class.
    globalThis.Date = /** @type {DateConstructor} */ (/** @type {unknown} */ (new Proxy(ShiftedDate, {
        apply: () => new RealDate(RealDate.now() + delta).toString(),
    })));
}
if (clockDelta) moveClock(clockDelta);
