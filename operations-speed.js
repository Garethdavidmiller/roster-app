// @ts-check
/**
 * operations-speed.js — the App Speed card on operations.html (Project 0 latency).
 *
 * One of the three reporting cards (operations-reports.js's header says why they are split). It awaits
 * `sessionReady`, reads Firestore, and renders into its own card by id; it touches no coordinator state and
 * no other card.
 *
 * ── WHAT IT SHOWS ─────────────────────────────────────────────────────────────────────────────────
 *
 * Four sections: Signing in; Opening pages — "Usable", with last month beside it and the opens left before they
 * were usable, then each page's three moments; a closer look at the busiest page — the stored copy of a member's
 * own roster, the wait after a release, and "Usable" by device, by how the page was opened and by app version; and
 * Opening documents, the Daily Huddle, Circular and Newsletter from the tap (the last two, 20 Dec 2026). Each has a live question
 * behind it; what served only the closed sign-in speed investigation (`LATENCY.md`) went, with its writes
 * (perf-reporter.js). The connection class that every key carried went on 19 Dec 2026: the kind of device
 * took its slot (`deviceClass`, perf-stats.js).
 *
 * ── FOUR RULES EVERY FIGURE KEEPS ─────────────────────────────────────────────────────────────────
 *
 *   · A NUMBER SAYS WHAT IT IS. The big figure on each panel is the share that was QUICK, while its
 *     colour comes from the slow share — so it carries the word "quick" under it. A red "46%" was
 *     read as "46% bad".
 *   · NOTHING IN COLOUR ALONE. The slow segment is striped as well as red (operations.css), and every
 *     bar's figures are in its label: to red-green colour blindness the green and the red are close.
 *   · AN EXPLANATION IS ON SCREEN. A row's one-line description is drawn beneath it, never in the
 *     screen-reader label alone.
 *   · A SHARE NEVER ROUNDS TO A LIE. A real share under 1% reads "<1%", not "0%"; one short of the
 *     whole reads ">99%", not "100%" (`compactPct`).
 */
import { sessionReady } from './session.js';
import { withClaimRetry, getPerfStats } from './firebase-client.js';
import {
    SPEED_GROUPS, perfVerdict, summarisePerfBy, PERF_DIMENSIONS, summariseEarlyRoster, earlyRosterShareLabel,
    summariseUpdateOpens, CLEAN_TIMINGS_FROM, perfRecordFullness,
    compactPct, THIN_SAMPLE, summariseLeftBeforeReady, summariseDocOpens,
} from './perf-stats.js';
import { escapeHtml } from './html-utils.js';
import { PRIVACY_FOOTER, PAGE_META, metaFor, reportHeading, cardLoadError, monthToggle, monthLabel } from './operations-reports.js';

/**
 * THE "LATE OCTOBER 2026" NOTES ARE GONE (App Speed audit, 19 Dec 2026). The card reads only this month and
 * last, and from November every open was timed the way `CLEAN_TIMINGS_FROM` (24.98, 26 Oct) times it — so the
 * "timed the older way" banner, the version-split note and "counted since late October" could no longer fire,
 * or said nothing. The version rows still never cross that release (`_bucketVersions`), silently.
 */

/** The version rows: a row closes at this many opens — at 20 a row's share moved ±20 points by chance, and
 *  December's release rate gave the Calendar some fifty rows — and only the newest few are listed, the rest
 *  added up as one "Earlier versions" row (App Speed audit, 19 Dec 2026). */
const VERSION_ROW_OPENS = 100;
const VERSION_ROWS_SHOWN = 4;

/** @typedef {{ quick: number, ok: number, slow: number, total: number, pctQuick: number, pctOk: number, pctSlow: number }} Bands */
/** @typedef {Bands & { label: string, sub?: string }} BandRow */

/**
 * The three moments a page open passes, in the order they happen. "Usable" is the one to read as how
 * fast the app is: "First appears" is the loading screen painting on the Calendar, and "Code loaded"
 * fires while the Calendar can still be blank — it waits on the access decision, which is
 * asynchronous and lands after DOMContentLoaded. Each says so in a line under its heading.
 */
