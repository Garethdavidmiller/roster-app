// @ts-check
/**
 * newlink-data.js — FROZEN AT THE VOTE (Balanced V6, 8 Dec 2026). Do not edit by hand.
 *
 * Generated on 8 Dec 2026 (v28.42, commit 4107b7bbd) from the vote's pack by docs/links-26/tooling/newlink-data.mjs, with
 * today's link and the CEA rate as they stood then (docs/links-26/tooling/frozen-inputs.json). It is a record: nothing in the
 * app recomputes it, so a pay award or an edit to the live roster leaves it as it is. newlink-data.test.mjs pins its data by
 * digest; `node docs/links-26/tooling/newlink-data.mjs --check` still reproduces it byte for byte.
 *
 * The figures and sentences the New CEA Link page (newlink.html) presents: the three shortlisted proposals against today's
 * link, for six ways of working the roster, and what all three give and cost everyone — the same figures as the pack's
 * one-page sheet. The 26 weeks themselves are not here: the page draws them from link-designer-proposals.js. Nor is the
 * choice: the three are here A to Z; newlink-config.js → CHOSEN names the chosen one, and the page leads with it.
 *
 * PUBLIC, like every file in this repository: it holds the proposals' published figures and nothing about any person.
 */

/** @typedef {{ text: string, best: boolean }} Cell  one figure; `best`: the best of the three for that person, however small the lead */
/** @typedef {{ label: string, cells: Cell[] }} Row  cells in COLUMNS order */
/** @typedef {{ id: string, icon: string, chip: string, who: string, gist: string, rows: Row[] }} Persona */
/** @typedef {{ design: string|null, label: string, path: string, pages: number }} PackFile  path is under docs/links-26/ */
/** @typedef {{ design: string, better: string[], worse: string[] }} Differ  what one proposal does better, and worse, than the other two */

/** @template T @param {T} o @returns {T} */
function deepFreeze(o) {
    for (const v of Object.values(/** @type {object} */ (o))) if (v && typeof v === 'object') deepFreeze(v);
    return Object.freeze(o);
}

/** The figure columns, in order: today's link, then the three proposals A to Z. */
export const COLUMNS = deepFreeze(["Today", "Balanced V6", "Level Crossing", "Middle Ground"]);

/** What all three proposals give everyone, against today. */
export const GAINS = deepFreeze([
    "The same 35-hour week, so the same basic pay.",
    "12\u00a0to\u00a014 full weekends off a year, Saturday and Sunday (today\u00a010).",
    "At most 5 days at work in a row, not counting cover weeks (today\u00a07). If a cover week falls badly, 6\u00a0to\u00a010 (today\u00a09): 10 on Balanced\u00a0V6.",
    "Every closing shift (the one that works until the station closes) 15 minutes to an hour shorter than today’s.",
    "At least 14h\u00a020m off between shifts, not counting cover weeks (today\u00a012h\u00a030m).",
    "No avoidable fatigue warnings, not counting cover weeks (today\u00a04)."
]);

/** What all three proposals cost everyone, against today. */
export const COSTS = deepFreeze([
    "42 finishes a year at 23:00 or later (today\u00a039).",
    "Longer runs of earlies, or of lates: 3\u00a0to\u00a05 weeks in a row at most, or 5\u00a0to\u00a07 if a cover week falls badly (today\u00a02, or 3).",
    "Two more Saturdays at work a year (28, today\u00a026).",
    "Fewer earlies that finish before 14:00: 12\u00a0to\u00a020\u00a0a\u00a0year (today\u00a026).",
    "New shift times to learn: 8 on Balanced\u00a0V6, 6 on the other two (today has 18 shift times in all)."
]);

/**
 * @type {ReadonlyArray<Differ>} Where the three differ: what each does better, and worse, than BOTH of the other two by more than
 * 5% — the at-a-glance sheet's points, by its rule (edge-cost.mjs), in the page's words. A to Z.
 */
