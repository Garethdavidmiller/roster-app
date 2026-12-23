// @ts-check
/**
 * operations-errors.js — the Error Log card on operations.html.
 *
 * One of the three reporting cards (operations-reports.js's header says why they are split). It awaits
 * `sessionReady`, reads Firestore, and renders into its own card by id; it touches no coordinator state and
 * no other card.
 */
import { sessionReady } from './session.js';
import { formatDayMonth, formatDayMonthYear, formatClock } from './date-format.js';
import { withClaimRetry, getClientErrors, resolveClientError } from './firebase-client.js';
import { cardLoadError, relativeTime, PAGE_META, metaFor, keepPlace } from './operations-reports.js';

import { setStatus } from './status-text.js';
import { isDiagnosticEntry, DIAGNOSTIC_PREFIX, groupClientErrors, groupSeenLine, errorPageId, deviceLabel, parseErrorContext } from './client-errors.js';
import { attentionBadge } from './operations-attention.js';
import { unconfirmedWriteLine } from './claim-retry.js';
import { withSlowSaveNotice } from './slow-save.js';

/** A line under a control that says what became of its write, as the Account status rows do.
 *  @param {string} text @returns {HTMLSpanElement} */
function writeLine(text) {
    const msg = Object.assign(document.createElement('span'), { className: 'email-set-error', textContent: text });
    msg.setAttribute('role', 'alert');
    return msg;
}
/** Whether the notification-tap re-read below is wired — once per page. */
let _tapRereadWired = false;
/**
 * Numbers each read. Two can overlap (a notification tap, a retry, the refresh after "Resolve all shown"),
 * and only the NEWEST may paint: an older snapshot landing last would repaint the card, chip and strip with
 * entries since resolved.
 */
let _loadSeq = 0;
/**
 * A tap on the admin's Error Log notification (functions/error-log-notify.js) while Operations is ALREADY
 * open only changes the hash, so without this the card opens over the entries read at page load — "2 new"
 * beside a log without them. The page's deep link (operations-app.js) opens the card and STRIPS the hash in
 * the same event, so this reads the hash the event carried (`newURL`), never `location.hash`. It lives here
 * rather than beside that deep link because the re-read must carry this card's `opts`, and they arrive here.
 * Wired once, from the first call; a re-entry reuses it.
 * @param {object} opts  initErrorLog's own options, forwarded
 */
function _rereadOnNotificationTap(opts) {
    if (_tapRereadWired) return;
    _tapRereadWired = true;
    window.addEventListener('hashchange', (e) => {
        let hash = '';
        try { hash = new URL(e.newURL).hash; } catch { /* not a URL: not the notification */ }
        if (hash === '#error-log') void initErrorLog(opts);
    });
}

/** One record as the reader hands it over. @typedef {Awaited<ReturnType<typeof getClientErrors>>['errors'][number]} Entry */
/** One fault: every record of it, newest first (client-errors.js → groupClientErrors). @typedef {ReturnType<typeof groupClientErrors<Entry>>[number]} Group */

/** @template {keyof HTMLElementTagNameMap} K @param {K} tag @param {string} className @param {string} [text] */
function make(tag, className, text) {
    const el = document.createElement(tag);
    if (className) el.className = className;   // never an empty class attribute
    if (text !== undefined) el.textContent = text;
    return el;
}

/** Who it happened to — null for a session that named nobody, which records 'unknown'. @param {Entry} e @returns {string|null} */
const namedMember = (e) => (typeof e.memberName === 'string' && e.memberName && e.memberName !== 'unknown' ? e.memberName : null);
/** …and in words: said as what it is, not as a name. @param {Entry} e */
const memberWords = (e) => namedMember(e) ?? 'Name not known';

/** The row's title: the message, less the prefix a diagnostic's chip already says ("Slow save").
 *  @param {Entry} err @param {boolean} diagnostic */
function rowTitle(err, diagnostic) {
    const msg = String(err.message ?? '—');
    if (!diagnostic) return msg;
    const title = msg.slice(DIAGNOSTIC_PREFIX.length).replace(/^[\s:—-]+/, '') || msg;
    return title.charAt(0).toUpperCase() + title.slice(1);
}

/** The row's tile: where the fault was, or what became of it. @param {Entry} err @param {boolean} diagnostic @param {{ emoji: string }|null} pageMeta */
function tileIcon(err, diagnostic, pageMeta) {
    if (err.resolved) return '✓';
    if (diagnostic) return '⏱';
    return pageMeta ? pageMeta.emoji : '⚠';
}

