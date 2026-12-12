// @ts-check
// roster-data.js — Shared data: roster configuration, team members, shift patterns and the date and shift
// helpers every page imports.
//
// APP_VERSION is the single authoritative version number. No ?v= query strings: HTTP freshness is
// Cache-Control: no-cache (firebase.json), and the service worker's cache name embeds APP_VERSION.

/** Single source of truth for the app version. Update this on every commit that touches app behaviour. */
export const APP_VERSION = '29.06';

// PERFORMANCE CACHES — at the top, above everything that reads them: a `const` read before its line has run
// throws (the temporal dead zone) while this module is still loading.
const _isoCache = new Map();
const _isoCacheMax = 64;

// ── CONFIGURATION ──

export const CONFIG = {
    MAIN_ROSTER_WEEKS:                20,
    BILINGUAL_ROSTER_WEEKS:           8,
    CES_ROSTER_WEEKS:                 10,
    DISPATCHER_ROSTER_WEEKS:          10,                                        // 10-week rotating cycle
    PAYDAY_INTERVAL_DAYS:             28,                                        // Every 4 weeks
    FIRST_PAYDAY:                     new Date(2026, 1, 13, 12, 0, 0),          // Feb 13, 2026
    MAIN_ROSTER_REFERENCE_DATE:       new Date(2026, 1, 8,  12, 0, 0),          // Feb 8, 2026 (G. Miller on Week 3)
    BILINGUAL_ROSTER_REFERENCE_DATE:  new Date(2026, 1, 15, 12, 0, 0),          // Feb 15, 2026 (D. Irvine on BL Week 3)
    CES_ROSTER_REFERENCE_DATE:        new Date(2026, 1, 15, 12, 0, 0),          // Feb 15, 2026 (F. Mohamed on CES Week 1)
    DISPATCHER_ROSTER_REFERENCE_DATE: new Date(2026, 1, 1,  12, 0, 0),          // Feb 1, 2026 (Minto on Week 1, all 10 consecutive)
    MIN_YEAR:                         2024,                                      // Earliest navigable year
    MAX_YEAR:                         2030,                                      // Latest navigable year — extend to 2032+ by end of 2028: check SPECIAL_BANK_HOLIDAYS for the new years first, and run `npm run generate:roster-members` in the same commit. A Boxing Day worked in this year earns a day in the NEXT year's allowance, which no screen opens until this is raised; past 2032, see the payday note above getPaydaysAndCutoffs
    EARLY_START_THRESHOLD:            4,                                         // Shifts starting 04:00–10:59 are Early
    EARLY_SHIFT_THRESHOLD:            11,                                        // The hour Late BEGINS (Early ends): shifts starting 11:00–20:59 are Late
    NIGHT_START_THRESHOLD:            21,                                        // Shifts starting 21:00–03:59 are Night
    DEFAULT_MEMBER_NAME:              'G. Miller',                               // Default selection in index.html
    ADMIN_NAMES:                      ['G. Miller'],                              // Names with elevated admin access (roster upload, huddle upload, auth setup) — add names here to grant full admin rights
    // The Link Designer design workspace — the owner alone (owner, 9 Nov 2026). Regenerate (`npm run
    // generate:roster-members`) with any change, and run Operations → Set up accounts after the deploy: the
    // server's `linksDesigner` claim is what lets a design be SAVED.
    LINKS_DESIGNERS:                  ['G. Miller'],
    // THE LINK DESIGNER IS PAUSED (owner, 27 Nov 2026) — paused, never deleted. `false` takes the pill off
    // every menu and makes link-designer.html (and links.html) a "paused" note for everyone, the admin
    // included; saved designs and target sets stay in Firestore and the tests switch it back on. Client only
    // (no endpoints, no server copy). auth-policy.js → `linkDesignerEnabled`.
    LINK_DESIGNER_ENABLED:            false,
    // THE LINKS SELECTOR IS OPEN to the New CEA Link page's audience (owner, 28 Nov 2026). Page and drawer
    // pill together, through auth-policy.js → `canOpenSelector`; `false` puts it back to the admin alone.
    // Client only — no server copy.
    LINKS_SELECTOR_OPEN:              true,
    // Who besides the page's audience (auth-policy.js → `newlinkAudience`) may open the New link page — the
    // colleague who leads the change (owner, 4 Nov 2026). Page access only (public files), so no claim and no
    // server copy; `canOpenNewlink` reads it.
    NEWLINK_PREVIEW:                  ['S. Silva'],
    MANAGER_NAMES:                    ['D. Watts', 'D. Harris', 'S. Gumbo', 'N. Bedingfield', 'H. Croft', 'N. Sobers', 'W. Cummings'], // Managers & clerks — can view/edit all staff data but cannot access master admin features (upload, auth setup)
    GRADE_ORDER:                      ['CEA', 'CES', 'Dispatcher', 'Management', 'Other Staff'], // Grade grouping order — single source for the login dropdown optgroups (login-overlay.js), the admin member-selector optgroups (admin-app.js) AND the Calendar's name picker (calendar-member.js), so they can't drift
    WORK_EMAIL_DOMAIN:               'chilternrailways.co.uk',                   // Authoritative Chiltern work-email domain — single source for the auto-append + the staffContact domain validation (settings/operations/admin + firestore.rules)
    // Compel un-migrated members to set their own password at their NEXT SIGN-IN OR OPEN (password-force.js;
    // AUTH_AND_SESSIONS.md → "The forced password overlay"). This is the KILL SWITCH: `false` stops
    // compelling instantly; the Settings card, the admin reset and `passwordStatus` are unaffected. The
    // overlay shows only for a confirmed `named` member still on the surname default, and fails open
    // (password-force.js's header).
    FORCE_PASSWORD_SET:               true,
    // The "ask the admin to reset my password" queue (AUTH_AND_SESSIONS.md → "The reset-request queue"). Kill
    // switch for the LINK only: the endpoint and the Operations card stay, so filed requests remain
    // actionable.
    PASSWORD_RESET_REQUESTS:          true,
    // Claim-refresh sweep (AUTH_AND_SESSIONS.md → "Write isolation (B0–B3)"). Bump to make every device
    // refresh its ID token ONCE on its next confirmed named session, picking up new custom claims at once
    // (per-device gate: localStorage `myb_claim_epoch`). Do NOT bump casually — only when a claim change must
    // reach every session before a rule relies on it — and always ABOVE every shipped value. Fire-and-forget,
    // so a read in that instant may still carry the old token. Last raised (to 3) when the rules began
    // REQUIRING the server-set `member` claim.
    CLAIM_EPOCH:                      3,
    SUPPORT_EMAIL:                    'Gareth.Miller@chilternrailways.co.uk',     // Bug report destination — update here if the address ever changes
};