export const DIFFERS = deepFreeze([
    {
        "design": "Balanced V6",
        "better": [
            "The shortest runs of earlies, or of lates: 3 weeks in a row at most, or 5 if a cover week falls badly (today\u00a02, or 3).",
            "The most breaks of three or four rest days: about 6\u00a0a\u00a0year (today\u00a013).",
            "Five people on duty when the station opens on a Saturday, where the other two have four, as today.",
            "The fewest Sunday overtime shifts lost to your longest break: 1 in the 30 days off that 14 days’ leave buys, where the other two lose 2 (today\u00a02)."
        ],
        "worse": [
            "The fewest weeks with the same shift every weekday and no mix of earlies and lates: 7 of its 21 weeks of set shifts, or 14\u00a0a\u00a0year (the other two 36, today\u00a018). The only one with weeks that mix the two.",
            "The biggest change of start time from one week to the next: 4h\u00a008m on average (today\u00a04h\u00a000m).",
            "The most single rest days (a day off on its own): 22\u00a0a\u00a0year (today\u00a010).",
            "The fewest full weekends off: 12\u00a0a\u00a0year (today\u00a010).",
            "If a cover week falls badly, the most avoidable fatigue warnings (4, today\u00a05) and the most days at work in a row (10, today\u00a09).",
            "On weekdays, the number of staff on duty through the day matches how busy the trains are less closely than on the other two, though more closely than today."
        ]
    },
    {
        "design": "Level Crossing",
        "better": [
            "However a cover week falls: no avoidable fatigue warnings, never more than 55 hours in any seven days, and the fewest days at work in a row (6 at most, today\u00a09).",
            "The smallest change of start time from one week to the next: 1h\u00a034m on average (today\u00a04h\u00a000m).",
            "The fewest single rest days (a day off on its own): 10\u00a0a\u00a0year, as today.",
            "The most 06:20 starts, when the station opens: 58\u00a0a\u00a0year (today\u00a062), for those who like them.",
            "Five people on duty when the station opens on every weekday, Monday to Friday, where the other two have four, as today."
        ],
        "worse": ["The fewest breaks of three or four rest days: about 2\u00a0a\u00a0year (today\u00a013)."]
    },
    {
        "design": "Middle Ground",
        "better": [
            "The only one with no shift longer than 8h\u00a030m, on any day. Every closing shift is 8h\u00a010m.",
            "On Saturdays, the number of staff on duty through the day best matches how busy the trains are."
        ],
        "worse": [
            "The fewest earlies finishing before 14:00: 12\u00a0a\u00a0year (today\u00a026).",
            "Four people on duty when the station opens, every day, where Balanced\u00a0V6 has five on Saturdays and Level\u00a0Crossing five on weekdays (today four, and three on a Sunday).",
            "The least pay for working your share of Sundays: about £350\u00a0a\u00a0year less than today, before tax."
        ]
    }
]);

/** The rule the points above follow, and what their number does not mean — said beneath them on the page. */
export const DIFFER_RULE = "The main differences are listed. Each is clear: more than 5% better, or worse, than both of the others. The number of points is not a score: one point may matter more to you than several.";