const MOMENTS = /** @type {const} */ ([
    { key: 'fcp',   emoji: '✨', label: 'First appears', explain: 'Something is on screen — on the Calendar, the loading screen.' },
    { key: 'pages', emoji: '📦', label: 'Code loaded',   explain: 'The app’s code has run. The page can still be filling in.' },
    { key: 'ready', emoji: '✅', label: 'Usable',        explain: 'The page’s own content is on screen and ready to use — the one to read as how fast the app is.' },
]);

// ── The card's builders ─────────────────────────────────────────────────────────────────────────
// Each is a module-level function of its arguments alone, so it can be read — and tested — without a whole card.
// The one piece that reads the card's own state (`panel`: which month is shown, and whether the "fills in" hint
// has been said) stays inside `initPageSpeedCard`.

// `thin` renders like `none` — neutral, no colour verdict. The percentage is still shown; it
// is the CLAIM that is withheld, not the number.
const TONE_CLASS = { good: 'good', ok: 'ok', bad: 'bad', none: 'none', thin: 'none' };

/** "46% quick, 40% a moment, 14% slow" — every bar's label, in the card's own words. @param {Bands} b */
const bandWords = (b) =>
    `${compactPct(b.pctQuick, b.quick, b.total)} quick, ${compactPct(b.pctOk, b.ok, b.total)} a moment, ${compactPct(b.pctSlow, b.slow, b.total)} slow`;

/** The share that was quick — the same figure, in the same word, as every panel's headline (App Speed audit,
 *  19 Dec 2026: the rows said "over 1s" under a "44% quick", and read as a second measure). @param {Bands} b */
const quickShare = (b) => compactPct(b.pctQuick, b.quick, b.total);

/** width:% segments (good/ok/slow) from a band row. @param {Bands} b */
const segs = (b) => {
    if (!b.total) return '';
    const w = (/** @type {number} */ n) => (n / b.total) * 100;
    return `<span class="speed-seg speed-seg--good" style="width:${w(b.quick)}%"></span>` +
           `<span class="speed-seg speed-seg--ok"   style="width:${w(b.ok)}%"></span>` +
           `<span class="speed-seg speed-seg--bad"  style="width:${w(b.slow)}%"></span>`;
};

/** A block's label inside "A closer look" — the same rank as a `reportHeading(4, …)`, drawn as an eyebrow.
 *  @param {string} text */
const blockHeading = (text) => {
    const h = document.createElement('h4');
    h.className = 'usage-section-label speed-dim-label';
    h.textContent = text;
    return h;
};
/** A small muted framing line. @param {string} text */
const noteLine = (text) => {
    const p = document.createElement('p');
    p.className = 'speed-note';
    p.textContent = text;
    return p;
};

/** A full-width band bar under a headline, so a proportion can be compared as a shape — and so
 *  the middle band, which no single number states, is visible at all. @param {Bands} b */
const overallBar = (b) => {
    const wrap = document.createElement('div');
    wrap.className = 'speed-bar speed-bar--overall';
    wrap.setAttribute('role', 'img');
    wrap.setAttribute('aria-label', bandWords(b));
    wrap.innerHTML = segs(b);
    return wrap;
};
/** The shared colour key — every bar on the card uses these three bands. */
const legendEl = () => {
    const legend = document.createElement('div');
    legend.className = 'speed-legend';
    legend.innerHTML = /** @type {Array<'quick'|'ok'|'slow'>} */ (['quick', 'ok', 'slow']).map(g => {
        const grp = SPEED_GROUPS[g];
        return `<span class="speed-legend-item"><span class="speed-dot speed-dot--${grp.tone}"></span>${grp.label} <span class="speed-legend-sub">${grp.sub}</span></span>`;
    }).join('');
    return legend;
};
/** A toned verdict panel: the big quick share, a plain sentence, and all three bands in words.
 *  @param {{tone:'good'|'ok'|'bad'|'none'|'thin', text:string}} verdict
 *  @param {Bands} overall @param {number} total @param {string} unit
 *  @param {string} windowLabel "this month" / "last month"
 *  @param {boolean} [fillHint] an empty panel says the month "fills in" — once per card, not on
 *         every empty panel, which printed the same sentence four times on the 1st of the month
 *  @param {string} [prior] last month's figure in words ("November: 46% quick"), under this month's — the
 *         Calendar's Usable is rarely quick (it checks the sign-in with the server first), so the colour alone
 *         cannot say whether this month is normal; last month can (App Speed audit, 19 Dec 2026) */