// ── TEAM MEMBERS ──
// The table lives in `roster-member-data.js` and is RE-EXPORTED from here, so every consumer (the app,
// `scripts/generate-roster-members.mjs`, `public-data-classification.test.mjs`) imports it from
// `roster-data.js`; split out so this file's size guard does not grow with headcount.
import { teamMembers } from './roster-member-data.js';
export { teamMembers };

/**
 * One `teamMembers` row — the shape `roster-member-data.js` documents field by field. Declared here so the
 * world-readable data file carries only data.
 * @typedef {{ name: string, currentWeek: number, rosterType: string, role: string,
 *   roleHistory?: Array<{ role: string, until: Date }>, hidden?: boolean, managerOnly?: boolean,
 *   otherStaff?: boolean, permanentShift?: string, bilingualContract?: boolean, startDate?: Date,
 *   noProRate?: boolean, proRatedAL?: Record<number, number>, lieuDays?: Record<number, number>,
 *   rosterChanges?: Array<{ from: Date, rosterType: string, currentWeek: number }> }} TeamMember
 */

// ── ANNUAL LEAVE ── The allowance is al-contract.js (the contract figure) and al-entitlement.js (the whole
// allowance, the one door). Only the worked-day test is here.

/**
 * Single source for "is this a WORKED day?": false for RD/OFF, SPARE, AL, SICK and an empty value; true for
 * everything else, RDW and worked times included. Shared by the Boxing Day day in lieu and the calendar
 * renderer so the two cannot drift.
 * @param {string|null|undefined} shift
 * @returns {boolean}
 */
export function isWorkedShift(shift) {
    if (!shift) return false;
    return shift !== 'RD' && shift !== 'OFF' && shift !== 'SPARE' && shift !== 'AL' && shift !== 'SICK';
}

/**
 * The pay grade this app has CONFIRMED rates and contract terms for, given a role — or null. Null is not CEA:
 * falling back to `GRADES.cea` would hand a Dispatcher or a manager somebody else's pay presented as theirs.
 * Dispatcher pay is not modelled (`.claude/rules/paycalc.md`): do not extend this map until a real payslip
 * confirms a role.
 *
 * LIVES HERE, NOT IN paycalc-settings.js (which re-exports it): the Calendar's Year to Date notice asks the
 * same question without loading the paycalc graph.
 * @param {string|undefined|null} role @returns {'cea'|'ces'|null}
 */
export function gradeForRole(role) {
    if (role === 'CEA') return 'cea';
    if (role === 'CES') return 'ces';
    return null;
}

/**
 * Project a member's annual-leave total for ONE calendar year and return the over-entitlement overage, or
 * null when within it. SINGLE SOURCE for the over-cap warning on both AL write paths, through
 * `projectAlOverage` (admin-al-projection.js), which passes the year's counted leave as it will stand after
 * the save as `existingALDates` and no `newALDates`. A new date already in `existingALDates` is never
 * double-counted.
 * @param {{ name: string, year: string, existingALDates: Set<string>, newALDates: string[], entitlement: number }} p
 *   name → member display name; year → "YYYY"; newALDates → the AL dates being written this year.
 * @returns {{ over: number, projectedTotal: number, headline: string, detail: string } | null}
 *   null when within entitlement; otherwise the overage + the two ready-to-show confirm-bar strings.
 */
export function projectAnnualLeaveOverage({ name, year, existingALDates, newALDates, entitlement }) {
    const newCount = newALDates.filter(d => !existingALDates.has(d)).length;
    const projectedTotal = existingALDates.size + newCount;
    if (projectedTotal <= entitlement) return null;
    const over = projectedTotal - entitlement;
    return {
        over, projectedTotal,
        headline: `${name} will be ${over} day${over !== 1 ? 's' : ''} over their ${year} annual leave allowance`,
        detail:   `${projectedTotal} days used of ${entitlement} allowed in ${year}`,
    };
}

// ── ROSTER PATTERNS ── The cycle arrays live in roster-cycle-data.js (pure data) and are re-exported here.
import { weeklyRoster, bilingualRoster, fixedRoster, cesRoster, dispatcherRoster, FIXED_PATTERNS_RESTING_ON_BANK_HOLIDAYS } from './roster-cycle-data.js';
import { isOtherValue, parseOtherValue, OTHER_FLAVOURS } from './override-utils.js';
import { isClockTime } from './clock-input.js';
export { weeklyRoster, bilingualRoster, fixedRoster, cesRoster, dispatcherRoster, FIXED_PATTERNS_RESTING_ON_BANK_HOLIDAYS };

// ── SHARED CONSTANTS ──

const DAY_KEYS    = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];

// DAY_NAMES, MONTH_ABB and MONTH_NAMES live in `date-format.js`, beside the composers that spell with
// them, and are re-exported here for everything that reads them from this module.
export { DAY_NAMES, MONTH_ABB, MONTH_NAMES } from './date-format.js';
export const TEAM_GRADES = ['CEA', 'CES', 'Dispatcher'];

/**
 * Has this member a line on a team grade — the people Team View draws across its grade tabs, and "Who's on
 * with me" lists (which also leaves out anybody before their start date)? Not `hidden` (a leaver, a
 * managerOnly login and an Other Staff login are all hidden rows: hidden-member-visibility.test.mjs), and a
 * role in `TEAM_GRADES`. The grade NOW (`role`), as every list reads it (roster-roles.js).
 * @param {TeamMember|null|undefined} member a `teamMembers` entry
 * @returns {boolean}
 */
export function hasTeamGradeLine(member) {
    return !!member && !member.hidden && TEAM_GRADES.includes(member.role);
}

// Swipe gesture thresholds — shared by calendar-app.js and admin-app.js so tuning
// in one place applies to both pages.
export const SWIPE_THRESHOLD = 75;   // Minimum px to count as an intentional swipe
export const SWIPE_VELOCITY  = 0.4;  // px/ms — fast flick commits even below distance threshold

// ── CALENDAR DATE HELPERS ── Bank holidays, paydays and cut-offs are computed per year on first use and
// cached.

/**
 * Easter Sunday by the Computus algorithm — the one copy.
 * @param {number} year
 * @returns {Date}
 */
export function computeEaster(year) {
    const a = year % 19;
    const b = Math.floor(year / 100);
    const c = year % 100;
    const d = Math.floor(b / 4);
    const e = b % 4;
    const f = Math.floor((b + 8) / 25);
    const g = Math.floor((b - f + 1) / 3);
    const h = (19 * a + b - d - g + 15) % 30;
    const i = Math.floor(c / 4);
    const k = c % 4;
    const l = (32 + 2 * e + 2 * i - h - k) % 7;
    const m = Math.floor((a + 11 * h + 22 * l) / 451);
    const month = Math.floor((h + l - 7 * m + 114) / 31) - 1;
    const day   = ((h + l - 7 * m + 114) % 31) + 1;
    return new Date(year, month, day);
}

// ── DATE UTILITIES ──

// Compare two dates by calendar day only (ignores time component)
/** @param {Date} date1 @param {Date} date2 */
export function isSameDay(date1, date2) {
    return date1.getDate()     === date2.getDate()  &&
           date1.getMonth()    === date2.getMonth() &&
           date1.getFullYear() === date2.getFullYear();
}

