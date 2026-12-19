// @lane hygiene
/**
 * paycalc-lumps-coming.test.mjs — the result card's "Coming up" rows and the lump the Year to Date line names
 * (paycalc-lumps-coming.js; the Pay Calculator evolution plan, Release 4, the owner's calls 6 and 7). Every gate the
 * module's header lists is a test here, each from a state that passes all the others, so a gate deleted goes red on
 * its own. No mocks, no DOM. The rows on the page, through calculate(), and the links that move focus are
 * e2e/paycalc-lumps-coming.spec.js's.
 *
 * Internal payslip numbers, as the page keys them: 2025/26 is p37–p49, 2026/27 p50–p62; 28 Aug 2026 (the 2026/27
 * award) is p55, 18 Dec 2026 p58, 15 Jan 2027 (2025/26's premium) p59. Figures invented.
 */
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { lumpsComing, comingRowsHtml, ytdNudgeLump, COMING_REACH } from '../paycalc-lumps-coming.js';
import { renderHppLead } from '../paycalc-hpp-card.js';
import { TAX_YEARS } from '../paycalc-calc.js';

const [Y2526, Y2627] = TAX_YEARS;
/** A payslip of the grid: its number and payday. @param {number} num @param {string} iso */
const slip = (num, iso) => ({ num, payday: new Date(`${iso}T12:00:00`) });
const DEC18 = slip(58, '2026-12-18'), JAN15 = slip(59, '2027-01-15'), AUG28 = slip(55, '2026-08-28');
const NOW = new Date('2026-12-19T09:00:00');
/** hppFigureFor's answer (paycalc-hpp.js), whole — the row reads it through the tile's own hppTileReading, and the
 *  tile test below paints it. 13 of 13 payslips, invented figures. @param {object} f @returns {any} */
const fig = (f = {}) => ({ ok: true, ty: Y2526, choice: 'hours', damaged: false, source: 'hours', amount: 542.46, estimate: 542.46,
    partial: false, storeValue: '542.46', hasActual: false, actual: 0, actualRaw: null, stored: 542.46,
    hours: { pCount: 13, paidCount: 13, total: 13, usingActuals: false, totalVar: 7054.10, skipped: [], unread: 0, missingPaid: [], hpp: 542.46 },
    ytd: { hpp: 0, taxable: 0, read: true }, ytdUnread: false, exact: 0, exactRaw: '', ...f });
/** The premium's facts on 19 Dec: 2025/26 leads, carried by 15 Jan 2027, nothing stored. */
const hpp = (/** @type {object} */ o = {}) => ({ ty: Y2526, carrier: JAN15, visible: true, still: /** @type {const} */ ('open'), figure: fig({ source: 'none', amount: 0, stored: 0 }), ...o });
/** The back-pay card's state for 2026/27: a lump worked out, paid on 28 Aug. */
const bp = (/** @type {object} */ o = {}) => ({ state: 'computed', amount: 551.21, pNum: 55, fromPayslip: false, awardTy: Y2627, paidIn: AUG28, ...o });
const NONE = { hpp: false, bp: false };
/** The rows for payslip `p`, with the facts given. */
const rows = (/** @type {{num:number,payday:Date}} */ p, /** @type {object} */ o = {}) =>
    lumpsComing({ p, now: NOW, hpp: null, bp: null, greenNote: NONE, ...o });