/**
 * The head: the page's tile, the message as the row's title, and one quiet line of where and when.
 * @param {Group} g @param {boolean} diagnostic
 * @param {{ emoji: string, label: string }|null} pageMeta  the page's, from the one table both other reporting cards read
 * @returns {{ summary: HTMLElement, tile: HTMLElement }}
 */
function rowHead(g, diagnostic, pageMeta) {
    const err = g.first;
    const tile = make('span', 'error-tile', tileIcon(err, diagnostic, pageMeta));
    tile.setAttribute('aria-hidden', 'true');
    const meta = make('span', 'error-meta');
    meta.append(
        make('span', 'error-page', pageMeta ? pageMeta.label : (err.page ?? '—')),
        make('span', 'error-version', `v${err.appVersion ?? '—'}`),
        make('span', 'error-when', err.timestamp?.toDate ? relativeTime(err.timestamp.toDate()) : '—'),
    );
    const who = make('span', 'error-who');
    who.append(make('span', 'error-member', memberWords(err)));
    if (g.count > 1) who.append(make('span', 'error-others', ` and ${g.count - 1} more`));
    const head = make('div', 'error-head');
    head.append(make('span', 'error-msg', rowTitle(err, diagnostic)), meta, who);
    const summary = make('div', 'error-summary');
    summary.append(tile, head);
    return { summary, tile };
}

/**
 * What the admin needs at a glance: how often, on what, and the context that changes the diagnosis.
 * @param {Group} g @param {boolean} diagnostic @returns {{ text: string, kind: string }[]}
 */
function chipsFor(g, diagnostic) {
    const err = g.first;
    const ctx = g.entries.map(e => parseErrorContext(e.context));
    const devices = [...new Set(g.entries.map(e => deviceLabel(e.userAgent)))];
    const resolvedAt = err.resolved && err.resolvedAt?.toDate ? relativeTime(err.resolvedAt.toDate()).split(' · ')[0] : '';
    return [
        { text: groupSeenLine(g), kind: 'seen' },
        { text: diagnostic ? 'Slow save' : '', kind: 'diagnostic' },
        ...devices.map(d => ({ text: d ?? '', kind: 'device' })),
        { text: ctx.some(c => c.installed === true) ? 'Installed app' : '', kind: 'context' },
        { text: ctx.some(c => c.address === 'pages') ? 'GitHub Pages copy' : '', kind: 'context' },
        { text: ctx.some(c => c.early) ? 'During start-up' : '', kind: 'context' },
        // A browser refusing to link two scripts: a new version took over while the page was still loading, and the
        // reload that follows an update cured it (client-errors.js → isMidLoadUpdateError). Said, so it is not chased.
        { text: ctx.some(c => c.midLoad) ? 'Update arrived mid-load' : '', kind: 'update' },
        { text: resolvedAt && `Resolved ${resolvedAt}`, kind: 'resolved' },
    ].filter(c => c.text);
}

/** One report's line: when, who, on what, and which version. @param {Entry} e */
function reportLine(e) {
    const at = e.timestamp?.toDate ? e.timestamp.toDate() : null;
    return [at ? `${formatDayMonth(at)}, ${formatClock(at)}` : '—', memberWords(e),
        deviceLabel(e.userAgent) ?? 'Device not known', `v${e.appVersion ?? '—'}`].join(' · ');
}

/** Everything else, folded: each report's time, device and version, and the stack. @param {Group} g */
function rowDetails(g) {
    const details = make('details', 'error-stack-details');
    details.append(make('summary', '', g.count > 1 ? `Details · ${g.count} reports` : 'Details'));
    const list = make('ul', 'error-reports');
    for (const e of g.entries.slice(0, 10)) list.append(make('li', '', reportLine(e)));
    if (g.count > 10) list.append(make('li', '', `and ${g.count - 10} earlier`));
    details.append(list);
    if (g.first.stack) {
        const pre = make('pre', 'error-stack', g.first.stack);
        // The stack scrolls inside its own box (Satin §6.9), so a keyboard must be able to reach it:
        // a named region in the Tab order (axe: scrollable-region-focusable). Its
        // ring is the page's `.error-stack:focus-visible` (operations-accounts.css).
        pre.tabIndex = 0;
        pre.setAttribute('role', 'region');
        pre.setAttribute('aria-label', 'Technical details');
        details.append(pre);
    }
    return details;
}