// ── SPECIAL (ONE-OFF) BANK HOLIDAYS ── Government-announced extras outside the algorithm, e.g. { year: 2023,
// month: 5, day: 8 } (month 1-based). None scheduled for 2024–2030; the gov.uk check is a yearly row in
// MAINTENANCE_CALENDAR.md.
/** @type {Array<any>} */
const SPECIAL_BANK_HOLIDAYS = [
    // Add future one-off bank holidays here when announced by the government.
];

// All UK bank holidays for a given year (England & Wales), as Dates. Easter comes from computeEaster().
// Only supports years within CONFIG.MIN_YEAR–CONFIG.MAX_YEAR; returns [] outside that range.
/** @param {number} year */
function calculateBankHolidays(year) {
    if (year < CONFIG.MIN_YEAR || year > CONFIG.MAX_YEAR) {
        console.warn(`[roster-data] calculateBankHolidays: year ${year} is outside supported range (${CONFIG.MIN_YEAR}–${CONFIG.MAX_YEAR}). Returning empty list.`);
        return [];
    }
    const holidays = [];

    // New Year's Day (or substitute if weekend)
    let newYear = new Date(year, 0, 1);
    if      (newYear.getDay() === 0) holidays.push(new Date(year, 0, 2)); // Sun → Mon
    else if (newYear.getDay() === 6) holidays.push(new Date(year, 0, 3)); // Sat → Mon
    else                             holidays.push(newYear);

    const easter = computeEaster(year);

    // Good Friday (2 days before Easter Sunday)
    const goodFriday = new Date(easter);
    goodFriday.setDate(easter.getDate() - 2);
    holidays.push(goodFriday);

    // Easter Monday (1 day after Easter Sunday)
    const easterMonday = new Date(easter);
    easterMonday.setDate(easter.getDate() + 1);
    holidays.push(easterMonday);

    // Early May Bank Holiday (first Monday in May)
    const mayFirst    = new Date(year, 4, 1);
    const mayFirstDay = mayFirst.getDay();
    holidays.push(new Date(year, 4, 1 + (mayFirstDay === 0 ? 1 : mayFirstDay === 1 ? 0 : 8 - mayFirstDay)));

    // Spring Bank Holiday (last Monday in May)
    const mayLast    = new Date(year, 5, 0);
    const mayDaysBack = (mayLast.getDay() + 6) % 7;
    holidays.push(new Date(year, 4, mayLast.getDate() - mayDaysBack));

    // Summer Bank Holiday (last Monday in August)
    const augLast    = new Date(year, 8, 0);
    const augDaysBack = (augLast.getDay() + 6) % 7;
    holidays.push(new Date(year, 7, augLast.getDate() - augDaysBack));

    // Christmas Day and Boxing Day (with weekend substitutes)
    // Sat 25: Christmas sub → Mon 27, Boxing Day (Sun 26) sub → Tue 28  ⇒ {27, 28}
    // Sun 25: Boxing Day is Mon 26 (a bank holiday in its own right, no sub),
    //         Christmas sub → Tue 27                                     ⇒ {26, 27}
    //   (NOT {27,28} — do not lump Sunday into the Saturday branch; first matters in 2033.)
    // Fri 25: Christmas stays Fri 25, Boxing Day (Sat 26) sub → Mon 28
    // Other weekday: Dec 25 + Dec 26, no substitutes needed
    const xmasDay = new Date(year, 11, 25).getDay();
    if (xmasDay === 6) {          // Saturday
        holidays.push(new Date(year, 11, 27));
        holidays.push(new Date(year, 11, 28));
    } else if (xmasDay === 0) {   // Sunday
        holidays.push(new Date(year, 11, 26));
        holidays.push(new Date(year, 11, 27));
    } else if (xmasDay === 5) {
        holidays.push(new Date(year, 11, 25));
        holidays.push(new Date(year, 11, 28));
    } else {
        holidays.push(new Date(year, 11, 25));
        holidays.push(new Date(year, 11, 26));
    }

    // One-off government-announced bank holidays (jubilees, coronations, etc.)
    SPECIAL_BANK_HOLIDAYS
        .filter(bh => bh.year === year)
        .forEach(bh => holidays.push(new Date(year, bh.month - 1, bh.day)));

    return holidays;
}

// Cache and getter for bank holidays (calculated once per year).
// _bhSetCache also stores a Set<isoString> for O(1) membership checks — hot path in calendar render.
const _bankHolidaysCache = new Map();
const _bhSetCache = new Map();
const _easterSundaySetCache = new Map();
/** @param {number} year */
export function getBankHolidays(year) {
    if (!_bankHolidaysCache.has(year)) _bankHolidaysCache.set(year, calculateBankHolidays(year));
    return _bankHolidaysCache.get(year);
}

/** @param {number} year */
function _getBhSet(year) {
    if (!_bhSetCache.has(year)) {
        _bhSetCache.set(year, new Set(getBankHolidays(year).map(formatISO)));
    }
    return _bhSetCache.get(year);
}

/** @param {number} year */
function _getEasterSundaySet(year) {
    if (!_easterSundaySetCache.has(year)) {
        // Straight from computeEaster(), never inferred from a Monday bank holiday — a one-off Monday
        // holiday in Mar/Apr would then mark a false Easter Sunday.
        _easterSundaySetCache.set(year, new Set([formatISO(computeEaster(year))]));
    }
    return _easterSundaySetCache.get(year);
}

/** @param {Date} date */
export function isBankHoliday(date) {
    return _getBhSet(date.getFullYear()).has(formatISO(date));
}

// Dec 25 only — used for 🎄 decoration
/** @param {Date} date */
export function isChristmasDay(date) {
    return date.getMonth() === 11 && date.getDate() === 25;
}

// Easter Sunday (day before Easter Monday) — used for 🐣 decoration
/** @param {Date} date */
export function isEasterSunday(date) {
    return _getEasterSundaySet(date.getFullYear()).has(formatISO(date));
}

