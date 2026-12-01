// @ts-check
/**
 * link-designer-proposals.js — the SHORTLISTED designs for the new link, built into the Link Designer.
 *
 * ── WHAT THESE ARE ─────────────────────────────────────────────────────────────────────────────
 *
 * The designs shortlisted for the new link (from January 2027) — Balanced V6, Level Crossing and Middle Ground since 8
 * Nov 2026 (owner: "Put Level Crossing, Middle Ground and Balanced V6 as the shortlist for now"), each keeping closing
 * weeks apart and today's leave — copied cell for cell from each design's `.json` in `docs/links-26/30-days-off/`
 * (Balanced V6's in its `balanced/` subfolder). Earlier shortlists are in git log; the designs that left are still in
 * the pack and importable. No recommendation (owner, 5 Nov 2026: "Remove the marks"): the three are A to Z, as the pack
 * lists them (`docs/links-26/tooling/fresh.mjs` → SHORTLIST) and as the New link page shows them — which sorts them
 * itself, so neither list quietly decides the other's order.
 * The printed sheet names each "<name> (<ref>)" — `ref` is the design code and its grid's fingerprint. Held apart
 * because the name is a TITLE (with a hash it truncated on a phone); the ref is shown beside it (picker row, masthead,
 * printout), so a grid on screen can be matched to the paper in somebody's hand.
 *
 * ── WHY BUILT IN, AND NOT SAVED DESIGNS ────────────────────────────────────────────────────────
 *
 * Owner decision (3 Oct 2026): read-only proposals in the picker, not documents in `linkDesigns`. A saved design can be
 * edited, renamed, deleted and overwritten by any designer — right for work in progress, wrong for the designs
 * everything else is measured against. Built in, they cannot be changed or binned by accident, no first-open write can
 * race into duplicates, and every designer sees the same shortlist. Opening one gives a never-saved WORKING COPY: the
 * first save asks for a name and creates a new design; the proposal is untouched.
 *
 * ── THE ONE RULE ───────────────────────────────────────────────────────────────────────────────
 *
 * **A proposal id never reaches Firestore.** Ids carry the `proposal:` prefix, and the coordinator opens a proposal
 * with NO saved-design id, so every write path (save, rename, delete) treats it as unsaved.
 * `link-designer-proposals.test.mjs` pins that each design is `ROTATING_LINES` lines, meets the hard limits, and
 * matches its fingerprinted source.
 *
 * If the shortlist changes, re-copy from the pack (each `.json`'s `patterns`, in `docs/links-26/proposals/`,
 * `docs/links-26/30-days-off/` or its `balanced/` subfolder), keep the printed name, and the test says whether the copy
 * is faithful.
 *
 * ── THE NAME KEPT, AND THE NAME SHOWN ─────────────────────────────────────────────────────────
 *
 * The printed names end " — Dec 2026", but the link starts in January 2027 (owner, 8 Nov 2026 — newlink-config.js →
 * STARTS), so the date read as when it begins. The name is KEPT as printed (the pack's files say it) and SHOWN without
 * the date through `proposalDisplayName` everywhere a proposal is named: the Link Designer picker, masthead, compare
 * chips and printed sheet, Keep only the shortlist and the New link page. A saved design may take neither form
 * (`PROPOSAL_NAMES`), or two of one name would sit in one list.
 */

import { proposeCopyName } from './link-designer-design-naming.js';
import { DAYS } from './link-designer-design.js';

/** @typedef {{ id: string, code: string, name: string, ref: string, patterns: Record<string, Record<string, string>> }} Proposal */

/** Rows of [sun, mon, tue, wed, thu, fri, sat] → `{ "1": { sun, … }, … }`. @param {string[][]} rows */
function grid(rows) {
    /** @type {Record<string, Record<string, string>>} */ const p = {};
    rows.forEach((r, i) => { p[String(i + 1)] = Object.fromEntries(DAYS.map((d, j) => [d, r[j]])); });
    return p;
}

/** The id prefix every built-in proposal carries. */
export const PROPOSAL_PREFIX = 'proposal:';