const verdictBanner = (verdict, overall, total, unit, windowLabel, fillHint = false, prior = '') => {
    const div = document.createElement('div');
    div.className = `speed-verdict speed-verdict--${TONE_CLASS[verdict.tone]}`;
    // NO "(few)" MARKER HERE, deliberately — `perfVerdict` already returns a whole sentence saying it
    // ("Too few sign-ins to read as a trend"), directly above this line.
    // ALL THREE BANDS, not just the headline one: the panel's COLOUR is driven by the slow share and its
    // big number by the quick share, so naming the split removes the ambiguity where it arises.
    // EACH FIGURE WRAPS WHOLE: each figure carries its own "·" and breaks only between figures (never
    // "this / month" at 320px), and the count takes a line of its own below 480px
    // (`.speed-verdict-count`), where it is a different kind of number from the split. The count is TWO
    // pieces — the number with its noun, then the month — so at larger text on a phone "last month" takes a
    // line of its own rather than the whole count running off the panel (drawing audit B4, 16 Dec 2026:
    // "1,609 page opens last mo" at 320px under 1.3× text).
    const nowrap = (/** @type {string} */ t) => `<span class="speed-nowrap">${escapeHtml(t)}</span>`;
    const sub = total
        ? [`${compactPct(overall.pctQuick, overall.quick, total)} under 1s ·`,
           `${compactPct(overall.pctOk, overall.ok, total)} 1–3s ·`,
           `${compactPct(overall.pctSlow, overall.slow, total)} over 3s`].map(nowrap).join(' ')
          + `<span class="speed-verdict-count"><span class="speed-sep"> · </span>${nowrap(`${total.toLocaleString('en-GB')} ${unit}`)} ${nowrap(windowLabel)}</span>`
        : (fillHint ? escapeHtml('Fills in as staff use the app over the coming days.') : '');
    // The WORD under the number: a red "46%" read as "46% bad"; it is 46% QUICK, under a panel coloured
    // by how many were slow.
    const num = total
        ? `<span class="speed-verdict-figure">${escapeHtml(compactPct(overall.pctQuick, overall.quick, total))}</span>`
          + '<span class="speed-verdict-cap">quick</span>'
        : '—';
    div.innerHTML =
        `<span class="speed-verdict-num">${num}</span>` +
        `<span class="speed-verdict-text">${escapeHtml(verdict.text)}`
            + (sub ? `<span class="speed-verdict-sub">${sub}</span>` : '')
            + (prior && total ? `<span class="speed-verdict-prior">${escapeHtml(prior)}</span>` : '') + '</span>';
    return div;
};

/** A row of column labels over a list. Hidden from screen readers: each figure below carries its
 *  own words instead, because a header is not associated with the cells under it here.
 *  @param {string} rowClass @param {string[]} labels '' for an unlabelled column */
const columnHead = (rowClass, labels) => {
    const head = document.createElement('div');
    head.className = `speed-row ${rowClass} speed-dual-head`;
    head.setAttribute('aria-hidden', 'true');
    head.innerHTML = labels.map(l => l ? `<span class="speed-dual-label">${l}</span>` : '<span></span>').join('');
    return head;
};

/** One row: the label (with "(few)" on a thin one), the bar, the share over a second, how many
 *  opens it rests on — bold for the finding, muted for the sample size — and, when the row has
 *  one, its explanation on a line of its own beneath. @param {BandRow} r */
const barRow = (r) => {
    const row = document.createElement('div');
    row.className = 'speed-row speed-row--why';
    row.innerHTML =
        `<span class="speed-row-label"><span class="speed-row-name">${escapeHtml(r.label)}</span>`
            + `${r.total < THIN_SAMPLE ? '<span class="speed-thin">(few)</span>' : ''}</span>` +
        `<span class="speed-bar" role="img" aria-label="${escapeHtml(bandWords(r))}">${segs(r)}</span>` +
        `<span class="speed-row-count">${escapeHtml(quickShare(r))}<span class="visually-hidden"> quick</span></span>` +
        `<span class="speed-row-sub">${r.total.toLocaleString('en-GB')}<span class="visually-hidden"> opens</span></span>` +
        (r.sub ? `<span class="speed-row-expl">${escapeHtml(r.sub)}</span>` : '');
    return row;
};
/** Rows under a "quick · opens" header — the headline's own figure. @param {BandRow[]} rows */
const rowList = (rows) => {
    const list = document.createElement('div');
    list.className = 'speed-rows';
    list.appendChild(columnHead('speed-row--why', ['', '', 'quick', 'opens']));
    rows.forEach(r => list.appendChild(barRow(r)));
    return list;
};