// Paydays + cut-offs, cached as Sets of ISO strings. A year's list holds the paydays that FALL in it; from
// payday 6 Jan 2034 its cut-off is in the year BEFORE, where isCutoffDate and paydayForCutoff cannot see it.
// Beyond MAX_YEAR, so left alone and pinned by roster-data.test.mjs, which fails the day MAX_YEAR reaches
// 2033.
const _paydayCache = new Map();
const _paydaySetCache = new Map();
const _cutoffSetCache = new Map();
/** @param {number} year */
export function getPaydaysAndCutoffs(year) {
    if (year < CONFIG.MIN_YEAR) return { paydays: [], cutoffs: [] };
    if (!_paydayCache.has(year)) {
        const paydays = [];
        const cutoffs = [];
        const msPerDay = 24 * 60 * 60 * 1000;
        const jan1 = new Date(year, 0, 1, 12, 0, 0);
        const daysSinceFirst   = Math.floor((+jan1 - +CONFIG.FIRST_PAYDAY) / msPerDay);
        const cyclesSinceFirst = Math.floor(daysSinceFirst / CONFIG.PAYDAY_INTERVAL_DAYS);
        let currentMs = CONFIG.FIRST_PAYDAY.getTime()
            + cyclesSinceFirst * CONFIG.PAYDAY_INTERVAL_DAYS * msPerDay;

        // Safety guard: if FIRST_PAYDAY is misconfigured, prevent an infinite loop.
        let advanceGuard = 0;
        while (new Date(currentMs).getFullYear() < year) {
            currentMs += CONFIG.PAYDAY_INTERVAL_DAYS * msPerDay;
            if (++advanceGuard > 1000) {
                console.warn('[roster-data] getPaydaysAndCutoffs: exceeded loop guard advancing to year', year, '— check FIRST_PAYDAY in CONFIG.');
                break;
            }
        }

        let cycleGuard = 0;
        while (new Date(currentMs).getFullYear() === year) {
            if (++cycleGuard > 100) {
                console.warn('[roster-data] getPaydaysAndCutoffs: exceeded cycle guard for year', year, '— check PAYDAY_INTERVAL_DAYS in CONFIG.');
                break;
            }
            const raw = new Date(currentMs);
            let payday = new Date(raw.getFullYear(), raw.getMonth(), raw.getDate(), 12, 0, 0);
            while (isBankHoliday(payday)) payday.setDate(payday.getDate() - 1);
            paydays.push(payday);

            // Cutoff = most recent Saturday before payday
            const cutoff = new Date(payday);
            const daysBackToSaturday = [1, 2, 3, 4, 5, 6, 0];
            cutoff.setDate(payday.getDate() - daysBackToSaturday[payday.getDay()]);
            cutoffs.push(cutoff);

            currentMs += CONFIG.PAYDAY_INTERVAL_DAYS * msPerDay;
        }
        _paydayCache.set(year, { paydays, cutoffs });
    }
    return _paydayCache.get(year);
}

/** @param {number} year */
function _getPaydaySet(year) {
    if (!_paydaySetCache.has(year)) {
        _paydaySetCache.set(year, new Set(getPaydaysAndCutoffs(year).paydays.map(formatISO)));
    }
    return _paydaySetCache.get(year);
}

/** @param {number} year */
function _getCutoffSet(year) {
    if (!_cutoffSetCache.has(year)) {
        _cutoffSetCache.set(year, new Set(getPaydaysAndCutoffs(year).cutoffs.map(formatISO)));
    }
    return _cutoffSetCache.get(year);
}

/**
 * The ISO payday paired with a cut-off ISO date, or null. Paydays shift back over bank holidays, so always
 * pair by index, never a fixed offset.
 * @param {string} cutoffIso "YYYY-MM-DD"
 * @returns {string|null}
 */
export function paydayForCutoff(cutoffIso) {
    const { paydays, cutoffs } = getPaydaysAndCutoffs(Number(cutoffIso.slice(0, 4)));
    const idx = cutoffs.findIndex((/** @type {Date} */ c) => formatISO(c) === cutoffIso);
    return idx !== -1 ? formatISO(paydays[idx]) : null;
}

/** @param {Date} date */
export function isPayday(date) {
    return _getPaydaySet(date.getFullYear()).has(formatISO(date));
}

/** @param {Date} date */
export function isCutoffDate(date) {
    return _getCutoffSet(date.getFullYear()).has(formatISO(date));
}


// ── SPECIAL DAY BADGES ── An array of { icon, title } for the date.

/** @param {Date} date */
export function getSpecialDayBadges(date) {
    const badges = [];
    // WORDED EXACTLY AS `dayMarkers` WORDS THEM (calendar-renderer.js): the same five markers on two
    // surfaces, in sentence case. NOT the payslip's "Bank Holiday Rostered" — that is a line name.
    if (isBankHoliday(date))   badges.push({ icon: '⭐', title: 'Bank holiday' });
    if (isCutoffDate(date))    badges.push({ icon: '✂️', title: 'Pay cut-off' });
    if (isPayday(date))        badges.push({ icon: '💷', title: 'Payday' });
    if (isChristmasDay(date))  badges.push({ icon: '🎄', title: 'Christmas Day' });
    if (isEasterSunday(date))  badges.push({ icon: '🐣', title: 'Easter Sunday' });
    return badges;
}

// ── ROSTER PATTERN VALIDATION ──

/**
 * Validate every shift string in every roster pattern, logging a console.error per invalid entry (run at load
 * on localhost and with ?debug). Valid: 'RD', 'OFF', 'SPARE', a real 'HH:MM-HH:MM' whose ends differ, and —
 * Monday to Saturday only — a BARE Other-family flavour such as 'TRG'. Not 'AL' or 'RDW': they happen TO a
 * day, as overrides.
 *
 * WHY ONLY BARE, AND NEVER ON A SUNDAY: a time rides in `resolveEffectiveShift`'s `rdwTime`, which only
 * overrides fill, so 'TRG 09:00-16:00' would draw no time in the cell while the day panel printed one; 'TRG
 * RDW' would show as rest day working and pay nothing; and an Other day is never a Sunday (OTHER_DAYS.md).
 * @param {Record<string, Record<string, Record<string, string>>>} [rosters] the patterns to check —
 *   every roster type by default; a test passes its own rather than editing the shipped data.
 * @returns {number} how many cells failed
 */
export function validateRosterPatterns(rosters = { weeklyRoster, bilingualRoster, fixedRoster, cesRoster, dispatcherRoster }) {
    const isRange = (/** @type {string} */ v) => { const [s, e, more] = String(v).split('-'); return more === undefined && isClockTime(s) && isClockTime(e ?? '') && s !== e; };
    const VALID_KEYWORDS = new Set(['RD', 'OFF', 'SPARE']);
    const DAYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];
    const isBareFlavour = (/** @type {string} */ v) => Object.prototype.hasOwnProperty.call(OTHER_FLAVOURS, v);
    let errors = 0;

    for (const [rosterName, roster] of Object.entries(rosters)) {
        for (const [week, days] of Object.entries(roster)) {
            for (const day of DAYS) {
                const shift = /** @type {Record<string, any>} */ (days)[day];
                if (shift === undefined) {
                    console.error(`[roster-data] validateRosterPatterns: ${rosterName} week ${week} is missing day '${day}'`);
                    errors++;
                } else if (isOtherValue(shift) && day === 'sun') {
                    console.error(`[roster-data] validateRosterPatterns: ${rosterName} week ${week} sun has '${shift}' — an Other day (Training, Induction, …) can never be on a Sunday`);
                    errors++;
                } else if (!VALID_KEYWORDS.has(shift) && !isRange(shift) && !isBareFlavour(shift)) {
                    console.error(`[roster-data] validateRosterPatterns: ${rosterName} week ${week} ${day} has invalid value '${shift}' — expected RD/OFF/SPARE, a real HH:MM-HH:MM whose ends differ, or a bare Other flavour (TRG, IND, …) with no RDW marker and no times`);
                    errors++;
                }
            }
        }
    }

    return errors;
}