/** An action button in the row's foot. @param {string} className @param {string} text */
function actionButton(className, text) {
    const btn = make('button', `btn-action btn-secondary ${className}`, text);
    btn.type = 'button';
    return btn;
}

/** "Copy details": the fault as Claude is to read it. @param {Group} g */
function copyButton(g) {
    const btn = actionButton('error-copy-btn', '⎘ Copy details');
    const say = (/** @type {string} */ text) => {
        btn.textContent = text;
        setTimeout(() => { btn.textContent = '⎘ Copy details'; }, 2000);
    };
    btn.addEventListener('click', () => {
        // Guard first: on iOS (and any non-secure context) `navigator.clipboard` can be
        // undefined, so `navigator.clipboard.writeText` would throw synchronously — the
        // `.catch()` below only handles a rejected Promise, not that throw.
        if (!navigator.clipboard?.writeText) { say('✗ Copy unavailable'); return; }
        navigator.clipboard.writeText(_formatForClaude(g.first, g)).then(() => say('✓ Copied')).catch(() => say('✗ Copy failed'));
    });
    return btn;
}

/**
 * @param {{onAttention?: (count: number, extra: {truncated: boolean}) => void, onWithdraw?: () => void}} [opts]
 *   `onWithdraw` — the count has become UNKNOWN (a refresh failed): the strip withdraws its
 *   item, exactly as the header chip clears. It kept "3 unresolved errors" above a failed panel.
 *   `onAttention` feeds the Needs-attention strip — called at the SAME moments the header count
 *   chip is set, with the same pair the chip is spelled from (`attentionBadge`), so the strip and the
 *   chip cannot disagree. Deliberately NOT called when the card
 *   load fails: the strip only claims what is known, and a reassuring zero from a failed read
 *   would be a lie (operations-attention.js header).
 *
 *   ── `opts` IS FORWARDED THROUGH EVERY RE-ENTRY, AND THAT IS THE WHOLE POINT ──────────
 *   This card re-invokes ITSELF twice — the in-place refresh after "Resolve all shown", and the
 *   retry button on a failed load. Called bare, the re-render sets the header chip while
 *   `onAttention` is undefined, so the chip and the strip disagree in both directions — up to a
 *   strip ABSENT over a card showing errors, a false all-clear on the page's own index of what
 *   needs attention.
 *
 *   `operations-account-setup.js` never had this because its `loadGaps` is a CLOSURE over `onAttention`; this is
 *   a module-level function re-invoked by name, so the options have to travel by hand. If you add
 *   another re-entry point, pass `opts`.
 */
