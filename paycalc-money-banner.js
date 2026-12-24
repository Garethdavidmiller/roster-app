// @ts-check
/**
 * paycalc-money-banner.js — the two opt-in money banners on the result card.
 *
 * Owns: what the back-pay and Holiday Pay Premium banners SAY, the three states each can be in, and their
 * controls — the opt-in ticks and the "view … card" links, with the HPP card's link to the back-pay card
 * (`wireBannerTicks`). And the green-note slot's other tenant, the "Coming up" rows (`paintComing`), with every
 * way between the three cards: a row to its card, the premium's rough source to
 * the Year to Date box, and the Year to Date card's "For the premium" back to the premium card.
 * Does NOT own: the amounts (paycalc-backpay.js / paycalc-hpp.js), whether the lump is added to the
 * estimate (`takeHomeInputs`, paycalc-calc.js — the rule the ticks below feed), or which rows show and what they
 * say (paycalc-lumps-coming.js).
 *
 * ── WHY ONE MODULE FOR TWO BANNERS ──────────────────────────────────────────────────────────────
 *
 * They are the same shape twice. Each has THREE states — the sum is included · the sum is available and NOT
 * included · there is nothing to say — and each pairs a sentence with an opt-in tick.
 *
 * **The invariant: a banner may only say "Includes" when the sum is actually in the figure above it.** Those
 * two states differ by hundreds of pounds and the difference is invisible: a member who reads "could land on
 * this payslip" as "is on this payslip" has no way to notice. The word and the tick have to be the same fact.
 *
 * A second rule falls out of the first and is easy to lose in a tidy-up: **a figure that is not yet confirmed
 * says so, on both paths.** Back pay hedges with "Estimated … could land"; HPP with "Estimated Holiday Pay
 * Premium". Dropping the hedge makes an unconfirmed number read as a settled one.
 *
 * The copy builders are PURE, so both banners' wording can be held side by side and asserted not to
 * contradict their own tick. `paintBanner` is the only part that touches the page, and it hides the banner by
 * the same route on both — a banner left visible with stale text is the third way this goes wrong. Tested by
 * paycalc-money-banner.test.mjs.
 */

import { fmt, estimated } from './paycalc-format.js';
import { openCard } from './card-collapse.js';
import { TAX_YEARS } from './paycalc-calc.js';
import { hppIncKey } from './paycalc-migrations.js';
import { paySet, payDel } from './paycalc-store.js';
import { visiblePeriods, _setSelectPeriod } from './paycalc-periods.js';
import { formatISO } from './date-format.js';


/**
 * The back-pay banner's words. `included` is the opt-in tick's own state, and it decides between the two
 * sentences — never the availability, which is only whether there is anything to offer.
 *
 * The note says how to make a lump WORKED OUT from hours closer, so it is empty for one the member typed from the
 * payslip (`fromPayslip`): hours change nothing there. And it shows only while the back-pay card NAMES payslips
 * counted at the basic-rate arrears only (`missing`): with every payslip's hours in, "fill in
 * your hours" would ask for something already done.
 *
 * A confirmed award's lump "will land" only until its payslip arrives: from the payslip's cut-off it may be
 * in the member's hand (`inHand`, paycalc-periods.js → payslipMayBeInHand), and the lump IS on it.
 *
 * @param {object} s
 * @param {number} s.thisPeriod   the lump actually added to this estimate (0 = opted out)
 * @param {number} s.amount       the lump available on this payslip
 * @param {boolean} s.isEstimate  the award is not yet confirmed
 * @param {string} s.aprilYear    the tax year the award backdates to, e.g. "2026"
 * @param {boolean} [s.fromPayslip]  the lump was typed from the payslip rather than worked out
 * @param {number} [s.missing]    how many payslips the card names as having no hours saved
 * @param {boolean} [s.inHand]    this payslip may already be in the member's hand (from its cut-off)
 * @returns {{ text: string, note: string }}
 */
