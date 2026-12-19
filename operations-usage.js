// @ts-check
/**
 * operations-usage.js — the Usage card on operations.html.
 *
 * One of the three reporting cards (operations-reports.js's header says why they are split). It awaits
 * `sessionReady`, reads Firestore, and renders into its own card by id; it touches no coordinator state and
 * no other card.
 */
import { sessionReady } from './session.js';
import { withClaimRetry, getUsageStats, getSignInStats } from './firebase-client.js';
import { escapeHtml } from './html-utils.js';
import { PRIVACY_FOOTER, PAGE_META, OPEN_META, metaFor, reportHeading, popularityRows, cardLoadError, monthToggle, monthLabel } from './operations-reports.js';

// ============================================
// USAGE CARD
// ============================================
async function initUsageCard() {
    const content = document.getElementById('usageContent');
    if (!content) return;

    try {
        await sessionReady;
        const stats = await withClaimRetry(getUsageStats);
        content.innerHTML = '';

        // Active-use headline numbers: the DEVICE-deduped trend. A member on a phone and a laptop counts
        // twice, the price of the server never learning who was active; the exact unique count is the
        // separate section below. Both blocks are headed, so it is plain how they relate and which is
        // authoritative.
        //
        // ── WHY THIS IS NOT CALLED "ACCOUNTS ACTIVE" ─────────────────────────────────────────────
        // Above a block headed "Accounts that have signed in", that label read as the same measure at a
        // different precision. It is neither. The unit is a MEMBER ON A DEVICE (a phone and a laptop are
        // two). "Accounts" is this app's word for a provisioned Firebase identity, which is precisely what
        // this is not counting.
        //
        // ── THE UNIT IS IN THE HEADING, AND THE LABELS ARE TIME WINDOWS ─────────────────────────────
        // Both boxes name only their window, under a heading that names the unit once — a unit on one box and
        // another word on the other read as two measures. Last month's full figure sits beside this month's,
        // named by its month so it cannot be confused with "last 30 days": early in a month it is the only
        // thing that says whether a small number is small. Absent when there is no last month on record.
        content.appendChild(reportHeading(3, '\u{1F465}', 'Roster in use — member-devices'));
        const prevMonthCount = Number((stats.monthsHistory || {})[stats.prevMonth]) || 0;
        const accounts = document.createElement('div');
        accounts.className = 'usage-stats';
        accounts.append(_stat(stats.accountsThisMonth, 'this month'));
        if (prevMonthCount) {
            const prev = _stat(prevMonthCount, `in ${monthLabel(stats.prevMonth, { year: false })}`);
            prev.classList.add('usage-stat--context');
            accounts.appendChild(prev);
        }
        accounts.appendChild(_stat(stats.accountsLast30, 'last 30 days'));
        content.appendChild(accounts);
        // The folded row's chip (operations-status-chips.js's rule): this month's figure, a plain fact, so the sunken
        // neutral pill.
        const chip = document.getElementById('usageStatusChip');
        if (chip) chip.textContent = `${Number(stats.accountsThisMonth || 0).toLocaleString('en-GB')} this month`;
        // No note here: "counts twice… a trend, not a headcount" is the card's own ? panel, which exists for
        // the standing caveats — dense grey micro-copy is what makes a card read as cluttered.

        // Exact unique accounts, from Firebase Auth's own lastSignInTime: its own section, NOT merged into
        // the numbers above, because it measures sign-ins rather than activity. Appended asynchronously and
        // independently — a second network call to a Cloud Function must never delay or break the card that
        // already has its data.
        _appendSignInSection(content);

        // Page popularity — This month / Last month toggle (trend; stable early in a month).
        /** @type {'this'|'last'} */ let popActive = 'this';
        const heading = reportHeading(3, '\u{1F440}', 'Page popularity', { rule: true });
        const headingText = /** @type {HTMLElement} */ (heading.lastElementChild);
        const popBody = document.createElement('div');

        /** Build one bar list (page views or opens). Both groups share ONE scale (`max`)
         * so a document opened once shows a proportional sliver, not a full-width bar as
         * long as the busiest page — bar length stays honest across the whole card.
         * @param {Array<{page:string,count:number}>} items @param {Record<string,{emoji:string,label:string}>} metaMap @param {number} max */
        const _bars = (items, metaMap, max) => {
            const list = document.createElement('div');
            list.className = 'usage-bars';
            items.forEach(({ page, count }) => {
                const meta  = metaFor(metaMap, page);
                const emoji = meta ? meta.emoji : '📄';
                // Known labels are static/safe; an unknown page key (a tampered client
                // could write one) is escaped before it reaches innerHTML.
                const label = meta ? meta.label : escapeHtml(page);
                // A sliver keeps a page opened once visible beside a busy one; a 0 draws an EMPTY track
                // (every page open to staff is listed, 28 Nov 2026, and a stub would read as "a few").
                const pct   = count > 0 ? Math.max(4, Math.round((count / max) * 100)) : 0;
                const row = document.createElement('div');
                row.className = 'usage-bar-row';
                // Which page the bar counts, as an attribute (never markup), so Satin can draw it in that page's
                // drawer colour (operations-reports.css). An unknown key is only ever a value, never parsed.
                row.dataset.page = page;
                // …and its count, so Satin quietens a page nobody opened by the NUMBER, not by matching the exact text
                // of the fill's inline width (`[style*="width:0%"]` broke on any change to how that is written).
                row.dataset.count = String(count);
                row.innerHTML =
                    // The label WRAPS rather than ellipsising (`.usage-bar-label` in operations-reports.css says
                    // why): "Weekly Retail Circular" must NOT be shortened — a canonical staff-facing term
                    // (CLAUDE.md wording conventions) — and there is no `title` to recover a cut name, so it
                    // has to fit on the row.
                    `<span class="usage-bar-label"><span aria-hidden="true">${emoji}</span> ${label}</span>` +
                    `<span class="usage-bar-track"><span class="usage-bar-fill" style="width:${pct}%"></span></span>` +
                    `<span class="usage-bar-count">${count.toLocaleString('en-GB')}</span>`;
                list.appendChild(row);
            });
            return list;
        };

        const renderPop = () => {
            // Page views and document/guide opens, every staff page listed this month (`popularityRows`).
            const { month, counts, opens } = popularityRows(stats, popActive);
            // Emoji + label on every section heading, one pattern, so the sections read as a sequence rather
            // than a pile. NOT \u{1F4CA} — that is the Usage card's OWN header icon, and a section should not
            // wear its parent's identity. \u{1F440} says what the number is: what gets looked at.
            headingText.textContent = `Page popularity — ${monthLabel(month)}`;
            popBody.innerHTML = '';
            // Only LAST month can be empty: this month always lists every page open to staff, at 0 or more.
            if (!counts.length && !opens.length) {
                const none = document.createElement('p');
                none.className = 'usage-empty';
                none.textContent = 'No page views recorded last month.';
                popBody.appendChild(none);
                return;
            }
            // One shared scale across both groups (busiest count anywhere on the card).
            const scaleMax = Math.max(counts[0]?.count || 0, opens[0]?.count || 0) || 1;
            if (counts.length) popBody.appendChild(_bars(counts, PAGE_META, scaleMax));
            if (opens.length) {
                // One rank down — the opens share Page popularity's month and its scale.
                popBody.appendChild(reportHeading(4, '\u{1F4C4}', 'Documents & guides — opens', { rule: true }));
                popBody.appendChild(_bars(opens, OPEN_META, scaleMax));
            }
        };

        const popToggle = monthToggle((which) => { popActive = which; renderPop(); });

        // Heading FIRST, then its toggle: the other way round, the "This month / Last month" buttons sat
        // above the only text that says what they filter, and read as controlling the section before them.
        content.appendChild(heading);
        content.appendChild(popToggle);
        content.appendChild(popBody);
        renderPop();

        const note = document.createElement('p');
        note.className = 'usage-note';
        note.textContent = PRIVACY_FOOTER;
        content.appendChild(note);

    } catch (e) {
        console.error('[Usage]', e);
        cardLoadError(content, 'Couldn’t load usage — check your connection.', initUsageCard);
    } finally {
        content.removeAttribute('aria-busy');
    }
}

