// @ts-check
/**
 * paycalc-money-banner.js — the two opt-in money banners on the result card.
 *
 * Owns: what the back-pay and Holiday Pay Premium banners SAY, their three states (the sum is included · it is
 * available and NOT included · nothing to say), and their controls (`wireBannerTicks`). Also the green-note
 * slot's "Coming up" rows (`paintComing`) and every link between the premium, back-pay and Year to Date cards.
 * Does NOT own: the amounts (paycalc-backpay.js / paycalc-hpp.js), whether the lump is added to the estimate
 * (`takeHomeInputs`, paycalc-calc.js — the rule the ticks feed), or which rows show (paycalc-lumps-coming.js).
 *
 * **The invariant: a banner may only say "Includes" when the sum is actually in the figure above it.** The two
 * states differ by hundreds of pounds and a member cannot see the difference, so the word and the tick must be
 * the same fact.
 *
 * **A figure that is not yet confirmed says so, in both states**: "Estimated …". Dropping the hedge makes an
 * unconfirmed number read as a settled one.
 *
 * The copy builders are PURE; only `paintBanner` touches the page. Tests: paycalc-money-banner.test.mjs.
 */

import { fmt, estimated } from './paycalc-format.js';
import { openCard, scrollMotion } from './card-collapse.js';
import { setStatus } from './status-text.js';
import { TAX_YEARS } from './paycalc-calc.js';
import { hppIncKey } from './paycalc-migrations.js';
import { paySet, payDel } from './paycalc-store.js';
import { visiblePeriods, _setSelectPeriod } from './paycalc-periods.js';
import { formatISO } from './date-format.js';


/**
 * The back-pay banner's words. `thisPeriod` (the tick's state) decides between the sentences, never availability.
 *
 * The note says how to improve a lump WORKED OUT from hours, so it is empty for one typed from the payslip
 * (`fromPayslip`), and shows only while the back-pay card names payslips with no hours saved (`missing`): it
 * must not ask for something already done.
 *
 * A confirmed award's lump "will land" only until its payslip may be in the member's hand (`inHand`,
 * paycalc-periods.js → payslipMayBeInHand); from then it IS on it.
 *
 * @param {object} s
 * @param {number} s.thisPeriod   the lump actually added to this estimate (0 = opted out)
 * @param {number} s.amount       the lump available on this payslip
 * @param {boolean} s.isEstimate  the award is not yet confirmed
 * @param {string} s.aprilYear    the tax year the award backdates to, e.g. "2026"
 * @param {boolean} [s.fromPayslip]
 * @param {number} [s.missing]
 * @param {boolean} [s.inHand]
 * @returns {{ text: string, note: string }}
 */
export function backPayBannerCopy({ thisPeriod, amount, isEstimate, aprilYear, fromPayslip = false, inHand = false, missing = 0 }) {
    return {
        text: thisPeriod > 0
            ? `✓ Includes ${estimated('back pay lump sum', isEstimate)} of ${fmt(thisPeriod)}`
            // CONFIRMED is definite ("will land", "is on"); unconfirmed stays hedged ("could"). Both are opt-in,
            // so both end by saying the sum is not added.
            : isEstimate
                ? `ℹ️ Estimated back pay lump sum of ${fmt(amount)} could land on this payslip — not added to this estimate`
                : `ℹ️ Your back pay lump sum of ${fmt(amount)} ${inHand ? 'is on' : 'will land on'} this payslip — not added to this estimate`,
        note: fromPayslip || !(missing > 0) ? '' : `For the best estimate, fill in your hours on each payslip back to 1 April ${aprilYear}.`,
    };
}

/**
 * The HPP banner's words. The note appears ONLY when the member has opted in to a figure that is still an
 * estimate: the only state with something to do when the payslip arrives.
 *
 * A CONFIRMED premium is never hedged: the member copied it off this very payslip, so it IS on it.
 *
 * @param {object} s
 * @param {number} s.forPeriod    the premium actually added to this estimate (0 = opted out)
 * @param {number} s.amount       the premium available on this payslip
 * @param {boolean} s.isEstimate  the premium is computed, not taken from a payslip
 * @param {boolean} [s.inHand]    this payslip may already be in the member's hand (from its cut-off)
 * @returns {{ text: string, note: string }}
 */
export function hppBannerCopy({ forPeriod, amount, isEstimate, inHand = false }) {
    return {
        text: forPeriod > 0
            ? `✓ Includes ${isEstimate ? 'estimated ' : ''}Holiday Pay Premium of ${fmt(amount)}`
            : isEstimate
                // The January payslip is decided (invariant 4), so once it may be in hand nothing is "to land".
                ? `ℹ️ Estimated Holiday Pay Premium of ${fmt(amount)} could ${inHand ? 'be' : 'land'} on this payslip — not added to this estimate`
                : `ℹ️ Your Holiday Pay Premium of ${fmt(amount)} is on this payslip — not added to this estimate`,
        note: (forPeriod > 0 && isEstimate)
            ? `${inHand ? 'Once you have this payslip' : 'When your payslip arrives'}, enter the confirmed figure in the Holiday Pay Premium card to replace this estimate.`
            : '',
    };
}

