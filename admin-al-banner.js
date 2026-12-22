// @ts-check
/**
 * admin-al-banner.js — the Annual Leave card's allowance banner and its header chip: taken, booked and
 * remaining for the year `admin-al-year.js` picks, what the allowance is made of, and whether it is the
 * clerks' figure at all (`#alBannerUnchecked`). Hidden — the banner AND the chip — when there is nothing
 * truthful to state.
 *
 * It decides nothing: the figures are `alPosition`'s and `balanceFace`'s (al-entitlement.js), the year
 * `alFigureYear`'s, and the line about the clerks' sheet `allowanceSheetLine`'s (al-allowance-state.js).
 * Every page handle and every reader that touches Firebase is handed in, as admin-booked-periods.js is, so
 * this module imports no Firebase.
 *
 * WHAT CALLS IT: `refreshLeaveViews` in admin-app.js, which redraws every view of the member's leave
 * together, and the AL card (admin-al.js), which is handed `update` as `updateALBanner`.
 */

import { formatISO } from './date-format.js';
import { alPosition, balanceFace, entitlementNote, boxingDayLieuIn } from './al-entitlement.js';
import { alFigureYear } from './admin-al-year.js';

/**
 * Build the banner's redraw over the page's handles.
 * @param {{ doc: Document, getMemberName: () => string|null, memberFor: (name: string) => any, getShiftDate: () => string,
 *           getPickerViewYear: () => number|null, hasAuthority: (name: string) => boolean,
 *           getOverrides: () => any[], leaveYearPanel: { refresh: () => void }|null|undefined,
 *           allowance: { state: () => 'loaded'|'checking'|'stale'|'unchecked', held: () => boolean,
 *                        sheetLine: (known: { state: 'loaded'|'checking'|'stale'|'unchecked', held: boolean, entitlement: number }) => string|null } }} deps
 *   `getMemberName`: the AL card's member, or null when the card is not on the page; `memberFor`: that member's
 *   roster row, leavers included (a lookup, never a list); `getShiftDate`: the
 *   Change a Shift week's date; `getPickerViewYear`: the year the AL range picker is SHOWING, or null until it
 *   crosses a year (admin-al-year.js); `leaveYearPanel`: refreshed at the same moment as the banner
 *   (admin-leave-year.js); `allowance`: the clerks' figures' state, whether a figure is held, and the line
 *   that says so (admin-override-store.js)
 * @returns {{ update: () => void }}
 */