/**
 * One figure box. No emoji in the label: the section heading already carries one, and two
 * per box made five small pictures compete with the numbers they sit under.
 * @param {number|string} num @param {string} label
 * @returns {HTMLDivElement}
 */
function _stat(num, label) {
    const box = document.createElement('div');
    box.className = 'usage-stat';
    const n = document.createElement('span');
    n.className = 'usage-stat-num';
    n.textContent = typeof num === 'number' ? num.toLocaleString('en-GB') : num;
    const l = document.createElement('span');
    l.className = 'usage-stat-lbl';
    l.textContent = label;
    box.append(n, l);
    return box;
}

/**
 * Append the EXACT unique-account sign-in figures to the Usage card.
 *
 * Deliberately its own section rather than more numbers in the row above, because it answers a
 * different question. The figures above count ACTIVITY, deduped per device; these count distinct
 * accounts that have SIGNED IN, which Firebase Auth already tracks exactly. Both are true and
 * neither replaces the other, so the card says which is which rather than picking one.
 *
 * Runs detached and swallows its own failure: it is a second network call (a Cloud Function, not
 * Firestore) hanging off a card that already has everything else it needs. A slow or failed call
 * must degrade to "this section is absent", never to a failed Usage card — so this is intentionally
 * NOT awaited by initUsageCard and never calls cardLoadError.
 *
 * @param {HTMLElement} content
 * @returns {void}
 */