describe('the premium row', () => {
    test('a member with nothing stored is told, on 19 Dec, which premium is next and that it is not estimated yet (C1)', () => {
        assert.deepEqual(rows(DEC18, { hpp: hpp() }), [{ kind: 'hpp', icon: '🏖️', title: 'Holiday Pay Premium for 2025/26',
            line: 'On your 15 January 2027 payslip · not estimated yet' }]);
        assert.deepEqual(rows(JAN15, { hpp: hpp() }).map(r => r.line), ['On this payslip · not estimated yet'],
            'the January payslip itself, whose green note is hidden with no figure');
    });

    test('a figure is never shown where there is no estimate — not even £0.00', () => {
        const line = rows(DEC18, { hpp: hpp() })[0].line;
        assert.doesNotMatch(line, /£/);
        // A worked-out £0.00 IS an answer (payslips entered with no extra pay): said as such.
        assert.equal(rows(DEC18, { hpp: hpp({ figure: fig({ amount: 0, stored: 0 }) }) })[0].line, 'On your 15 January 2027 payslip · about £0.00');
    });

    test('each source says what the card says: about an estimate, confirmed, your figure', () => {
        const line = (/** @type {object} */ f) => rows(DEC18, { hpp: hpp({ figure: fig(f) }) })[0].line;
        assert.equal(line({}), 'On your 15 January 2027 payslip · about £542.46');
        assert.equal(line({ source: 'ytd', amount: 538.61 }), 'On your 15 January 2027 payslip · about £538.61');
        assert.equal(line({ source: 'exact', amount: 400 }), 'On your 15 January 2027 payslip · £400.00, your figure');
        assert.equal(line({ source: 'confirmed', amount: 388.2, hasActual: true }), 'On your 15 January 2027 payslip · £388.20, confirmed');
        assert.equal(line({ amount: 300.12, stored: 0, partial: true }), 'On your 15 January 2027 payslip · about £300.12', 'nothing complete on record');
    });

    test('a figure that could not be read is no row: which figure wins is not known', () => {
        assert.deepEqual(rows(DEC18, { hpp: hpp({ figure: fig({ ok: false }) }) }), []);
    });

    test('never beside its own green note', () => {
        assert.deepEqual(rows(JAN15, { hpp: hpp({ figure: fig() }), greenNote: { hpp: true, bp: false } }), []);
        assert.equal(rows(JAN15, { hpp: hpp({ figure: fig() }), greenNote: { hpp: false, bp: true } }).length, 1, 'the OTHER lump’s note does not hide it');
    });

    test('a joiner’s year, or one they cannot see, is no row', () => {
        assert.deepEqual(rows(DEC18, { hpp: hpp({ still: 'none' }) }), []);
        assert.deepEqual(rows(DEC18, { hpp: hpp({ visible: false }) }), []);
        assert.equal(rows(DEC18, { hpp: hpp({ still: 'done', figure: fig({ source: 'exact', amount: 400 }) }) }).length, 1, 'a figure the member made still shows');
        assert.deepEqual(rows(DEC18, { hpp: null }), [], 'no lead year');
    });

    test('only within six payslips either side of its January payslip, and never with no January payslip on record', () => {
        assert.equal(COMING_REACH, 6);
        const at = (/** @type {number} */ n) => rows(slip(n, '2026-12-18'), { hpp: hpp() }).length;
        assert.deepEqual([52, 53, 59, 65, 66].map(at), [0, 1, 1, 1, 0]);
        assert.deepEqual(rows(DEC18, { hpp: hpp({ carrier: null }) }), []);
    });

    test('in the past tense once the January payday has passed', () => {
        const after = lumpsComing({ p: slip(60, '2027-02-12'), now: new Date('2027-01-20T09:00:00'), hpp: hpp({ figure: fig() }), bp: null, greenNote: NONE });
        assert.equal(after[0].line, 'Paid on your 15 January 2027 payslip · about £542.46');
    });
});