/**
 * Each page's three moments side by side, so one page's stages scan against every other's.
 *
 * EACH BAR ANSWERS FOR ITSELF: a thin bar carries "(few)" beneath it and its label names its own count —
 * a row-wide marker from the code-loaded count let a Usable bar of 6 opens beside 500 read as a finding —
 * and every missing moment is a dash, never an empty track that reads as 0%. The "opens" column is the
 * page's code-loaded count: every watched open records that moment.
 *  @param {Array<any>} fcpByPage @param {Array<any>} pagesByPage @param {Array<any>} readyByPage @param {string} windowLabel
 */
const byPageRows = (fcpByPage, pagesByPage, readyByPage, windowLabel) => {
    const frag = document.createDocumentFragment();
    // The window as the toggle names it ("this month"), not "December 2026" beside a toggle that says "This month".
    frag.appendChild(reportHeading(4, '📑', `By page — ${windowLabel}`));
    // Under its own heading, not above it beside the Usable note (Operations polish, 19 Dec 2026): two notes in a
    // row between the panel and the table read as one block, and this one is about the table.
    frag.appendChild(noteLine('Beside “usable”, each page shows when it first appears and when its code has loaded — together they help tell a slow connection from a slow page.'));

    const fcpMap   = new Map(fcpByPage.map(p => [p.page, p]));
    const pagesMap = new Map(pagesByPage.map(p => [p.page, p]));
    const readyMap = new Map((readyByPage || []).map(p => [p.page, p]));
    const allPages = [...new Set([...pagesMap.keys(), ...fcpMap.keys(), ...readyMap.keys()])]
        .sort((a, b) => (pagesMap.get(b)?.total || 0) - (pagesMap.get(a)?.total || 0)
                     || (fcpMap.get(b)?.total   || 0) - (fcpMap.get(a)?.total   || 0)
                     || a.localeCompare(b));

    /** One moment's cell. @param {any} b @param {string} name */
    const cell = (b, name) => {
        if (!b) return `<span class="speed-bar-none" role="img" aria-label="${name}: not reported">—</span>`;
        const thin = b.total < THIN_SAMPLE;
        const bar = `<span class="speed-bar" role="img" aria-label="${name}: ${escapeHtml(bandWords(b))}, `
            + `from ${b.total.toLocaleString('en-GB')} opens${thin ? ', too few to read into' : ''}">${segs(b)}</span>`;
        return thin ? `<span class="speed-cell">${bar}<span class="speed-cell-few" aria-hidden="true">(few)</span></span>` : bar;
    };

    const rows = document.createElement('div');
    rows.className = 'speed-rows';
    // One quantity, one word: every count on this card is an OPEN. And the moments are
    // named as their headings name them, so "appears" and "First appears" are not two things.
    rows.appendChild(columnHead('speed-row--dual', ['', 'first appears', 'code loaded', 'usable', 'opens']));
    allPages.forEach(pg => {
        const meta  = metaFor(PAGE_META, pg);
        const emoji = meta ? meta.emoji : '📄';
        // escapeHtml: the id is a sample key any signed-in session can write, and this is innerHTML.
        const label = meta ? meta.label : escapeHtml(pg);
        const f = fcpMap.get(pg);
        const r = pagesMap.get(pg);
        const u = readyMap.get(pg);
        const count = (r?.total) || (f?.total) || (u?.total) || 0;
        const row = document.createElement('div');
        row.className = 'speed-row speed-row--dual';
        row.innerHTML =
            `<span class="speed-row-label"><span class="speed-row-name"><span aria-hidden="true">${emoji}</span> ${label}</span></span>` +
            cell(f, 'first appears') + cell(r, 'code loaded') + cell(u, 'usable') +
            // MUTED, not bold navy: the only number in the row is the sample size.
            `<span class="speed-row-sub">${count.toLocaleString('en-GB')}<span class="visually-hidden"> opens</span></span>`;
        rows.appendChild(row);
    });
    frag.appendChild(rows);
    return frag;
};