/**
 * Paint one banner, or hide it. `available` ALONE decides visibility and `included` ALONE the tick: that keeps
 * "there is a sum here" from being shown as "the sum is in your total".
 *
 * @param {object} cfg
 * @param {string} cfg.rootId @param {string} cfg.textId @param {string} cfg.tickId @param {string} cfg.noteId
 * @param {boolean} cfg.available    is there a sum to talk about on this payslip at all
 * @param {boolean} cfg.included     is it in the figure above
 * @param {{text: string, note: string}} cfg.copy
 * @param {string} [cfg.tickYear]    HPP only — the tax year the tick's listener targets
 */
export function paintBanner({ rootId, textId, tickId, noteId, available, included, copy, tickYear }) {
    const root = document.getElementById(rootId);
    if (!root) return;
    if (!available) {
        // The text is left as it was: hidden, it is not readable.
        root.style.display = 'none';
        return;
    }
    const text = document.getElementById(textId);
    setStatus(text, copy.text);   // its leading mark is shown, not read out
    const tick = /** @type {HTMLInputElement|null} */ (document.getElementById(tickId));
    if (tick) {
        tick.checked = included;
        if (tickYear !== undefined) tick.dataset.year = tickYear;
    }
    const note = document.getElementById(noteId);
    if (note) note.textContent = copy.note;
    root.style.display = '';
}

/** Open a card from a banner's link. @param {string} cardId @param {string} bodyId @param {string} toggleId */
const viewCard = (cardId, bodyId, toggleId) => { openCard(cardId, bodyId, toggleId, { smooth: true }); };

/** What the "Coming up" slot last held, so an unchanged calculation leaves its buttons (and a focused one) alone. */
let _comingShown = /** @type {string|null} */ (null);
/**
 * Paint the "Coming up" rows (paycalc-lumps-coming.js → comingRowsHtml), or empty the slot. Called on EVERY
 * calculation, unread and unpriced ones included, so a row never outlives its payslip. @param {string} html
 */
export function paintComing(html) {
    const slot = document.getElementById('lumpsComing');
    if (!slot || html === _comingShown) return;
    slot.innerHTML = html;
    _comingShown = html;
}

/** Where each cross-link lands: the card, and the element focus moves to, so a screen reader starts where the eye
 *  does (`tabindex="-1"` in the page). */
const CARDS = /** @type {const} */ ({
    hpp: ['hppCard', 'hppCardBody', 'hppCardToggle', 'hppWhen'],
    bp: ['backPayCard', 'backPayBody', 'backPayCardToggle', 'bpAwardScope'],
    ytd: ['payslipCard', 'payslipCardBody', 'payslipCardToggle', 'ytdPay'],
    // "From which payslip?": the picker's trigger, which select-sheet.js puts in the select's place.
    ytdSrc: ['payslipCard', 'payslipCardBody', 'payslipCardToggle', 'ytdSrcSelectTrigger'],
});
/** Open a card, scroll to it and move focus into it. @param {keyof typeof CARDS} which */
const goTo = (which) => {
    const [cardId, bodyId, toggleId, focusId] = CARDS[which];
    openCard(cardId, bodyId, toggleId, { smooth: true, focusId });
};

/** The box for last January's premium while it waits for its figure — what the premium notice sends a reader with a rough
 *  estimate for — or null. @returns {HTMLInputElement|null} */
export function premiumBoxWaiting() {
    const box = /** @type {HTMLInputElement|null} */ (document.getElementById('hppBeforeIn'));
    return box && !box.value && document.getElementById('hppBeforeField')?.hidden === false ? box : null;
}

/** The premium card, from the notice's button (paycalc-notice.js): on that box while it waits, else at part 1, with focus there. */
export function showPremiumCard() {
    const body = /** @type {HTMLElement} */ (document.getElementById('hppCardBody'));
    const opening = !body.classList.contains('open');
    goTo('hpp');
    const box = premiumBoxWaiting();
    if (!box) return;
    const show = () => box.scrollIntoView({ behavior: scrollMotion(), block: 'center' });
    // The card slides open, so the box is not where it will be until that ends; with no slide it is there already.
    if (opening) body.addEventListener('transitionend', function ended(e) { if (e.target === body) { body.removeEventListener('transitionend', ended); show(); } });
    show();
    box.focus({ preventScroll: true });
}

