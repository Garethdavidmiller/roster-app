// @ts-check
/**
 * operations-doc-links.js — Operations → Document links: give every stored Huddle, Circular and Newsletter file a NEW
 * link, so that every old copy of its link stops working (owner decision — ARCHITECTURE.md EXC-007). The work is the
 * server's (`rotateDocumentLinks`, functions/documents.js); its rules are functions/doc-link-rotation.js.
 *
 * ── CHECK FIRST, THEN REPLACE, BEHIND A CONFIRM ──
 * "Check the links" asks for a PREVIEW (`rotate: false`), which changes nothing and says what a run would touch. Only
 * then is "Replace the links" offered, and it asks again. The server is the safety: a body that does not say `rotate:
 * true` exactly is a preview there too.
 *
 * ── THREE OUTCOMES, THREE SENTENCES ──
 * It worked · it did not run · nobody knows. A run whose answer never came back may have finished, so it is reported
 * as neither failed nor done: it says so, and that running it again is safe (a run only ever issues fresh keys).
 * "Nothing ran" is said for a refusal (4xx, but not a 408 timeout), the endpoint's own "could not read" (503 with
 * `changed: false` — the platform has 503s of its own), and a request that never LEFT (no sign-in token). A failed
 * fetch is nobody-knows: "Failed to fetch" is also said when the connection dropped after the request had gone.
 *
 * ── A PREVIEW THAT COULD NOT CHECK SAYS SO ──
 * Unread files are counted in no box, so when nothing can be offered and some went unchecked, the card leads with
 * that — never "No file has a link that still works", which may be untrue of every one of them.
 *
 * ── NEWER FIELDS MAY BE ABSENT ──
 * Functions and Hosting deploy in parallel, so an older server's report may lack `unlinkedTooNew`, `recordsDeadLink`
 * and `recordsMended`: each is read as none. Present and malformed, any of them makes the answer unreadable.
 *
 * ── A DOCUMENT WHOSE LINK NO LONGER OPENS ITS FILE ──
 * Staff still open it, with the app's fresh link; only the fallback is broken, and Replace mends it. Its file is
 * always counted as in use, so Replace is already offered for it; adding it to the offer separately would offer
 * Replace with no file to confirm. A run then says how many it mended (`recordsMended`).
 *
 * ── AN UPDATE WAITS FOR THE ANSWER ──
 * A run can take minutes, and its report is the only record of what it did. So while a check or a run waits, from the
 * token to the answer, `docLinksRequestInFlight()` holds an update's reload (operations-app.js `_opsBusy`).
 *
 * The wording and the request are pure, and tested in Node (operations-doc-links.test.mjs).
 */
import { fetchWithTimeout, serverRefusal } from './fetch-timeout.js';
import { endpointSentence, isMarkup } from './operations-reset.js';
import { functionUrl } from './function-url.js';

/** A preview unless the body says `rotate: true`. */
export const ROTATE_LINKS_URL = functionUrl('rotateDocumentLinks');
/** Past the endpoint's own 300 s limit, so the platform's answer arrives before this gives up. */
const ROTATE_TIMEOUT_MS = 310_000;

let _inFlight = 0;

/** Operations' sign that an update's reload must wait (header). @returns {boolean} */
export function docLinksRequestInFlight() {
    return _inFlight > 0;
}

/** @param {number} n @param {string} one @param {string} many */
const count = (n, one, many) => `${n} ${n === 1 ? one : many}`;

/**
 * Files a link this cannot read may open: left exactly as they are. Named in a preview and a run's report alike, so
 * nobody takes a held file for a replaced one.
 * @param {number} n
 */
const heldLine = (n) => (n === 1
    ? '1 file is left as it is, old link and all: a document’s link this can’t read may open it.'
    : `${n} files are left as they are, old links and all: documents’ links this can’t read may open them.`);

/**
 * Unused files from the last day keep their links: an upload may still be saving the document that names one.
 * @param {number} n @param {boolean} ran  a run's report rather than a preview's
 */
const tooNewLine = (n, ran) => (n === 1
    ? `1 file from the last day isn’t used by the app, so its link ${ran ? 'was' : 'is'} left working, in case an upload is still saving the document that uses it. Check again tomorrow to finish it.`
    : `${n} files from the last day aren’t used by the app, so their links ${ran ? 'were' : 'are'} left working, in case uploads are still saving the documents that use them. Check again tomorrow to finish them.`);

