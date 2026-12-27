// @ts-check
/**
 * settings-pay-data-card.js — the Settings page's Pay Calculator Data card: who is shown it, and what this device is
 * holding.
 *
 * "Saved in this browser only" is a warning about nothing until it says how much. `paycalc-inventory.js` answers it
 * here as it does for the backup card on the Pay page, so the two cannot disagree. It reports `n/a`: there is no wrong
 * amount of pay data, so this card can never be a to-do or delay "all set" (settings-status.js).
 */

import { teamMembers } from './roster-data.js';
import { payCalculatorPrices } from './pay-audience.js';
import { payslipsShownTo } from './paycalc-periods.js';
import { inventoryOf, inventorySummary, keysWithFigures } from './paycalc-inventory.js';
import { selectBackupKeys } from './paycalc-transfer.js';
import { pcPrefix, setPaycalcNamespace } from './paycalc-migrations.js';
import { lsGet, lsKeys } from './ls.js';
import { initCardCollapse } from './overlay.js';

/**
 * Does the Pay Calculator price this member: the Pay page's own rule. Nobody else is told anything about pay figures.
 * @param {string|null} name
 * @returns {boolean}
 */
export function seesPayData(name) {
    const me = teamMembers.find(m => m.name === name) ?? null;
    return payCalculatorPrices(me, { periods: payslipsShownTo(me) });
}

/**
 * Wire the card, or put it away for a member the Pay Calculator does not price.
 * @param {object} deps
 * @param {string|null} deps.member the signed-in member
 * @param {(id: string, state: import('./settings-status.js').CardState, chip?: string) => void} deps.reportSetting
 * @param {Record<string, { setOpen(open: boolean): void }>} deps.cardHandles the page's collapse handles; this card
 *   adds its own
 * @returns {boolean} whether this browser holds ANY of this member's figures
 */
export function initPayDataCard({ member, reportSetting, cardHandles }) {
    const shown = seesPayData(member);
    document.getElementById('payDataCard')?.toggleAttribute('hidden', !shown);   // its label follows (shared-cards.css, `.group-label:has(+ .card[hidden])`)
    if (!shown) { reportSetting('pay-data', 'n/a'); return false; }
    cardHandles['pay-data'] = initCardCollapse('payDataToggleHeader', 'payDataBody', 'payDataChevron');
    const line = document.getElementById('payDataInventory');
    try {
        // The keys are namespaced per member, and Settings never opens the pay calculator, where the namespace is
        // normally set. `lsKeys` returns an empty list on iOS's private-mode SecurityError.
        setPaycalcNamespace(member || undefined);
        // `selectBackupKeys` is the ONE selector: this member's prefix, minus the device-level flags, which would be
        // counted as pay data. EVERY kind it holds counts: pension history, settings or back pay alone would otherwise
        // read "None saved" and hide the Install card's copy-your-figures step from a member with figures to lose.
        const sum = inventorySummary(inventoryOf(keysWithFigures(selectBackupKeys(lsKeys(), pcPrefix()), pcPrefix(), lsGet), pcPrefix()));
        if (line) line.textContent = sum.any
            ? `${sum.line} — saved in this browser on this device`
            : 'No pay calculator history saved in this browser yet';
        reportSetting('pay-data', 'n/a', sum.chip);
        return sum.any;
    } catch (err) {
        console.warn('[payData] Inventory failed:', err);
        if (line) line.textContent = '';
        reportSetting('pay-data', 'n/a');
        return false;
    }
}