// ── SHIFT CLASSIFICATION ──

/** Matches "HH:MM-HH:MM" shift time strings. */
export const SHIFT_TIME_REGEX = /^([0-1]?[0-9]|2[0-3]):[0-5][0-9]-([0-1]?[0-9]|2[0-3]):[0-5][0-9]$/;

/**
 * True on 25 and 26 December: automatically Rest Days whatever the pattern says; Boxing Day can still be
 * overridden to RDW.
 * IMPORTANT: isChristmasRD must be applied before any Firestore override logic.
 * @param {Date} date
 * @returns {boolean}
 */
export function isChristmasRD(date) {
    return date.getMonth() === 11 && (date.getDate() === 25 || date.getDate() === 26);
}

// Christmas LEAVE — who is on leave on these two days, never counted, and the Boxing Day day in lieu
// — is built on top of this rule in christmas-leave.js, which also says why it is not here.

/**
 * Starts 04:00–10:59 (Early).
 * @param {string} timeStr  e.g. "06:00-14:00"
 * @returns {boolean}
 */
export function isEarlyShift(timeStr) {
    if (!SHIFT_TIME_REGEX.test(timeStr)) return false;
    const hour = parseInt(timeStr.split(':')[0], 10);
    return hour >= CONFIG.EARLY_START_THRESHOLD && hour < CONFIG.EARLY_SHIFT_THRESHOLD;
}

/**
 * Starts 21:00–03:59 (Night).
 * @param {string} timeStr  e.g. "21:30-05:30"
 * @returns {boolean}
 */
export function isNightShift(timeStr) {
    if (!SHIFT_TIME_REGEX.test(timeStr)) return false;
    const hour = parseInt(timeStr.split(':')[0], 10);
    return hour >= CONFIG.NIGHT_START_THRESHOLD || hour < CONFIG.EARLY_START_THRESHOLD;
}

/**
 * Classify a worked shift as 'early' | 'late' | 'night'. A member's permanentShift always wins. Shared by the
 * day cells and the Team Week View so both agree.
 * @param {string} timeStr  Shift value (e.g. "06:00-14:00")
 * @param {Partial<TeamMember>|null} [member] Team member — permanentShift is honoured if set
 * @returns {'early'|'late'|'night'}
 */
export function getShiftKind(timeStr, member) {
    if (member?.permanentShift === 'early' || member?.permanentShift === 'late') {
        return member.permanentShift;
    }
    if (isNightShift(timeStr)) return 'night';
    return isEarlyShift(timeStr) ? 'early' : 'late';
}

/** The words for each `getShiftKind` answer — one spelling for the Calendar's day panel and Team
 *  View's cell labels. */
export const SHIFT_KIND_LABELS = Object.freeze({ early: 'Early shift', late: 'Late shift', night: 'Night shift' });

/**
 * The day-cell CSS class for a shift value.
 * @param {string} timeStr  Shift value (e.g. "RD", "06:00-14:00")
 * @returns {string}  CSS class name
 */
export function getShiftClass(timeStr) {
    if (timeStr === 'RD' || timeStr === 'OFF') return 'rest-day';
    if (timeStr === 'SPARE') return 'spare-day';
    if (timeStr === 'RDW')   return 'rdw-day';
    if (timeStr === 'AL')    return 'al-day';
    if (timeStr === 'SICK')  return 'sick-day';
    // The Other family — Training / Induction / Assessment (OTHER_DAYS.md) — one leaf-green class
    // for every grammar form ('TRG', 'IND RDW', 'ASSESS 08:00-16:00', ...).
    if (isOtherValue(timeStr)) return 'other-day';
    if (!SHIFT_TIME_REGEX.test(timeStr)) {
        console.warn(`[roster-data] Unknown shift value: "${timeStr}" — rendered as unknown-day`);
        return 'unknown-day';
    }
    if (isNightShift(timeStr)) return 'night-shift';
    return isEarlyShift(timeStr) ? 'early-shift' : 'late-shift';
}

/**
 * A shift's BADGE in parts: colour class, emoji, word. `getShiftBadge` and the day-detail panel (which builds
 * real elements with `textContent` — markup from a `data-` attribute is an injection surface) both build from
 * this, so one shift never gets two colours.
 * @param {string} timeStr
 * @param {Partial<TeamMember>|null} [member]  A member whose `permanentShift` forces the kind of every worked, timed shift,
 *   as `getShiftKind` honours it; the day panel passes it so it agrees with its cell. Omitted, the
 *   time decides.
 * @returns {{cls: string, emoji: string, word: string, title?: string, timed?: boolean}}
 */
export function shiftBadgeParts(timeStr, member) {
    if (!timeStr || timeStr === 'RD' || timeStr === 'OFF') return { cls: 'badge-rest',  emoji: '🏠', word: 'Rest' };
    if (timeStr === 'SPARE') return { cls: 'badge-spare', emoji: '📋', word: 'Spare' };
    if (timeStr === 'RDW')   return { cls: 'badge-rdw',   emoji: '💼', word: 'RDW',
        title: 'Rest Day Working — extra shift on your rostered day off' };
    if (timeStr === 'AL')    return { cls: 'badge-al',    emoji: '🏖️', word: 'AL' };
    if (timeStr === 'SICK')  return { cls: 'badge-sick',  emoji: '🪑', word: 'Absent' };
    // Other family — 🏷️ + the SHORT flavour word; the FULL word is the day-detail label's.
    const _trg = parseOtherValue(timeStr);
    if (_trg) return { cls: 'badge-other', emoji: '🏷️', word: OTHER_FLAVOURS[_trg.flavour].badge };
    if (!SHIFT_TIME_REGEX.test(timeStr)) return { cls: 'badge-unknown', emoji: '❓', word: 'Unknown' };
    // `timed` = this badge's word is a CLASSIFICATION of a time, so a caller may trade the word
    // for the time itself. The kind is `getShiftKind`'s, so `permanentShift` wins here too.
    const kind = getShiftKind(timeStr, member);
    if (kind === 'night') return { cls: 'badge-night', emoji: '🦉', word: 'Night', timed: true };
    return kind === 'early'
        ? { cls: 'badge-early', emoji: '☀️', word: 'Early', timed: true }
        : { cls: 'badge-late',  emoji: '🌙', word: 'Late',  timed: true };
}