async function initErrorLog(opts = {}) {
    const { onAttention } = opts;
    const content = document.getElementById('errorLogContent');
    if (!content) return;
    _rereadOnNotificationTap(opts);
    const seq = ++_loadSeq;
    const superseded = () => seq !== _loadSeq;

    try {
        await sessionReady;
        const got = (await withClaimRetry(getClientErrors)) || {};
        if (superseded()) return;   // a newer read owns the card now
        const { errors = [], truncated = false } = got;
        // More than 200 RESOLVED records exist, and the reader took an unordered 200 of them, so the
        // resolved rows below are the newest of that 200 — not necessarily the newest (pwa-5). Read
        // loosely: a reader without the flag has not cut the list.
        const resolvedTruncated = /** @type {any} */ (got).resolvedTruncated === true;

        // Read again on every return to this tab, and the admin leaves it with a row's Details open to paste into Claude.
        const putBack = keepPlace(content);
        content.innerHTML = '';

        // Visually-hidden live region so resolving an error is announced to AT
        // (the row just gains a strikethrough class otherwise — a silent change).
        const errStatus = document.createElement('div');
        errStatus.className = 'sr-only';
        errStatus.setAttribute('role', 'status');
        errStatus.setAttribute('aria-live', 'polite');
        content.appendChild(errStatus);

        // No-silent-caps: more than 100 unresolved ENTRIES exist and 100 are shown. "Resolve all
        // shown" re-reads and pulls the next batch; a per-row Resolve does not, so the note says how
        // the rest arrive. Entries, not errors: slow-save diagnostics share the cap and are not errors.
        if (truncated) {
            const note = document.createElement('p');
            note.className = 'error-truncation-note note-box note-box--amber';
            const diag = errors.filter(e => !e.resolved && isDiagnosticEntry(e)).length;
            setStatus(note, `⚠ More than 100 unresolved entries — showing 100${diag ? `, ${diag} of them slow-save diagnostics` : ''}. Resolve these to load the rest.`);
            content.appendChild(note);
        }

        // Resolve-all toolbar — after a bad release spikes many similar errors, one tap per row is a grind.
        // This resolves every unresolved error currently shown, then refreshes the card in place to pull the
        // next batch.
        let unresolvedShown = errors.filter(e => !e.resolved);
        // Header count chip: the unresolved backlog at a glance while the card is collapsed.
        // A floor ("2+") when the query cap hid entries; empty (→ :empty hides it) at a known zero — AND at a zero
        // that is only a floor (`errorChipText`), which the strip says in words.
        // Re-set on every render (resolve-all does a full refresh) and on each per-row resolve (via
        // _syncResolveAllBtn below), so it never goes stale.
        const _countChip = document.getElementById('errorLogCountChip');
        const _setCountChip = () => {
            // A resolve pressed in THIS list can land after the card has read again; the newer read owns the
            // chip and the strip then, and this list's count would overwrite theirs.
            if (superseded()) return;
            // Diagnostics are listed and resolvable, but never COUNTED as errors.
            const n = unresolvedShown.filter(e => !isDiagnosticEntry(e)).length;
            if (_countChip) _countChip.textContent = errorChipText(n, truncated);
            onAttention?.(n, { truncated });
        };
        _setCountChip();
        /** Keep the resolve-all button's count in step as individual resolves prune the
         *  snapshot; disable it when nothing unresolved remains shown. Assigned below. */
        let _syncResolveAllBtn = () => {};
        /** Each open row's own settling, so a "Resolve all shown" that partly failed draws the rows it DID resolve as
         *  resolved — left open, their own Resolve would re-stamp them (a new 90-day clock), and the group count and
         *  the chip would disagree. Filled as the rows are drawn. @type {Array<(ok: Set<string>) => void>} */
        const settleOpenRows = [];
        if (unresolvedShown.length > 0) {
            const bar = document.createElement('div');
            bar.className = 'error-log-toolbar';
            bar.setAttribute('data-row', 'toolbar');
            const allBtn = document.createElement('button');
            allBtn.type = 'button';
            allBtn.className = 'btn-action btn-secondary error-resolve-all-btn';
            allBtn.textContent = `✓ Resolve all shown (${unresolvedShown.length})`;
            _syncResolveAllBtn = () => {
                allBtn.textContent = unresolvedShown.length
                    ? `✓ Resolve all shown (${unresolvedShown.length})`
                    : '✓ All shown resolved';
                allBtn.disabled = unresolvedShown.length === 0;
                _setCountChip();
            };
            allBtn.addEventListener('click', async () => {
                allBtn.disabled = true;
                allBtn.textContent = 'Resolving…';
                bar.querySelector('.email-set-error')?.remove();
                // The batch is captured ONCE: a row's own Resolve finishing meanwhile replaces
                // `unresolvedShown` with a shorter array, and matching results by index against THAT would
                // blame a neighbour — "try again" then re-stamping a row that had resolved.
                const batch   = unresolvedShown;
                const count   = batch.length;
                const results = await Promise.allSettled(batch.map(e => withSlowSaveNotice(resolveClientError(e.id))));
                // …and a failure the row's own Resolve has since made good is no failure.
                const failedItems = batch.filter((e, i) => results[i].status === 'rejected' && unresolvedShown.some(u => u.id === e.id));
                // An outcome nobody knows (signed out mid-write, or refused by the page's write gate after
                // one) is said so, and the button stays off: another press would only be refused.
                const unknown = results.map(r => (r.status === 'rejected' ? unconfirmedWriteLine(r.reason, 'this batch of resolves', 'the Error Log') : null)).find(Boolean);
                if (failedItems.length) {
                    // Retry only the ones that FAILED — re-resolving the already-succeeded rows would
                    // reset their 90-day retention clock and inflate the count.
                    const succeeded = count - failedItems.length;
                    unresolvedShown = failedItems;
                    const ok = new Set(batch.filter((_, i) => results[i].status === 'fulfilled').map(e => e.id));
                    for (const settle of settleOpenRows) settle(ok);
                    // Chip in step with the pruned snapshot: this path sets its own "✗ N didn't resolve"
                    // button text and so bypasses `_syncResolveAllBtn`, which would leave the header chip on
                    // the pre-resolve count.
                    _setCountChip();
                    allBtn.disabled = !!unknown;
                    allBtn.textContent = unknown ? `${failedItems.length} not confirmed` : `✗ ${failedItems.length} didn’t resolve — try again`;
                    if (unknown) bar.append(writeLine(unknown));
                    errStatus.textContent = `${succeeded} resolved, ${failedItems.length} ${unknown ? 'not confirmed' : 'failed'}`;
                    return;   // leave the failed rows waiting, so the admin can retry just them
                }
                content.setAttribute('aria-busy', 'true');
                await initErrorLog(opts);   // in-place refresh — pulls the next batch, no page reload
                // Announce on the FRESH live region, after aria-busy cleared (the refresh's finally removes
                // it): set before the refresh, the message sat inside an aria-busy subtree that was then
                // destroyed, and screen readers heard nothing. It names what it resolved: a slow-save
                // diagnostic is not an error, and the chip and the strip leave it out.
                const freshStatus = content.querySelector('[role="status"]');
                const diag = batch.filter(isDiagnosticEntry).length;
                const said = [[count - diag, 'error'], [diag, 'slow-save diagnostic']]
                    .filter(([n]) => n).map(([n, what]) => `${n} ${what}${n === 1 ? '' : 's'}`);
                if (freshStatus) freshStatus.textContent = `${said.join(' and ')} resolved`;
            });
            bar.appendChild(allBtn);
            content.appendChild(bar);
        }

        if (errors.length === 0) {
            const none = document.createElement('p');
            none.className = 'email-count-done';
            setStatus(none, '✓ No errors recorded.');
            content.appendChild(none);
            return;
        }

        // Said once, where the resolved rows begin (or at the end, when none of them is shown).
        let resolvedCapSaid = !resolvedTruncated;
        const sayResolvedCap = () => {
            const note = Object.assign(document.createElement('p'), { className: 'error-truncation-note error-resolved-cap-note note-box note-box--amber',
                textContent: 'More than 200 resolved errors — the resolved entries shown may not be the most recent.' });
            content.appendChild(note);
            resolvedCapSaid = true;
        };
        // ONE ROW A FAULT (owner decision): the same fault on ten phones is one row, saying how often and how
        // many people, and its Resolve resolves every copy (client-errors.js → groupClientErrors). A resolved fault
        // that comes back is a new row: "it came back" is the finding.
        /** The heading over each run of rows — what is waiting, then what was resolved. */
        let labelled = '';
        /** "Waiting on you · N", kept, so a row resolved in this list takes its count down at once. */
        /** @type {HTMLElement|null} */ let openLabel = null;
        let openCount = 0;
        const sayLabel = (/** @type {'open'|'resolved'} */ state, /** @type {number} */ n) => {
            const h = document.createElement('p');
            h.className = `error-group-label error-group-label--${state}`;
            h.textContent = state === 'open' ? `Waiting on you · ${n}` : `Resolved recently · ${n}`;
            if (state === 'open') { openLabel = h; openCount = n; }
            content.appendChild(h);
            labelled = state;
        };
        /**
         * The row's own Resolve: every report of the fault at once.
         * @param {Group} g @param {{ row: HTMLElement, tile: HTMLElement, actions: HTMLElement, diagnostic: boolean }} at
         */
        const addResolve = (g, { row, tile, actions, diagnostic }) => {
            const labelFor = (/** @type {number} */ n) => (n > 1 ? `✓ Resolve all ${n}` : '✓ Resolve');
            const resolveBtn = actionButton('error-resolve-btn', labelFor(g.count));
            let rowResolved = false;
            /** Draw the row resolved where it stands, and take the group's count down now rather than at the
             *  next read. Once only, whichever Resolve landed it. */
            const markResolved = () => {
                if (rowResolved) return;
                rowResolved = true;
                row.classList.add('error-row--resolved');
                tile.textContent = '✓';
                openCount = Math.max(0, openCount - 1);
                if (openLabel) openLabel.textContent = `Waiting on you · ${openCount}`;
            };
            settleOpenRows.push(ok => {
                if (rowResolved) return;
                g.ids = g.ids.filter(id => !ok.has(id));
                if (g.ids.length) { resolveBtn.textContent = labelFor(g.ids.length); return; }
                markResolved();
                resolveBtn.remove();
            });
            resolveBtn.addEventListener('click', async () => {
                // Read BEFORE the button is disabled: disabling a focused control drops the focus to <body>.
                const hadFocus = document.activeElement === resolveBtn;
                resolveBtn.disabled = true;
                // Every report of the fault at once. withSlowSaveNotice: a write the server has not answered
                // says so, as Admin's and Settings' do, rather than sitting on a disabled button.
                // The list is taken ONCE: "Resolve all shown", landing during the wait, replaces `g.ids`, and the
                // answers below are matched to it by position.
                const ids = g.ids;
                const results = await Promise.allSettled(ids.map(id => withSlowSaveNotice(resolveClientError(id))));
                const okIds = ids.filter((_, i) => results[i].status === 'fulfilled');
                // Prune what landed from the resolve-all snapshot: without this, a later "Resolve all shown"
                // re-stamps it (fresh resolvedAt → a NEW 90-day retention clock) and overcounts.
                unresolvedShown = unresolvedShown.filter(u => !okIds.includes(u.id));
                _syncResolveAllBtn();
                const failed = results.filter(r => r.status === 'rejected');
                if (!failed.length) {
                    markResolved();
                    // Focus moves on BEFORE the button goes — to the next fault still waiting, else to the
                    // list — so a keyboard user carries on from here rather than from the top of the page.
                    if (hadFocus && focusDropped(resolveBtn)) focusAfterResolve(content, row);
                    resolveBtn.remove();
                    errStatus.textContent = resolvedLine({ count: g.count, diagnostic, name: namedMember(g.first) });
                    return;
                }
                // An UNKNOWN outcome is not a failure (AUTH_AND_SESSIONS 22): the write may still land, and
                // the page's write gate refuses the next one — so it says which, and Resolve stays off
                // rather than inviting a press that can only be refused.
                const reason = /** @type {PromiseRejectedResult} */ (failed[0]).reason;
                const unknown = unconfirmedWriteLine(reason, 'this resolve', 'the Error Log');
                if (unknown) { actions.append(writeLine(unknown)); return; }
                // Only the ones that failed are tried again.
                g.ids = g.ids.filter(id => !okIds.includes(id));
                resolveBtn.disabled = false;
                if (hadFocus && focusDropped(resolveBtn)) resolveBtn.focus();
                resolveBtn.textContent = '✗ Failed — try again';
                setTimeout(() => { resolveBtn.textContent = labelFor(g.ids.length); }, 3000);
            });
            actions.appendChild(resolveBtn);
        };
        const groups = groupClientErrors(errors);
        const groupsIn = (/** @type {boolean} */ resolved) => groups.filter(g => (g.first.resolved === true) === resolved).length;
        for (const g of groups) {
            const err = g.first;
            const state = err.resolved ? 'resolved' : 'open';
            if (labelled !== state) sayLabel(state, groupsIn(state === 'resolved'));
            if (err.resolved && !resolvedCapSaid) sayResolvedCap();
            const diagnostic = isDiagnosticEntry(err);
            const pageId = errorPageId(err.page);

            const row = make('div', 'error-row' + (err.resolved ? ' error-row--resolved' : '') + (diagnostic ? ' error-row--diagnostic' : ''));
            row.setAttribute('data-page', pageId ?? 'other');
            row.setAttribute('data-row', err.id);
            const { summary, tile } = rowHead(g, diagnostic, metaFor(PAGE_META, pageId));
            row.appendChild(summary);
            const chips = chipsFor(g, diagnostic);
            if (chips.length) {
                const strip = make('div', 'error-chips');
                strip.append(...chips.map(c => make('span', `error-chip error-chip--${c.kind}`, c.text)));
                row.appendChild(strip);
            }
            row.appendChild(rowDetails(g));
            const actions = make('div', 'error-actions');
            actions.appendChild(copyButton(g));
            if (!err.resolved) addResolve(g, { row, tile, actions, diagnostic });
            row.appendChild(actions);
            content.appendChild(row);
        }
        if (!resolvedCapSaid) sayResolvedCap();
        putBack();

    } catch (e) {
        console.error('[ErrorLog]', e);
        if (superseded()) return;   // a newer read owns the card, its chip and the strip
        // The count is now UNKNOWN — clear the header chip rather than let a pre-failure count (possibly just
        // resolved server-side) keep advertising on the collapsed card. Re-looked-up because _countChip is
        // scoped inside the try.
        const _chip = document.getElementById('errorLogCountChip');
        if (_chip) _chip.textContent = '';
        opts.onWithdraw?.();   // …and the strip with it — one fact, two voices
        cardLoadError(content, 'Couldn’t load error log — check your connection.', () => initErrorLog(opts));
    } finally {
        if (!superseded()) content.removeAttribute('aria-busy');
    }
}

