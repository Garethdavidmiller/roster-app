// @ts-check
/**
 * operations-errors.js — the Error Log card on operations.html. It reads Firestore and renders into its own card; it
 * touches no coordinator state and no other card.
 */
import { sessionReady } from './session.js';
import { formatDayMonth, formatDayMonthYear, formatClock } from './date-format.js';
import { withClaimRetry, getClientErrors, resolveClientError } from './firebase-client.js';
import { cardLoadError, relativeTime, PAGE_META, metaFor, keepPlace } from './operations-reports.js';

import { setStatus } from './status-text.js';
import { isDiagnosticEntry, DIAGNOSTIC_PREFIX, groupClientErrors, groupSeenLine, errorPageId, deviceLabel, parseErrorContext } from './client-errors.js';
import { attentionBadge } from './operations-attention.js';
import { unconfirmedWriteLine, failureAdvice } from './claim-retry.js';
import { withSlowSaveNotice } from './slow-save.js';
import { focusStillWith } from './two-tap.js';

/** A line under a control that says what became of its write. @param {string} text @returns {HTMLSpanElement} */
function writeLine(text) {
    const msg = Object.assign(document.createElement('span'), { className: 'email-set-error', textContent: text });
    msg.setAttribute('role', 'alert');
    return msg;
}
let _tapRereadWired = false;
/**
 * Numbers each read. Two can overlap, and only the NEWEST may paint: an older snapshot landing last would repaint the
 * card, chip and strip with entries since resolved.
 */
let _loadSeq = 0;
/**
 * A tap on the Error Log notification while Operations is ALREADY open only changes the hash, so without this the
 * card opens over the entries read at page load. operations-app.js STRIPS the hash in the same event, so this reads
 * the one the event carried (`newURL`), never `location.hash`. It lives here because the re-read must carry this
 * card's `opts`. Wired once.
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
/** One fault: every record of it, newest first. @typedef {ReturnType<typeof groupClientErrors<Entry>>[number]} Group */

/** @template {keyof HTMLElementTagNameMap} K @param {K} tag @param {string} className @param {string} [text] */
function make(tag, className, text) {
    const el = document.createElement(tag);
    if (className) el.className = className;   // never an empty class attribute
    if (text !== undefined) el.textContent = text;
    return el;
}

/** Null for a session that named nobody, which records 'unknown'. @param {Entry} e @returns {string|null} */
const namedMember = (e) => (typeof e.memberName === 'string' && e.memberName && e.memberName !== 'unknown' ? e.memberName : null);
/** @param {Entry} e */
const memberWords = (e) => namedMember(e) ?? 'Name not known';

/**
 * The message, less the prefix a diagnostic's chip already says ("Slow save").
 * @param {Entry} err @param {boolean} diagnostic
 */
function rowTitle(err, diagnostic) {
    const msg = String(err.message ?? '—');
    if (!diagnostic) return msg;
    const title = msg.slice(DIAGNOSTIC_PREFIX.length).replace(/^[\s:—-]+/, '') || msg;
    return title.charAt(0).toUpperCase() + title.slice(1);
}

/** @param {Entry} err @param {boolean} diagnostic @param {{ emoji: string }|null} pageMeta */
function tileIcon(err, diagnostic, pageMeta) {
    if (err.resolved) return '✓';
    if (diagnostic) return '⏱';
    return pageMeta ? pageMeta.emoji : '⚠';
}

/**
 * The head: the page's tile, the message as the title, and one quiet line of where and when.
 * @param {Group} g @param {boolean} diagnostic
 * @param {{ emoji: string, label: string }|null} pageMeta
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
    // OTHER PEOPLE, never other reports: one person who met it twice is one person.
    const others = g.people + g.unnamed - 1;
    if (others > 0) who.append(make('span', 'error-others', ` and ${others} more`));
    const head = make('div', 'error-head');
    head.append(make('span', 'error-msg', rowTitle(err, diagnostic)), meta, who);
    const summary = make('div', 'error-summary');
    summary.append(tile, head);
    return { summary, tile };
}

/**
 * How often, on what, and the context that changes the diagnosis.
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
        // A new version took over while the page was loading, and the reload that follows an update cured it
        // (isMidLoadUpdateError). Said, so it is not chased.
        { text: ctx.some(c => c.midLoad) ? 'Update arrived mid-load' : '', kind: 'update' },
        { text: resolvedAt && `Resolved ${resolvedAt}`, kind: 'resolved' },
    ].filter(c => c.text);
}

/** @param {Entry} e */
function reportLine(e) {
    const at = e.timestamp?.toDate ? e.timestamp.toDate() : null;
    return [at ? `${formatDayMonth(at)}, ${formatClock(at)}` : '—', memberWords(e),
        deviceLabel(e.userAgent) ?? 'Device not known', `v${e.appVersion ?? '—'}`].join(' · ');
}

