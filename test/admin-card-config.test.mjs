// @ts-check
// @lane unit
/**
 * admin-card-config.test.mjs — what the two range cards on Admin are CONFIGURED to write.
 * Run: node --experimental-test-module-mocks scripts/run-tests.mjs test/admin-card-config.test.mjs   (part of test:unit)
 *
 * WHY THIS EXISTS (test audit, 7 Nov 2026). `admin-range-booking.js`'s factory is tested directly,
 * and that is where the coverage exemption for these two wrappers pointed. But the factory writes
 * whatever type it is HANDED, and nothing checked what each card hands it: the Absence card writing
 * annual leave, or either card losing its range limit, left every lane green. The exemption also
 * said the Absence card was driven by the browser suite; no spec touches its dates or its save.
 *
 * So the factory is replaced here by a recorder, and each card's own configuration is what is under
 * test — the type it writes, the limit it sets, and (for leave) the allowance check it runs before a
 * save, which is the one place a declared swap exists before the write does.
 */
import { test, describe, mock, beforeEach } from 'node:test';
import assert from 'node:assert/strict';

/** Every configuration a card handed the factory, in order. @type {any[]} */
const _cfgs = [];
/** How many times a card clicked its own Save — "Save anyway" resumes that way. */
let _clicks = 0;
/** What a click RUNS, as the platform runs a button's listener: at once, inside `click()`. Null: nothing. */
/** @type {(() => void)|null} */ let _onPress = null;
/** The page's override cache, as the leave card's check reads it. @type {any[]} */
let _overrides = [];

mock.module('../admin-range-booking.js', { namedExports: {
    createRangeBookingSection: (/** @type {any} */ cfg) => { _cfgs.push(cfg); return { updatePreview() {}, saveBtn: { click() { _clicks++; _onPress?.(); } } }; },
} });
mock.module('../admin-overrides.js', { namedExports: {
    getAllOverrides: () => _overrides,
    buildMemberDateMap: (/** @type {string} */ name) =>
        new Map(_overrides.filter(o => o.memberName === name).map(o => [o.date, o])),
} });

const { initSickSection } = await import('../admin-sick.js');
const { initALSection } = await import('../admin-al.js');
const { teamMembers, isBankHoliday, getBaseShift, getPatternShift, CONFIG } = await import('../roster-data.js');
const { parseISODate } = await import('../date-format.js');
const { entitlementFor } = await import('../al-entitlement.js');
const { isRestShift } = await import('../override-utils.js');

const noop = () => {};
/** @param {string} value */
const select = (value) => /** @type {any} */ ({ value });

/** Wire the Absence card and return the configuration it handed the factory; `confirms` records
 *  every over-allowance bar it shows, as the page's `showALConfirm` receives it. */
function sickCfg(/** @type {any[]} */ confirms = [], /** @type {any} */ allowance = undefined) {
    _cfgs.length = 0;
    initSickSection(/** @type {any} */ ({
        sickMember: select('F. Fixture'), syncSickMemberDisplay: noop, populateMemberDropdown: noop, lastMember: null,
        updateALBanner: noop, updateALBookedBox: noop, updateSickBookedBox: noop, refreshLeaveViews: noop,
        getCurrentUser: () => 'A. Admin', showInChangeAShift: noop, showSuccess: noop,
        showALConfirm: (/** @type {any[]} */ ...a) => { confirms.push(a); }, hideALConfirm: noop, allowance,
    }));
    return _cfgs[0];
}

/** Wire the leave card; `confirms` records every over-allowance bar it shows. */
function alCfg(/** @type {any[]} */ confirms = []) {
    _cfgs.length = 0;
    initALSection(/** @type {any} */ ({
        alMember: select('F. Fixture'), syncMemberDisplay: noop, populateMemberDropdown: noop, lastMember: null,
        updateALBanner: noop, updateALBookedBox: noop, updateSickBookedBox: noop, refreshLeaveViews: noop, setALPickerYear: noop,
        getCurrentUser: () => 'A. Admin', showALConfirm: (/** @type {any[]} */ ...a) => { confirms.push(a); }, hideALConfirm: noop,
        showInChangeAShift: noop, showSuccess: noop,
    }));
    return _cfgs[0];
}