/**
 * An HTML badge `<span>`; icon and label are separate children so the parent's CSS decides stacked vs inline.
 * @param {string} timeStr  Shift value (e.g. "RD", "06:00-14:00")
 * @param {{showTime?: boolean, member?: Partial<TeamMember>|null}} [opts]  `showTime` renders a WORKED shift's badge as the time
 *   (`☀️ 06:20-14:20`) rather than its classification (`☀️ Early`), keeping the word in the
 *   accessible name — for Admin's Change-a-Shift week grid, where the badge is the only thing on the
 *   row. Non-worked values ignore it: their word IS the information. `member` is handed to
 *   `shiftBadgeParts`, so `permanentShift` names the kind here as it does on the Calendar.
 * @returns {string}  HTML string (safe — no user data interpolated)
 */
export function getShiftBadge(timeStr, opts = /** @type {{showTime?: boolean, member?: Partial<TeamMember>|null}} */ ({})) {
    // `title` is not read here: it is the explanation the day panel says in words — never a tooltip (no phone
    // shows one). The calendar never asks for `showTime`: its cell already prints the time.
    const { cls, emoji, word, timed } = shiftBadgeParts(timeStr, opts.member);
    const attr = (opts.showTime && timed) ? ` aria-label="${word} shift, ${timeStr.replace('-', ' to ')}"`
        : '';
    const body = (opts.showTime && timed) ? timeStr : word;
    return `<span class="shift-badge ${cls}"${attr}><span aria-hidden="true">${emoji}</span><span>${body}</span></span>`;
}

// ── ROSTER LOOKUP ──

/**
 * A member's effective rosterType/currentWeek for a date, applying `rosterChanges`: the member unchanged, or
 * a shallow copy with the latest change whose `from` (midnight, inclusive) ≤ date overlaid — whatever the
 * array's order (ascending is still the authoring rule; roster-data.test.mjs and validateTeamMembers). A
 * change's `currentWeek` is REFERENCE-ANCHORED (.claude/rules/roster-data.md). Only the roster moves: `role`
 * does not.
 * @param {TeamMember} member  teamMembers entry
 * @param {Date}   date
 * @returns {TeamMember}  member, or a copy with effective roster fields
 */
export function resolveMemberRoster(member, date) {
    if (!member || !member.rosterChanges || !member.rosterChanges.length) return member;
    const dateMidnight = new Date(date.getFullYear(), date.getMonth(), date.getDate());
    // Order-independent: the LATEST `from` that is ≤ date, not the last-iterated match, so an
    // out-of-order array still resolves correctly.
    let eff = member;
    let bestFrom = null;
    for (const change of member.rosterChanges) {
        const f = change.from;
        const fromMidnight = new Date(f.getFullYear(), f.getMonth(), f.getDate());
        if (dateMidnight >= fromMidnight && (bestFrom === null || fromMidnight > bestFrom)) {
            eff = { ...member, rosterType: change.rosterType, currentWeek: change.currentWeek };
            bestFrom = fromMidnight;
        }
    }
    return eff;
}

/**
 * The 1-based roster week within the cycle. Weeks run Sunday–Saturday; normalised to noon against DST.
 * @param {Date} date
 * @param {TeamMember|null|undefined} member  teamMembers entry
 * @returns {number}  Week number within the roster cycle
 */
export function getWeekNumberForDate(date, member) {
    if (!member) return 1; // safety fallback — should always be provided
    member = resolveMemberRoster(member, date);
    const rosterType = member.rosterType || 'main';
    // Fixed rosters don't rotate — a member sits on one constant pattern, selected by their
    // currentWeek (fixedRoster[currentWeek]). Who sits on which is roster-member-data.js, and only there.
    if (rosterType === 'fixed') return member.currentWeek || 1;

    const cycleLength = rosterType === 'bilingual'   ? CONFIG.BILINGUAL_ROSTER_WEEKS
                      : rosterType === 'ces'         ? CONFIG.CES_ROSTER_WEEKS
                      : rosterType === 'dispatcher'  ? CONFIG.DISPATCHER_ROSTER_WEEKS
                      : CONFIG.MAIN_ROSTER_WEEKS;

    const referenceSunday = rosterType === 'bilingual'  ? CONFIG.BILINGUAL_ROSTER_REFERENCE_DATE
                          : rosterType === 'ces'        ? CONFIG.CES_ROSTER_REFERENCE_DATE
                          : rosterType === 'dispatcher' ? CONFIG.DISPATCHER_ROSTER_REFERENCE_DATE
                          : CONFIG.MAIN_ROSTER_REFERENCE_DATE;

    // Normalise to noon to avoid DST issues
    const noon = new Date(date.getFullYear(), date.getMonth(), date.getDate(), 12, 0, 0);
    const sunday = new Date(noon);
    sunday.setDate(noon.getDate() - noon.getDay());

    const weeksDiff = Math.floor(Math.round((+sunday - +referenceSunday) / (1000 * 60 * 60 * 24)) / 7);
    const w = member.currentWeek + weeksDiff;
    return ((w - 1) % cycleLength + cycleLength) % cycleLength + 1;
}

/**
 * The roster descriptor: type, data (the roster map), cycleLength, weekPrefix.
 * @param {TeamMember|null|undefined} member  teamMembers entry
 * @param {Date}   [date]  Optional — when supplied, applies any scheduled
 *                         `rosterChanges` so the descriptor matches that date.
 * @returns {{ type: string, data: any, cycleLength: number, weekPrefix: string }}
 */
export function getRosterForMember(member, date) {
    if (!member) {
        console.error('[roster-data] getRosterForMember called with null/undefined member');
        return { type: 'main', data: weeklyRoster, cycleLength: CONFIG.MAIN_ROSTER_WEEKS, weekPrefix: 'CEA Week' };
    }
    if (date) member = resolveMemberRoster(member, date);
    const t = member.rosterType || 'main';
    if (t === 'fixed')      return { type: 'fixed',      data: fixedRoster,      cycleLength: 1,                           weekPrefix: '' };
    if (t === 'ces')        return { type: 'ces',        data: cesRoster,        cycleLength: CONFIG.CES_ROSTER_WEEKS,      weekPrefix: 'CES Week' };
    if (t === 'dispatcher') return { type: 'dispatcher', data: dispatcherRoster, cycleLength: CONFIG.DISPATCHER_ROSTER_WEEKS, weekPrefix: 'Dispatch Week' };
    if (t === 'bilingual')  return { type: 'bilingual',  data: bilingualRoster,  cycleLength: CONFIG.BILINGUAL_ROSTER_WEEKS,  weekPrefix: 'BL Week' };
    return { type: 'main', data: weeklyRoster, cycleLength: CONFIG.MAIN_ROSTER_WEEKS, weekPrefix: 'CEA Week' };
}

/**
 * The base roster shift before any Firestore override, with the Christmas/Boxing Day RD rule applied first.
 * @param {TeamMember|null|undefined} member  teamMembers entry
 * @param {Date}   date
 * @returns {string}  Shift value e.g. "RD", "06:00-14:00"
 */