/** Documents whose stored link names a key their file no longer carries (header). @param {number} n */
const deadLinkLine = (n) => (n === 1
    ? '1 document’s link no longer opens its file. Staff still open the document — the app opens it with a fresh link of its own, and uses this one only if that fails. Replacing the links fixes it.'
    : `${n} documents’ links no longer open their files. Staff still open the documents — the app opens them with fresh links of its own, and uses these only if that fails. Replacing the links fixes them.`);

/** Documents a run mended. @param {number} n */
const mendedLine = (n) => (n === 1
    ? '1 document whose link no longer opened its file now has a working link.'
    : `${n} documents whose links no longer opened their files now have working links.`);

/** What `requestLinkRotation` throws when the request never left. */
const NOT_SENT = 'doc-links/not-sent';

/**
 * Ask the server for a preview, or for a run. A token that cannot be had is thrown as NOT_SENT: a run cannot have
 * started.
 * @param {{ rotate: boolean, getToken: () => Promise<string>, fetchFn?: typeof fetchWithTimeout }} opts
 * @returns {Promise<any>} the server's report
 */
export async function requestLinkRotation({ rotate, getToken, fetchFn = fetchWithTimeout }) {
    let token;
    try {
        token = await getToken();
    } catch (err) {
        throw Object.assign(new Error('The request was not sent: no sign-in token.'), { code: NOT_SENT, cause: err });
    }
    const r = await fetchFn(ROTATE_LINKS_URL, {
        method:  'POST',
        headers: { 'Authorization': `Bearer ${token}`, 'Content-Type': 'application/json' },
        body:    JSON.stringify({ rotate: rotate === true }),
    }, ROTATE_TIMEOUT_MS);
    if (!r.ok) { const e = await r.text(); throw new Error(`Server responded ${r.status}: ${e}`); }
    return r.json();
}

/** @param {any} n */
const isCount = (n) => Number.isInteger(n) && n >= 0;

/**
 * A report this card can read: every count a number, and the failures a list. The newer counts may be absent
 * (header).
 * @param {any} r
 */
function isReport(r) {
    return !!r && typeof r === 'object' && Array.isArray(r.failed)
        && ['files', 'linked', 'unlinkedWithKey', 'held', 'recordsMissingFile', 'recordsUnreadable',
            'rotated', 'cleared', 'changedDuringRun'].every(k => isCount(r[k]))
        && ['unlinkedTooNew', 'recordsDeadLink', 'recordsMended'].every(k => r[k] === undefined || isCount(r[k]));
}

/**
 * What a preview found, as lines. `null`: an answer that cannot be read — NOT "nothing to replace".
 * @param {any} report
 * @returns {{ lines: string[], canReplace: boolean } | null}
 */
export function describePreview(report) {
    if (!isReport(report) || report.rotate !== false) return null;
    const { files, linked, unlinkedWithKey, recordsMissingFile, recordsUnreadable } = report;
    const tooNew = report.unlinkedTooNew ?? 0;
    const deadLinks = report.recordsDeadLink ?? 0;
    const unchecked = report.failed.length;
    const lines = [];
    if (linked) {
        lines.push(linked === 1
            ? '1 file is in use. It gets a new link, and old copies of its link stop working.'
            : `${linked} files are in use. Each gets a new link, and old copies of their links stop working.`);
    }
    if (deadLinks) lines.push(deadLinkLine(deadLinks));
    if (unlinkedWithKey) {
        lines.push(unlinkedWithKey === 1
            ? '1 older file is no longer used by the app. Its link will simply stop working.'
            : `${unlinkedWithKey} older files are no longer used by the app. Their links will simply stop working.`);
    }
    if (tooNew) lines.push(tooNewLine(tooNew, false));
    if (recordsMissingFile) {
        lines.push(recordsMissingFile === 1
            ? '1 document points at a file that is no longer there, so its link already doesn’t work.'
            : `${recordsMissingFile} documents point at files that are no longer there, so their links already don’t work.`);
    }
    if (recordsUnreadable) {
        lines.push(recordsUnreadable === 1
            ? '1 document has a link this can’t read. It will be left as it is.'
            : `${recordsUnreadable} documents have links this can’t read. They will be left as they are.`);
    }
    if (report.held) lines.push(heldLine(report.held));
    // A dead link's file is among those in use, so `linked` already offers Replace for it.
    const canReplace = linked + unlinkedWithKey > 0;
    if (canReplace) {
        if (unchecked) lines.push(`${count(unchecked, 'file', 'files')} couldn’t be checked.`);
        lines.push('Nothing has changed yet. Staff won’t notice the change: the app opens documents with fresh links of its own.');
    } else if (unchecked) {
        // Unchecked files are in no box above, so "nothing to replace" may be untrue of every one.
        lines.unshift(`${count(unchecked, 'file', 'files')} couldn’t be checked, so it isn’t known yet whether there is anything to replace. Check the links again in a minute.`);
    } else {
        lines.unshift(files === 0
            ? 'No Huddle, Circular or Newsletter files were found, so there is nothing to replace.'
            : report.held
                ? 'There is nothing this can safely replace.'
                : tooNew
                    ? 'There is nothing to replace yet.'
                    : 'No file has a link that still works, so there is nothing to replace.');
    }
    return { lines, canReplace };
}