/** `n` consecutive ISO dates from `fromIso`. */
function days(/** @type {string} */ fromIso, /** @type {number} */ n) {
    const out = [];
    const d = parseISODate(fromIso);
    for (let i = 0; i < n; i++) {
        out.push(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`);
        d.setDate(d.getDate() + 1);
    }
    return out;
}

beforeEach(() => { _overrides = []; });

describe('the Absence card', () => {
    test('writes an ABSENCE — never annual leave', () => {
        const cfg = sickCfg();
        assert.equal(cfg.overrideType, 'sick');
        assert.equal(cfg.overrideValue, 'SICK');
    });

    test('accepts a range of exactly one year, and refuses a day more', () => {
        const { validateRange } = sickCfg();
        assert.equal(validateRange(['2026-01-05', '2027-01-05']), null, 'a whole year is allowed');
        assert.match(String(validateRange(['2026-01-05', '2027-01-06'])), /Maximum range is 1 year/);
    });

    // AN ABSENCE OVER A WORKED BOXING DAY TAKES ITS DAY IN LIEU BACK (review of v26.22). The card
    // checked nothing, so the next year's allowance fell with no word. Its check runs the rule
    // (`projectAbsenceRange`), shows the shared bar, and "Save anyway" resumes THIS card's save.
    // An INVENTED person on a real pattern.
    describe('an absence that takes back a day in lieu', () => {
        const pattern = /** @type {any} */ (teamMembers.find(m => m.role === 'CEA' && !m.hidden && !m.startDate && !m.proRatedAL
            && !m.rosterChanges && m.bilingualContract !== true && !isRestShift(getPatternShift(m, new Date(2026, 11, 26))) && getPatternShift(m, new Date(2026, 11, 26)) !== 'SPARE'));
        const person = { ...pattern, name: 'Z. Invented' };
        const worked = { id: 'zbx', memberName: person.name, date: '2026-12-26', type: 'rdw', value: '06:00-14:00', source: 'manual', createdAt: new Date(2026, 11, 27) };
        /** The next year filled to `n` days of leave on working weekdays, with the Boxing Day worked. */
        function nextYear(/** @type {number} */ n) {
            /** @type {any[]} */ const ovs = [];
            for (const d = parseISODate('2027-01-04'); ovs.length < n; d.setDate(d.getDate() + 1)) {
                // Not a Spare day: a Spare week costs at most four (21 Nov 2026), which would move the count.
                const base = getBaseShift(person, d);
                if (d.getDay() === 0 || d.getDay() === 6 || isBankHoliday(d) || isRestShift(base) || base === 'SPARE') continue;
                const iso = days(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`, 1)[0];
                ovs.push({ id: `z-${iso}`, memberName: person.name, date: iso, type: 'annual_leave', value: 'AL', source: 'manual', createdAt: new Date(2026, 11, 1) });
            }
            _overrides = [...ovs, worked];
        }
        const ask = (/** @type {any} */ cfg) => cfg.preSave({ member: person.name, dates: ['2026-12-26'], memberObj: person, swapAnswers: new Map() });

        test('premise: a pattern due at work on Boxing Day 2026, whose worked day lifts 2027 by one', () => {
            assert.ok(pattern);
            assert.equal(entitlementFor(person, 2027, [worked]), /** @type {number} */ (entitlementFor(person, 2027, [])) + 1);
        });

        test('at the limit, the save stops at the bar, which names the day in lieu', () => {
            nextYear(/** @type {number} */ (entitlementFor(person, 2027, [worked])));
            /** @type {any[]} */ const confirms = [];
            assert.equal(ask(sickCfg(confirms)), true, 'the allowance falls below what is booked: not silently');
            assert.equal(confirms.length, 1);
            assert.match(confirms[0][1], /^Boxing Day recorded as absent, so the extra day of leave earned by working it is taken back · /);
            assert.equal(confirms[0][2], null, 'the range path, not the week grid\'s batch');
        });

        // Review, 1 Dec 2026: with the clerks' figures unchecked, a day in lieu taken back with room to spare passed
        // in silence on the code's figure. Now it asks, as the leave card does — and the check waits for a read still out.
        test('THE CLERKS\' FIGURES UNCHECKED: a day in lieu taken back is asked about even with room, and the check waits', async () => {
            nextYear(/** @type {number} */ (entitlementFor(person, 2027, [worked])) - 3);
            assert.equal(ask(sickCfg([])), false, 'premise: with the figures known and room to spare, nothing is asked');
            /** @type {any[]} */ const confirms = [];
            let waited = 0;
            const allowance = { state: () => 'unchecked', whenReady: async () => { waited++; }, held: () => false };
            const cfg = sickCfg(confirms, allowance);
            assert.equal(ask(cfg), true);
            assert.equal(confirms.length, 1);
            assert.match(confirms[0][1], /^Boxing Day recorded as absent/);
            assert.equal(cfg.beforeCheck(), null, 'nothing out: no wait');
            const reading = sickCfg([], { ...allowance, state: () => 'checking' });
            await reading.beforeCheck();
            assert.equal(waited, 1, 'a read still out is waited for before the check');
        });

        // The bar raised on figures the page had not got is asked again when they arrive (admin-confirm-bar.js →
        // `recheck`), as the leave card's and the week grid's are: the card hands its own check as the bar's re-check.
        test('THE BAR IS RE-CHECKED: the card hands the bar its own check, run on the figures held when they arrive', () => {
            nextYear(/** @type {number} */ (entitlementFor(person, 2027, [worked])) - 3);
            /** @type {any[]} */ const confirms = [];
            let state = 'unchecked';
            const cfg = sickCfg(confirms, { state: () => state, whenReady: async () => {}, held: () => false });
            assert.equal(ask(cfg), true);
            const recheck = confirms[0][5];
            assert.equal(typeof recheck, 'function', 'the bar is handed a re-check');
            assert.match(String(recheck()?.headline), /couldn’t be checked against the clerks’ leave sheet/, 'still unread: the same question');
            state = 'loaded';
            assert.equal(recheck(), null, 'the figures in, with room to spare: the bar can say it now fits');
        });

        // The press is modelled as the platform makes it: the Save's listener runs INSIDE `click()`, taking the
        // flag first (`onClick`) and then asking (`preSave`). Until Nov 2026 this fake ran nothing and the test
        // took the flag after the resume had returned — which pinned a flag that outlived the press, the defect
        // that let a Save disabled under the bar arm the next ordinary Save past it (admin-range-booking.test.mjs N).
        test('"Save anyway" presses this card\'s Save, and that one press is let through', () => {
            nextYear(/** @type {number} */ (entitlementFor(person, 2027, [worked])));
            /** @type {any[]} */ const confirms = [];
            const cfg = sickCfg(confirms);
            ask(cfg);
            _clicks = 0;
            /** @type {boolean[]} */ const vetoes = [];
            _onPress = () => { cfg.onClick(); vetoes.push(ask(cfg)); };
            try { confirms[0][4](); } finally { _onPress = null; }
            assert.equal(_clicks, 1, 'the resume clicks the Absence card\'s own Save');
            assert.deepEqual(vetoes, [false], 'the confirmed press saves');
            cfg.onClick();
            assert.equal(ask(cfg), true, 'and the next press is checked again');
        });

        test('with a day to spare, nothing stops the save — but the preview names the day in lieu', () => {
            nextYear(/** @type {number} */ (entitlementFor(person, 2027, [worked])) - 1);
            /** @type {any[]} */ const confirms = [];
            const cfg = sickCfg(confirms);
            assert.equal(ask(cfg), false);
            assert.equal(confirms.length, 0);
            const html = cfg.renderReady({ member: person.name, dates: ['2026-12-26'], memberObj: person,
                memberOvByDate: new Map([['2026-12-26', worked]]), rangeStr: '26 Dec', workDays: 1, restCount: 0 });
            assert.match(html, /Boxing Day recorded as absent, so the extra day of leave earned by working it is taken back/);
        });
    });
});