/**
 * The header chip's text. `attentionBadge`'s spelling — "3", or "3+" when the read was cut — with one
 * exception (owner decision): a cut list in which no SHOWN entry is a counted error (all slow-save
 * diagnostics, or every error shown already resolved one by one) is BLANK, never "0+", which reads as nonsense
 * on a folded card. The card's amber note says the rest are still to load, and the strip says it in words.
 * @param {number} n counted errors shown and unresolved @param {boolean} truncated the read was cut
 * @returns {string}
 */
function errorChipText(n, truncated) {
    return n > 0 ? attentionBadge(n, truncated) : '';
}

/**
 * What the live region says when one row's Resolve lands — the row's own words: a slow-save diagnostic is
 * not called an error (as "Resolve all shown" says), and a session that named nobody is "name not known",
 * as the row says, never "Error from unknown".
 * @param {{ count: number, diagnostic: boolean, name: string|null }} what
 * @returns {string}
 */
function resolvedLine({ count, diagnostic, name }) {
    const kind = diagnostic ? 'slow save' : 'error';
    if (count > 1) return `${count} reports of this ${kind} marked resolved`;
    const Kind = kind.charAt(0).toUpperCase() + kind.slice(1);
    return name ? `${Kind} from ${name} marked resolved` : `${Kind} marked resolved — name not known`;
}