/** @type {ReadonlyArray<Persona>} What each proposal means for six ways of working the roster — the sheet's bands. */
export const PERSONAS = deepFreeze([
    {
        "id": "earlies",
        "icon": "☀️",
        "chip": "Prefer earlies",
        "who": "…prefer earlies",
        "gist": "Fewer, longer earlies on all three, in longer runs; Balanced\u00a0V6’s runs are the shortest of the three.",
        "rows": [
            {
                "label": "Earlies a year",
                "cells": [
                    { "text": "88", "best": false },
                    { "text": "84", "best": false },
                    { "text": "84", "best": false },
                    { "text": "84", "best": false }
                ]
            },
            {
                "label": "Starting at 06:20, when the station opens, a year",
                "cells": [
                    { "text": "62", "best": false },
                    { "text": "50", "best": false },
                    { "text": "58", "best": true },
                    { "text": "48", "best": false }
                ]
            },
            {
                "label": "Average early",
                "cells": [
                    { "text": "7h\u00a059m", "best": false },
                    { "text": "8h\u00a006m", "best": true },
                    { "text": "8h\u00a007m", "best": false },
                    { "text": "8h\u00a009m", "best": false }
                ]
            },
            {
                "label": "Earlies over 8h\u00a030m, a year",
                "cells": [
                    { "text": "0", "best": false },
                    { "text": "2", "best": false },
                    { "text": "0", "best": true },
                    { "text": "0", "best": true }
                ]
            },
            {
                "label": "Earlies finishing before 14:00 (at 13:35 or 13:45), a year",
                "cells": [
                    { "text": "26", "best": false },
                    { "text": "20", "best": true },
                    { "text": "20", "best": true },
                    { "text": "12", "best": false }
                ]
            },
            {
                "label": "Weeks of earlies, or of lates, in a row",
                "cells": [
                    { "text": "2, up to\u00a03", "best": false },
                    { "text": "3, up to\u00a05", "best": false },
                    { "text": "5, up to\u00a07", "best": false },
                    { "text": "5, up to\u00a07", "best": false }
                ]
            }
        ]
    },
    {
        "id": "lates",
        "icon": "🌙",
        "chip": "Prefer lates",
        "who": "…prefer lates",
        "gist": "More lates on all three, in longer runs, and every closing shift shorter, the weekday one by half an hour.",
        "rows": [
            {
                "label": "Lates a year",
                "cells": [
                    { "text": "88", "best": false },
                    { "text": "94", "best": false },
                    { "text": "94", "best": false },
                    { "text": "94", "best": false }
                ]
            },
            {
                "label": "Average late, closing shifts included",
                "cells": [
                    { "text": "8h\u00a029m", "best": false },
                    { "text": "8h\u00a024m", "best": false },
                    { "text": "8h\u00a023m", "best": false },
                    { "text": "8h\u00a021m", "best": true }
                ]
            },
            {
                "label": "Longest closing shift, weekday",
                "cells": [
                    { "text": "8h\u00a040m", "best": false },
                    { "text": "8h\u00a010m", "best": false },
                    { "text": "8h\u00a010m", "best": false },
                    { "text": "8h\u00a010m", "best": false }
                ]
            },
            {
                "label": "Finishing at 23:00 or later, any day, a year",
                "cells": [
                    { "text": "39", "best": false },
                    { "text": "42", "best": false },
                    { "text": "42", "best": false },
                    { "text": "42", "best": false }
                ]
            }
        ]
    },
    {
        "id": "swap",
        "icon": "🤝",
        "chip": "Swap for overtime",
        "who": "…swap earlies for lates, for the overtime",
        "gist": "Swapping the shortest earlies brings less overtime than today on all three. Balanced\u00a0V6 keeps the most from its 13:35 and 13:45 finishes, Middle\u00a0Ground the least. Other swaps may still add paid time.",
        "rows": [
            {
                "label": "A late against an early, same day, on average",
                "cells": [
                    { "text": "32\u00a0min longer", "best": false },
                    { "text": "17\u00a0min longer", "best": false },
                    { "text": "16\u00a0min longer", "best": false },
                    { "text": "12\u00a0min longer", "best": false }
                ]
            },
            {
                "label": "Each 13:35 or 13:45 early swapped for the day’s longest late, a year",
                "cells": [
                    { "text": "+34h\u00a040m", "best": false },
                    { "text": "+23h\u00a020m", "best": false },
                    { "text": "+21h\u00a040m", "best": false },
                    { "text": "+13h\u00a000m", "best": false }
                ]
            },
            {
                "label": "That overtime a year, before tax, at time and a quarter",
                "cells": [
                    { "text": "about £930", "best": false },
                    { "text": "about £630", "best": false },
                    { "text": "about £580", "best": false },
                    { "text": "about £350", "best": false }
                ]
            }
        ]
    },
    {
        "id": "sundays",
        "icon": "📆",
        "chip": "Work Sundays",
        "who": "…work your share of Sundays and no other overtime",
        "gist": "About £200 to £350\u00a0a\u00a0year less on all three, before tax: two more Saturdays at time and a quarter, but fewer, shorter Sundays.",
        "rows": [
            {
                "label": "Sundays a year, at time and a half",
                "cells": [
                    { "text": "21", "best": false },
                    { "text": "20", "best": false },
                    { "text": "20", "best": false },
                    { "text": "20", "best": false }
                ]
            },
            {
                "label": "Sunday hours a year",
                "cells": [
                    { "text": "177", "best": false },
                    { "text": "167", "best": false },
                    { "text": "167", "best": false },
                    { "text": "164", "best": false }
                ]
            },
            {
                "label": "Premium and overtime pay a year, against today",
                "cells": [
                    { "text": "—", "best": false },
                    { "text": "about £200\u00a0less", "best": false },
                    { "text": "about £200\u00a0less", "best": false },
                    { "text": "about £350\u00a0less", "best": false }
                ]
            }
        ]
    },
    {
        "id": "no-overtime",
        "icon": "🏠",
        "chip": "No overtime",
        "who": "…work no overtime at all",
        "gist": "A little better off on all three — about £90 to £140\u00a0a\u00a0year, before tax, from two more Saturdays at time and a quarter.",
        "rows": [
            {
                "label": "Saturday hours a year, at time and a quarter",
                "cells": [
                    { "text": "213", "best": false },
                    { "text": "238", "best": false },
                    { "text": "237", "best": false },
                    { "text": "231", "best": false }
                ]
            },
            {
                "label": "Premium pay a year, against today",
                "cells": [
                    { "text": "—", "best": false },
                    { "text": "about £140\u00a0more", "best": false },
                    { "text": "about £130\u00a0more", "best": false },
                    { "text": "about £90\u00a0more", "best": false }
                ]
            }
        ]
    },
    {
        "id": "leave",
        "icon": "🏖️",
        "chip": "Save leave",
        "who": "…save your leave for long breaks",
        "gist": "All three keep today’s leave: 14 days’ leave still buys four full weeks off, Sunday to Saturday, or up to 30 days off in a row. Each has fewer three- and four-day breaks than today; Balanced\u00a0V6 has the most of the three, and also 22 single rest days (a day off on its own) a year where today has 10.",
        "rows": [
            {
                "label": "Leave for four full weeks off, Sunday to Saturday",
                "cells": [
                    { "text": "14 days", "best": false },
                    { "text": "14 days", "best": false },
                    { "text": "14 days", "best": false },
                    { "text": "14 days", "best": false }
                ]
            },
            {
                "label": "Days off in a row from 14 days’ leave, at best",
                "cells": [
                    { "text": "30", "best": false },
                    { "text": "30", "best": false },
                    { "text": "30", "best": false },
                    { "text": "30", "best": false }
                ]
            },
            {
                "label": "Rest-day breaks of three or four days, a year",
                "cells": [
                    { "text": "about 13", "best": false },
                    { "text": "about 6", "best": true },
                    { "text": "about 2", "best": false },
                    { "text": "about 4", "best": false }
                ]
            }
        ]
    }
]);