/** @type {ReadonlyArray<Readonly<Proposal>>} */
export const PROPOSALS = Object.freeze([
    Object.freeze({
        id: PROPOSAL_PREFIX + 'MB-26-V6', code: 'MB-26-V6',
        name: "Balanced V6 — Dec 2026", ref: "MB-26-V6 · 1818a1c2",
        patterns: grid([
            ["SPARE", "SPARE", "SPARE", "SPARE", "SPARE", "SPARE", "SPARE"],
            ["RD", "15:45-23:55", "RD", "15:45-23:55", "15:45-23:55", "RD", "RD"],
            ["RD", "RD", "06:20-14:20", "RD", "07:30-16:00", "07:30-16:00", "08:00-16:30"],
            ["07:15-15:45", "07:30-16:00", "RD", "06:20-14:20", "06:20-14:20", "RD", "RD"],
            ["RD", "RD", "15:45-23:55", "15:45-23:55", "RD", "14:00-22:30", "14:30-22:30"],
            ["SPARE", "SPARE", "SPARE", "SPARE", "SPARE", "SPARE", "SPARE"],
            ["15:15-23:25", "15:45-23:55", "15:45-23:55", "15:45-23:55", "15:45-23:55", "RD", "RD"],
            ["RD", "12:00-20:30", "12:00-20:30", "12:00-20:30", "RD", "RD", "06:20-15:00"],
            ["07:15-15:45", "06:20-13:35", "RD", "06:20-13:45", "06:20-14:20", "06:20-13:35", "06:20-14:50"],
            ["RD", "RD", "13:30-22:00", "14:00-22:30", "14:00-22:30", "15:45-23:55", "15:00-23:55"],
            ["SPARE", "SPARE", "SPARE", "SPARE", "SPARE", "SPARE", "SPARE"],
            ["RD", "06:20-14:20", "07:30-16:00", "07:30-16:00", "07:30-16:00", "06:20-14:20", "RD"],
            ["RD", "07:30-16:00", "07:30-16:00", "07:30-16:00", "RD", "RD", "06:20-14:50"],
            ["07:15-15:45", "06:20-13:45", "RD", "RD", "12:00-20:30", "14:00-22:30", "14:30-22:30"],
            ["14:30-22:30", "13:30-22:00", "RD", "13:30-22:00", "13:30-22:00", "13:30-22:00", "15:00-23:55"],
            ["SPARE", "SPARE", "SPARE", "SPARE", "SPARE", "SPARE", "SPARE"],
            ["15:15-23:25", "15:45-23:55", "15:45-23:55", "RD", "15:45-23:55", "15:45-23:55", "RD"],
            ["RD", "14:00-22:30", "14:00-22:30", "RD", "RD", "06:20-13:45", "06:20-14:50"],
            ["RD", "RD", "13:30-22:00", "13:30-22:00", "13:30-22:00", "13:30-22:00", "14:00-22:30"],
            ["RD", "RD", "06:20-13:35", "07:30-16:00", "07:30-16:00", "07:30-16:00", "06:20-14:50"],
            ["SPARE", "SPARE", "SPARE", "SPARE", "SPARE", "SPARE", "SPARE"],
            ["07:15-15:45", "07:30-16:00", "07:30-16:00", "RD", "RD", "07:30-16:00", "08:00-16:30"],
            ["09:00-18:00", "RD", "06:20-13:45", "06:20-14:20", "06:20-13:35", "06:20-14:20", "RD"],
            ["RD", "06:20-14:20", "06:20-14:20", "06:20-13:35", "06:20-13:45", "RD", "RD"],
            ["14:30-22:30", "13:30-22:00", "14:00-22:30", "RD", "RD", "12:00-20:30", "14:00-22:30"],
            ["15:15-23:25", "14:00-22:30", "RD", "14:00-22:30", "14:00-22:30", "15:45-23:55", "15:15-23:55"],
        ]),
    }),
    Object.freeze({
        id: PROPOSAL_PREFIX + 'LC-26-T10', code: 'LC-26-T10',
        name: "Level Crossing — Dec 2026", ref: "LC-26-T10 · 32241e32",
        patterns: grid([
            ["SPARE", "SPARE", "SPARE", "SPARE", "SPARE", "SPARE", "SPARE"],
            ["15:15-23:25", "RD", "RD", "14:00-22:30", "14:00-22:30", "14:00-22:30", "15:15-23:55"],
            ["14:30-22:30", "RD", "15:45-23:55", "15:45-23:55", "15:45-23:55", "15:45-23:55", "RD"],
            ["RD", "06:20-14:50", "07:30-16:00", "07:30-16:00", "06:20-13:45", "06:20-13:45", "RD"],
            ["RD", "06:20-13:45", "06:20-13:45", "06:20-13:45", "RD", "RD", "07:15-15:45"],
            ["SPARE", "SPARE", "SPARE", "SPARE", "SPARE", "SPARE", "SPARE"],
            ["14:30-22:30", "14:00-22:30", "RD", "RD", "RD", "14:00-22:30", "15:15-23:55"],
            ["15:15-23:25", "14:00-22:30", "14:00-22:30", "RD", "RD", "11:00-19:30", "RD"],
            ["RD", "15:45-23:55", "15:45-23:55", "15:45-23:55", "15:45-23:55", "15:45-23:55", "RD"],
            ["RD", "14:00-22:30", "14:00-22:30", "14:00-22:30", "14:00-22:30", "RD", "14:30-22:30"],
            ["SPARE", "SPARE", "SPARE", "SPARE", "SPARE", "SPARE", "SPARE"],
            ["07:15-15:45", "06:20-14:20", "RD", "RD", "06:20-14:20", "06:20-14:20", "06:20-14:50"],
            ["RD", "RD", "07:30-16:00", "07:30-16:00", "06:20-13:45", "06:20-13:45", "06:20-14:50"],
            ["RD", "RD", "06:20-14:50", "06:20-14:50", "06:20-14:50", "06:20-14:50", "RD"],
            ["RD", "11:00-19:30", "11:00-19:30", "11:00-19:30", "11:00-19:30", "RD", "14:00-22:30"],
            ["SPARE", "SPARE", "SPARE", "SPARE", "SPARE", "SPARE", "SPARE"],
            ["15:15-23:25", "15:45-23:55", "RD", "RD", "15:45-23:55", "15:45-23:55", "15:15-23:55"],
            ["RD", "RD", "14:00-22:30", "14:00-22:30", "14:00-22:30", "14:00-22:30", "14:30-22:30"],
            ["RD", "14:00-22:30", "14:00-22:30", "14:00-22:30", "14:00-22:30", "14:00-22:30", "RD"],
            ["RD", "15:45-23:55", "15:45-23:55", "15:45-23:55", "RD", "RD", "14:00-22:30"],
            ["SPARE", "SPARE", "SPARE", "SPARE", "SPARE", "SPARE", "SPARE"],
            ["07:15-15:45", "07:30-16:00", "RD", "RD", "07:30-16:00", "07:30-16:00", "06:20-14:45"],
            ["07:15-15:45", "07:30-16:00", "RD", "RD", "07:30-16:00", "07:30-16:00", "07:15-15:45"],
            ["09:00-18:00", "RD", "06:20-14:20", "06:20-14:20", "06:20-14:20", "06:20-14:20", "RD"],
            ["RD", "06:20-14:20", "06:20-14:20", "06:20-14:20", "RD", "RD", "06:20-14:45"],
            ["07:15-15:45", "06:20-13:45", "06:20-13:45", "06:20-13:45", "RD", "RD", "07:15-15:45"],
        ]),
    }),
    Object.freeze({
        id: PROPOSAL_PREFIX + 'MG-26-T8', code: 'MG-26-T8',
        name: "Middle Ground — Dec 2026", ref: "MG-26-T8 · 20668ac9",
        patterns: grid([
            ["SPARE", "SPARE", "SPARE", "SPARE", "SPARE", "SPARE", "SPARE"],
            ["07:15-15:30", "07:00-15:30", "RD", "RD", "07:00-15:30", "07:00-15:30", "08:00-16:30"],
            ["RD", "11:00-19:30", "11:00-19:30", "11:00-19:30", "11:00-19:30", "11:00-19:30", "RD"],
            ["RD", "15:45-23:55", "15:45-23:55", "15:45-23:55", "RD", "RD", "14:00-22:30"],
            ["14:30-22:30", "14:00-22:30", "RD", "RD", "RD", "14:00-22:30", "13:30-22:00"],
            ["SPARE", "SPARE", "SPARE", "SPARE", "SPARE", "SPARE", "SPARE"],
            ["09:00-17:30", "RD", "07:00-15:30", "07:00-15:30", "07:00-15:30", "RD", "RD"],
            ["RD", "07:00-15:30", "06:20-14:20", "06:20-14:20", "06:20-14:20", "06:20-14:20", "RD"],
            ["RD", "07:00-15:30", "07:00-15:30", "07:00-15:30", "RD", "RD", "06:20-14:50"],
            ["07:15-15:30", "06:20-14:20", "06:20-14:20", "06:20-14:20", "RD", "RD", "07:00-15:30"],
            ["SPARE", "SPARE", "SPARE", "SPARE", "SPARE", "SPARE", "SPARE"],
            ["07:15-15:30", "06:20-14:20", "RD", "RD", "06:20-14:20", "06:20-14:20", "06:20-14:20"],
            ["RD", "RD", "14:00-22:30", "14:00-22:30", "14:00-22:30", "14:00-22:30", "RD"],
            ["RD", "15:45-23:55", "15:45-23:55", "15:45-23:55", "15:45-23:55", "15:45-23:55", "RD"],
            ["RD", "14:00-22:30", "14:00-22:30", "14:00-22:30", "14:00-22:30", "RD", "15:45-23:55"],
            ["SPARE", "SPARE", "SPARE", "SPARE", "SPARE", "SPARE", "SPARE"],
            ["07:15-15:30", "06:20-13:45", "RD", "RD", "06:20-13:45", "06:20-13:45", "06:20-14:50"],
            ["RD", "RD", "06:20-13:45", "07:00-15:30", "07:00-15:30", "07:00-15:30", "06:20-13:45"],
            ["RD", "RD", "06:20-14:20", "06:20-14:20", "06:20-14:20", "06:20-14:20", "RD"],
            ["RD", "06:20-14:20", "07:00-15:30", "06:20-13:45", "RD", "07:00-15:30", "08:00-16:30"],
            ["SPARE", "SPARE", "SPARE", "SPARE", "SPARE", "SPARE", "SPARE"],
            ["14:30-22:30", "15:45-23:55", "RD", "RD", "15:45-23:55", "15:45-23:55", "15:45-23:55"],
            ["15:15-23:25", "RD", "RD", "14:00-22:30", "14:00-22:30", "14:00-22:30", "14:30-22:30"],
            ["15:15-23:25", "RD", "15:45-23:55", "15:45-23:55", "15:45-23:55", "15:45-23:55", "RD"],
            ["RD", "14:00-22:30", "14:00-22:30", "14:00-22:30", "14:00-22:30", "RD", "14:30-22:30"],
            ["15:15-23:25", "14:00-22:30", "14:00-22:30", "RD", "RD", "14:00-22:30", "15:45-23:55"],
        ]),
    }),
].map(p => /** @type {Readonly<Proposal>} */ (p)));