/**
 * What a run did; `null` for an answer that cannot be read. One that changed nothing does not begin "Done.".
 * @param {any} report
 * @returns {{ lines: string[], ok: boolean } | null}  ok: nothing failed
 */
export function describeResult(report) {
    if (!isReport(report) || report.rotate !== true) return null;
    const { rotated, cleared, changedDuringRun, failed } = report;
    const tooNew = report.unlinkedTooNew ?? 0;
    const mended = report.recordsMended ?? 0;
    const lines = [];
    if (rotated) {
        lines.push(rotated === 1
            ? 'Done. 1 file has a new link, so old copies of its link no longer work.'
            : `Done. ${rotated} files have new links, so old copies of their links no longer work.`);
    }
    if (cleared) {
        lines.push(`${rotated ? '' : 'Done. '}${cleared === 1
            ? '1 unused file had its link switched off.'
            : `${cleared} unused files had their links switched off.`}`);
    }
    if (mended) lines.push(mendedLine(mended));
    if (tooNew) lines.push(tooNewLine(tooNew, true));
    if (changedDuringRun) {
        lines.push(changedDuringRun === 1
            ? '1 file changed while this ran — a new upload, perhaps — so it was left alone. Check the links again to finish it.'
            : `${changedDuringRun} files changed while this ran — new uploads, perhaps — so they were left alone. Check the links again to finish them.`);
    }
    if (report.held) lines.push(heldLine(report.held));
    if (failed.length) {
        lines.push(failed.length === 1
            ? '1 file couldn’t be changed, and its old link still works. Press Replace the links again — it’s safe to run again.'
            : `${failed.length} files couldn’t be changed, and their old links still work. Press Replace the links again — it’s safe to run again.`);
    }
    if (!lines.length) lines.push('Nothing needed changing.');
    return { lines, ok: failed.length === 0 };
}

/** @param {any} err */
function answerOf(err) {
    const m = /^Server responded (\d{3}): ([\s\S]*)$/.exec(String((err && err.message) || ''));
    if (!m) return { status: null, body: null };
    let body = null;
    try { body = JSON.parse(m[2]); } catch { /* the platform's page, not the endpoint's answer */ }
    return { status: Number(m[1]), body };
}

/**
 * A refusal's reason, fit to show: the platform's (a 404 before the function is deployed, say) is a web page, not a
 * reason.
 * @param {{ status: number, reason: string }} refused
 */
const reasonOf = (refused) => (isMarkup(refused.reason) ? `the server answered ${refused.status}` : refused.reason);

/**
 * Why a CHECK failed. The connection is named only when no answer came at all — never for a 500 or the endpoint's own
 * 503.
 * @param {any} err
 */
export function checkFailure(err) {
    const refused = serverRefusal(err);
    if (refused) return `Couldn’t check the links: ${reasonOf(refused)}`;
    const answered = /^Server responded (5\d\d): ([\s\S]*)$/.exec(String(err?.message ?? ''));
    if (!answered) return 'Couldn’t check the links — check your connection and try again.';
    if (answerOf(err).body?.changed === false) return 'Couldn’t check the links: the server couldn’t read the documents. Try again in a minute.';
    const line = endpointSentence(answered[2]);
    return line ? `Couldn’t check the links: ${line.replace(/[.\s]+$/, '')}. Try again in a few minutes.`
        : `Couldn’t check the links: the server answered ${answered[1]}. Try again in a few minutes.`;
}

