// @ts-check
/**
 * generate-roster-members.mjs — derive functions/roster-members.json from roster-data.js.
 *
 * functions/roster-members.json is the SERVER's copy of the roster, and above all its AUTHORISATION
 * source: setupRosterAuth provisions exactly `activeMembers` plus the `roles` lists, stamps the claim
 * tiers from `roles`, and sweeps every other roster account as a leaver; resetMemberPassword and the
 * reset request refuse any name not on it; and getAccountSetupGaps audits against it. It also tells
 * parseRosterPDF which names to look for (`cea`/`ces`/`dispatcher`), and the pay reminder its cycle.
 * None of it comes from a request body (B4). This script generates it from teamMembers and CONFIG in
 * roster-data.js, and the pay cycle in special-days.js, so the two stay in sync — and a Functions deploy is what puts a change into effect.
 *
 * Written by `npm run generate:copies` (`generate:roster-members` is the same command) — run it after
 * adding or removing a staff member. generated-copies.test.mjs (CI) and githooks/pre-commit (the commit,
 * as staged) fail a committed file that is not, byte for byte, what `buildRosterMembers()` writes, so a
 * field added here is guarded the moment it exists. Until Oct 2026 a test restated a list of fields
 * instead, and two were missing from it, so a change to either reached the server with every suite green
 * (whole-app review, I4). sw-asset-check.test.mjs keeps an independent reading of the rules the lists follow.
 */
import { teamMembers, CONFIG, signInMembers } from '../roster-data.js';
import { FIRST_PAYDAY, PAYDAY_INTERVAL_DAYS } from '../special-days.js';

/**
 * The whole of functions/roster-members.json, as this script would write it (its shape inferred from the
 * object below, so a field read by name is checked).
 */
export function buildRosterMembers() {
    // activeMembers is every member who can sign in: the sign-in's own grade groups, in the same order
    // (`signInMembers`). Do NOT re-derive it with a plain `!m.hidden` filter: managers and Other Staff carry
    // `hidden: true` by convention and are selected by their flags, so a naive filter would drop every one
    // (and orphan-removal would then disable them). One function keeps the sign-in lists and the server's
    // provisioned set one list (B4).
    const activeMembers = signInMembers().map(m => m.name);

    return {
        cea:        teamMembers.filter(m => m.role === 'CEA'        && !m.hidden && !m.managerOnly).map(m => m.name),
        ces:        teamMembers.filter(m => m.role === 'CES'        && !m.hidden && !m.managerOnly).map(m => m.name),
        dispatcher: teamMembers.filter(m => m.role === 'Dispatcher' && !m.hidden && !m.managerOnly).map(m => m.name),
        // B4: server-owned role/roster lists. setupRosterAuth reads THESE (not the client payload) so a
        // tampered client can't self-promote a claim tier or create/keep a rogue account. Single source:
        // roster-data.js CONFIG + teamMembers. Regenerate + commit whenever those change (CI-enforced by
        // generated-copies.test.mjs).
        activeMembers,
        roles: {
            admin:    CONFIG.ADMIN_NAMES,
            // Grants nothing: who the Error Log's phone notice goes to.
            master:   [CONFIG.MASTER_ADMIN],
            manager:  CONFIG.MANAGER_NAMES,
        },
        // The pay cut-off cycle's anchor and length, for the scheduled pay reminder
        // (`isPayCutoffDay`, functions/pay-cycle.js). It was a pair of hand-kept literals
        // there, held to the app's by payday-cutoff-parity.test.mjs — so a new tax year's anchor, moved
        // in the app alone, fired the reminder on the wrong Saturday until somebody copied it across.
        // The date is the anchor PAYDAY's calendar day, local to FIRST_PAYDAY (special-days.js); the server
        // rebuilds it at noon UTC. Not under `roles`: it grants nothing.
        payCycle: {
            firstPayday:  isoDate(FIRST_PAYDAY),
            intervalDays: PAYDAY_INTERVAL_DAYS,
        },
    };
}

/** @param {Date} d */
function isoDate(d) {
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