describe('the leave card', () => {
    test('writes annual leave', () => {
        const cfg = alCfg();
        assert.equal(cfg.overrideType, 'annual_leave');
        assert.equal(cfg.overrideValue, 'AL');
    });

    // THE RANGE SKIPS EVERY REST DAY AND ASKS NOTHING (owner, 30 Nov 2026: "The multi-day annual leave
    // pickers should continue to skip rest days"). The card hands the factory no question, and its own
    // projection — the one the preview draws and the save writes — skips the rest day and NAMES it.
    test('asks no rest-day question, skips the rest day, and the preview names it', () => {
        const cfg = alCfg();
        const fixedCea = /** @type {any} */ ({ name: 'F. Fixture', role: 'CEA', rosterType: 'fixed', currentWeek: 1 });
        const WORK = '2026-12-04', REST = '2026-12-05';   // a working Friday on this line, and the Saturday after
        assert.ok(!isRestShift(getBaseShift(fixedCea, parseISODate(WORK))) && isRestShift(getBaseShift(fixedCea, parseISODate(REST))));
        const projection = cfg.project({ member: 'F. Fixture', dates: [WORK, REST], memberObj: fixedCea, ovByDate: new Map() });
        assert.deepEqual(projection.unanswered, [], 'nothing waits for an answer');
        assert.deepEqual(projection.writing, [WORK], 'only the working day is written');
        assert.deepEqual(projection.answeredFree, [REST], 'the rest day is skipped, as the receipt names it');
        const html = cfg.renderReady({ member: 'F. Fixture', dates: [WORK, REST], memberObj: fixedCea, memberOvByDate: new Map(),
            rangeStr: '4 – 5 Dec', projection, sundays: [], sundayNote: '' });
        assert.match(html, /<strong>1 day<\/strong> of Annual Leave/);
        assert.match(html, /1 rest day not counted, nothing recorded: <span class="keep-whole">Sat 5 Dec<\/span>/);
    });

    test('accepts 60 days in one booking, and refuses 61', () => {
        const { validateRange } = alCfg();
        assert.equal(validateRange(days('2026-01-05', 60)), null);
        assert.match(String(validateRange(days('2026-01-05', 61))), /maximum range is 60 days/);
    });

    // THE CHECK PROJECTS THE SAVE (v23.79). From 30 Nov 2026 the card SKIPS every rest day (owner), so
    // the check must too: counting the rest day would raise the bar over a booking that fits, and a
    // swap answer handed to it (the retired question's) must not make the day count.
    describe('a member with one day left', () => {
        const fixedCea = /** @type {any} */ ({ name: 'F. Fixture', role: 'CEA', rosterType: 'fixed', currentWeek: 1 });   // invented, on the Mon–Fri line
        const WORK = '2026-12-04', REST = '2026-12-05';      // a working Friday on this line, and the Saturday after
        const WORK2 = '2026-12-03';                          // the Thursday before, working too

        /** Fill the year to one day short of the allowance, on working weekdays early in 2026. */
        function oneDayLeft() {
            const allowance = /** @type {number} */ (entitlementFor(fixedCea, 2026, []));
            /** @type {any[]} */ const ovs = [];
            for (const d = parseISODate('2026-01-05'); ovs.length < allowance - 1; d.setDate(d.getDate() + 1)) {
                if (d.getDay() === 0 || d.getDay() === 6 || isBankHoliday(d) || isRestShift(getBaseShift(fixedCea, d))) continue;
                const iso = days(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`, 1)[0];
                ovs.push({ id: `al-${iso}`, memberName: 'F. Fixture', date: iso, type: 'annual_leave', value: 'AL',
                    source: 'manual', createdAt: new Date(2025, 11, 1) });
            }
            _overrides = ovs;
        }

        test('the premise: a working Friday and a rest Saturday on this line', () => {
            assert.ok(!isRestShift(getBaseShift(fixedCea, parseISODate(WORK))));
            assert.ok(!isRestShift(getBaseShift(fixedCea, parseISODate(WORK2))));
            assert.ok(isRestShift(getBaseShift(fixedCea, parseISODate(REST))));
        });

        test('booking the working day and a rest day fits: the rest day is skipped, and saves', () => {
            oneDayLeft();
            /** @type {any[]} */ const confirms = [];
            const cfg = alCfg(confirms);
            // `swapAnswers` is what the retired question handed the check: it is not read any more.
            const stopped = cfg.preSave({ member: 'F. Fixture', dates: [WORK, REST], memberObj: fixedCea,
                swapAnswers: new Map([[REST, true]]) });
            assert.equal(stopped, false, 'the rest day costs nothing: it is not written');
            assert.equal(confirms.length, 0);
        });

        test('CONTROL: two working days against one left stops at the bar', () => {
            oneDayLeft();
            /** @type {any[]} */ const confirms = [];
            const cfg = alCfg(confirms);
            const stopped = cfg.preSave({ member: 'F. Fixture', dates: [WORK2, WORK], memberObj: fixedCea });
            assert.equal(stopped, true, 'two days against one left must not save silently');
            assert.equal(confirms.length, 1, 'the over-allowance bar is shown');
        });
    });

    // LEAVE OVER A WORKED BOXING DAY TAKES ITS DAY IN LIEU BACK (6 Nov 2026 review), so the check must cost the
    // booking against the allowance AFTER the save (`bookingOverage`). Booking the Boxing Day alone spends nothing,
    // yet takes 2027 from 33 of 33 to 33 of 32. Costed against the overrides as they were, the card saved in silence.
    // Through the card's own check, this is what replaced the source scan of admin-al.js's `after:` argument.
    describe('a member with a worked Boxing Day and next year full', () => {
        const BOXING = '2026-12-26';
        /** An invented main-line CEA due at work on Boxing Day 2026, on whichever week of the line that is. */
        const member = /** @type {any} */ ([...Array(CONFIG.MAIN_ROSTER_WEEKS)].map((_, i) =>
            ({ name: 'F. Fixture', role: 'CEA', rosterType: 'main', currentWeek: i + 1 }))
            .find(m => !['RD', 'OFF', 'SPARE'].includes(getPatternShift(m, parseISODate(BOXING)))));
        const worked = { id: 'bx', memberName: 'F. Fixture', type: 'rdw', date: BOXING, value: '06:00-14:00' };
        /** 33 days of 2027 leave on the member's working days: the 32 and the Boxing Day's day in lieu. */
        function fullNextYear() {
            /** @type {any[]} */ const ovs = [];
            for (const d = parseISODate('2027-03-01'); ovs.length < 33; d.setDate(d.getDate() + 1)) {
                const base = getBaseShift(member, d);
                if (d.getDay() === 0 || isBankHoliday(d) || isRestShift(base) || base === 'SPARE') continue;
                const iso = days(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`, 1)[0];
                ovs.push({ id: `al-${iso}`, memberName: 'F. Fixture', date: iso, type: 'annual_leave', value: 'AL', source: 'manual' });
            }
            return ovs;
        }

        test('the premise: the Boxing Day work is what makes next year fit', () => {
            assert.ok(member, 'some week of the main line works Boxing Day 2026');
            assert.equal(entitlementFor(member, 2027, [worked]), /** @type {number} */ (entitlementFor(member, 2027, [])) + 1);
            assert.equal(entitlementFor(member, 2027, []), 32);
        });

        test('booking leave over the worked Boxing Day alone stops at the bar, naming 2027', () => {
            _overrides = [...fullNextYear(), worked];
            /** @type {any[]} */ const confirms = [];
            const stopped = alCfg(confirms).preSave({ member: 'F. Fixture', dates: [BOXING], memberObj: member });
            assert.equal(stopped, true, 'the save takes back the day in lieu, and 2027 ends one over');
            assert.equal(confirms.length, 1);
            assert.match(String(confirms[0][1]), /33 days used of 32 allowed in 2027/);
        });

        test('CONTROL: with no work on Boxing Day nothing is taken back, so nothing is asked', () => {
            _overrides = fullNextYear().slice(0, 32);
            /** @type {any[]} */ const confirms = [];
            assert.equal(alCfg(confirms).preSave({ member: 'F. Fixture', dates: [BOXING], memberObj: member }), false);
            assert.equal(confirms.length, 0);
        });
    });
});
