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
import { storedCount } from './usage-stats.js';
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

        // ── PEOPLE FIRST (19 Dec 2026) ───────────────────────────────────────────────────────────────
        // The question the admin brings to this card is "how many staff use the app?", and since the server
        // reads each account's last token refresh (`getSignInStats`, functions/account-rules.js) that has an
        // EXACT answer: one person, however many devices. It leads; the device trend below it is the history
        // that answer does not have. Appended detached, holding its place — see `_appendPeopleSection`.
        const chip = document.getElementById('usageStatusChip');
        _appendPeopleSection(content, chip);

        // The DEVICE-deduped trend: a member on a phone and a laptop counts twice, the price of the server
        // never learning who was active — but it has a month-by-month history, which the exact count does not.
        //
        // ── THE UNIT IS IN THE HEADING, AND THE LABELS ARE TIME WINDOWS ─────────────────────────────
        // Both boxes name only their window, under a heading that names the unit once. Last month's full
        // figure sits beside this month's, named by its month so it cannot be confused with "last 30 days":
        // early in a month it is the only thing that says whether a small number is small. Absent when there
        // is no last month on record. Every figure through `storedCount`: the counters are written by any
        // signed-in session and a forged `true` or 1e308 must not print as a count.
        content.appendChild(reportHeading(3, '\u{1F4F1}', 'Member-devices in use', { rule: true }));
        const prevMonthCount = storedCount((stats.monthsHistory || {})[stats.prevMonth]);
        const accounts = document.createElement('div');
        accounts.className = 'usage-stats';
        accounts.append(_stat(storedCount(stats.accountsThisMonth), 'this month'));
        if (prevMonthCount > 0) {
            const prev = _stat(prevMonthCount, `in ${monthLabel(stats.prevMonth, { year: false })}`);
            prev.classList.add('usage-stat--context');
            accounts.appendChild(prev);
        }
        accounts.appendChild(_stat(Math.max(0, storedCount(stats.accountsLast30)), 'last 30 days'));
        content.appendChild(accounts);
        // The folded row's chip (operations-status-chips.js's rule) says this month's device figure until the
        // exact count of people arrives, which replaces it: the plain fact the admin opens the card for.
        if (chip) chip.textContent = `${storedCount(stats.accountsThisMonth).toLocaleString('en-GB')} this month`;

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
 * Append the EXACT figures, from the server (`getSignInStats`): people who used the app in the last 7 and 30
 * days, accounts never signed in, and the devices notifications reach.
 *
 * ── PEOPLE, NOT SIGN-INS (19 Dec 2026) ──────────────────────────────────────────────────────────────────
 * "Active" here is an account's last token refresh (Firebase's `lastRefreshTime`, "the time at which the user
 * was last active"), which every open after an hour away renews — so a member on a 60-day session who opens
 * the app daily counts, where the sign-in count it replaces missed them. One account, however many devices.
 * `neverSignedIn` stays beside it: the one figure the admin can act on.
 *
 * Runs detached and swallows its own failure: it is a second network call (a Cloud Function, not Firestore)
 * hanging off a card that already has everything else it needs. A slow or failed call degrades to "this
 * section is absent", never to a failed Usage card — so it is intentionally NOT awaited by initUsageCard and
 * never calls cardLoadError. The NOTIFICATION figures are optional in the reply (the server leaves them out
 * when its read of them fails), so they go alone and the people figures stay.
 *
 * @param {HTMLElement} content
 * @param {HTMLElement|null} chip the folded row's chip — replaced by the people figure when it lands
 * @returns {void}
 */
function _appendPeopleSection(content, chip) {
    const wrap = document.createElement('div');
    wrap.className = 'usage-signin';
    // A PLACEHOLDER, NOT A HOLE: the heading and boxes hold their place with a dash, and the figures land in
    // them — appearing only when the Cloud Function answered (a second or more on a cold start), the section
    // pushed down whatever the admin was reading. A failure still removes the whole section.
    wrap.setAttribute('aria-busy', 'true');
    wrap.appendChild(reportHeading(3, '\u{1F465}', 'People using the app'));
    const nums = document.createElement('div');
    nums.className = 'usage-stats';
    // Terse labels: at 375px a longer form wrapped to three lines. The heading supplies the verb.
    const boxes = [_stat('—', 'last 7 days'), _stat('—', 'last 30 days'), _stat('—', 'never signed in')];
    nums.append(...boxes);
    const note = document.createElement('p');
    note.className = 'usage-note';
    // Close in length to the sentence that replaces it, so the section does not change height when the
    // figures land (e2e/operations.spec.js, "holds its place").
    note.textContent = 'Each person counted once, however many devices they use.';
    // Notifications: its own small block, so a missing pair removes only itself.
    const notif = document.createElement('div');
    notif.className = 'usage-notif';
    notif.appendChild(reportHeading(4, '\u{1F514}', 'Notifications on'));
    const notifNums = document.createElement('div');
    notifNums.className = 'usage-stats';
    const notifBoxes = [_stat('—', 'devices'), _stat('—', 'on Apple devices')];
    notifNums.append(...notifBoxes);
    notif.appendChild(notifNums);
    wrap.append(nums, note, notif);
    content.appendChild(wrap);

    /** @param {HTMLElement} box @param {number} v */
    const fill = (box, v) => { const n = box.querySelector('.usage-stat-num'); if (n) n.textContent = Number(v).toLocaleString('en-GB'); };

    getSignInStats().then(s => {
        // Guard against a re-render finishing first (retry, or a second initUsageCard): if this
        // wrapper is no longer in the document, its card has been replaced — drop the result.
        if (!wrap.isConnected) return;
        // A reply missing a figure is a failed call, not "NaN" or "of undefined staff accounts": the
        // Functions and the page deploy in parallel.
        if (![s?.active7, s?.active30, s?.neverSignedIn, s?.total].every(Number.isFinite)) {
            throw new Error('sign-in stats reply is missing a figure');
        }
        fill(boxes[0], s.active7);
        fill(boxes[1], s.active30);
        fill(boxes[2], s.neverSignedIn);
        // "staff accounts", the population the figures are out of: the server's roster minus the admin.
        note.textContent = `Each person counted once, however many devices — of ${s.total} staff accounts.`;
        const { notifDevices, notifApple } = s;
        if (typeof notifDevices === 'number' && typeof notifApple === 'number'
            && Number.isFinite(notifDevices) && Number.isFinite(notifApple)) {
            fill(notifBoxes[0], notifDevices);
            fill(notifBoxes[1], notifApple);
        } else {
            notif.remove();
        }
        if (chip) chip.textContent = `${Number(s.active30).toLocaleString('en-GB')} people active`;
        wrap.removeAttribute('aria-busy');
    }).catch(e => {
        // Silent by design — see the docstring. Logged for the developer only.
        console.error('[Usage] sign-in stats', e);
        // The section after it then leads the card, so its divider goes too: a rule above the first
        // section is a line with nothing to divide.
        const next = wrap.nextElementSibling;
        wrap.remove();
        if (next && next.classList.contains('speed-subhead--rule')) next.classList.remove('speed-subhead--rule');
    });
}
export { initUsageCard };
