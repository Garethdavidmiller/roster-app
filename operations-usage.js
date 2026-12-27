// @ts-check
/**
 * operations-usage.js — the Usage card on operations.html. It reads Firestore and renders into its own card; it
 * touches no coordinator state and no other card.
 */
import { sessionReady } from './session.js';
import { withClaimRetry, getUsageStats, getSignInStats } from './firebase-client.js';
import { escapeHtml } from './html-utils.js';
import { storedCount } from './usage-stats.js';
import { PRIVACY_FOOTER, PAGE_META, OPEN_META, metaFor, reportHeading, popularityRows, cardLoadError, monthToggle, monthLabel } from './operations-reports.js';

async function initUsageCard() {
    const content = document.getElementById('usageContent');
    if (!content) return;

    try {
        await sessionReady;
        const stats = await withClaimRetry(getUsageStats);
        content.innerHTML = '';

        // PEOPLE FIRST: "how many staff use the app?" has an EXACT answer from the server (`getSignInStats`), one
        // person however many devices. The device trend below it is the history that answer does not have. Appended
        // detached, holding its place (`_appendPeopleSection`).
        const chip = document.getElementById('usageStatusChip');
        _appendPeopleSection(content, chip);

        // The DEVICE-deduped trend: a member on a phone and a laptop counts twice, the price of the server never
        // learning who was active, but it has a month-by-month history.
        //
        // The heading names the unit once and the boxes only their TIME WINDOW. Last month's full figure sits beside
        // this month's, named by its month: early in a month it is the only thing that says whether a small number is
        // small. Every figure goes through `storedCount`: any signed-in session writes the counters, and a forged
        // `true` or 1e308 must not print as a count.
        content.appendChild(reportHeading(4, '\u{1F4F1}', 'Devices in use', { rule: true }));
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
        content.appendChild(Object.assign(document.createElement('p'), { className: 'usage-note', textContent: 'One person’s phone and laptop count as two.' }));
        // The folded row's chip says this until the exact count of people arrives and replaces it.
        const devices = storedCount(stats.accountsThisMonth);
        if (chip) chip.textContent = `${devices.toLocaleString('en-GB')} ${devices === 1 ? 'device' : 'devices'} this month`;

        /** @type {'this'|'last'} */ let popActive = 'this';
        const heading = reportHeading(4, '\u{1F440}', 'Page popularity', { rule: true });
        const headingText = /** @type {HTMLElement} */ (heading.lastElementChild);
        const popBody = document.createElement('div');

        /**
         * One bar list. Both groups share ONE scale (`max`), so a document opened once is a sliver, not a bar as long
         * as the busiest page's.
         * @param {Array<{page:string,count:number}>} items
         * @param {Record<string,{emoji:string,label:string}>} metaMap
         * @param {number} max
         */
        const _bars = (items, metaMap, max) => {
            const list = document.createElement('div');
            list.className = 'usage-bars';
            items.forEach(({ page, count }) => {
                const meta  = metaFor(metaMap, page);
                const emoji = meta ? meta.emoji : '📄';
                // An unknown page key could be written by a tampered client, so it is escaped before innerHTML.
                const label = meta ? meta.label : escapeHtml(page);
                // A sliver keeps a page opened once visible; a 0 draws an EMPTY track, because a stub would read as
                // "a few".
                const pct   = count > 0 ? Math.max(4, Math.round((count / max) * 100)) : 0;
                const row = document.createElement('div');
                row.className = 'usage-bar-row';
                // An attribute, never markup: Satin draws the bar in that page's drawer colour
                // (operations-reports.css).
                row.dataset.page = page;
                // So Satin quietens a page nobody opened by the NUMBER, not by matching the fill's inline width as
                // text.
                row.dataset.count = String(count);
                row.innerHTML =
                    // The label WRAPS rather than ellipsising: "Weekly Retail Circular" must NOT be shortened
                    // (CLAUDE.md wording conventions), and there is no `title` to recover a cut name.
                    `<span class="usage-bar-label"><span aria-hidden="true">${emoji}</span> ${label}</span>` +
                    `<span class="usage-bar-track"><span class="usage-bar-fill" style="width:${pct}%"></span></span>` +
                    `<span class="usage-bar-count">${count.toLocaleString('en-GB')}</span>`;
                list.appendChild(row);
            });
            return list;
        };

        const renderPop = () => {
            const { month, counts, opens } = popularityRows(stats, popActive);
            // NOT \u{1F4CA}: that is the Usage card's OWN header icon.
            headingText.textContent = `Page popularity — ${monthLabel(month)}`;
            popBody.innerHTML = '';
            // Only LAST month can be empty: this month always lists every page open to staff.
            if (!counts.length && !opens.length) {
                const none = document.createElement('p');
                none.className = 'usage-empty';
                none.textContent = 'No page views recorded last month.';
                popBody.appendChild(none);
                return;
            }
            const scaleMax = Math.max(counts[0]?.count || 0, opens[0]?.count || 0) || 1;
            if (counts.length) popBody.appendChild(_bars(counts, PAGE_META, scaleMax));
            if (opens.length) {
                // One rank down: the opens share Page popularity's month and its scale.
                popBody.appendChild(reportHeading(5, '\u{1F4C4}', 'Documents, guides & links — opens', { rule: true }));
                popBody.appendChild(_bars(opens, OPEN_META, scaleMax));
            }
        };

        const popToggle = monthToggle((which) => { popActive = which; renderPop(); });

        // Heading FIRST, then its toggle, or the buttons read as controlling the section before them.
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
        cardLoadError(content, 'Couldn’t load the usage figures — check your connection.', initUsageCard);
    } finally {
        content.removeAttribute('aria-busy');
    }
}