/** How the figures are worked out. */
export const NOTES = deepFreeze([
    "Every figure is worked out from the rotas by the app’s own tooling. None is typed in.",
    "Each figure is for one person over a year, and leaves out cover weeks unless it says “up to” or “if a cover week falls badly”. Earlies and lates are counted Monday to Saturday, as Sunday is overtime. An early starts before 11:00, a late at 11:00 or after.",
    "Pounds are before tax, at the CEA rate of £21.49 an hour. The Sunday figure is rounded to £50, the others to £10. To estimate your own payslip, use the Pay Calculator.",
    "A swap means swapping your early for a colleague’s late on the same day. The swap figures assume a partner for every swap, and the extra time paid at time and a quarter (“Overtime 1.25” on a payslip): the most those particular swaps could make, not a forecast.",
    "Bold green marks the best of the three for that person. The swap rows are not marked: which proposal suits a swapper depends on which swaps they make. Nor are the no-overtime rows: the three are within one Saturday shift’s hours a year. Nor are the Sunday rows: where a proposal pays a Sunday worker more, it is for more weekend hours at work, which suits one person and not another. Nor are the runs of earlies or lates, or the finishes at 23:00 or later: some prefer more of them, some fewer.",
    "“Up to” is the worst place a cover week’s four shifts could fall, with its Sunday worked as overtime too. Fatigue warnings follow the Office of Rail and Road’s good-practice list, and are never a pass or a fail. They leave out the two that every link has: starts before 07:00, and shifts that change from one week to the next."
]);

/** @type {ReadonlyArray<PackFile>} The pack's colleague files. */
export const PACK = deepFreeze([
    {
        "design": "Balanced V6",
        "label": "The presentation",
        "path": "presentations/Balanced-V6-for-colleagues.pdf",
        "pages": 15
    },
    {
        "design": "Balanced V6",
        "label": "The proposal sheet — every week on page 3",
        "path": "30-days-off/balanced/Balanced-V6-MB-26-V6-1818a1c2.pdf",
        "pages": 8
    },
    {
        "design": "Level Crossing",
        "label": "The presentation",
        "path": "presentations/Level-Crossing-for-colleagues.pdf",
        "pages": 15
    },
    {
        "design": "Level Crossing",
        "label": "The proposal sheet — every week on page 3",
        "path": "30-days-off/Level-Crossing-LC-26-T10-32241e32.pdf",
        "pages": 8
    },
    {
        "design": "Middle Ground",
        "label": "The presentation",
        "path": "presentations/Middle-Ground-for-colleagues.pdf",
        "pages": 15
    },
    {
        "design": "Middle Ground",
        "label": "The proposal sheet — every week on page 3",
        "path": "30-days-off/Middle-Ground-MG-26-T8-20668ac9.pdf",
        "pages": 8
    },
    {
        "design": null,
        "label": "The shortlist at a glance — all three beside today, on one page",
        "path": "links-26-shortlist-at-a-glance.pdf",
        "pages": 1
    },
    {
        "design": null,
        "label": "The rules every proposal is judged against",
        "path": "links-26-rules.pdf",
        "pages": 2
    }
]);