// THE ROW'S £ IS THE CARD'S £ (Release 4's review): never a second figure. Each case paints the premium card's lead
// block with the real renderHppLead against a stand-in page, and the row must carry the £ the tile headlines.
describe('the premium row reads the card’s own tile', () => {
    /** Paint the lead block for `r` and return what its tile headlines. @param {any} r */
    const tileOf = (r) => {
        /** @type {Record<string, any>} */ const els = {};
        const el = () => ({ textContent: '', innerHTML: '', hidden: false, dataset: {}, classList: { toggle() {}, contains: () => false },
            setAttribute() {}, getAttribute: () => null });
        globalThis.document = /** @type {any} */ ({ getElementById: (/** @type {string} */ id) => (els[id] ??= el()) });
        renderHppLead(Y2526, r, { viewedTy: Y2627, viewedP: DEC18, hold: false });
        return { amount: els.hppAmount.textContent, label: els.hppLabel.textContent, basis: els.hppBasis.innerHTML };
    };
    const rowFor = (/** @type {any} */ r) => rows(DEC18, { hpp: hpp({ figure: r }) })[0].line;

    test('an incomplete figure: the row shows the partial £ the tile headlines, said as partial — not the one on record', () => {
        const r = fig({ amount: 300.12, estimate: 300.12, stored: 542.46, partial: true,
            hours: { ...fig().hours, pCount: 6, paidCount: 6, hpp: 300.12, skipped: [{ num: 45 }], unread: 1 } });
        const tile = tileOf(r);
        assert.equal(tile.amount, '£300.12', 'premise: the tile headlines the partial figure');
        assert.equal(tile.label, '2025/26 premium · from the payslips that could be read');
        assert.equal(rowFor(r), `On your 15 January 2027 payslip · ${tile.amount} from the payslips that could be read`);
    });

    test('a saved choice that could not be read: the row shows the tile’s £, and sends the member to the card', () => {
        const r = fig({ damaged: true, partial: true, amount: 212.19, estimate: 212.19, stored: 1500,
            hours: { ...fig().hours, hpp: 212.19 } });
        const tile = tileOf(r);
        assert.equal(tile.amount, '£212.19', 'premise: the tile headlines the payslips’ figure');
        assert.match(tile.basis, /£1,500\.00 stays in use until you choose an option below/, 'premise: and the card says which is in use');
        assert.equal(rowFor(r), `On your 15 January 2027 payslip · about ${tile.amount} — choose its source in the card`);
    });

    test('in every other state the row’s £ is the tile’s', () => {
        for (const f of [{}, { source: 'ytd', choice: 'ytd', amount: 538.61, ytd: { hpp: 538.61, taxable: 30000, read: true, count: 13, extra: 7003.98, upTo: slip(49, '2026-03-13') } }, { source: 'exact', choice: 'exact', amount: 400 },
            { source: 'confirmed', hasActual: true, amount: 388.2 }]) {
            const r = fig(f);
            assert.ok(rowFor(r).includes(tileOf(r).amount), JSON.stringify(f));
        }
        const none = fig({ source: 'none', amount: 0, stored: 0, hours: { ...fig().hours, pCount: 0, hpp: 0 } });
        assert.equal(tileOf(none).amount, 'Not estimated yet');
        assert.match(rowFor(none), /· not estimated yet$/);
    });
});