/** Has a just-disabled control lost the focus to nowhere — still on it, or fallen to <body>? Anywhere else,
 *  the admin moved it while the write ran, and it is theirs. @param {HTMLElement} btn */
function focusDropped(btn) {
    const at = document.activeElement;
    return !at || at === btn || at === document.body;
}

/**
 * After a row's Resolve: the next row's Resolve still waiting, else the list itself (focusable from code
 * only), which is where the next thing to read is.
 * @param {HTMLElement} content the card's list @param {HTMLElement} row the row just resolved
 */
function focusAfterResolve(content, row) {
    /** @type {Element|null} */ let next = row.nextElementSibling;
    while (next) {
        const btn = /** @type {HTMLButtonElement|null} */ (next.querySelector?.('.error-resolve-btn:not(:disabled)') ?? null);
        if (btn) { btn.focus(); return; }
        next = next.nextElementSibling;
    }
    content.tabIndex = -1;
    content.focus({ preventScroll: true });
}

/**
 * Build the plain-text block that gets pasted into Claude for diagnosis. It carries no member's name: the row
 * shows whose error it was, and a block pasted into a chat outside the app does not need to — the message,
 * page, version, device and time are the diagnosis.
 */
function _formatForClaude(/** @type {any} */ err, /** @type {{ count: number, people: number, unnamed: number, entries: Array<{ appVersion?: string }> } | null} */ g = null) {
    const at = err.timestamp?.toDate ? err.timestamp.toDate() : null;
    const when = at ? `${formatDayMonthYear(at)}, ${formatClock(at)}` : 'unknown';
    return [
        '🐛 App error — please diagnose',
        '',
        `App version: ${err.appVersion ?? '—'}`,
        `Page:        ${err.page ?? '—'}`,
        `Time:        ${when}`,
        `Device:      ${err.userAgent ?? '—'}`,
        ...(err.context ? [`Context:     ${err.context}`] : []),
        // How widespread, without whom: the copy goes into a chat outside the app (the test pins it nameless).
        ...(g && g.count > 1 ? [`Seen:        ${g.count} times, ${g.people + g.unnamed} ${g.people + g.unnamed === 1 ? 'session' : 'sessions'}, versions ${[...new Set(g.entries.map(e => e.appVersion))].join(', ')}`] : []),
        '',
        `Error: ${err.message ?? '—'}`,
        '',
        err.stack ? `Stack:\n${err.stack}` : '(no stack trace)',
    ].join('\n');
}

export { initErrorLog, errorChipText, resolvedLine };