/** A proposal's name as it is SHOWN: the printed one without its " — Dec 2026". @param {{ name: string }} p */
export function proposalDisplayName(p) {
    return p.name.replace(/ — Dec 2026$/, '');
}

/**
 * Proposals A TO Z by the name shown, whatever order they arrive in: the one order New CEA Link and the Links Selector
 * use, so neither page's order decides the other's, and neither trusts the built-in order.
 * @template {{ name: string }} P @param {ReadonlyArray<P>} proposals @returns {P[]}
 */
export const proposalsAtoZ = (proposals) => [...proposals].sort((a, b) => proposalDisplayName(a).localeCompare(proposalDisplayName(b), 'en-GB'));

/** The names a saved design may not take, for `checkName`'s `existing`: each proposal's shown name, then its printed
 *  one — shown first, so a refusal quotes what the picker lists. */
export const PROPOSAL_NAMES = Object.freeze([
    ...PROPOSALS.map(p => ({ id: p.id, name: proposalDisplayName(p) })),
    ...PROPOSALS.map(p => ({ id: p.id, name: p.name })),
]);

/** Is this id a built-in proposal's? @param {unknown} id */
export function isProposalId(id) {
    return typeof id === 'string' && id.startsWith(PROPOSAL_PREFIX);
}

/** The proposal with this id, or null. @param {unknown} id */
export function proposalById(id) {
    return PROPOSALS.find(p => p.id === id) ?? null;
}

/**
 * The name a proposal's first save suggests: its own name without the date and never the ref, plus "— copy", numbered
 * if taken. A copy is a new design, and the fingerprint would label an edited grid with one it no longer matches.
 *
 * "Taken" is `nameConflict`'s answer, through `proposeCopyName` — the rule the save applies — so it can never be one
 * the page refuses (a trim-and-lower-case rule of its own missed a double or no-break space, pre-filling a name it then
 * called a duplicate).
 * @param {Readonly<Proposal>} proposal
 * @param {Array<{ name?: string }>} existing
 */
export function proposalCopyName(proposal, existing = []) {
    return proposeCopyName(proposalDisplayName(proposal), existing);
}
