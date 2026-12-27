// @ts-check
/**
 * calendar-redraw.js — WHEN THE CALENDAR PAGE MAY DRAW, AND WHAT ITS NEXT DRAW OWES: how far start-up has got, the
 * ONE wait for a swipe to finish, the repaint and name change that wait behind it, and the keyboard focus owed to
 * the next grid. A new thing that has to wait for the gesture joins the one wait; it does not get a timer of its
 * own.
 *
 * Does NOT own: drawing (`renderCalendar`, calendar-team-view.js), whether a gesture is live (calendar-swipe.js),
 * saving the chosen name (calendar-member.js), or what a month is known to be. Handed those, it decides only WHEN,
 * and WHERE.
 *
 * ── FOUR RULES ──
 * 1. NEVER WHILE A GESTURE IS LIVE. A draw replaces `#calendarDisplay`, and the swipe's three panels live in it:
 *    the commit would animate dead nodes and the grid freeze on the OLD month while the title, the legend and the
 *    saved month moved on. So it waits for the WHOLE gesture, pointerdown to the end of the commit's cooldown,
 *    asking again at every tick, because a new gesture can begin before it.
 * 2. ONE WAIT, AND WHAT IS OWED IS SETTLED TOGETHER. A name change and a held repaint are one draw, of the new
 *    name: two timers would show the old name's month under the new name. A name change is never dropped, only
 *    held: the picker has already moved.
 * 3. THE SURFACE IS ASKED WHEN THE WORK RUNS, not when it was asked for. Team View can open while a draw is held,
 *    and a Calendar draw would then paint into the display it is using. That draw is dropped (leaving Team View
 *    draws the Calendar afresh); the name is still saved.
 *    Team View has no swipe, but a redraw under a PRESS takes the pressed control away before its click: it waits too.
 * 4. NOTHING IS REPAINTED BEFORE THE WORKSPACE EXISTS. The first grant builds it, and draws it.
 *
 * ── START-UP IS A SEQUENCE ──
 * - shell: the header, drawer, About, document viewers and lock slot are wired. A Calendar that stays locked stays
 *   here.
 * - workspace: the first grant is building it (the name picker, the first read, the first draw).
 * - surface: the boot has drawn the Calendar or Team View, so the "usable" timing may measure and the swipe is
 *   wired.
 * Forward only. A re-lock hides the workspace, it does not unbuild it: a re-grant repaints, the first grant builds.
 *
 * No imports and no DOM: everything is handed in, so it loads in Node and is tested with the test's own clock.
 */

/**
 * How often a held job asks whether the gesture has finished. Short: a name just picked must not feel as if it did
 * not take.
 */
export const GESTURE_POLL_MS = 60;

export const START_STAGES = Object.freeze(/** @type {const} */ (['shell', 'workspace', 'surface']));

/** @typedef {'shell'|'workspace'|'surface'} StartStage */
/**
 * Why a background repaint was asked for.
 * @typedef {'first-load'|'month-read'|'date-turned'|'access-returned'} RepaintWhy
 */

/**
 * @param {object} deps
 * @param {() => boolean} deps.gestureLive calendar-swipe.js → `isSwipeGestureActive`
 * @param {() => boolean} deps.teamViewOn is Team View the surface on screen?
 * @param {() => boolean} [deps.teamPressed] calendar-team-view.js → `isPressed`
 * @param {() => void} deps.drawCalendar draw the month (it replaces the grid)
 * @param {() => void} deps.drawTeam redraw Team View's week from what is held
 * @param {() => void} deps.saveName save the picker's CURRENT selection, read live, so a second pick during the
 *   wait is the one saved
 * @param {() => void} deps.nameApplied runs last, once the new name is saved and drawn
 * @param {(fn: () => void, ms: number) => any} [deps.setTimer]
 */