export function getBaseShift(member, date) {
    if (!member) return 'RD'; // guard: sibling helpers (getWeekNumberForDate etc.) all guard !member; be consistent
    if (isChristmasRD(date)) return 'RD'; // Rule: see CLAUDE.md — "isChristmasRD() applied before Firestore overrides"
    return getPatternShift(member, date);
}

/**
 * What the ROSTER PATTERN says for a date: `getBaseShift` WITHOUT the Christmas rule — the one fact Christmas
 * leave needs (was the member due at work on 25/26 December). The same lookup, not a copy. **Use
 * `getBaseShift` for everything else.**
 * @param {TeamMember|null|undefined} member  teamMembers entry
 * @param {Date}   date
 * @returns {string}  Shift value e.g. "RD", "SPARE", "06:00-14:00"
 */
export function getPatternShift(member, date) {
    if (!member) return 'RD';
    // Members with a startDate show RD for all dates before they join
    if (member.startDate) {
        const s = member.startDate;
        const startMidnight = new Date(s.getFullYear(), s.getMonth(), s.getDate());
        const dateMidnight  = new Date(date.getFullYear(), date.getMonth(), date.getDate());
        if (dateMidnight < startMidnight) return 'RD';
    }
    const weekNum = getWeekNumberForDate(date, member);
    const { type, data } = getRosterForMember(member, date);
    if (type === 'fixed' && FIXED_PATTERNS_RESTING_ON_BANK_HOLIDAYS.includes(weekNum) && isBankHoliday(date)) return 'RD';   // roster-cycle-data.js
    return (data[weekNum] && data[weekNum][DAY_KEYS[date.getDay()]]) || 'RD';
}

// ── SECURITY UTILITIES ──

/**
 * Escape HTML special characters; use on every Firestore-sourced string bound for innerHTML. null/undefined →
 * ''.
 * @param {string|null|undefined} str
 * @returns {string}
 */
export function escapeHtml(str) {
    if (str == null) return '';
    return String(str)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');   // also escape ' — defence-in-depth for any single-quoted attribute interpolation
}

/**
 * Parse a numeric field, normalising the smart hyphens/minus signs and curly quotes iOS keyboards insert
 * (parseFloat would silently give NaN). 0 for empty or unparseable. Single source for paycalc-app.js numVal()
 * and the HPP rate (which must agree with calculate()'s).
 * @param {string|null|undefined} v - Raw field value.
 * @returns {number}
 */
export function parseSmartFloat(v) {
    if (!v) return 0;
    return parseFloat(_cleanNumericString(v)) || 0;
}

/**
 * Numeric cleaning: smart hyphens → '-', quotes normalised; £, thousands commas and EVERY space stripped —
 * parseFloat stops at the first comma or space ("3 105.40" would read as £3). `\s` covers pasted
 * no-break/thin spaces. @param {string|null|undefined} v
 */
function _cleanNumericString(v) {
    const s = String(v)
        .replace(/[‐-―−−]/g, '-')
        .replace(/[‘’]/g, "'")
        .replace(/£/g, '')
        .replace(/\s+/g, '');
    // ONE comma with digits after it is a thousands separator only where it sits like one ("1,234",
    // "21,758"); anything else is a DECIMAL comma ("21758,94", ",5"), and dots before it are thousands
    // separators ("1.234,56").
    const one = /^(-?)([\d.]*),(\d+)$/.exec(s);
    if (one && !(one[3].length === 3 && /^[1-9]\d{0,2}$/.test(one[2]))) {
        return `${one[1]}${one[2].replace(/\./g, '')}.${one[3]}`;
    }
    return s.replace(/,/g, '');
}

/**
 * parseSmartFloat that returns null, not 0, for empty or unparseable input: a mid-edit "." read as £0 in a
 * Year to Date field would flip computeTax into cumulative mode and collapse Income Tax to £0.00. Signed
 * money fields treat null as "not provided".
 * @param {string|null|undefined} v - Raw field value.
 * @returns {number|null}
 */
export function parseSmartFloatOrNull(v) {
    if (v === null || v === undefined || String(v).trim() === '') return null;
    const n = parseFloat(_cleanNumericString(v));
    return Number.isFinite(n) ? n : null;
}

/**
 * Up-to-two-letter initials for the nav-panel footer badge: "G. Miller" → "GM"; "C. Francisco-Charles" →
 * "CF"; one word → one letter.
 * @param {string} name
 * @returns {string} 1–2 uppercase letters, or "?" if none can be derived
 */
export function avatarInitials(name) {
    if (!name) return '?';
    const parts = name.trim().split(/\s+/);
    const first = parts[0]?.[0] ?? '';
    const last  = parts.length > 1 ? parts[parts.length - 1][0] : '';
    return (first + last).toUpperCase().replace(/[^A-Z]/g, '') || '?';
}

/**
 * A stable oklch() colour per name for the initials avatar, at a lightness/chroma that keeps white initials
 * WCAG AA across the hue wheel.
 * @param {string} name
 * @returns {string} CSS oklch() colour
 */
export function avatarHue(name) {
    let h = 0;
    for (let i = 0; i < (name?.length ?? 0); i++) h = (h * 31 + name.charCodeAt(i)) % 360;
    return `oklch(52% 0.12 ${h}deg)`;
}

/**
 * The single email validator — the SHAPE of an address, letter for letter the pattern the staffContact rule in
 * firestore.rules builds from `emailLocal()` and `emailDomain()` (firestore-contract-parity.test.mjs holds them equal).
 * A local part of letters, digits and . _ % + ' - that never starts, ends or doubles a dot; an @; then labels of letters,
 * digits and inner hyphens, one dot apart, ending in a run of two or more letters. So no spaces, commas, brackets or
 * `domain..com` (an outside review, 12 Dec 2026: the looser `[^\s@]+@[^\s@]+\.…` took all three).
 * @param {string} v
 * @returns {boolean}
 */
export function isValidEmail(v) {
    return /^[A-Za-z0-9_%+'-]+(?:\.[A-Za-z0-9_%+'-]+)*@(?:[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?\.)+[A-Za-z]{2,}$/.test(v);
}

/** The longest address a record may hold — the staffContact rule's `workEmail.size() <= 200` (the parity test). */
export const CONTACT_EMAIL_MAX = 200;

/**
 * A valid Chiltern WORK email: domain exactly `CONFIG.WORK_EMAIL_DOMAIN` (case-insensitive). The "@" anchor
 * rejects look-alikes and subdomains. Mirrors the staffContact write rule in firestore.rules — keep the two
 * in sync.
 * @param {string} v
 * @returns {boolean}
 */
export function isChilternWorkEmail(v) {
    if (typeof v !== 'string') return false;
    const e = v.trim();
    return isValidEmail(e) && e.toLowerCase().endsWith('@' + CONFIG.WORK_EMAIL_DOMAIN);
}