/**
 * BEFORE THE SIGN-IN CHECK — when a member first sees their shifts, from the copy of their own roster
 * kept on their phone (calendar-snapshot.js). "Usable" times the grid AFTER the check, so it cannot say
 * whether the copy is doing its job; this row can, and the share says how often it had the chance. The
 * share is against "Usable" on the versions that can record a copy (`earlyRosterShareLabel`) — against
 * every version it printed 19% for a true 60%.
 *  @param {Record<string, number>} samples @param {string} page @param {string} windowLabel
 */
const earlyRosterRows = (samples, page, windowLabel) => {
    const { rows } = summariseEarlyRoster(samples, { page });
    if (!rows.length) return null;
    const share = earlyRosterShareLabel(samples, { page });
    const frag = document.createDocumentFragment();
    frag.appendChild(blockHeading('Before the sign-in check'));
    frag.appendChild(noteLine(
        'A signed-in member sees their own roster straight away, from the copy kept on their phone, while the sign-in check runs. Timed only when there was a copy to show'
        // A no-break space before the dash, so a phone never starts a line with it (polish pass).
        + (share ? `\u00a0— ${share} of the opens counted under “Usable” ${windowLabel}.` : '.')));
    frag.appendChild(rowList(rows));
    return frag;
};

/**
 * AFTER A RELEASE: the Calendar reloads onto an update while nobody is looking, so the load itself kept
 * nobody waiting; what is timed is the wait somebody then had (perf-reporter.js). Older versions timed
 * the background load, so the block reads only from UPDATE_OPENS_FROM (`summariseUpdateOpens`) and says
 * so. No share of the opens above: a reload nobody watched is not in "Usable", so the two counts are
 * different populations.
 *  @param {Record<string, number>} samples @param {string} page
 */
const updateOpenRows = (samples, page) => {
    const { rows } = summariseUpdateOpens(samples, { page });
    if (!rows.length) return null;
    const frag = document.createDocumentFragment();
    frag.appendChild(blockHeading('After a release'));
    frag.appendChild(noteLine(
        'When an update installs, the page reloads onto it — on the Calendar while nobody is looking, so nobody is interrupted mid-read.'));
    frag.appendChild(rowList(rows));
    return frag;
};

/** Several rows added up as one, its shares worked out again from the counts.
 *  @param {BandRow[]} rows @param {string} label @returns {BandRow} */
const combinedRow = (rows, label) => {
    const quick = rows.reduce((n, r) => n + r.quick, 0);
    const ok    = rows.reduce((n, r) => n + r.ok, 0);
    const slow  = rows.reduce((n, r) => n + r.slow, 0);
    const total = quick + ok + slow;
    const pct = (/** @type {number} */ n) => total ? Math.round((n / total) * 100) : 0;
    return { label, quick, ok, slow, total, pctQuick: pct(quick), pctOk: pct(ok), pctSlow: pct(slow) };
};

/** The newest few version rows, and the rest added up as "Earlier versions" — never across `CLEAN_TIMINGS_FROM`,
 *  which times an open differently: a row from before it stays a row of its own (`afterSplit`, perf-stats.js).
 *  @param {Array<BandRow & { afterSplit?: boolean }>} all newest first @returns {BandRow[]} */
const versionRowsShown = (all) => {
    const tail = all.slice(VERSION_ROWS_SHOWN);
    const before = tail.filter(r => r.afterSplit === false);
    const since = tail.filter(r => r.afterSplit !== false);
    const rest = since.length > 1 ? [combinedRow(since, 'Earlier versions')] : since;
    return [...all.slice(0, VERSION_ROWS_SHOWN), ...rest, ...before];
};

/**
 * One page's "Usable" opens split by device, by how the page was opened or by app version. Usable, not "Code
 * loaded": split on code loading, readers took the rows for the whole load and read "newer versions are
 * slower" off the fresh download every update brings.
 *  @param {Record<string, number>} samples @param {string} page @param {'mode'|'version'|'device'} dimension
 */
