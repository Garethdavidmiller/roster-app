// @ts-check
/**
 * admin-al-banner.js — the Annual Leave card's allowance banner and its header chip: taken, booked and remaining for
 * the year `admin-al-year.js` picks, what the allowance is made of, and whether it is the clerks' figure at all.
 * Banner and chip are both hidden when there is nothing truthful to state.
 *
 * It decides nothing: the figures come from al-entitlement.js, the year from `alFigureYear`, the line about the
 * clerks' sheet from al-allowance-state.js. Page handles and Firebase readers are handed in, so this module imports
 * no Firebase.
 *
 * Called by `refreshLeaveViews` (admin-app.js), which redraws every view of the member's leave together, and by the
 * AL card (admin-al.js).
 */

import { formatISO, londonNow } from './date-format.js';
import { alPosition, balanceFace, entitlementNote, boxingDayLieuIn } from './al-entitlement.js';
import { alFigureYear } from './admin-al-year.js';

/**
 * Build the banner's redraw over the page's handles.
 * @param {{ doc: Document, getMemberName: () => string|null, memberFor: (name: string) => any, getShiftDate: () => string,
 *           getPickerViewYear: () => number|null, hasAuthority: (name: string) => boolean,
 *           getOverrides: () => any[], leaveYearPanel: { refresh: () => void }|null|undefined,
 *           allowance: { state: () => 'loaded'|'checking'|'stale'|'unchecked', held: () => boolean,
 *                        sheetLine: (known: { state: 'loaded'|'checking'|'stale'|'unchecked', held: boolean, entitlement: number }) => string|null } }} deps
 *   `getMemberName`: null when the card is not on the page; `memberFor`: that member's roster row, leavers included;
 *   `getShiftDate`: the Change a Shift week's date; `getPickerViewYear`: the year the AL range picker SHOWS, null
 *   until it crosses a year (admin-al-year.js); `leaveYearPanel`: admin-leave-year.js; `allowance`: the clerks'
 *   figures' state (admin-override-store.js)
 * @returns {{ update: () => void }}
 */
export function createAlBanner({ doc, getMemberName, memberFor, getShiftDate, getPickerViewYear, hasAuthority, getOverrides, leaveYearPanel, allowance }) {
    /** Redraw the banner and the header chip. */
    function updateALBanner() {
        const banner      = /** @type {HTMLElement} */ (doc.getElementById('alBanner'));
        const remEl       = /** @type {HTMLElement} */ (doc.getElementById('alBannerRemaining'));
        const takenEl     = /** @type {HTMLElement} */ (doc.getElementById('alBannerTaken'));
        const bookedEl    = /** @type {HTMLElement} */ (doc.getElementById('alBannerBooked'));
        const entEl       = /** @type {HTMLElement} */ (doc.getElementById('alBannerEntitlement'));
        const warnEl      = /** @type {HTMLElement} */ (doc.getElementById('alBannerWarn'));
        const memberName  = getMemberName();
        if (memberName === null || !banner) return;
        leaveYearPanel?.refresh();   // before any exit below

        /** The ONE exit for having nothing truthful to say. It hides the chip too, or the previous member's leave left
         *  sits under the new member's name. */
        const showNothing = () => {
            banner.hidden = true;
            const _hb = doc.getElementById('alHeaderBalance');
            if (_hb) _hb.hidden = true;
        };

        if (!memberName) { showNothing(); return; }

        const member      = memberFor(memberName);
        if (!member)      { showNothing(); return; }

        // Overrides never read look exactly like no leave.
        if (!hasAuthority(memberName)) { showNothing(); return; }

        const alFrom  = /** @type {HTMLInputElement|null} */ (doc.getElementById('alFrom'));
        const yearStr = alFigureYear({ pickedFrom: alFrom?.value, pickerViewYear: getPickerViewYear(),
                                       shiftDate: getShiftDate(), today: londonNow() });
        // One answer for this banner and the two save-time cap checks (al-entitlement.js).
        const { entitlement, taken, booked, remaining } = alPosition({
            overrides: getOverrides(),
            member,
            year: yearStr,
            todayStr: formatISO(londonNow()),
        });

        // No entitlement on record: show no figures, since every one derives from it. The two are null together; both
        // are tested so the type checker can prove it.
        if (entitlement === null || remaining === null) { showNothing(); return; }

        // Owner decision: past the allowance it reads "3 Over", never "-3", which looks like an error code.
        const face = balanceFace(remaining);
        remEl.textContent    = face.figure;
        const remLbl = doc.getElementById('alBannerLblRemaining');
        if (remLbl) remLbl.textContent = face.label;
        takenEl.textContent  = String(taken);
        bookedEl.textContent = String(booked);
        entEl.textContent    = String(entitlement);
        // Name the year: after a save the picker stays on the year it booked.
        const entLbl = doc.getElementById('alBannerLblEntitlement');
        if (entLbl) entLbl.textContent = `${yearStr} allowance`;   // the Calendar's word for it

        // One line shared with the Calendar's leave panel. Never `entitlement - 22`: negative for a mid-year joiner.
        const breakdownEl = doc.getElementById('alBannerBreakdown');
        if (breakdownEl) {
            // A figure the latest read could not refresh is said to be as last checked.
            const note = entitlementNote({ member, year: yearStr, overrides: getOverrides(), sheetLastChecked: allowance.state() !== 'loaded' });
            if (note) breakdownEl.textContent = note;
            breakdownEl.hidden = !note;
        }
        // Whether it is the clerks' figure at all, and if so as last checked (`allowanceSheetLine`). Their sheet
        // never holds a Boxing Day day in lieu, so this line names the allowance WITHOUT it; the breakdown above says
        // what it adds.
        const figuresEl = doc.getElementById('alBannerUnchecked');
        if (figuresEl) {
            const clerks = entitlement - boxingDayLieuIn(member, yearStr, getOverrides());
            const line = allowance.sheetLine({ state: allowance.state(), held: allowance.held(), entitlement: clerks });
            figuresEl.textContent = line ?? '';
            figuresEl.dataset.tone = allowance.state() === 'checking' ? 'plain' : 'check';   // orange only once the check has failed
            figuresEl.hidden = line === null;
        }

        banner.hidden = false;
        banner.classList.toggle('al-banner-warning', face.tone === 'none');
        banner.classList.toggle('al-banner-low',     face.tone === 'low');

        warnEl.hidden      = remaining > 0;
        // An allowance of nought (a joiner whose figure is not set yet) was not used up.
        warnEl.textContent = remaining < 0 ? `${Math.abs(remaining)} over allowance`
            : entitlement === 0 ? `No allowance in ${yearStr}` : 'Allowance used up';

        // The balance on the collapsed card's header.
        const headerBalEl = doc.getElementById('alHeaderBalance');
        const headerRemEl = doc.getElementById('alHeaderRemaining');
        if (headerBalEl && headerRemEl) {
            headerRemEl.textContent = face.figure;
            const headerWordEl = doc.getElementById('alHeaderWord');
            if (headerWordEl) headerWordEl.textContent = face.short;
            // Name the year: it can be next year's in December. Short, or the card's title wraps at 375px.
            const headerYearEl = doc.getElementById('alHeaderYear');
            if (headerYearEl) headerYearEl.textContent = yearStr;
            headerBalEl.hidden = false;
            headerBalEl.className = 'card-year-chip al-left-chip'
                + (face.tone === 'none' ? ' balance-none' : face.tone === 'low' ? ' balance-low' : '');
        }
    }

    return { update: updateALBanner };
}