export function createAlBanner({ doc, getMemberName, memberFor, getShiftDate, getPickerViewYear, hasAuthority, getOverrides, leaveYearPanel, allowance }) {
    /**
     * Refreshes the AL entitlement banner above the Annual Leave card: taken, booked and remaining
     * for the year `admin-al-year.js` picks. Hidden when there is nothing truthful to state.
     */
    function updateALBanner() {
        const banner      = /** @type {HTMLElement} */ (doc.getElementById('alBanner'));
        const remEl       = /** @type {HTMLElement} */ (doc.getElementById('alBannerRemaining'));
        const takenEl     = /** @type {HTMLElement} */ (doc.getElementById('alBannerTaken'));
        const bookedEl    = /** @type {HTMLElement} */ (doc.getElementById('alBannerBooked'));
        const entEl       = /** @type {HTMLElement} */ (doc.getElementById('alBannerEntitlement'));
        const warnEl      = /** @type {HTMLElement} */ (doc.getElementById('alBannerWarn'));
        const memberName  = getMemberName();
        if (memberName === null || !banner) return;
        leaveYearPanel?.refresh();   // the same moment as this banner, before any exit below

        /** Hide every figure this card states — the banner AND the header chip, or the previous
         *  member's leave left sits under the new member's name. ONE exit for every way to have nothing
         *  truthful to say. */
        const showNothing = () => {
            banner.hidden = true;
            const _hb = doc.getElementById('alHeaderBalance');
            if (_hb) _hb.hidden = true;
        };

        if (!memberName) { showNothing(); return; }

        const member      = memberFor(memberName);
        if (!member)      { showNothing(); return; }

        // Nor for a member whose overrides were never read: unread and no leave are the same empty slice.
        if (!hasAuthority(memberName)) { showNothing(); return; }

        // WHICH YEAR THESE FOUR FIGURES DESCRIBE — the precedence between the four places this page implies
        // one is `admin-al-year.js`, tested with no DOM.
        const alFrom  = /** @type {HTMLInputElement|null} */ (doc.getElementById('alFrom'));
        const yearStr = alFigureYear({ pickedFrom: alFrom?.value, pickerViewYear: getPickerViewYear(),
                                       shiftDate: getShiftDate(), today: new Date() });
        // The banner and the two save-time cap checks must answer ONE question the same way —
        // al-entitlement.js has the two rules.
        const { entitlement, taken, booked, remaining } = alPosition({
            overrides: getOverrides(),
            member,
            year: yearStr,
            todayStr: formatISO(new Date()),
        });

        // NO ENTITLEMENT ON RECORD → SHOW NO FIGURES: every number here derives from it. Both are
        // checked — they are null together — so the type checker can prove the arithmetic never sees one.
        if (entitlement === null || remaining === null) { showNothing(); return; }

        // OVER, NOT MINUS, as the Calendar's leave panel says it (`balanceFace`; owner decision): past
        // the allowance the figure loses its minus and its label says "Over" — "-3" reads as an error code.
        const face = balanceFace(remaining);
        remEl.textContent    = face.figure;
        const remLbl = doc.getElementById('alBannerLblRemaining');
        if (remLbl) remLbl.textContent = face.label;
        takenEl.textContent  = String(taken);
        bookedEl.textContent = String(booked);
        entEl.textContent    = String(entitlement);
        // …AND WHICH YEAR: a save keeps the picker on the year it booked.
        const entLbl = doc.getElementById('alBannerLblEntitlement');
        if (entLbl) entLbl.textContent = `${yearStr} allowance`;   // the Calendar's word for it

        // What the entitlement is made of, in ONE line shared with the Calendar's leave panel
        // (`entitlementNote`). Never `entitlement - 22`, which goes negative for a mid-year joiner.
        const breakdownEl = doc.getElementById('alBannerBreakdown');
        if (breakdownEl) {
            // A figure the latest read could not refresh is the sheet's as last checked, never its figure now (store header).
            const note = entitlementNote({ member, year: yearStr, overrides: getOverrides(), sheetLastChecked: allowance.state() !== 'loaded' });
            if (note) breakdownEl.textContent = note;
            breakdownEl.hidden = !note;
        }
        // …and whether it is the clerks' figure at all: unread, it is the app's own, said so; a refresh that failed
        // keeps the last known figure, said to be as last checked (al-allowance-state.js → `allowanceSheetLine`).
        // THAT FIGURE IS THE CLERKS': the sheet never holds a Boxing Day day in
        // lieu, so the line names the allowance WITHOUT it — `entitlement` less `boxingDayLieuIn`, as the leave
        // sheet's comparison takes it off — and the breakdown line above says what the day in lieu adds.
        const figuresEl = doc.getElementById('alBannerUnchecked');
        if (figuresEl) {
            const clerks = entitlement - boxingDayLieuIn(member, yearStr, getOverrides());
            const line = allowance.sheetLine({ state: allowance.state(), held: allowance.held(), entitlement: clerks });
            figuresEl.textContent = line ?? '';
            figuresEl.hidden = line === null;
        }

        banner.hidden = false;
        banner.classList.toggle('al-banner-warning', face.tone === 'none');
        banner.classList.toggle('al-banner-low',     face.tone === 'low');

        warnEl.hidden      = remaining > 0;
        // An allowance of NOUGHT (a joiner whose figure the clerks have not set yet) is not one that was used up.
        warnEl.textContent = remaining < 0 ? `${Math.abs(remaining)} over allowance`
            : entitlement === 0 ? `No allowance in ${yearStr}` : 'Allowance used up';

        // Show remaining balance on the collapsed card header so staff see it at a glance
        const headerBalEl = doc.getElementById('alHeaderBalance');
        const headerRemEl = doc.getElementById('alHeaderRemaining');
        if (headerBalEl && headerRemEl) {
            headerRemEl.textContent = face.figure;
            // "2026: 3 over", never "2026: -3 left" (`balanceFace`).
            const headerWordEl = doc.getElementById('alHeaderWord');
            if (headerWordEl) headerWordEl.textContent = face.short;
            // …AND WHICH YEAR: the banner's, which can be next year's in December. "2026: 12 left"
            // rather than "2026 AL left: 12", which wrapped the card's title onto two lines at 375px.
            const headerYearEl = doc.getElementById('alHeaderYear');
            if (headerYearEl) headerYearEl.textContent = yearStr;
            headerBalEl.hidden = false;
            // The shared .card-year-chip; .al-left-chip modifiers colour the low/none states.
            headerBalEl.className = 'card-year-chip al-left-chip'
                + (face.tone === 'none' ? ' balance-none' : face.tone === 'low' ? ' balance-low' : '');
        }
    }

    return { update: updateALBanner };
}