describe('the back-pay row', () => {
    test('on the award year’s payslips, before and after the one that pays it', () => {
        assert.deepEqual(rows(slip(54, '2026-07-31'), { bp: bp() }), [{ kind: 'bp', icon: '📈', title: 'Pay Rise Back Pay for 2026/27',
            line: 'Paid on your 28 August 2026 payslip · roughly £551.21' }]);
        const before = lumpsComing({ p: slip(54, '2026-07-31'), now: new Date('2026-08-01T09:00:00'), hpp: null, bp: bp(), greenNote: NONE });
        assert.equal(before[0].line, 'On your 28 August 2026 payslip · roughly £551.21');
        assert.equal(rows(slip(56, '2026-09-25'), { bp: bp({ state: 'manual', fromPayslip: true, amount: 402.75 }) })[0].line,
            'Paid on your 28 August 2026 payslip · £402.75, from your payslip');
    });

    test('from April to six payslips after the paid-in one — and never on another year’s payslip', () => {
        const at = (/** @type {number} */ n) => rows(slip(n, '2026-12-18'), { bp: bp() }).length;
        assert.deepEqual([49, 50, 61, 62].map(at), [0, 1, 1, 0], 'p49 is 2025/26’s last payslip; p61 is six after 28 Aug');
        assert.deepEqual(rows(slip(48, '2026-02-13'), { bp: bp() }), [], 'a 2025/26 payslip is about 2025/26’s award');
    });

    test('never beside its own green note, and never for a lump the card has no figure for', () => {
        assert.deepEqual(rows(AUG28, { bp: bp(), greenNote: { hpp: false, bp: true } }), []);
        assert.equal(rows(AUG28, { bp: bp() })[0].line, 'On this payslip · roughly £551.21', 'its note hidden: the row says so');
        for (const state of ['needs-rate', 'no-figures', 'empty-window', 'joined-after', 'manual-empty', 'rate-order']) {
            assert.deepEqual(rows(slip(56, '2026-09-25'), { bp: bp({ state }) }), [], state);
        }
        assert.deepEqual(rows(slip(56, '2026-09-25'), { bp: bp({ amount: 0 }) }), [], '£0');
        assert.deepEqual(rows(slip(56, '2026-09-25'), { bp: bp({ paidIn: null }) }), [], 'no paid-in payslip');
        assert.deepEqual(rows(slip(50, '2026-04-10'), { bp: bp({ pNum: 45, paidIn: slip(45, '2025-11-21') }) }), [], 'a lump from outside the award year');
    });
});

describe('both rows, and their markup', () => {
    test('at most two, the premium’s first', () => {
        const both = rows(JAN15, { hpp: hpp(), bp: bp() });
        assert.deepEqual(both.map(r => r.kind), ['hpp', 'bp']);
    });

    test('each row is a button that names its card, with its words and a trailing ›, and never says “Includes”', () => {
        const html = comingRowsHtml(rows(JAN15, { hpp: hpp(), bp: bp() }));
        assert.equal((html.match(/<button type="button" class="sum-row coming-row" data-card="(hpp|bp)">/g) ?? []).length, 2);
        assert.match(html, /<span class="coming-title">Holiday Pay Premium for 2025\/26<\/span><span class="coming-line">On this payslip · not estimated yet<\/span>/);
        assert.equal((html.match(/<span class="coming-go" aria-hidden="true">›<\/span>/g) ?? []).length, 2);
        assert.doesNotMatch(html, /Includes/i);
        assert.equal(comingRowsHtml([]), '', 'none: the slot is empty, and takes no room');
    });
});

// Call 7 (owner, 19 Dec 2026): on a lump's payslip the Year to Date line names the lump and says why the figures
// matter there. The words, pinned: what the line SAYS changes; whether it shows is ytdUpdateFrom's, untouched.
describe('the Year to Date line names the lump (call 7)', () => {
    test('the premium, back pay, both — and nothing on any other payslip', () => {
        assert.equal(ytdNudgeLump({ hpp: true, bp: false }), 'This payslip carries your Holiday Pay Premium. '
            + 'It is taxed as pay on this one payslip, so its tax depends on your pay for the year so far. ');
        assert.equal(ytdNudgeLump({ hpp: false, bp: true }), 'This payslip carries your Pay Rise Back Pay. '
            + 'It is taxed as pay on this one payslip, so its tax depends on your pay for the year so far. ');
        assert.equal(ytdNudgeLump({ hpp: true, bp: true }), 'This payslip carries your Holiday Pay Premium and your Pay Rise '
            + 'Back Pay. They are taxed as pay on this one payslip, so their tax depends on your pay for the year so far. ');
        assert.equal(ytdNudgeLump({ hpp: false, bp: false }), '');
    });

    test('in the staff-copy register: the lump named in full, Year to Date spelled out, calm', () => {
        for (const words of [ytdNudgeLump({ hpp: true, bp: false }), ytdNudgeLump({ hpp: false, bp: true }), ytdNudgeLump({ hpp: true, bp: true })]) {
            assert.doesNotMatch(words, /\bHPP\b|\bYTD\b|!|in full|sharpen/, words);
        }
    });
});