const breakdownRows = (samples, page, dimension) => {
    const isVersion = dimension === 'version';
    const { rows: split } = summarisePerfBy(samples, { page, metric: 'ready', dimension,
        minSamples: isVersion ? VERSION_ROW_OPENS : THIN_SAMPLE, splitAt: CLEAN_TIMINGS_FROM });
    // An open from before the app recorded the device is no row of its own: it is said in a line instead.
    const unrecorded = dimension === 'device' ? split.find(r => r.value === 'unknown') : null;
    const all = unrecorded ? split.filter(r => r !== unrecorded) : split;
    if (all.length < 2) return null;   // one group explains nothing — it IS the page total
    const rows = isVersion && all.length > VERSION_ROWS_SHOWN + 1 ? versionRowsShown(all) : all;
    const frag = document.createDocumentFragment();
    frag.appendChild(blockHeading(`${PERF_DIMENSIONS[dimension].label} — Usable`));
    if (unrecorded) frag.appendChild(noteLine(`${unrecorded.total.toLocaleString('en-GB')} opens from before the app recorded the device are left out.`));
    frag.appendChild(rowList(rows));
    return frag;
};

/** A CLOSER LOOK at the page with the most opens — not hardcoded to the Calendar, which is what
 *  it is today: pinning an id would leave the section answering about the wrong page the first
 *  time that changes. Four readings, each with a live question (see the header); nothing renders
 *  when none has data. @param {Record<string, number>} samples @param {Array<any>} byPage @param {string} windowLabel */
const closerLook = (samples, byPage, windowLabel) => {
    const busiest = byPage[0];
    if (!busiest || !busiest.total) return null;
    const blocks = [
        earlyRosterRows(samples, busiest.page, windowLabel),
        updateOpenRows(samples, busiest.page),
        breakdownRows(samples, busiest.page, 'device'),
        breakdownRows(samples, busiest.page, 'mode'),
        breakdownRows(samples, busiest.page, 'version'),
    ].filter(Boolean);
    if (!blocks.length) return null;
    const meta = metaFor(PAGE_META, busiest.page);
    const frag = document.createDocumentFragment();
    // NOT escaped: the id is a sample key any signed-in session can write, but `reportHeading` sets TEXT, and
    // escaping it as well would print "&lt;" on the screen.
    frag.appendChild(reportHeading(3, '🔍', `A closer look — ${meta ? `${meta.emoji} ${meta.label}` : busiest.page}`, { rule: true }));
    frag.appendChild(noteLine(`The busiest page, with ${busiest.total.toLocaleString('en-GB')} opens ${windowLabel}.`));
    blocks.forEach(b => frag.appendChild(/** @type {DocumentFragment} */ (b)));
    return frag;
};

/**
 * OPENS NOBODY STAYED FOR, under "Usable" (App Speed, 20 Dec 2026): the opens that figure cannot see, because
 * nobody waited for them. One sentence — how many, what share, how many had waited over 3 seconds, and the page
 * left most — or nothing before there is anything to say.
 * @param {Record<string, number>} samples @param {string} windowLabel
 */
const leftLine = (samples, windowLabel) => {
    const l = summariseLeftBeforeReady(samples);
    if (!l.opens) return null;
    const p = document.createElement('p');
    p.className = 'speed-note speed-note--left';
    if (!l.left) {
        p.textContent = `No open was left before it was usable ${windowLabel}.`;
        return p;
    }
    const n = (/** @type {number} */ x) => x.toLocaleString('en-GB');
    const meta = l.top ? metaFor(PAGE_META, l.top.page) : null;
    const where = l.top && l.left > 1 ? ` Most on ${meta ? meta.label : 'one page'} (${n(l.top.total)}).` : '';
    const slow = l.slow ? ` ${l.slow === l.left ? (l.left === 1 ? 'It' : 'All of them') : n(l.slow)} had waited over 3s.` : '';
    const strong = document.createElement('strong');
    strong.textContent = `${n(l.left)} ${l.left === 1 ? 'open was' : 'opens were'} left before ${l.left === 1 ? 'it was' : 'they were'} usable`;
    p.append(strong, `${l.share ? ` — ${l.share} of opens` : ''} ${windowLabel}.${slow}${where}`);
    return p;
};

/**
 * OPENING DOCUMENTS (App Speed, 20 Dec 2026): the Daily Huddle, Retail Circular and Newsletter, each timed from the
 * tap — or the notification that opened the app — until it is on screen or its "Open" button is ready. A row each,
 * in the card's own "quick · opens" shape, then the opens that never got there. Last month with nothing in it
 * shows no section; this month says it fills in.
 * @param {Record<string, number>} samples @param {string} windowLabel @param {boolean} isThisMonth
 */