export function backPayBannerCopy({ thisPeriod, amount, isEstimate, aprilYear, fromPayslip = false, inHand = false, missing = 0 }) {
    return {
        text: thisPeriod > 0
            ? `✓ Includes ${estimated('back pay lump sum', isEstimate)} of ${fmt(thisPeriod)}`
            // A CONFIRMED award definitely lands ("will", and "is on" once its payslip arrives); an
            // unconfirmed one stays hedged ("could"). Either way it is opt-in, so every sentence ends
            // by saying it is not added.
            : isEstimate
                ? `ℹ️ Estimated back pay lump sum of ${fmt(amount)} could land on this payslip — not added to this estimate`
                : `ℹ️ Your back pay lump sum of ${fmt(amount)} ${inHand ? 'is on' : 'will land on'} this payslip — not added to this estimate`,
        note: fromPayslip || !(missing > 0) ? '' : `For the best estimate, fill in your hours on each payslip back to 1 April ${aprilYear}.`,
    };
}

/**
 * The HPP banner's words. Same two sentences, and one deliberate difference: the note appears ONLY when the
 * member has opted in to a figure that is still an estimate — the only state where there is something to do
 * when the payslip arrives.
 *
 * A CONFIRMED premium is never hedged: it is the figure the member copied off this very payslip (the HPP card
 * asks for the January payslip's Holiday Pay Premium line, and this banner shows only on that payslip), so it
 * IS on this payslip — "could land" undersold a fact the member had just read.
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
                // The January payslip is decided (invariant 4), so once it may be in hand nothing is still to "land".
                ? `ℹ️ Estimated Holiday Pay Premium of ${fmt(amount)} could ${inHand ? 'be' : 'land'} on this payslip — not added to this estimate`
                : `ℹ️ Your Holiday Pay Premium of ${fmt(amount)} is on this payslip — not added to this estimate`,
        note: (forPeriod > 0 && isEstimate)
            ? `${inHand ? 'Once you have this payslip' : 'When your payslip arrives'}, enter the confirmed figure in the Holiday Pay Premium card to replace this estimate.`
            : '',
    };
}

/**
 * Paint one banner, or hide it.
 *
 * `available` is the ONLY thing that decides visibility, and `included` the only thing that decides
 * the wording — keeping them separate is what stops "there is a sum here" from being rendered as
 * "the sum is in your total".
 *
 * @param {object} cfg
 * @param {string} cfg.rootId @param {string} cfg.textId @param {string} cfg.tickId @param {string} cfg.noteId
 * @param {boolean} cfg.available    is there a sum to talk about on this payslip at all
 * @param {boolean} cfg.included     is it in the figure above (the tick's state)
 * @param {{text: string, note: string}} cfg.copy
 * @param {string} [cfg.tickYear]    HPP only — the tax year the once-wired change listener targets
 */
export function paintBanner({ rootId, textId, tickId, noteId, available, included, copy, tickYear }) {
    const root = document.getElementById(rootId);
    if (!root) return;
    if (!available) {
        // Hidden, and nothing else touched. The text is deliberately left as it was: it is not
        // readable, and rewriting it would be one more place for the two to disagree.
        root.style.display = 'none';
        return;
    }
    const text = document.getElementById(textId);
    if (text) text.textContent = copy.text;
    const tick = /** @type {HTMLInputElement|null} */ (document.getElementById(tickId));
    if (tick) {
        tick.checked = included;
        if (tickYear !== undefined) tick.dataset.year = tickYear;
    }
    const note = document.getElementById(noteId);
    if (note) note.textContent = copy.note;
    root.style.display = '';
}

/** Open a card from a banner's link (card-collapse.js → openCard), with a smooth scroll.
 *  @param {string} cardId @param {string} bodyId @param {string} toggleId */
const viewCard = (cardId, bodyId, toggleId) => { openCard(cardId, bodyId, toggleId, { smooth: true }); };