/**
 * One figure box. No emoji: the section heading already carries one.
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
 * Append the EXACT figures from the server (`getSignInStats`): people who used the app in the last 7 and 30 days,
 * accounts never signed in, and the devices notifications reach.
 *
 * PEOPLE, NOT SIGN-INS: "active" is an account's last token refresh (Firebase's `lastRefreshTime`), which every open
 * after an hour away renews, so a member on a 60-day session who opens the app daily counts. `neverSignedIn` is the
 * one figure the admin can act on.
 *
 * Runs detached and swallows its own failure: a slow or failed call means "this section is absent", never a failed
 * Usage card, so initUsageCard does NOT await it and it never calls cardLoadError. The NOTIFICATION figures are
 * optional in the reply, so they go alone and the people figures stay.
 * @param {HTMLElement} content
 * @param {HTMLElement|null} chip the folded row's chip, replaced by the people figure when it lands
 * @returns {void}
 */
function _appendPeopleSection(content, chip) {
    const wrap = document.createElement('div');
    wrap.className = 'usage-signin';
    // A PLACEHOLDER, NOT A HOLE: the section holds its place with a dash, or a cold Cloud Function would push down
    // whatever the admin was reading. A failure still removes it.
    wrap.setAttribute('aria-busy', 'true');
    wrap.appendChild(reportHeading(4, '\u{1F465}', 'People using the app'));
    const nums = document.createElement('div');
    nums.className = 'usage-stats';
    // Terse: at 375px a longer form wrapped to three lines.
    const boxes = [_stat('—', 'last 7 days'), _stat('—', 'last 30 days'), _stat('—', 'never signed in')];
    nums.append(...boxes);
    const note = document.createElement('p');
    note.className = 'usage-note';
    // Close in length to the sentence that replaces it, so the section does not change height
    // (e2e/operations-reports.spec.js, "holds its place").
    note.textContent = 'Each person counted once, however many devices they use.';
    // Its own small block, so a missing pair removes only itself.
    const notif = document.createElement('div');
    notif.className = 'usage-notif';
    notif.appendChild(reportHeading(5, '\u{1F514}', 'Notifications on'));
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
        // A re-render finished first: this wrapper's card has been replaced, so drop the result.
        if (!wrap.isConnected) return;
        // A reply missing a figure is a failed call, not "NaN": the Functions and the page deploy in parallel.
        if (![s?.active7, s?.active30, s?.neverSignedIn, s?.total].every(Number.isFinite)) {
            throw new Error('sign-in stats reply is missing a figure');
        }
        fill(boxes[0], s.active7);
        fill(boxes[1], s.active30);
        fill(boxes[2], s.neverSignedIn);
        // "staff accounts": the server's roster minus the master admin.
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
        // Silent by design (the docstring); logged for the developer only.
        console.error('[Usage] sign-in stats', e);
        // The section after it then leads the card, so its divider goes too.
        const next = wrap.nextElementSibling;
        wrap.remove();
        if (next && next.classList.contains('speed-subhead--rule')) next.classList.remove('speed-subhead--rule');
    });
}
export { initUsageCard };