/** Everything else, folded: each report, and the stack. @param {Group} g */
function rowDetails(g) {
    const details = make('details', 'error-stack-details fold');
    details.append(make('summary', '', g.count > 1 ? `Details · ${g.count} reports` : 'Details'));
    const list = make('ul', 'error-reports');
    list.setAttribute('role', 'list');
    for (const e of g.entries.slice(0, 10)) list.append(make('li', '', reportLine(e)));
    if (g.count > 10) list.append(make('li', '', `and ${g.count - 10} earlier`));
    details.append(list);
    if (g.first.stack) {
        const pre = make('pre', 'error-stack', g.first.stack);
        // The stack scrolls inside its own box, so a keyboard must reach it: a named region in the Tab order (axe:
        // scrollable-region-focusable).
        pre.tabIndex = 0;
        pre.setAttribute('role', 'region');
        pre.setAttribute('aria-label', 'Technical details');
        details.append(pre);
    }
    return details;
}

/** @param {string} className @param {string} text */
function actionButton(className, text) {
    const btn = make('button', `btn-action btn-secondary btn-small ${className}`, text);
    btn.type = 'button';
    return btn;
}

/** @param {Group} g */
function copyButton(g) {
    const btn = actionButton('error-copy-btn', '⎘ Copy details');
    const say = (/** @type {string} */ text) => {
        btn.textContent = text;
        setTimeout(() => { btn.textContent = '⎘ Copy details'; }, 2000);
    };
    btn.addEventListener('click', () => {
        // `navigator.clipboard` can be undefined (iOS, any non-secure context), which throws before a promise exists
        // to `.catch()`.
        if (!navigator.clipboard?.writeText) { say('✗ Copy unavailable'); return; }
        navigator.clipboard.writeText(_formatForClaude(g.first, g)).then(() => say('✓ Copied')).catch(() => say('✗ Copy failed'));
    });
    return btn;
}