/** What the "Coming up" slot last held, so an unchanged calculation leaves its buttons (and a focused one) alone. */
let _comingShown = /** @type {string|null} */ (null);
/**
 * Paint the "Coming up" rows (paycalc-lumps-coming.js → comingRowsHtml) into the green-note slot, or empty it —
 * written on EVERY calculation, the unread and unpriced ones included, so a row never outlives the payslip it was
 * worked out for. @param {string} html
 */
export function paintComing(html) {
    const slot = document.getElementById('lumpsComing');
    if (!slot || html === _comingShown) return;
    slot.innerHTML = html;
    _comingShown = html;
}

/** Where each cross-link lands: the card, and the element focus moves to — a row opens its card at part 1, "When,
 *  and for what" (`tabindex="-1"` in the page), so a screen reader starts where the eye does. */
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
    const show = () => box.scrollIntoView({ behavior: 'smooth', block: 'center' });
    // The card slides open, so the box is not where it will be until that ends; with no slide it is there already.
    if (opening) body.addEventListener('transitionend', function ended(e) { if (e.target === body) { body.removeEventListener('transitionend', ended); show(); } });
    show();
    box.focus({ preventScroll: true });
}

/**
 * A link to ANOTHER payslip's Year to Date card (`./paycalc.html?payday=<date>#payslipCard`, written by the premium
 * and back-pay cards) is a page load — and the browser makes none when the address already names that payslip. The
 * address never follows the picker, so the link only scrolled to the card of the payslip on screen. Then the payslip
 * is put on screen here, by the picker's own `change` (the page's period change), and its card opened. Any other
 * click stays the browser's.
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

/** The cross-links the evolution plan's §2 adds, delegated where the page rewrites them on every calculation:
 *  the "Coming up" rows, the premium card's "Year to Date ›" and "From which payslip? ›", the Year to Date
 *  card's "Holiday Pay Premium ›", and both cards' links to another payslip (`payslipLinkInPlace`). */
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
 * "For the premium" speaks of the payslip's OWN tax year ("your 2026/27 Holiday Pay Premium …"), so its link opens
 * THAT year's block — never simply the card's lead: while the card leads with 2025/26, 2026/27 is "the one after",
 * which is opened and focused (its toggle names the year). Where the payslip's year is the lead, the card opens at
 * part 1 as a row's link does.
 */
function toOwnYearsPremium() {
    // Each element carries the year it is about, stamped where it is painted: the link by updateYtdNote (the
    // payslip's year), the toggle by renderHppNext (the year after the lead) — so nothing here works a year out.
    const own = document.getElementById('ytdPremiumLink')?.getAttribute('data-year');
    const toggle = document.getElementById('hppNextToggle');
    if (!own || !toggle || toggle.hidden || toggle.getAttribute('data-year') !== own) { goTo('hpp'); return; }
    openCard('hppCard', 'hppCardBody', 'hppCardToggle');
    // Through the toggle's own click (paycalc-card-inputs.js → toggleHppNext), as openCard opens a card by its header.
    if (toggle.getAttribute('aria-expanded') !== 'true') toggle.click();
    toggle.focus();
}

/**
 * Wire the two banners' controls, once, at init: each opt-in tick, each "view … card" link, and the HPP
 * card's "Expecting a pay rise? Calculate back pay →" link, which goes the same way as the banner's — then the
 * "Coming up" rows and the premium ↔ Year to Date links (`wireCrossLinks`).
 *
 * THE HPP TICK targets the tax year stamped on it at paint (`paintBanner`'s `tickYear`, as `data-year`) — the
 * year whose premium lands on the payslip on screen — so this one listener is always about the right year;
 * the flag it sets (`hppIncKey`) is the `premium.included` that `takeHomeInputs` reads. THE BACK-PAY TICK is
 * a proxy for the card's own (hidden) `#bpIncludeTick`, the state-holder: setting that and firing its change
 * reuses the card's whole persist-and-re-price.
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