function _appendSignInSection(content) {
    const wrap = document.createElement('div');
    wrap.className = 'usage-signin';
    // A PLACEHOLDER, NOT A HOLE. Appearing only when the Cloud Function answered (a second or more on a cold
    // start), the section arrived ABOVE a section the admin may already be reading and pushed it down.
    // It holds its place from the start: the heading and three boxes with a dash, and the figures land in
    // them. A failure still removes the whole section, which is rare and is the jump this cannot avoid.
    wrap.setAttribute('aria-busy', 'true');
    wrap.appendChild(reportHeading(3, '\u{1F511}', 'Accounts that have signed in', { rule: true }));
    const nums = document.createElement('div');
    nums.className = 'usage-stats';
    // Labels are terse ("last 30 days", not "in the last 30 days"): at 375px the longer form wrapped to three
    // lines. The section heading already supplies the verb.
    const boxes = [_stat('—', 'last 30 days'), _stat('—', 'last 7 days'), _stat('—', 'never signed in')];
    nums.append(...boxes);
    const note = document.createElement('p');
    note.className = 'usage-note';
    // Close in length to the sentence that replaces it, so the section does not change height when the
    // figures land; the dashes and `aria-busy` say it is still loading. Where the count comes from is said in
    // the reader's words, not the service's name — and no LONGER than that sentence: a longer one wrapped at
    // 375px and moved the sections below (e2e/operations.spec.js, "holds its place").
    note.textContent = 'Exact count from sign-in records — counts sign-ins, not opens.';
    wrap.append(nums, note);
    content.appendChild(wrap);

    getSignInStats().then(s => {
        // Guard against a re-render finishing first (retry, or a second initUsageCard): if this
        // wrapper is no longer in the document, its card has been replaced — drop the result.
        if (!wrap.isConnected) return;
        // A reply missing a figure is a failed call, not "NaN" or "across undefined staff accounts": the
        // Functions and the page deploy in parallel.
        if (![s?.last30, s?.last7, s?.neverSignedIn, s?.total].every(Number.isFinite)) {
            throw new Error('sign-in stats reply is missing a figure');
        }
        [s.last30, s.last7, s.neverSignedIn].forEach((v, i) => {
            const n = boxes[i].querySelector('.usage-stat-num');
            if (n) n.textContent = Number(v).toLocaleString('en-GB');
        });
        // State the caveats rather than let the number be read as "active staff". Sessions last 60 days
        // (`SESSION_MS`, session.js), renewed on each open in the installed app, so someone can sign in once
        // and use the app daily for months without re-entering this window: the count misses active people as
        // well as including stopped ones. It is a sign-in count and nothing more, which is what the visible
        // note says; do not re-add a claim about active staff in either direction unless the window is
        // derived from SESSION_MS. `neverSignedIn` is the actionable one: provisioned staff who may not know
        // the app exists.
        // "staff accounts", never "active accounts": THIS CARD already uses "active" for the device-deduped
        // figure above, and reusing it would make two different numbers look like one measure.
        note.textContent =
            `Exact count across ${s.total} staff accounts — counts sign-ins, not opens.`;
        wrap.removeAttribute('aria-busy');
    }).catch(e => {
        // Silent by design — see the docstring. Logged for the developer only.
        console.error('[Usage] sign-in stats', e);
        wrap.remove();
    });
}
export { initUsageCard };
