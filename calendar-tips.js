// @ts-check
/**
 * calendar-tips.js — CARD_TIPS for the Calendar's `?` panel: Team Week View's help and colour key.
 *
 * Data, no DOM, in the shape `tips-lightbox.js` renders and `tips-content.test.mjs` pins.
 *
 * ── WHY THE SHARED PANEL (owner, 25 Nov 2026) ───────────────────────────────────────────────────
 *
 * Every other `?` in the app opens the one white Tips panel; Team Week View's was a see-through glass
 * sheet of its own, the last one after the Pay Calculator's moved across. "Aren't the rest of
 * the ? Help boxes with a white background now" — so this panel is that panel, and its `?` the shared
 * 24px button. The colour key's swatches keep their index.css classes; on white they take a visible edge.
 *
 * ── WHAT IS TIED TO WHAT ────────────────────────────────────────────────────────────────────────
 *
 * "within N minutes" is twice STALE_MONTH_MS (calendar-data-state.js), the worst case of the stale-month
 * re-read (a month read just after one check is released at the second), written from the constant so the
 * two cannot part. The swipe line
 * says "swipe or scroll" because it shows on every pointer: a trackpad swipes, a mouse scrolls.
 */

import { STALE_MONTH_MS } from './calendar-data-state.js';

/** The re-read's worst case, in minutes. */
const RE_READ_WITHIN_MIN = (2 * STALE_MONTH_MS) / 60_000;

export const CARD_TIPS = {
    'team-week': {
        title: 'Team Week View',
        sections: [
            {
                heading: 'Moving around',
                items: [
                    { icon: '↔️', html: 'If the week is wider than your screen, swipe or scroll the table sideways to see all 7 days' },
                    { icon: '📅', html: 'Select the <strong>arrows</strong> either side of the dates to move between weeks' },   // Satin's ‹ ›
                    { icon: '👥', html: 'Select <strong>CEA</strong>, <strong>CES</strong> or <strong>Dispatcher</strong> to switch grade (CEA: Customer Experience Ambassador · CES: Customer Experience Supervisor)' },
                    { icon: '📍', html: 'Select <strong>📍</strong>, or <strong>↩ Back to this week</strong> under the dates, to return to the current week' },
                ],
            },
            {
                heading: 'Who’s on with me',
                items: [
                    // The day's panel offers it for today to three weeks ahead and for Boxing Day however far off (`onWithOffered`),
                    // for the reader's own day or a colleague's ("Who’s on with Q. Example"), so it is "the shift", not "yours".
                    // The four forms are the four `togetherWords` says (team-overlap.js); calendar-team-onwith.test.mjs holds
                    // this line to them (panels audit O1, owner 16 Dec 2026).
                    { icon: '👥', html: '<strong>Who’s on with me</strong> (from a day’s panel, today to three weeks ahead, and Boxing Day) lists, by grade, colleagues whose shifts overlap the shift. <strong>until 15:00</strong> — they leave at 15:00; <strong>from 22:30</strong> — they arrive then; <strong>10:00–14:00</strong> — they are on for that part of the shift only; <strong>whole shift</strong> — on for all of it.' },
                ],
            },
            {
                heading: 'Colour key',
                items: [
                    {
                        icon: '🎨',
                        html: '<span class="team-info-key">'
                            + '<span class="team-info-key-item"><span class="tv-key-dot tv-key-dot--early"></span><span aria-hidden="true">☀️</span> Early</span>'
                            + '<span class="team-info-key-item"><span class="tv-key-dot tv-key-dot--late"></span><span aria-hidden="true">🌙</span> Late</span>'
                            + '<span class="team-info-key-item"><span class="tv-key-dot tv-key-dot--night"></span><span aria-hidden="true">🦉</span> Night</span>'
                            + '<span class="team-info-key-item"><span class="tv-key-dot tv-key-dot--al"></span><span aria-hidden="true">🏖️</span> Annual Leave</span>'
                            + '<span class="team-info-key-item"><span class="tv-key-dot tv-key-dot--rdw"></span><span aria-hidden="true">💼</span> Rest Day Working — overtime on a rest day</span>'
                            + '<span class="team-info-key-item"><span class="tv-key-dot tv-key-dot--spare"></span><span aria-hidden="true">📋</span> Spare — on standby, no shift given yet</span>'
                            + '<span class="team-info-key-item"><span class="tv-key-dot tv-key-dot--absent"></span><span aria-hidden="true">🪑</span> Absent</span>'
                            + '<span class="team-info-key-item"><span class="tv-key-dot tv-key-dot--other"></span><span aria-hidden="true">🏷️</span> Other — training, induction, an assessment, a team day, a meeting or union duty</span>'
                            // The grid draws a rest day as a plain "–" (getTeamCellDisplay), so the key shows that, not 🏠.
                            + '<span class="team-info-key-item"><span class="tv-key-dot tv-key-dot--rest"></span><span aria-hidden="true">–</span> Rest day</span>'
                            + '</span>',
                    },
                ],
            },
            {
                heading: 'When changes show',
                items: [
                    { icon: '🔄', html: `Shifts shown are each person’s base roster plus any recorded changes. A change saved on the Admin page shows here when the Calendar next opens, or within ${RE_READ_WITHIN_MIN} minutes while it stays open.` },
                ],
            },
        ],
    },
};
