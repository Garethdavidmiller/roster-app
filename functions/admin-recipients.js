'use strict';

/**
 * functions/admin-recipients.js — WHO a notice meant for the admin may go to. One rule for every sender: the
 * reset-request doorbell (./reset-request.js), the Error Log notice (./error-log-notify.js) and the website notice
 * (./site-watch.js). A looser answer (whatever account holds the admin's derived address) would name a locked-out
 * colleague on a stranger's lock screen.
 *
 * ── THE RULE ──
 * An admin name's own account (the address `nameToEmail` derives), ENABLED, carrying `admin === true` strictly.
 * Anything else is dropped with a warning, never replaced:
 *   · no account, or a failed lookup: an unresolvable admin must not become "everyone";
 *   · disabled: its devices are not the admin's any more;
 *   · no `admin` claim: an account Set up accounts has not made an admin is not one, whatever its address.
 * An empty answer sends nothing; `sendTargetedPush` never widens, and neither does this.
 *
 * `firebase-admin/auth` is required at CALL time, so each test case's fresh fake is the one asked.
 */

const { nameToEmail } = require('./auth-identity');
const { fieldsOf } = require('./caught');

/**
 * Is this the member's OWN account — enabled, and carrying the `member` claim with their roster name? For the
 * notices addressed to a member (the pay reminder): an account merely at the derived address is not the member.
 * @param {import('firebase-admin/auth').UserRecord|null|undefined} user  an Auth user record, or null
 * @param {string} name  the roster name the notice is for
 * @returns {boolean}
 */
function isMembersOwnAccount(user, name) {
    return !!(user && user.uid && !user.disabled
        && user.customClaims && user.customClaims.member === name);
}

/**
 * The accounts an admin notice may go to, by the header's rule.
 * @param {string[]|undefined} names  roster-members.json `roles.admin`, or `roles.master` for a notice to that one alone
 * @param {string} logTag  the sender's log prefix, e.g. '[errorLog]'
 * @returns {Promise<string[]>} uids, in the order of `names`; never anyone not named
 */
async function enabledAdminUids(names, logTag) {
    const { getAuth } = require('firebase-admin/auth');
    const uids = [];
    for (const name of names || []) {
        try {
            const user = await getAuth().getUserByEmail(nameToEmail(name));
            if (user && user.uid && !user.disabled && user.customClaims && user.customClaims.admin === true) uids.push(user.uid);
            else console.warn(`${logTag} not an enabled admin account, so not told:`, name);
        } catch (e) {
            console.warn(`${logTag} could not resolve the admin account for`, name, fieldsOf(e).code);
        }
    }
    return uids;
}

module.exports = { enabledAdminUids, isMembersOwnAccount };