/**
 * A card's link to ANOTHER payslip's Year to Date card (`./paycalc.html?payday=<date>#payslipCard`) is a page load,
 * but the browser makes none when the address already names that payslip — and the address never follows the picker,
 * so the link would only scroll to the payslip on screen's card. In that case the payslip is changed here, through
 * the picker's own `change`, and its card opened. Any other click stays the browser's.
 * @param {MouseEvent} e
 */
function payslipLinkInPlace(e) {
    const a = e.target instanceof Element ? e.target.closest('a[href*="?payday="]') : null;
    if (!a || e.defaultPrevented || e.button || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return;   // a new tab
    const to = new URL(/** @type {HTMLAnchorElement} */ (a).href);
    if (to.pathname !== window.location.pathname || to.search !== window.location.search) return;   // a load
    const slip = visiblePeriods().find(p => formatISO(p.payday) === to.searchParams.get('payday'));
    const picker = /** @type {HTMLSelectElement|null} */ (document.getElementById('periodSelect'));
    if (!slip || !picker) return;
    e.preventDefault();
    if (+picker.value !== slip.num) {
        _setSelectPeriod(picker, slip.num);
        picker.dispatchEvent(new Event('change', { bubbles: true }));
    }
    goTo('ytd');
}

/** The links between the cards, delegated because the page rewrites them on every calculation. */
function wireCrossLinks() {
    for (const id of ['hppCard', 'backPayCard']) document.getElementById(id)?.addEventListener('click', payslipLinkInPlace);
    document.getElementById('lumpsComing')?.addEventListener('click', (e) => {
        const row = e.target instanceof Element ? e.target.closest('button[data-card]') : null;
        const kind = row?.getAttribute('data-card');
        if (kind === 'hpp' || kind === 'bp') goTo(kind);
    });
    document.getElementById('hppCard')?.addEventListener('click', (e) => {
        const to = e.target instanceof Element ? e.target.closest('[data-hpp-ytd]')?.getAttribute('data-hpp-ytd') : null;
        if (to === 'here') goTo('ytd');
        else if (to === 'src') goTo('ytdSrc');
    });
    document.getElementById('ytdPremiumLink')?.addEventListener('click', toOwnYearsPremium);
}

/**
 * The Year to Date card's "For the premium" speaks of the payslip's OWN tax year, so its link opens THAT year's
 * block. Where that is "the one after" the card's lead, the second block is opened and focused; where it is the
 * lead, the card opens at part 1.
 */
function toOwnYearsPremium() {
        // Each element is stamped with its year where it is painted (updateYtdNote, renderHppNext), so nothing here
        // works a year out.
    const own = document.getElementById('ytdPremiumLink')?.getAttribute('data-year');
    const toggle = document.getElementById('hppNextToggle');
    if (!own || !toggle || toggle.hidden || toggle.getAttribute('data-year') !== own) { goTo('hpp'); return; }
    openCard('hppCard', 'hppCardBody', 'hppCardToggle');
    // The toggle's own click (paycalc-card-inputs.js → toggleHppNext) does the opening.
    if (toggle.getAttribute('aria-expanded') !== 'true') toggle.click();
    toggle.focus();
}

/**
 * Wire the banners' ticks and links, and the links between the cards, once at init.
 *
 * THE HPP TICK targets the tax year stamped on it at paint (`data-year`), so one listener is always about the right
 * year; its flag (`hppIncKey`) is the `premium.included` that `takeHomeInputs` reads. THE BACK-PAY TICK is a proxy
 * for the card's hidden `#bpIncludeTick`, the state-holder: firing its change reuses the card's persist-and-re-price.
 * @param {{ calculate: () => void }} deps  the coordinator's re-price
 */
export function wireBannerTicks({ calculate }) {
    const hppTick = /** @type {HTMLInputElement|null} */ (document.getElementById('hppBannerTick'));
    hppTick?.addEventListener('change', () => {
        const ty = TAX_YEARS.find(t => t.label === hppTick.dataset.year);
        if (!ty) return;
        if (hppTick.checked) paySet(hppIncKey(ty), '1'); else payDel(hppIncKey(ty));
        calculate();
    });
    const bpTick = /** @type {HTMLInputElement|null} */ (document.getElementById('bpBannerTick'));
    bpTick?.addEventListener('change', () => {
        const dst = /** @type {HTMLInputElement|null} */ (document.getElementById('bpIncludeTick'));
        if (!dst) return;
        dst.checked = bpTick.checked;
        dst.dispatchEvent(new Event('change', { bubbles: true }));
    });
    const toBackPay = () => viewCard('backPayCard', 'backPayBody', 'backPayCardToggle');
    document.getElementById('bpBannerViewLink')?.addEventListener('click', toBackPay);
    document.getElementById('hppBackPayLink')?.addEventListener('click', toBackPay);
    document.getElementById('hppBannerViewLink')?.addEventListener('click', () => viewCard('hppCard', 'hppCardBody', 'hppCardToggle'));
    wireCrossLinks();
}