/**
 * @param {{onAttention?: (count: number, extra: {truncated: boolean}) => void, onWithdraw?: () => void}} [opts]
 *   `onAttention` feeds the Needs-attention strip, at the SAME moments and with the same pair as the header chip, so
 *   the two cannot disagree. NOT called when the load fails: a reassuring zero from a failed read would be a lie.
 *   `onWithdraw` — a refresh failed, so the count is UNKNOWN and the strip drops its item as the chip clears.
 *
 *   ── `opts` IS FORWARDED THROUGH EVERY RE-ENTRY ──
 *   This card re-invokes ITSELF: after "Resolve all shown", from the retry button, on a notification tap. Called
 *   bare, `onAttention` is undefined and the strip can be ABSENT over a card showing errors, a false all-clear. If
 *   you add another re-entry point, pass `opts`.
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
        // More than 200 RESOLVED records exist, and the reader took an unordered 200, so the resolved rows below may
        // not be the newest. Read loosely: a reader without the flag has not cut the list.
        const resolvedTruncated = /** @type {any} */ (got).resolvedTruncated === true;

        // The admin leaves this tab with a row's Details open to paste into Claude, and every return reads again.
        const putBack = keepPlace(content);
        content.innerHTML = '';

        // Announces a resolve to a screen reader; on screen the row only gains a strikethrough.
        const errStatus = document.createElement('div');
        errStatus.className = 'sr-only';
        errStatus.setAttribute('role', 'status');
        errStatus.setAttribute('aria-live', 'polite');
        content.appendChild(errStatus);

        // No silent caps: more than 100 unresolved ENTRIES exist and 100 are shown. "Entries", not errors: slow-save
        // diagnostics share the cap. The note says how the rest arrive, because a per-row Resolve does not fetch
        // them.
        if (truncated) {
            const note = document.createElement('p');
            note.className = 'error-truncation-note note-box note-box--amber';
            const diag = errors.filter(e => !e.resolved && isDiagnosticEntry(e)).length;
            setStatus(note, `⚠ More than 100 unresolved entries — showing 100${diag ? `, ${diag} of them slow-save diagnostics` : ''}. Resolve these to load the rest.`);
            content.appendChild(note);
        }

        /**
         * A RESOLVE THAT ANSWERS AFTER THE LIST WAS READ AGAIN (every return to the tab reads it). The row it was
         * pressed on has left the page, so where one landed the list is read once more, or it would still be shown
         * waiting; what did not is said on the row that stands there now, its button off where nobody knows the
         * outcome (the write gate would refuse another press).
         * @param {string} rowId a row's `data-row` @param {{ landed: boolean, line?: string, unknown?: boolean }} answer
         */
        const answerOnNewList = async (rowId, { landed, line, unknown = false }) => {
            if (landed) await initErrorLog(opts);
            const live = [...content.querySelectorAll('[data-row]')].find(r => r.getAttribute('data-row') === rowId);
            const btn = /** @type {HTMLButtonElement|null|undefined} */ (live?.querySelector('.error-resolve-btn, .error-resolve-all-btn'));
            if (!line || !btn?.parentElement) return;
            if (unknown) btn.disabled = true;
            btn.parentElement.querySelector('.email-set-error')?.remove();
            btn.parentElement.append(writeLine(line));
        };

        // Resolve all: after a bad release one tap per row is a grind. It resolves what is shown, then refreshes in
        // place to pull the next batch.
        let unresolvedShown = errors.filter(e => !e.resolved);
        // Header count chip, for the collapsed card (`errorChipText`). Re-set on every render and every per-row
        // resolve.
        const _countChip = document.getElementById('errorLogCountChip');
        const _setCountChip = () => {
            // A resolve pressed in THIS list can land after the card has read again; the newer read owns the chip and
            // the strip.
            if (superseded()) return;
            // Diagnostics are listed and resolvable, but never COUNTED as errors.
            const n = unresolvedShown.filter(e => !isDiagnosticEntry(e)).length;
            if (_countChip) _countChip.textContent = errorChipText(n, truncated);
            onAttention?.(n, { truncated });
        };
        _setCountChip();
        /** Keeps the resolve-all button's count in step with individual resolves. Assigned below. */
        let _syncResolveAllBtn = () => {};
        /**
         * Each open row's own settling, so a "Resolve all shown" that partly failed draws the rows it DID resolve as
         * resolved: left open, their own Resolve would re-stamp them (a new 90-day clock).
         * @type {Array<(ok: Set<string>) => void>}
         */
        const settleOpenRows = [];
        if (unresolvedShown.length > 0) {
            const bar = document.createElement('div');
            bar.className = 'error-log-toolbar';
            bar.setAttribute('data-row', 'toolbar');
            const allBtn = document.createElement('button');
            allBtn.type = 'button';
            allBtn.className = 'btn-action btn-secondary error-resolve-all-btn';
            allBtn.textContent = `✓ Resolve all shown (${unresolvedShown.length})`;
            // Sending, or ended with an outcome nobody knows: a row's own Resolve must not hand the button back.
            let held = false;
            _syncResolveAllBtn = () => {
                _setCountChip();
                sayOpenCount();
                if (held) return;
                allBtn.textContent = unresolvedShown.length
                    ? `✓ Resolve all shown (${unresolvedShown.length})`
                    : '✓ All shown resolved';
                allBtn.disabled = unresolvedShown.length === 0;
            };
            allBtn.addEventListener('click', async () => {
                const hadFocus = document.activeElement === allBtn;   // a disabled button lets go of the keyboard
                held = true;
                allBtn.disabled = true;
                allBtn.textContent = 'Resolving…';
                bar.querySelector('.email-set-error')?.remove();
                // Captured ONCE: a row's own Resolve finishing meanwhile shortens `unresolvedShown`, and matching
                // results by index against THAT would blame a neighbour.
                const batch   = unresolvedShown;
                const count   = batch.length;
                const results = await Promise.allSettled(batch.map(e => withSlowSaveNotice(resolveClientError(e.id))));
                // A failure the row's own Resolve has since made good is no failure.
                const failedItems = batch.filter((e, i) => results[i].status === 'rejected' && unresolvedShown.some(u => u.id === e.id));
                // An outcome nobody knows is said so, and the button stays off: the write gate would refuse another
                // press.
                const unknown = results.map(r => (r.status === 'rejected' ? unconfirmedWriteLine(r.reason, 'this batch of resolves', 'the Error Log') : null)).find(Boolean);
                if (failedItems.length) {
                    // Retry only the ones that FAILED: re-resolving the others would reset their 90-day retention
                    // clock.
                    const succeeded = count - failedItems.length;
                    const why = /** @type {PromiseRejectedResult} */ (results.find(r => r.status === 'rejected')).reason;
                    const line = unknown ?? `${succeeded ? `${succeeded} resolved. ` : ''}${failedItems.length} didn’t resolve — ${failureAdvice(why)}`;
                    if (superseded()) { await answerOnNewList('toolbar', { landed: succeeded > 0, line, unknown: !!unknown }); return; }
                    unresolvedShown = failedItems;
                    const ok = new Set(batch.filter((_, i) => results[i].status === 'fulfilled').map(e => e.id));
                    for (const settle of settleOpenRows) settle(ok);
                    held = !!unknown;
                    _syncResolveAllBtn();
                    if (unknown) allBtn.textContent = `${failedItems.length} not confirmed`;
                    bar.append(writeLine(line));
                    if (held) bar.tabIndex = -1;
                    if (hadFocus && focusStillWith(allBtn)) (held ? bar : allBtn).focus({ preventScroll: true });
                    return;   // the failed rows stay, to be retried
                }
                content.setAttribute('aria-busy', 'true');
                await initErrorLog(opts);   // pulls the next batch
                if (hadFocus && focusStillWith(allBtn)) {
                    const next = /** @type {HTMLElement|null} */ (content.querySelector('.error-resolve-all-btn'));
                    if (!next) content.tabIndex = -1;
                    (next ?? content).focus({ preventScroll: true });
                }
                // On the FRESH live region, after aria-busy cleared: set before the refresh, a screen reader heard
                // nothing. A slow-save diagnostic is not called an error.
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

        // Said once, where the resolved rows begin (or at the end, when none is shown).
        let resolvedCapSaid = !resolvedTruncated;
        const sayResolvedCap = () => {
            const note = Object.assign(document.createElement('p'), { className: 'error-truncation-note error-resolved-cap-note note-box note-box--amber',
                textContent: 'More than 200 resolved errors — the resolved entries shown may not be the most recent.' });
            content.appendChild(note);
            resolvedCapSaid = true;
        };
        // ONE ROW A FAULT (owner decision): the same fault on ten phones is one row, and its Resolve resolves every
        // copy (groupClientErrors). A resolved fault that comes back is a new row: "it came back" is the finding.
        /** The heading over each run of rows. */
        let labelled = '';
        /** The open rows' heading, kept, so a row resolved here takes its count down at once. */
        /** @type {HTMLElement|null} */ let openLabel = null;
        let openCount = 0;
        /** "Waiting on you · 2 (5 reports)": rows, and what the count on the card and on Resolve all is of where they differ. */
        const sayOpenCount = () => {
            const reports = unresolvedShown.length;
            if (openLabel) openLabel.textContent = `Waiting on you · ${openCount}${reports > openCount && openCount ? ` (${reports} reports)` : ''}`;
        };
        const sayLabel = (/** @type {'open'|'resolved'} */ state, /** @type {number} */ n) => {
            const h = document.createElement('p');
            h.className = `error-group-label error-group-label--${state}`;
            if (state === 'open') { openLabel = h; openCount = n; sayOpenCount(); }
            else h.textContent = `Resolved recently · ${n}`;
            content.appendChild(h);
            labelled = state;
        };
        /**
         * The row's own Resolve: every report of the fault at once.
         * @param {Group} g
         * @param {{ row: HTMLElement, tile: HTMLElement, actions: HTMLElement, diagnostic: boolean }} at
         */
        const addResolve = (g, { row, tile, actions, diagnostic }) => {
            const labelFor = (/** @type {number} */ n) => (n > 1 ? `✓ Resolve all ${n}` : '✓ Resolve');
            const resolveBtn = actionButton('error-resolve-btn', labelFor(g.count));
            let rowResolved = false;
            /** Draw the row resolved where it stands. Once only, whichever Resolve landed it. */
            const markResolved = () => {
                if (rowResolved) return;
                rowResolved = true;
                row.classList.add('error-row--resolved');
                tile.textContent = '✓';
                openCount = Math.max(0, openCount - 1);
                sayOpenCount();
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
                actions.querySelector('.email-set-error')?.remove();   // the last try's
                // The list is taken ONCE: "Resolve all shown", landing during the wait, replaces `g.ids`, and the
                // answers below are matched by position.
                const ids = g.ids;
                const results = await Promise.allSettled(ids.map(id => withSlowSaveNotice(resolveClientError(id))));
                const okIds = ids.filter((_, i) => results[i].status === 'fulfilled');
                // Prune what landed, or a later "Resolve all shown" re-stamps it (a NEW 90-day clock) and overcounts.
                unresolvedShown = unresolvedShown.filter(u => !okIds.includes(u.id));
                _syncResolveAllBtn();
                const failed = results.filter(r => r.status === 'rejected');
                const done = resolvedLine({ count: g.count, diagnostic, name: namedMember(g.first) });
                if (superseded() && !failed.length) {
                    await answerOnNewList(g.first.id, { landed: true });
                    const fresh = content.querySelector('[role="status"]');   // this list's own has left the page with it
                    if (fresh) fresh.textContent = done;
                    return;
                }
                if (!failed.length) {
                    markResolved();
                    // Focus moves on BEFORE the button goes, so a keyboard user carries on from here.
                    if (hadFocus && focusStillWith(resolveBtn)) focusAfterResolve(content, row);
                    resolveBtn.remove();
                    errStatus.textContent = done;
                    return;
                }
                // An UNKNOWN outcome is not a failure (AUTH_AND_SESSIONS 22): the write may still land, and the write
                // gate refuses the next one, so Resolve stays off.
                const reason = /** @type {PromiseRejectedResult} */ (failed[0]).reason;
                const unknown = unconfirmedWriteLine(reason, 'this resolve', 'the Error Log');
                const line = unknown ?? `Couldn’t resolve ${failed.length > 1 ? 'these' : 'this'} — ${failureAdvice(reason)}`;
                if (superseded()) { await answerOnNewList(g.first.id, { landed: okIds.length > 0, line, unknown: !!unknown }); return; }
                actions.append(writeLine(line));
                if (unknown) return;
                g.ids = g.ids.filter(id => !okIds.includes(id));
                resolveBtn.disabled = false;
                resolveBtn.textContent = labelFor(g.ids.length);
                if (hadFocus && focusStillWith(resolveBtn)) resolveBtn.focus();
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
        // The count is UNKNOWN: clear the chip rather than let an old count keep advertising on the collapsed card.
        const _chip = document.getElementById('errorLogCountChip');
        if (_chip) _chip.textContent = '';
        opts.onWithdraw?.();   // …and the strip with it
        cardLoadError(content, 'Couldn’t load the error log — check your connection.', () => initErrorLog(opts));
    } finally {
        if (!superseded()) content.removeAttribute('aria-busy');
    }
}

/**
 * The header chip's text: `attentionBadge`'s spelling, with one exception (owner decision). A cut list in which no
 * SHOWN entry is a counted error is BLANK, never "0+", which reads as nonsense on a folded card; the amber note says
 * the rest are still to load, and the strip says it in words.
 * @param {number} n counted errors shown and unresolved @param {boolean} truncated the read was cut
 * @returns {string}
 */
function errorChipText(n, truncated) {
    return n > 0 ? attentionBadge(n, truncated) : '';
}

/**
 * What the live region says when one row's Resolve lands, in the row's own words: a slow save is not called an error,
 * and a session that named nobody is never "Error from unknown".
 * @param {{ count: number, diagnostic: boolean, name: string|null }} what
 * @returns {string}
 */
function resolvedLine({ count, diagnostic, name }) {
    const kind = diagnostic ? 'slow save' : 'error';
    if (count > 1) return `${count} reports of this ${kind} marked resolved`;
    const Kind = kind.charAt(0).toUpperCase() + kind.slice(1);
    return name ? `${Kind} from ${name} marked resolved` : `${Kind} marked resolved — name not known`;
}

/**
 * After a row's Resolve: the next Resolve still waiting, else the list itself (focusable from code only).
 * @param {HTMLElement} content @param {HTMLElement} row the row just resolved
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
 * The plain-text block to paste into Claude. It carries NO MEMBER'S NAME: it goes into a chat outside the app, and
 * the message, page, version, device and time are the diagnosis.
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
        // How widespread, without whom (the test pins it nameless).
        ...(g && g.count > 1 ? [`Seen:        ${g.count} times, ${g.people} ${g.people === 1 ? 'person' : 'people'}${g.unnamed ? `, ${g.unnamed} unnamed` : ''}, versions ${[...new Set(g.entries.map(e => e.appVersion))].join(', ')}`] : []),
        '',
        `Error: ${err.message ?? '—'}`,
        '',
        err.stack ? `Stack:\n${err.stack}` : '(no stack trace)',
    ].join('\n');
}

export { initErrorLog, errorChipText, resolvedLine };