export function createRedrawScheduler({ gestureLive, teamViewOn, teamPressed = () => false, drawCalendar, drawTeam, saveName, nameApplied,
                                        setTimer = (fn, ms) => setTimeout(fn, ms) }) {
    let stage = 0;
    /** The background repaints held, by reason. @type {Set<RepaintWhy>} */
    const held = new Set();
    let nameHeld = false;
    let teamHeld = false;     // a Team View redraw, waiting for the press on it
    let waiting = false;      // ONE poll, however much is held (rule 2)
    let focusOwed = false;
    /** The day whose cell had focus when a BACKGROUND draw began. @type {string|null} */
    let keptDay = null;
    /** A draw nobody pressed for is running. */
    let inBackground = false;

    /** @param {StartStage} name @returns {number} */
    const indexOf = (name) => {
        const i = START_STAGES.indexOf(name);
        if (i < 0) throw new Error(`calendar-redraw: no start-up stage called "${name}"`);
        return i;
    };

    /** Everything owed, in one go (rule 2), on the surface live NOW (rule 3). */
    function settle() {
        const name = nameHeld, repaint = held.size > 0, team = teamHeld;
        nameHeld = teamHeld = false;
        held.clear();
        if (team && teamViewOn()) drawTeam();                       // left meanwhile: the Calendar was drawn afresh
        if (name) saveName();                                       // whichever surface is on screen
        if ((name || repaint) && !teamViewOn()) {                   // ONE draw for both; none into Team View
            // A repaint alone is nobody's press, so the reader keeps their day. A new name's draw is the picker's,
            // as a press is.
            const was = inBackground;
            inBackground = !name;
            try { drawCalendar(); } finally { inBackground = was; }
        }
        if (name) nameApplied();
    }

    /** Ask again in a moment. A tick that finds a gesture live, the same or a new one, waits on. */
    function wait() {
        if (waiting) return;
        waiting = true;
        setTimer(() => { waiting = false; if (gestureLive() || (teamHeld && teamPressed())) wait(); else settle(); }, GESTURE_POLL_MS);
    }

    return {
        /**
         * Move start-up on to `name`. Forward only.
         * @param {StartStage} name
         * @returns {boolean} whether this call moved it
         */
        reach(name) {
            const i = indexOf(name);
            if (i <= stage) return false;
            stage = i;
            return true;
        },

        /** @param {StartStage} name @returns {boolean} whether start-up has got at least this far */
        reached(name) { return stage >= indexOf(name); },

        /**
         * A BACKGROUND repaint of whichever surface is live. Nobody pressed anything, so it may not interrupt a
         * gesture (rule 1). Team View is redrawn at once, or once the press on it is over: its redraw keeps focus and
         * scroll.
         * @param {RepaintWhy} why
         * @returns {'too-early'|'team'|'drawn'|'held'}
         */
        repaint(why) {
            if (stage < indexOf('workspace')) return 'too-early';   // rule 4
            if (teamViewOn()) {
                if (teamPressed()) { teamHeld = true; wait(); return 'held'; }
                drawTeam();
                return 'team';
            }
            held.add(why);
            if (gestureLive()) { wait(); return 'held'; }
            settle();
            return 'drawn';
        },

        /**
         * The picker's selection changed: applied now, or once the gesture has finished.
         * @returns {'applied'|'held'}
         */
        nameChanged() {
            nameHeld = true;
            if (gestureLive()) { wait(); return 'held'; }
            settle();
            return 'applied';
        },

        /**
         * KEYBOARD FOCUS ACROSS A DRAW. Replacing the grid drops focus to <body>, where the arrow keys change the
         * MONTH, not the day. So a draw that replaces a focused day cell gives focus to a cell of the new grid;
         * when the new panel has no day cells ("Checking this month", the failure panel) the focus is OWED to the
         * grid that follows, as long as it is still nowhere.
         * WHICH CELL. A BACKGROUND draw gives it back to the SAME DAY, as nobody pressed anything. A draw somebody
         * pressed for (PageDown, T, a button, a swipe) takes the grid's anchor: T means today, even in the same
         * month. The debt keeps its day through a background panel; a pressed draw drops it. Never stolen from a
         * control, a lightbox or the picker.
         * Asked BEFORE the grid is replaced.
         * @param {{ onCell: boolean, nowhere: boolean, day?: string|null }} at on a day cell; on <body> or nothing;
         *   which day (its `data-detail-day`)
         * @returns {boolean} whether the grid about to be drawn should take focus
         */
        focusWanted({ onCell, nowhere, day = null }) {
            const wanted = onCell || (focusOwed && nowhere);
            if (!wanted || !inBackground) keptDay = null;     // a press, or nothing to give: the anchor
            else if (onCell) keptDay = day;                   // a repaint under the reader: this day
            return wanted;                                     // (owed and nowhere: the day it was owed from)
        },

        /**
         * The day the grid being drawn should give focus to, or null for its anchor. Asked between `focusWanted`
         * and `focusSettled`; a day the new grid lacks is the caller's to fall back from (`rovingCellFor`).
         * @returns {string|null}
         */
        focusDay() { return keptDay; },

        /**
         * Told AFTER the draw: what `focusWanted` answered, and whether a cell was there to take it.
         * @param {boolean} wanted @param {boolean} given
         */
        focusSettled(wanted, given) {
            focusOwed = wanted && !given;
            if (!focusOwed) keptDay = null;
        },

        /**
         * What the next draw owes.
         * @returns {{ name: boolean, repaint: RepaintWhy[], focus: boolean, focusDay: string|null, stage: StartStage }}
         */
        owed() { return { name: nameHeld, repaint: [...held], focus: focusOwed, focusDay: keptDay, stage: START_STAGES[stage] }; },
    };
}
