'use strict';

/**
 * functions/member-account.js — what every endpoint that CHANGES one member's login does with the account: find it, and carry out the steps that
 * follow the change. The admin's reset (auth-endpoints.js) and the one-time codes (recovery-codes.js) each had their own, and differed (2 Jan 2027).
 *
 * What state the account is IN is member-identity.js → `accountState`, which asks Firebase nothing.
 */

const { getAuth } = require('firebase-admin/auth');
const { nameToEmail } = require('./auth-identity');
const { fieldsOf } = require('./caught');

/** A service that never answers is a stage that failed: unbounded, it would take the answer with it. */
const STAGE_TIMEOUT_MS = 8_000;

/**
 * The account at a member's address, or null once this has answered why there is none to change. NOTHING HAS BEEN CHANGED by then, and a lookup that
 * failed says so: "Reset failed" left the admin to wonder.
 * @param {string} member @param {import('express').Response} res @param {string} tag
 * @returns {Promise<import('firebase-admin/auth').UserRecord|null>}
 */
async function findAccount(member, res, tag) {
    try { return await getAuth().getUserByEmail(nameToEmail(member)); } catch (e) {
        if (fieldsOf(e).code === 'auth/user-not-found') {
            res.status(404).json({ error: `There’s no sign-in account for ${member} yet. Run Set up accounts first.` });
            return null;
        }
        console.error(`${tag} account lookup failed for`, member, fieldsOf(e).code, e);
        res.status(503).json({ error: 'Could not look up the account, so nothing was changed — try again' });
        return null;
    }
}

/**
 * One step after a change, whose failure may not change the answer: tried, bounded, and logged on its own.
 * @param {string} tag @param {string} what @param {string} member @param {() => Promise<unknown>} run
 * @returns {Promise<boolean>} did it land
 */
async function stage(tag, what, member, run) {
    /** @type {ReturnType<typeof setTimeout>|undefined} */ let timer;
    try {
        await Promise.race([run(), new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('no answer')), STAGE_TIMEOUT_MS); })]);
        return true;
    } catch (e) {
        console.error(`${tag} ${what} failed for`, member, fieldsOf(e).code, fieldsOf(e).message);
        return false;
    } finally { clearTimeout(timer); }
}

module.exports = { findAccount, stage, STAGE_TIMEOUT_MS };
