#!/usr/bin/env node
/**
 * generate-roster-members.mjs — derive functions/roster-members.json from roster-data.js.
 *
 * functions/roster-members.json is the SERVER's copy of the roster, and above all its AUTHORISATION
 * source: setupRosterAuth provisions exactly `activeMembers` plus the `roles` lists, stamps the claim
 * tiers from `roles`, and sweeps every other roster account as a leaver; resetMemberPassword and the
 * reset request refuse any name not on it; and getAccountSetupGaps audits against it. It also tells
 * parseRosterPDF which names to look for (`cea`/`ces`/`dispatcher`), and the pay reminder its cycle.
 * None of it comes from a request body (B4). This script generates it from teamMembers and CONFIG in
 * roster-data.js so the two stay in sync — and a Functions deploy is what puts a change into effect.
 *
 * Run after adding or removing a staff member:
 *   node scripts/generate-roster-members.mjs
 *
 * Verified in CI by sw-asset-check.test.mjs — a mismatch fails the test suite. That test compares
 * the committed file with `buildRosterMembers()` FIELD BY FIELD, so a field added here is guarded
 * the moment it exists. Until Oct 2026 the test restated a list of fields instead, and two were
 * missing from it, so a change to either reached the server with every suite green (whole-app review, I4).
 *
 * Importing this module writes nothing; only running it as a script does.
 */
import { teamMembers, CONFIG, signInMembers } from '../roster-data.js';
import { writeFileSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { dirname, join } from 'node:path';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');

/**
 * The whole of functions/roster-members.json, as this script would write it.
 * @returns {Record<string, unknown>}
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
        // sw-asset-check.test.mjs).
        activeMembers,
        roles: {
            admin:    CONFIG.ADMIN_NAMES,
            manager:  CONFIG.MANAGER_NAMES,
            designer: CONFIG.LINKS_DESIGNERS,
        },
        // The pay cut-off cycle's anchor and length, for the scheduled pay reminder
        // (`isPayCutoffDay`, functions/roster-parse-helpers.js). It was a pair of hand-kept literals
        // there, held to CONFIG by payday-cutoff-parity.test.mjs — so a new tax year's anchor, moved
        // in CONFIG alone, fired the reminder on the wrong Saturday until somebody copied it across.
        // The date is the anchor PAYDAY's calendar day, local to CONFIG.FIRST_PAYDAY; the server
        // rebuilds it at noon UTC. Not under `roles`: it grants nothing.
        payCycle: {
            firstPayday:  isoDate(CONFIG.FIRST_PAYDAY),
            intervalDays: CONFIG.PAYDAY_INTERVAL_DAYS,
        },
    };
}

/** @param {Date} d */
function isoDate(d) {
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
    const roster = buildRosterMembers();
    const dest = join(ROOT, 'functions', 'roster-members.json');
    writeFileSync(dest, JSON.stringify(roster, null, 4) + '\n');

    console.log(`Written: functions/roster-members.json`);
    console.log(`  CEA: ${roster.cea.length} members`);
    console.log(`  CES: ${roster.ces.length} members`);
    console.log(`  Dispatcher: ${roster.dispatcher.length} members`);
    console.log(`  activeMembers: ${roster.activeMembers.length} · admin: ${roster.roles.admin.length} · manager: ${roster.roles.manager.length} · designer: ${roster.roles.designer.length}`);
}