const docsSection = (samples, windowLabel, isThisMonth) => {
    const d = summariseDocOpens(samples);
    if (!d.rows.length && !isThisMonth) return null;
    const frag = document.createDocumentFragment();
    frag.appendChild(reportHeading(3, '📋', 'Opening documents', { rule: true }));
    frag.appendChild(noteLine('From a tap on the Daily Huddle, Retail Circular or Newsletter — or the notification that opened the app — until it is on screen, or its Open button is ready.'));
    if (!d.rows.length) {
        frag.appendChild(noteLine(`None timed ${windowLabel} yet — the figures fill in as staff open them.`));
        return frag;
    }
    if (d.shown) frag.appendChild(rowList(d.rows.filter(r => r.total)));
    const n = (/** @type {number} */ x) => x.toLocaleString('en-GB');
    const misses = [
        d.failed ? `${n(d.failed)} couldn’t load` : '',
        d.left ? `${n(d.left)} ${d.left === 1 ? 'was' : 'were'} closed before ${d.left === 1 ? 'it' : 'they'} appeared` : '',
    ].filter(Boolean);
    if (misses.length) {
        const p = document.createElement('p');
        p.className = 'speed-note speed-note--left';
        const strong = document.createElement('strong');
        strong.textContent = misses.join(', and ');
        p.append(`Not shown: `, strong, ` ${windowLabel}.`);
        frag.appendChild(p);
    }
    return frag;
};

/** How full this month's record is (`perfRecordFullness`): once full, every later write that
 *  month is refused and the card simply stops changing, which nothing else would show.
 *  @param {Record<string, number>} samples */
const recordLine = (samples) => {
    const full = perfRecordFullness(samples);
    // Only once it is worth knowing: "3% full" on every visit was a line to read past (App Speed audit, 19 Dec 2026).
    if (full < 0.5) return null;
    const p = document.createElement('p');
    p.className = 'usage-note' + (full >= 0.75 ? ' speed-note--warn' : '');
    p.textContent = full >= 1
        ? 'This month’s speed record is full, so these figures have stopped changing. They start again next month.'
        : `This month’s speed record is ${full < 0.01 ? 'under 1%' : `${Math.floor(full * 100)}%`} full. Each release adds to it, and once it is full these figures stop changing until next month.`;
    return p;
};

/** The card's closing note. "(few)" is one token and must not break across a line. */
const footer = () => {
    const note = document.createElement('p');
    note.className = 'usage-note';
    const few = document.createElement('span');
    few.className = 'speed-token';
    few.textContent = '“(few)”';
    note.append('Speeds are how long the app took to respond. Groups marked ', few, ` have too few opens to read into. ${PRIVACY_FOOTER}`);
    return note;
};