const UNKNOWN = 'It isn’t known whether it finished. Press Replace the links again to make sure — running it twice is safe.';

/**
 * Why a RUN failed — or that nobody knows whether it did. "Nothing was changed" is said only where it is known
 * (header): the platform's own 503 and a 408 may both come mid-run.
 * @param {any} err
 */
export function runFailure(err) {
    if (err && err.code === NOT_SENT) {
        return 'Couldn’t replace the links: the request was never sent, so nothing was changed. Check your connection and try again.';
    }
    const { status, body } = answerOf(err);
    if (status === 503 && body && body.changed === false) {
        return 'Couldn’t read the documents, so nothing was changed. Try again in a minute.';
    }
    const refused = status === 408 ? null : serverRefusal(err);
    if (refused) return `Couldn’t replace the links: ${reasonOf(refused)}. Nothing was changed.`;
    return UNKNOWN;
}

/**
 * Wire the card, once. `askToConfirm` is overlay.js's `confirmDialog`, passed in because overlay.js touches `window`
 * as it loads. Replace stays after a run that failed on a file or whose answer was lost, so the retry is one press
 * away; otherwise it goes.
 * @param {{ auth: any, askToConfirm: (opts: any) => Promise<boolean>, fetchFn?: typeof fetchWithTimeout }} deps
 */
export function initDocLinksCard({ auth, askToConfirm, fetchFn }) {
    const checkBtn = /** @type {HTMLButtonElement|null} */ (document.getElementById('docLinksCheckBtn'));
    const replaceBtn = /** @type {HTMLButtonElement|null} */ (document.getElementById('docLinksReplaceBtn'));
    const out = document.getElementById('docLinksResult');
    if (!checkBtn || !replaceBtn || !out) return;

    const getToken = async () => {
        const user = auth.currentUser;
        if (!user) throw new Error('Not signed in');
        return (await user.getIdTokenResult(/* forceRefresh */ true)).token;
    };
    /** Counted from the token to the answer. @param {boolean} rotate */
    const ask = async (rotate) => {
        _inFlight++;
        try {
            return await requestLinkRotation({ rotate, getToken, fetchFn });
        } finally {
            _inFlight--;
        }
    };
    /** @param {string[]} lines @param {'' | 'ok' | 'err' | 'working'} [tone] */
    const show = (lines, tone = '') => {
        out.textContent = '';
        out.className = tone ? `huddle-feedback huddle-feedback--${tone}` : 'huddle-feedback';
        for (const text of lines) {
            const p = document.createElement('p');
            p.textContent = text;
            out.append(p);
        }
    };
    let toReplace = 0;

    checkBtn.addEventListener('click', async () => {
        checkBtn.disabled = true;
        replaceBtn.hidden = true;
        show(['Checking the links'], 'working');
        toReplace = 0;
        try {
            const report = await ask(false);
            const read = describePreview(report);
            if (!read) { show(['Couldn’t read the answer. Try again.'], 'err'); return; }
            show(read.lines);
            toReplace = read.canReplace ? report.linked + report.unlinkedWithKey : 0;
            replaceBtn.hidden = !read.canReplace;
        } catch (err) {
            console.warn('[docLinks] check failed', err);
            show([checkFailure(err)], 'err');
        } finally {
            checkBtn.disabled = false;
        }
    });

    replaceBtn.addEventListener('click', async () => {
        if (!toReplace) return;
        const yes = await askToConfirm({
            title: 'Replace the links?',
            message: `Old copies of the links to ${count(toReplace, 'file', 'files')} stop working straight away. `
                + 'Staff won’t notice anything in the app.',
            confirmLabel: 'Replace the links',
            danger: true,
        });
        if (!yes) return;
        checkBtn.disabled = true;
        replaceBtn.disabled = true;
        show(['Replacing the links — this can take a minute'], 'working');
        try {
            const done = describeResult(await ask(true));
            if (!done) { show(['Couldn’t read the answer.', UNKNOWN], 'err'); return; }
            show(done.lines, done.ok ? 'ok' : 'err');
            replaceBtn.hidden = done.ok;
        } catch (err) {
            console.warn('[docLinks] run failed', err);
            show([runFailure(err)], 'err');
        } finally {
            checkBtn.disabled = false;
            replaceBtn.disabled = false;
        }
    });
}