/**
 * MAY THIS MEMBER'S EMAIL BE ON ANY DOMAIN? Only an Other Staff login's (owner, 12 Dec 2026): somebody with no
 * roster need not have a Chiltern mailbox, so their work email may be their own employer's. Everyone else is held
 * to `CONFIG.WORK_EMAIL_DOMAIN`. The client copy of `otherStaffNames()` in firestore.rules, which
 * generate:copies writes from the same rows — that copy is the protection, this one drives the screens.
 * @param {string|null|undefined} memberName  the record's name (whose email it is, not who is typing it)
 * @returns {boolean}
 */
export function emailMayBeAnyDomain(memberName) {
    return !!memberName && teamMembers.some(t => t.name === memberName && isOtherStaff(t));
}

/**
 * WHAT IS WRONG WITH THIS ADDRESS FOR THIS RECORD, if anything — the ONE decision Settings and Operations both ask
 * (an outside review, 12 Dec 2026: each screen made it for itself, which is how two screens drift), and exactly what the
 * staffContact rule in firestore.rules accepts: no more than CONTACT_EMAIL_MAX characters, the shape `isValidEmail`
 * checks, and Chiltern's domain unless the record is an Other Staff login's (`emailMayBeAnyDomain`). Each screen words
 * the answer in its own voice; none decides it.
 * @param {string} v  the full address, as it would be saved
 * @param {string|null|undefined} memberName  whose record it is
 * @returns {'empty'|'too-long'|'invalid'|'not-chiltern'|null}  null when the record may hold it
 */
export function contactEmailProblem(v, memberName) {
    const e = typeof v === 'string' ? v.trim() : '';
    if (!e) return 'empty';
    if (e.length > CONTACT_EMAIL_MAX) return 'too-long';
    if (!isValidEmail(e)) return 'invalid';
    if (!emailMayBeAnyDomain(memberName) && !isChilternWorkEmail(e)) return 'not-chiltern';
    return null;
}

/**
 * The LOCAL PART of a work email — what a member types beside the `@chilternrailways.co.uk` suffix. Strips
 * ONLY our domain: stripping any `@…` would let the save complete a foreign address into a plausible wrong
 * Chiltern one, so a foreign domain stays visible for `isChilternWorkEmail` to refuse.
 * @param {string} v  a full address, or a local part already
 * @returns {string}
 */
export function workEmailLocalPart(v) {
    if (typeof v !== 'string') return '';
    const e = v.trim();
    const suffix = '@' + CONFIG.WORK_EMAIL_DOMAIN;
    return e.toLowerCase().endsWith(suffix) ? e.slice(0, -suffix.length) : e;
}

/**
 * The inverse: the full address to SAVE. Idempotent on our domain (safe after autofill), never rewrites a
 * foreign domain onto ours, and NOR AN ADDRESS WHOSE `@` WAS DELETED: text already ending in our domain is
 * returned as it is, for `isValidEmail` to refuse.
 * @param {string} v  a local part, or a full address already
 * @returns {string}  '' when there is nothing to save
 */
export function workEmailFrom(v) {
    if (typeof v !== 'string') return '';
    const e = v.trim();
    if (!e) return '';
    if (e.includes('@') || e.toLowerCase().endsWith(CONFIG.WORK_EMAIL_DOMAIN.toLowerCase())) return e;
    return e + '@' + CONFIG.WORK_EMAIL_DOMAIN;
}

/**
 * YYYY-MM-DD from local time components. Never toISOString().slice(0,10), which can give the previous day
 * behind UTC near midnight.
 * @param {Date} d
 * @returns {string}  e.g. "2026-03-18"
 */
// Small FIFO cache on date.getTime() (formatISO runs per cell and in the payday/bank-holiday loops); full, it
// drops the OLDEST entry. `_isoCache` is declared at the top to avoid the TDZ.
export function formatISO(d) {
    const k = d.getTime();
    const cached = _isoCache.get(k);
    if (cached) return cached;
    const iso = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    if (_isoCache.size >= _isoCacheMax) _isoCache.delete(_isoCache.keys().next().value);
    _isoCache.set(k, iso);
    return iso;
}

/**
 * Parse "YYYY-MM-DD" at LOCAL NOON — the inverse of formatISO(). Noon avoids the DST/BST off-by-one of `new
 * Date("YYYY-MM-DD")` (UTC midnight). Always use this rather than inlining `new Date(str + 'T12:00:00')`.
 * @param {string} dateStr  "YYYY-MM-DD"
 * @returns {Date}
 */
export function parseISODate(dateStr) {
    return new Date(dateStr + 'T12:00:00');
}

/**
 * True on a Sunday — uncontracted for all staff, so never AL or an absence.
 * @param {string} dateStr  YYYY-MM-DD
 * @returns {boolean}
 */
export function isSunday(dateStr) {
    return parseISODate(dateStr).getDay() === 0;
}

// Validate at load on localhost or ?debug=1 only — production skips the full scan for first paint.
if (typeof location !== 'undefined' &&
    (location.hostname === 'localhost' || location.hostname === '127.0.0.1' ||
     location.search.includes('debug'))) {
    validateRosterPatterns();
}

// Real payslip actuals live OUT of the repository (gitignored test-fixtures/payslip-actuals.local.js; see the
// .example.js) — the Pages mirror serves the repo root. Do not re-add real pay figures to any served file.
/**
 * The non-hidden teamMembers for a login grade list — shared by every login overlay.
 * @param {string} grade - 'CEA' | 'CES' | 'Dispatcher' | 'Management' | 'Other Staff'
 * @returns {typeof teamMembers}
 */
export function getMembersForGrade(grade) {
    if (!grade) return [];
    // ⚠️ Management deliberately does NOT filter on `hidden`: every ACTIVE manager row carries `hidden:
    // true`, so `!m.hidden` would empty the Management login group AND let "Disable accounts for leavers"
    // disable every manager (they would vanish from `activeMembers`). A manager/clerk LEAVER is offboarded by
    // removing their row (and their CONFIG.MANAGER_NAMES entry) — not by `hidden`.
    if (grade === 'Management') return teamMembers.filter(m => m.managerOnly);
    // Other Staff carry `hidden: true` for the same reason as managers, and are chosen the same way: by their flag.
    if (grade === 'Other Staff') return teamMembers.filter(isOtherStaff);
    return teamMembers.filter(m => m.role === grade && !m.hidden && !m.managerOnly);
}

/**
 * Everybody who can sign in, grade by grade in `CONFIG.GRADE_ORDER`. The ONE answer to "who has a login" —
 * the server's `activeMembers` and Operations' account list both read it; do not spell it out again.
 * @returns {typeof teamMembers}
 */
export function signInMembers() {
    return CONFIG.GRADE_ORDER.flatMap(getMembersForGrade);
}

/**
 * Is this row an "Other Staff" login (roster-member-data.js → `otherStaff`, owner, 23 Nov 2026)? Read through
 * here: the inferred row type does not know `m.otherStaff` until a row carries it.
 * @param {TeamMember|null|undefined} member  a teamMembers row
 * @returns {boolean}
 */
export function isOtherStaff(member) {
    return member?.otherStaff === true;
}