// ── App speed card (Project 0 latency, surfaced in plain language) ──────────────
async function initPageSpeedCard() {
    const content = document.getElementById('pageSpeedContent');
    if (!content) return;

    try {
        await sessionReady;
        const stats = await withClaimRetry(getPerfStats);   // { thisMonth, lastMonth }
        content.innerHTML = '';

        // ── Window toggle: This month / Last month (trend across deploys; stable early in a month) ──
        /** @type {'thisMonth'|'lastMonth'} */ let active = 'thisMonth';
        const body = document.createElement('div');

        /** Render the body for the active window. */
        const render = () => {
            const w = stats[/** @type {'thisMonth'|'lastMonth'} */ (active)];   // { month, login, fcp, pages, ready, samples }
            const windowLabel = active === 'thisMonth' ? 'this month' : 'last month';
            const samples = w.samples || {};
            body.innerHTML = '';

            // The colour key belongs to the WHOLE card, so it comes before any bar.
            if (w.login.total || w.fcp.total || w.pages.total || w.ready.total) body.appendChild(legendEl());

            // The first empty panel this month says the figures fill in; the rest just say they are empty.
            let hinted = false;
            /** @param {any} s a summary @param {'login'|'fcp'|'pages'|'ready'} kind @param {string} unit */
            const panel = (s, kind, unit) => {
                const hint = !s.total && active === 'thisMonth' && !hinted;
                if (hint) hinted = true;
                // Last month beside this month, when it rests on enough opens to compare with.
                const lm = active === 'thisMonth' ? /** @type {any} */ (stats.lastMonth)?.[kind] : null;
                const prior = lm && lm.total >= THIN_SAMPLE
                    ? `${monthLabel(stats.lastMonth.month, { year: false })}: ${compactPct(lm.overall.pctQuick, lm.overall.quick, lm.total)} quick`
                    : '';
                return verdictBanner(perfVerdict(s.overall, kind), s.overall, s.total, unit, windowLabel, hint, prior);
            };

            // Section 1 — Signing in (a distinct journey).
            body.appendChild(reportHeading(3, '🔑', 'Signing in'));
            body.appendChild(noteLine('Timed from pressing “Sign in” until the page is usable. Only fresh sign-ins count — normally far fewer than the people on the Usage card, since a saved session opens the app without signing in again.'));
            body.appendChild(panel(w.login, 'login', 'sign-ins'));
            if (w.login.total) body.appendChild(overallBar(w.login.overall));

            // Section 2 — Opening pages. USABLE LEADS, alone (App Speed audit, 19 Dec 2026): it is the one moment
            // to read as how fast the app is, and two large green panels for "First appears" and "Code loaded"
            // above it were read first. Those two stay, in the by-page table, where they help tell a slow
            // connection from a slow page.
            body.appendChild(reportHeading(3, '📄', 'Opening pages', { rule: true }));
            const usable = MOMENTS.find(m => m.key === 'ready');
            if (usable) {
                body.appendChild(reportHeading(4, usable.emoji, usable.label));
                body.appendChild(noteLine(usable.explain));
                body.appendChild(panel(w.ready, 'ready', 'page opens'));
                if (w.ready.total) body.appendChild(overallBar(w.ready.overall));
            }
            // Only beside a figure it explains. Every page reports "Usable"; what it leaves out is an open that
            // stopped to ask somebody to type or to say the connection was lost, and a page left too soon.
            const left = leftLine(samples, windowLabel);
            if (left) body.appendChild(left);
            if (w.ready.total) {
                body.appendChild(noteLine('“Usable” leaves out opens that stopped for a sign-in or a lost connection, and pages left before they were ready — so it counts fewer opens than the table below.'));
            }
            if (w.fcp.total || w.pages.total || w.ready.total) {
                body.appendChild(byPageRows(w.fcp.byPage, w.pages.byPage, w.ready.byPage, windowLabel));
            }

            // Section 3 — a closer look at the busiest page.
            const closer = closerLook(samples, w.pages.byPage, windowLabel);
            if (closer) body.appendChild(closer);

            // Section 4 — opening a document: its own journey, as signing in is.
            const docs = docsSection(samples, windowLabel, active === 'thisMonth');
            if (docs) body.appendChild(docs);

            const record = active === 'thisMonth' ? recordLine(samples) : null;
            if (record) body.appendChild(record);
            body.appendChild(footer());
        };

        // The folded row's chip: this month's "Usable" quick share — the one figure the card says to read as
        // how fast the app is — green when its verdict is good, orange when slow, a plain fact between. Nothing when the
        // month has no Usable timings yet: a chip is never a guess (operations-status-chips.js).
        const chip = document.getElementById('pageSpeedStatusChip');
        const usable = stats.thisMonth?.ready;
        // ENOUGH opens, not any: on the 1st of a month three opens printed "100% quick" (App Speed audit, 19 Dec 2026).
        if (chip && usable?.total >= THIN_SAMPLE) {
            const tone = perfVerdict(usable.overall, 'ready').tone;
            chip.textContent = `${compactPct(usable.overall.pctQuick, usable.overall.quick, usable.total)} quick`;
            chip.classList.toggle('ops-chip--ok', tone === 'good');
            chip.classList.toggle('ops-chip--warn', tone === 'bad');
        }

        const toggle = monthToggle((which) => { active = which === 'this' ? 'thisMonth' : 'lastMonth'; render(); });

        content.appendChild(toggle);
        content.appendChild(body);
        render();

    } catch (e) {
        console.error('[AppSpeed]', e);
        cardLoadError(content, 'Couldn’t load app speed — check your connection.', initPageSpeedCard);
    } finally {
        content.removeAttribute('aria-busy');
    }
}
export { initPageSpeedCard };
