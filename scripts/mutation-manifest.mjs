// @ts-check
// mutation-manifest.mjs — the WIRING lines scripts/mutation-sweep.mjs breaks on purpose, weekly.
//
// ── WHAT BELONGS HERE ──────────────────────────────────────────────────────────────────────────
//
// A line on a path that MOVES MONEY, DECIDES ACCESS or NAMES A PERSON, where the helper it calls is
// already tested and the danger is the CALL: the wrong argument, the result discarded, the check
// skipped, the wider audience. CLAUDE.md → "The rule tested, the wiring not". Not every line of
// those paths — a helper's own arithmetic has its own suite — and not a CSS or copy change.
//
// Nor an EQUIVALENT mutant: one another layer makes harmless, so no test could kill it. Handing the
// managers' names to the admin-only notices is the worked example — `enabledAdminUids` then drops
// every account without the admin claim, so nothing changes (first sweep, 25 Nov 2026). Break the
// layer that decides instead (here, the claim check itself: admin-recipients-claim).
//
// Each entry is one mutate.mjs edit:
//   id      a short stable name (the table's row; `--only` takes it)
//   file    the file to break, from the repository root
//   in      (optional) mutate.mjs's --in: narrows a find that repeats to one block
//   find    the EXACT text, which must occur exactly once (in `in`'s block, when given)
//   replace what it becomes ('' deletes)
//   (test)  NOT written here: the sweep runs every test file that carries `// @guards <id>` for this entry,
//           with that file's lane flags (scripts/mutation-guards.mjs). Tag the test that fails when the line
//           breaks; moving that test moves its tag, and deleting the last one fails `npm test` on that commit.
//   breaks  one line: what a person would get if the mutant shipped
//
// ── WHAT A TEST COMMAND MAY NEED ───────────────────────────────────────────────────────────────
//
// Only `npm ci` and `npm ci --prefix functions`: the unit lanes and the Functions suites. No
// browser, no emulator — the sweep is cheap enough to run weekly in full (mutation.yml). A wiring
// line only a browser can see (the page coordinators — `navigateToPaycalc`'s gate in calendar-app.js
// is e2e/calendar-day-detail.spec.js's) is the browser lanes' work,
// and is not listed here as if it were covered. paycalc-app.js's `calculate()` shows the way out: the
// rules that decided its pricing left it for a pure function (`takeHomeInputs`, paycalc-calc.js,
// 25 Nov 2026), so they are listed below against the tests that call it.
//
// ── WHEN AN ENTRY GOES STALE ───────────────────────────────────────────────────────────────────
//
// Editing a listed line makes its entry stale, and `mutation-sweep-script.test.mjs` fails `npm test`
// on that commit (it runs `--check-only`). Re-aim the entry at the line as it now reads, in the same
// commit — or, if the line is gone because the wiring moved, aim it at where it went. Never delete
// an entry to make a run pass: a deleted entry is a guard nobody checks any more.
//
// The same holds for the TEST side: an entry no test tags, or a tag naming no entry, stops this file
// loading, so `npm test` fails on the commit that moved or deleted the guarding test (it used to name
// its file by hand here, and a moved test went unnoticed for a week — 21 Dec 2026).

import { fileURLToPath } from 'node:url';
import { withGuardCommands } from './mutation-guards.mjs';

/** @type {Omit<import('./mutation-sweep.mjs').Entry, 'test'>[]} */
const ENTRIES = [
    // ── WHAT AN UNDO WRITES, AND A FIGURE HELD FOR ITS PAYSLIP (test audit, 29 Dec 2026) ───────
    {
        id: 'check-undo-whole-record', file: 'paycalc-check.js',
        find: "['open', 'extra', 'missing', 'draft', 'left', 'note', 'first', 'undo']", replace: "['open', 'extra', 'missing', 'draft', 'left', 'note', 'first', 'undo', 'asleep']",
        breaks: 'Undo in Check Your Payslip leaves one answer as the change made it',
    },
    {
        id: 'london-now', file: 'date-format.js',
        find: 'if (at.getTimezoneOffset() === -ahead) return at;', replace: 'return at;',
        breaks: 'a phone on another time zone marks the wrong day as today, and offers the wrong payslip',
    },
    {
        id: 'small-save-unknown-stays-off', file: 'small-save.js',
        find: 'hold(end.unknown);', replace: 'hold(false);',
        breaks: 'a save nobody can confirm gives its button back, and the next press is refused or sends it twice',
    },
    {
        id: 'small-save-every-failure', file: 'small-save.js',
        find: 'ends.find(e => e.unknown) ?? ends.find(e => !e.ok)', replace: 'ends.find(e => !e.ok)',
        breaks: 'of several records, an outcome nobody knows is called a failure because another one failed first',
    },
    {
        id: 'undo-checks-the-day',
        file: 'admin-undo.js',
        find: "shownFor: (m, d) => own(on.get(`${m}|${d}`)?.now)",
        replace: 'shownFor: () => null',
        breaks: 'an Undo writes over a change somebody else made to that day since',
    },
    {
        id: 'undo-whole-record',
        file: 'admin-undo.js',
        find: 'leaveYear: was.leaveYear ?? null };',
        replace: 'leaveYear: null };',
        breaks: 'leave put back by an Undo comes off the wrong year\'s allowance',
    },
    {
        id: 'pay-held-figure-version',
        file: 'paycalc-payslip-saving.js',
        find: '_base = { raw: held.baseRaw };',
        replace: '',
        breaks: 'a pay figure the phone refused, brought back later, writes over another tab\'s newer one with no question',
    },
    {
        id: 'pay-row-owner-both-boxes',
        file: 'paycalc-row-owner.js',
        find: ' && Number(_box(mId)?.value) === m;',
        replace: ';',
        breaks: 'minutes typed over the calendar\'s hours become the calendar\'s, and the next visit puts its own figure back',
    },
    {
        id: 'pay-row-owner-other-window',
        file: 'paycalc-payslip-saving.js',
        find: '    readOwners(pNum, unitIds);',
        replace: '    ',
        breaks: 'a figure typed in another window is kept as the calendar\'s here, and the calendar\'s goes over it',
    },
    // ── WHO A PUSH REACHES (functions/) ────────────────────────────────────────────────────────
    {
        id: 'pay-reminder-own-account',
        file: 'functions/pay-reminder.js',
        find: 'return isMembersOwnAccount(user, name) ? user.uid : null;',
        replace: 'return user.uid;',
        breaks: 'the pay reminder reaches any account at a member\'s address — the retired shared PIN account, a disabled one',
    },
    {
        id: 'pay-reminder-grades',
        file: 'functions/pay-reminder.js',
        find: "const PAY_REMINDER_GRADES = Object.freeze(['cea', 'ces']);",
        replace: "const PAY_REMINDER_GRADES = Object.freeze(['cea', 'ces', 'dispatcher']);",
        breaks: 'Dispatchers are sent to a Pay Calculator that cannot price their grade',
    },
    {
        id: 'pay-reminder-targeted',
        file: 'functions/pay-reminder.js',
        find: "}), uids, '[payReminder]');",
        replace: "}), [], '[payReminder]');",
        breaks: 'the resolved members are dropped on the way to the send, so nobody gets the pay reminder',
    },
    {
        id: 'members-own-account-claim',
        file: 'functions/admin-recipients.js',
        find: '&& user.customClaims && user.customClaims.member === name);',
        replace: ');',
        breaks: 'a member notice goes to whatever account sits at the derived address, claimed for somebody else or never set up',
    },
    {
        id: 'admin-recipients-claim',
        file: 'functions/admin-recipients.js',
        find: '&& user.customClaims && user.customClaims.admin === true) uids.push(user.uid);',
        replace: ') uids.push(user.uid);',
        breaks: 'an account at the admin\'s address without the admin claim is told who is locked out',
    },
    {
        id: 'admin-recipients-enabled',
        file: 'functions/admin-recipients.js',
        find: 'if (user && user.uid && !user.disabled && user.customClaims',
        replace: 'if (user && user.uid && user.customClaims',
        breaks: 'a disabled admin account\'s devices keep receiving admin-only notices',
    },
    {
        id: 'targeted-push-owner-filter',
        file: 'functions/push.js',
        find: "getFirestore().collection('pushSubscriptions').where('owner', '==', uid).get()));",
        replace: "getFirestore().collection('pushSubscriptions').get()));",
        breaks: 'a notice addressed to one person — a password reset, a locked-out colleague\'s name — goes to every device',
    },
    {
        // The one send loop both senders share (sendToRecords), so one entry guards the targeted
        // send and the broadcast alike.
        id: 'push-endpoint-guard',
        file: 'functions/push.js',
        in: 'async function sendToRecords(docs, payload, sendOptions, logTag) {',
        find: 'if (!isAllowedPushEndpoint(endpoint)) {',
        replace: 'if (false) {',
        breaks: 'every send, targeted or broadcast, POSTs to any URL a signed-in account stored as its endpoint',
    },
    {
        id: 'reset-request-names-asker',
        file: 'functions/reset-request.js',
        find: 'buildResetRequestNotice(member, pending, { codeStopped });',
        replace: "buildResetRequestNotice('A. Nother', pending, { codeStopped });",
        breaks: 'the admin is told the wrong colleague is locked out, and resets the wrong account',
    },
    {
        id: 'reset-request-uids',
        file: 'functions/reset-request.js',
        find: "                uids,\n                '[reset-request]',",
        replace: "                [],\n                '[reset-request]',",
        breaks: 'the admin is never told a member is locked out and waiting for a reset',
    },
    {
        id: 'code-compared',
        file: 'functions/recovery-codes.js',
        find: 'if (tried.tries > CODE_TRIES || !(await codeMatches(code, tried))) {',
        replace: 'if (tried.tries > CODE_TRIES) {',
        breaks: 'any ten letters set the password of anybody who has been given a code, from a public address',
    },
    {
        id: 'code-try-counted',
        file: 'functions/recovery-codes.js',
        find: 'await mine.update({ attempts: FieldValue.increment(1), lastAttemptAt: FieldValue.serverTimestamp() });',
        replace: '',
        breaks: 'a one-time code can be guessed at without end',
    },
    {
        id: 'code-spent-first',
        file: 'functions/recovery-codes.js',
        find: "if (!(await spendCode(member, tried.hash))) { await refuseCode(); return; }",
        replace: '',
        breaks: 'a one-time code works again and again, so whoever heard it can change the password after its owner has',
    },
    {
        id: 'code-overtaken',
        file: 'functions/recovery-code-rules.js',
        find: 'return Number.isNaN(issued) || msOf(status?.resetAt) > issued || msOf(status?.passwordSetAt) > issued;',
        replace: 'return Number.isNaN(issued);',
        breaks: 'a code in a message on a stolen phone still opens the account after the admin has shut it',
    },
    {
        id: 'code-lost-phone-shut-out',
        file: 'functions/recovery-codes.js',
        find: 'if (failed) { res.status(failed.status).json({ error: failed.error }); return; }',
        replace: '',
        breaks: 'the admin is given a code for a lost phone that can still open the account',
    },
    {
        id: 'error-log-to-admin',
        file: 'functions/error-log-notify.js',
        find: "}), uids, '[errorLog]');",
        replace: "}), [], '[errorLog]');",
        breaks: 'the admin is never told the Error Log has new entries',
    },

    // ── ACCOUNTS AND CLAIMS (functions/auth-endpoints.js, request-helpers.js) ──────────────────
    {
        id: 'setup-requires-admin',
        file: 'functions/auth-endpoints.js',
        find: '        if (!admin) return;\n\n        // B4: only ACTION flags',
        replace: '\n\n        // B4: only ACTION flags',
        breaks: 'anybody can run Set up accounts: re-stamp every claim, disable leavers, reset re-enabled accounts',
    },
    {
        id: 'reset-requires-admin',
        file: 'functions/auth-endpoints.js',
        find: 'must not reset accounts\n        if (!admin) return;',
        replace: 'must not reset accounts',
        breaks: 'anybody can reset any member\'s password to their surname default',
    },
    {
        id: 'require-admin-claim',
        file: 'functions/request-helpers.js',
        find: "if (!holdsRole(decoded, 'admin')) {",
        replace: 'if (!decoded) {',
        breaks: 'any signed-in member passes every admin-only endpoint',
    },
    {
        id: 'require-admin-check-revoked',
        file: 'functions/request-helpers.js',
        find: 'decoded = await getAuth().verifyIdToken(token, true);',
        replace: 'decoded = await getAuth().verifyIdToken(token, false);',
        breaks: 'a demoted or signed-out admin\'s cached token still resets accounts for up to an hour',
    },
    {
        id: 'setup-claims-sets',
        file: 'functions/auth-endpoints.js',
        find: 'claimsForTier(name, { adminSet: adminMembers, managerSet: managerMembers })',
        replace: 'claimsForTier(name, { adminSet: managerMembers, managerSet: managerMembers })',
        breaks: 'every manager is stamped with the admin claim, and the admin loses theirs',
    },
    {
        id: 'setup-admin-set',
        file: 'functions/auth-endpoints.js',
        find: 'const adminMembers    = new Set(cfg.admin);',
        replace: 'const adminMembers    = new Set([...cfg.admin, ...cfg.manager]);',
        breaks: 'managers are granted admin: true — the master-admin collections open to them',
    },
    {
        id: 'setup-demotion-signs-out',
        file: 'functions/auth-endpoints.js',
        find: 'lost = elevatedClaimsLost(previousClaims, claims);',
        replace: 'lost = [];',
        breaks: 'a member who loses admin or manager keeps using it until their token renews',
    },
    {
        id: 'setup-enable-after-claims',
        file: 'functions/auth-endpoints.js',
        find: 'stays disabled — run Set up accounts again)`\n            : `${name} (claim-failed: ${why})`);\n        console.error(`[setupRosterAuth] Failed to set claim for ${name}: ${why}`);\n        return;',
        replace: 'stays disabled — run Set up accounts again)`\n            : `${name} (claim-failed: ${why})`);\n        console.error(`[setupRosterAuth] Failed to set claim for ${name}: ${why}`);',
        breaks: 'a returning name\'s account is usable at the previous holder\'s tier, an admin\'s say, because its own claims did not land',
    },
    {
        id: 'reset-on-roster-only',
        file: 'functions/auth-endpoints.js',
        find: 'if (!cfg.processMembers.includes(member)) {',
        replace: 'if (false) {',
        breaks: 'the admin reset reaches an account the deployed roster no longer holds — a leaver signed back in',
    },
    {
        id: 'reset-lost-phone-not-told',
        file: 'functions/auth-endpoints.js',
        find: "if (!takeBack && !lostDevice) await after('notice',",
        replace: "if (!takeBack) await after('notice',",
        breaks: 'a lost or stolen phone\'s lock screen is told the member\'s password was just reset',
    },
    {
        id: 'reset-tells-the-member',
        file: 'functions/auth-endpoints.js',
        find: "                [user.uid],\n                '[resetMemberPassword]',",
        replace: "                [],\n                '[resetMemberPassword]',",
        breaks: 'the member whose password was reset is the one person not told',
    },
    {
        id: 'reset-lost-phone-releases-push',
        file: 'functions/auth-endpoints.js',
        find: "if (lostDevice) await after('push release',",
        replace: "if (false) await after('push release',",
        breaks: 'a lost phone goes on receiving the member\'s targeted notices after the reset',
    },
    {
        id: 'reset-refuses-disabled',
        file: 'functions/auth-endpoints.js',
        find: "if (state === 'disabled') {\n            res.status(409)",
        replace: "if (false) {\n            res.status(409)",
        breaks: 'a reset on a disabled account reports success to the admin, and the member still cannot sign in',
    },

    {
        id: 'sign-in-stats-admin',
        file: 'functions/account-reads.js',
        find: 'if (!(await requireAdmin(req, res))) return;\n\n        // An ALLOWLIST',
        replace: '\n\n        // An ALLOWLIST',
        breaks: 'anybody can read the sign-in counts, which are meant for the admin',
    },
    {
        id: 'setup-gaps-admin',
        file: 'functions/account-reads.js',
        find: 'if (!(await requireAdmin(req, res))) return;\n\n        const cfg = resolveRosterAuthConfig(rosterMembers);',
        replace: '\n\n        const cfg = resolveRosterAuthConfig(rosterMembers);',
        breaks: 'anybody can list who has no login, whose tier is wrong and which leaver can still sign in — by name',
    },
    {
        id: 'setup-dry-run-disables-nothing',
        file: 'functions/auth-endpoints.js',
        find: 'if (!confirmOrphanRemoval) {\n                sweep.toDisable.push(label);',
        replace: 'if (false) {\n                sweep.toDisable.push(label);',
        breaks: 'the leaver PREVIEW disables the accounts it lists, before the admin has confirmed one',
    },
    {
        id: 'setup-old-leavers-push-released',
        file: 'functions/auth-endpoints.js',
        find: 'for (const uid of disabledLeaverUids(users, activeEmails)) {',
        replace: 'if (false) for (const uid of disabledLeaverUids(users, activeEmails)) {',
        breaks: 'a leaver disabled on an earlier run keeps receiving every broadcast on their phone',
    },
    {
        id: 'rotate-links-admin',
        file: 'functions/documents.js',
        find: "const admin = await requireAdmin(req, res, 'rotateDocumentLinks');\n            if (!admin) return;",
        replace: "const admin = { email: '' };",
        breaks: 'anybody can rotate the document links, breaking every copy staff have saved',
    },
    {
        id: 'huddle-ingest-secret',
        file: 'functions/huddle-ingest.js',
        find: '        if (!match) {\n            res.status(401)',
        replace: '        if (false) {\n            res.status(401)',
        breaks: 'anybody can publish a Daily Huddle and push it to every phone',
    },
    {
        id: 'huddle-ingest-secret-compared',
        file: 'functions/huddle-ingest.js',
        find: 'return a.length === b.length && crypto.timingSafeEqual(a, b);',
        replace: 'return a.length === b.length;',
        breaks: 'anybody who guesses how LONG the Huddle secret is can publish a Huddle and notify everybody',
    },

    // ── THE DOCUMENT DOOR (functions/documents.js, doc-url-core.js) ────────────────────────────
    {
        id: 'doc-door',
        file: 'functions/documents.js',
        find: 'if (!mayReceiveDocumentUrl(claims)) {',
        replace: 'if (false) {',
        breaks: 'any signed-in account — an anonymous one included — gets a signed link to the Huddle',
    },
    {
        id: 'doc-door-check-revoked',
        file: 'functions/documents.js',
        find: 'claims = await getAuth().verifyIdToken(bearer, true);',
        replace: 'claims = await getAuth().verifyIdToken(bearer, false);',
        breaks: 'a disabled leaver\'s cached token still opens the documents for up to an hour',
    },
    {
        id: 'doc-path-for-kind',
        file: 'functions/documents.js',
        find: 'if (!isSignablePathForKind(kind.kind, data.storagePath)) {',
        replace: "if (!isSignablePathForKind('huddle', data.storagePath)) {",
        breaks: 'a circular whose record points into huddles/ is signed — the signer bypasses storage.rules',
    },
    {
        id: 'doc-door-bound-name',
        file: 'functions/doc-url-core.js',
        find: 'if (memberNameFromClaims(claims)) return true;',
        replace: 'if (claims.name) return true;',
        breaks: 'a self-set display name opens the documents, where the rules ask for a bound member',
    },

    // ── PAGE ACCESS (auth-policy.js, pay-audience.js) ──────────────────────────────────────────
    {
        id: 'nav-admin-gate',
        file: 'auth-policy.js',
        find: 'isAdmin:         r.admin,',
        replace: 'isAdmin:         r.admin || r.manager,',
        breaks: 'managers are offered Operations, the admin\'s page',
    },
    {
        id: 'page-roles-from-member',
        file: 'auth-policy.js',
        find: 'const roles  = rolesFor(snapshot && snapshot.member);',
        replace: "const roles  = rolesFor(CONFIG.ADMIN_NAMES[0]);",
        breaks: 'every signed-in member is judged with the admin\'s roles, and opens Operations',
    },
    {
        id: 'page-unknown-fails-closed',
        file: 'auth-policy.js',
        find: "return requirePageAuth(snapshot, { requireNamed: true, role: ['admin'] }, roles);",
        replace: 'return requirePageAuth(snapshot, { requireNamed: false }, roles);',
        breaks: 'a mistyped page name is opened to everybody, signed in or not',
    },
    {
        id: 'page-other-staff-refused',
        file: 'auth-policy.js',
        find: 'if (status === \'named\' && /** @type {{ otherStaff?: boolean }} */ (roles).otherStaff && !p.otherStaff) {',
        replace: 'if (false) {',
        breaks: 'an Other Staff login opens Admin and the Pay Calculator, which price a grade they do not hold',
    },
    {
        id: 'pay-audience-page-policy',
        file: 'pay-audience.js',
        find: "{ otherStaff: isOtherStaff(member) }).decision === 'forbidden') return false;",
        replace: "{ otherStaff: false }).decision === 'forbidden') return false;",
        breaks: 'an Other Staff login with an earlier priced grade is sent to, and priced by, the Pay Calculator',
    },

    // ── CALENDAR ACCESS (calendar-access.js, calendar-app.js) ──────────────────────────────────
    {
        id: 'calendar-access-decides',
        file: 'calendar-access.js',
        find: 'return decideAccess({ session: getSession(), firebaseUser: user });',
        replace: "return 'named';",
        breaks: 'the Calendar opens everybody\'s leave and absence to a visitor with no named sign-in',
    },
    {
        id: 'notice-pay-audience',
        file: 'calendar-notices.js',
        find: 'pay: payCalculatorPrices(myRow()), old',
        replace: 'pay: true, old',
        breaks: 'the install notice tells a colleague with no Pay page to move pay figures they do not have',
    },
    {
        id: 'day-panel-own-panel',
        file: 'calendar-al-lightbox.js',
        find: 'accessType: getAccessType(), sessionName: getSession()?.name, shownMember: member?.name,',
        replace: 'accessType: getAccessType(), sessionName: getSession()?.name, shownMember: getSession()?.name,',
        breaks: 'the leave panel offers "view your leave" on a colleague\'s calendar — a link to somebody else\'s booking',
    },
    {
        id: 'day-panel-personal-actions',
        file: 'calendar-al-lightbox.js',
        find: '        shownMember: getCurrentMember()?.name,\n    });',
        replace: '        shownMember: getSession()?.name,\n    });',
        breaks: 'a colleague\'s day panel offers the pay and leave jumps as if the day were the reader\'s own',
    },

    // ── ANNUAL LEAVE: NEVER A GUESSED ALLOWANCE (al-entitlement.js) ────────────────────────────
    {
        id: 'entitlement-null-stays-null',
        file: 'al-entitlement.js',
        find: '    if (contract === null) return null;\n    const { carried, late } = boxingDayLieuSplit',
        replace: '    const { carried, late } = boxingDayLieuSplit',
        breaks: 'a year with no allowance on record shows a confident figure — the lieu days, or 0',
    },
    // A DISPATCHER'S DAYS IN LIEU ARE THE CLERKS' FIGURE (owner, 29 Nov 2026): `lieuDays`, on top of the base.
    {
        id: 'dispatcher-lieu-days-added',
        file: 'al-contract.js',
        find: "    if (role === 'Dispatcher') return dispatcherBaseAL(member, year) + dispatcherLieuDays(member, year);",
        replace: "    if (role === 'Dispatcher') return dispatcherBaseAL(member, year);",
        breaks: 'a Dispatcher the clerks credit days in lieu to reads the bare 22, the sheet\'s 24 two days short',
    },
    // THE BOXING DAY IN LIEU IS SPENT WHERE IT IS NEEDED (owner, 25 Nov 2026): leave from 27 December that the year
    // cannot cover uses it that year, otherwise it is in the next.
    {
        id: 'boxing-lieu-taken-late',
        file: 'al-entitlement.js',
        find: '    return afterIt && counted.size > contract + carried ? b : b + 1;',
        replace: '    return b + 1;',
        breaks: 'leave on New Year\'s Eve after a worked Boxing Day reads as over allowance, the day in lieu stuck in the next year',
    },
    {
        id: 'boxing-lieu-added',
        file: 'al-entitlement.js',
        find: '    return carried + late;',
        replace: '    return carried - late;',
        breaks: 'the leave sheet\'s comparison adds a day in lieu taken late instead of taking it off, and reports a false difference',
    },
    {
        id: 'boxing-lieu-own-leave-first',
        file: 'al-entitlement.js',
        find: '    return afterIt && counted.size > contract + carried ? b : b + 1;',
        replace: '    return afterIt ? b : b + 1;',
        breaks: 'a late-December day with the year\'s own leave still left spends the day in lieu, which keeps, instead',
    },
    {
        id: 'al-position-null-balance',
        file: 'al-entitlement.js',
        find: 'if (entitlement === null) return { entitlement: null, taken, booked, remaining: null };',
        replace: '',
        breaks: 'a member with no allowance on record is shown a negative "days remaining"',
    },
    {
        id: 'leave-year-choices-null',
        file: 'al-entitlement.js',
        find: 'if (prevPos.remaining === null || ownPos.remaining === null) continue;',
        replace: '',
        breaks: 'a January day is offered to a year whose allowance is not on record, against an invented balance',
    },
    {
        id: 'al-position-entitlement-for',
        file: 'al-entitlement.js',
        find: '    const entitlement = entitlementFor(member, year, overrides);\n    const dates = countedAlDates',
        replace: '    const entitlement = getALEntitlement(member, year, overrides);\n    const dates = countedAlDates',
        breaks: 'the balance forgets the day in lieu owed for working Boxing Day',
    },
    {
        id: 'projection-skips-null-year',
        file: 'admin-al-projection.js',
        find: '        const entitlement = entitlementFor(member, yearStr, after);\n        if (entitlement === null) continue;',
        replace: '        const entitlement = entitlementFor(member, yearStr, after);',
        breaks: 'booking leave in a year with no allowance on record warns "over allowance" against nothing',
    },

    // ── WHO A WRITE IS RECORDED AS (override-utils.js, admin-overrides.js) ─────────────────────
    {
        id: 'override-write-changed-by',
        file: 'override-utils.js',
        find: '        changedBy:  f.changedBy,\n        ...(uploadId',
        replace: '        changedBy:  f.memberName,\n        ...(uploadId',
        breaks: 'a manager\'s change on a member\'s behalf is recorded as the member\'s own',
    },
    {
        id: 'range-write-changed-by',
        file: 'admin-overrides.js',
        find: "note: '', source: 'manual', changedBy, replacedType",
        replace: "note: '', source: 'manual', changedBy: memberName, replacedType",
        breaks: 'a leave or absence range booked on behalf is recorded as booked by the member',
    },
    {
        id: 'week-write-changed-by',
        file: 'admin-overrides.js',
        find: "source: 'manual', changedBy: _currentUser, replacedType,",
        replace: "source: 'manual', changedBy: data.memberName, replacedType,",
        breaks: 'a week-grid change made on behalf is recorded as the member\'s own',
    },
    {
        id: 'week-save-rules-refuse',
        file: 'admin-week-save-flow.js',
        find: 'if (rules.errors.some(e => !read.includes(e))) {',
        replace: 'if (false) {',
        breaks: 'a 13-hour shift, or two with too little rest between them, is saved by one press with nothing said',
    },
    {
        id: 'held-save-awaited',
        file: 'admin-override-store.js',
        find: '    await batch.commit();\n    return { checked: false, done: false, goneFirst: new Set() };',
        replace: '    batch.commit();\n    return { checked: false, done: false, goneFirst: new Set() };',
        breaks: 'Admin says "Saved" of a day still held on the phone, and never hears the server refuse it',
    },
    {
        id: 'week-write-authority',
        file: 'admin-overrides.js',
        find: "if (who !== undefined) return refused('cache/load-failed'",
        replace: "if (false) return refused('cache/load-failed'",
        breaks: 'a save goes ahead over saved changes this page never loaded, writing a duplicate of a colleague\'s day',
    },

    {
        id: 'import-write-source',
        file: 'roster-import-save.js',
        find: "note: '', source: ROSTER_IMPORT, changedBy: currentUser,",
        replace: "note: '', source: 'manual', changedBy: currentUser,",
        breaks: 'an imported week is filed as a manager\'s hand edit, so the next import can never correct it',
    },

    // ── A DEVICE A MEMBER HAS LEFT STOPS RECEIVING THEIR NOTICES (nav-panel.js, session.js) ─────
    {
        id: 'sign-out-releases-push',
        file: 'nav-panel.js',
        find: '            await releaseDevicePush();\n            onSignOut?.();',
        replace: '            onSignOut?.();',
        breaks: 'after signing out of a shared device, the member\'s own targeted notices keep arriving on it',
    },
    {
        id: 'expired-identity-releases-push',
        file: 'session.js',
        find: '    await releasePushForEndingHold();\n    // …or anybody else did',
        replace: '    // …or anybody else did',
        breaks: 'an expired session leaves the member\'s notices going to a device nobody is signed in on',
    },
    {
        id: 'relogin-releases-push',
        file: 'page-session.js',
        find: 'const relogin = () => { releasePushForEndingHold(); clearSession();',
        replace: 'const relogin = () => { clearSession();',
        breaks: 'a page whose identity was lost mid-visit keeps sending the member\'s notices to that device',
    },

    // ── WHAT A DAY IS SHOWN AS (calendar-renderer.js, christmas-leave.js) ──────────────────────
    {
        id: 'day-shift-suppression',
        file: 'christmas-leave.js',
        find: 'return { ...resolveEffectiveShift(override, baseShift, sunday, christmasDay), christmasLeave: false };',
        replace: 'return { ...resolveEffectiveShift(override, baseShift, false, christmasDay), christmasLeave: false };',
        breaks: 'every surface that draws a day shows a Sunday leave or absence record',
    },
    {
        id: 'day-shown-sunday',
        file: 'christmas-leave.js',
        find: 'getBaseShift(member, date), isSunday(iso),',
        replace: 'getBaseShift(member, date), false,',
        breaks: 'the Calendar, Team View and the legend all show a legacy Sunday leave record — a day nobody can be on leave',
    },
    {
        id: 'day-shown-before-start',
        file: 'christmas-leave.js',
        find: 'isBeforeMemberStart(member, date) ? null : record ?? null',
        replace: 'record ?? null',
        breaks: 'a record dated before a new starter joined is drawn in Team View and counted in the legend',
    },
    {
        id: 'base-shift-christmas',
        file: 'roster-data.js',
        find: "if (isChristmasRD(date)) return 'RD'; // Rule",
        replace: '// Rule',
        breaks: 'a member is shown rostered to work Christmas Day, when the station is closed',
    },

    // ── MONEY (paycalc-calc.js, paycalc-year-summary.js) ───────────────────────────────────────
    {
        id: 'price-tax-after-deductions',
        file: 'paycalc-calc.js',
        find: '{ ...taxOptions, otherDeductions: ni + sl }',
        replace: '{ ...taxOptions, otherDeductions: 0 }',
        breaks: 'cumulative tax can take more than the payslip leaves after NI and the loans',
    },
    {
        id: 'price-pension-before-tax',
        file: 'paycalc-calc.js',
        find: 'const sacGross = Math.max(0, shownPennies(shownPennies(gross) - shownPennies(pension)));',
        replace: 'const sacGross = Math.max(0, shownPennies(gross));',
        breaks: 'tax and NI are worked out before the salary-sacrifice pension, so the take-home is too low',
    },
    {
        id: 'price-on-printed-taxable-pay',
        file: 'paycalc-calc.js',
        find: 'const sacGross = Math.max(0, shownPennies(shownPennies(gross) - shownPennies(pension)));',
        replace: 'const sacGross = Math.max(0, gross - pension);',
        breaks: 'tax and loans are worked on a fraction of a penny no payslip prints, up to £1 out on some payslips',
    },
    {
        id: 'ni-four-weekly-limits',
        file: 'paycalc-calc.js',
        find: 'Math.ceil(annual / P_YR)',
        replace: 'Math.round(annual / 52) * 4',
        breaks: 'National Insurance starts £1 of pay late, 8p short on every ordinary payslip',
    },
    {
        id: 'price-postgrad-stops',
        file: 'paycalc-calc.js',
        find: 'const slPost   = (pgLoan && !slPaidOff) ?',
        replace: 'const slPost   = (pgLoan) ?',
        breaks: 'a Postgraduate Loan keeps being deducted after the payslip the member said deductions stopped',
    },
    // What the payslip on screen is priced ON (takeHomeInputs — out of calculate(), 25 Nov 2026).
    {
        id: 'take-home-back-pay-own-payslip',
        file: 'paycalc-calc.js',
        find: 'backPay.pNum > 0 && backPay.pNum === p.num && backPay.included',
        replace: 'backPay.pNum > 0 && backPay.included',
        breaks: 'a ticked back-pay lump is added to every payslip of the year, not the one it is paid in',
    },
    {
        id: 'take-home-back-pay-ticked',
        file: 'paycalc-calc.js',
        find: 'backPay.pNum === p.num && backPay.included) ?',
        replace: 'backPay.pNum === p.num) ?',
        breaks: 'the back-pay lump joins the take-home before the member has ticked it in',
    },
    {
        id: 'take-home-premium-ticked',
        file: 'paycalc-calc.js',
        find: 'const hppForPeriod = premium.included ? premium.amount : 0;',
        replace: 'const hppForPeriod = premium.amount;',
        breaks: 'the Holiday Pay Premium joins the January take-home before the member has ticked it in',
    },
    {
        id: 'take-home-pension-blank-default',
        file: 'paycalc-calc.js',
        find: 'pensionBox != null ? Math.max(0, pensionBox) : pensionDefault;',
        replace: 'pensionBox != null ? Math.max(0, pensionBox) : 0;',
        breaks: 'a blank pension box mid-edit prices the payslip with no pension, a take-home inflated by the whole deduction',
    },
    {
        id: 'take-home-loan-stop-stored',
        file: 'paycalc-calc.js',
        find: "parseInt((slStopShown ?? slStopStored) || '', 10)",
        replace: "parseInt((slStopShown ?? '') || '', 10)",
        breaks: 'a student-loan stop the payslip list no longer offers is dropped, and the loan is priced back onto every payslip',
    },
    {
        id: 'take-home-ytd-source-anchor',
        file: 'paycalc-calc.js',
        find: 'const anchored     = !!ytdSrc && p.num === ytdSrc + 1;',
        replace: 'const anchored     = !!ytdSrc;',
        breaks: 'Year to Date figures are read as last payslip\'s totals on every payslip of the year, and skew its tax',
    },
    {
        id: 'year-london-pro-rated',
        file: 'paycalc-calc.js',
        find: "const london  = getLondonAllowanceForPeriod(p, ty) * getProRateFactor(p);",
        replace: "const london  = getLondonAllowanceForPeriod(p, ty);",
        breaks: 'a joiner\'s payslip, and their year so far, count a full London Allowance for a part period',
    },
    {
        id: 'year-pension-pro-rated',
        file: 'paycalc-year-summary.js',
        find: 'const pension  = savedPeriodPension(p, d, proRate);',
        replace: 'const pension  = savedPeriodPension(p, d, 1);',
        breaks: 'a joiner\'s year so far deducts a whole period\'s pension for a part period',
    },
    {
        id: 'year-loan-skip',
        file: 'paycalc-year-summary.js',
        find: 'slSkip: !!d.slSkip, slPaidOff: paidOff',
        replace: 'slSkip: false, slPaidOff: paidOff',
        breaks: 'the year so far deducts a loan on a payslip the member marked "not deducted this period"',
    },
    {
        id: 'year-loan-stopped',
        file: 'paycalc-year-summary.js',
        find: 'slSkip: !!d.slSkip, slPaidOff: paidOff',
        replace: 'slSkip: !!d.slSkip, slPaidOff: false',
        breaks: 'the year so far keeps deducting a loan after the payslip it stopped',
    },
    {
        id: 'year-back-pay-own-payslip',
        file: 'paycalc-year-summary.js',
        find: '((opts.bpLump && opts.bpLump.pNum === p.num) ? opts.bpLump.amount : 0)',
        replace: '((opts.bpLump) ? opts.bpLump.amount : 0)',
        breaks: 'the back-pay lump is counted on every payslip of the year, not the one it is paid on',
    },
    // The hours the year so far counts, and what its card hands it (the test audit's gaps, 22 Dec 2026).
    {
        id: 'year-bank-holiday-hours',
        file: 'paycalc-calc.js',
        find: "hasBh ? hours('bhH', 'bhM') : 0,",
        replace: "0,",
        breaks: 'the quarter on top for hours rostered on a bank holiday is left out, on the payslip and in the year so far',
    },
    {
        id: 'year-bank-holiday-overtime',
        file: 'paycalc-calc.js',
        find: "hasBh ? hours('bhOtH', 'bhOtM') : 0,",
        replace: "0,",
        breaks: 'bank-holiday overtime pay is left out, on the payslip and in the year so far',
    },
    {
        id: 'year-boxing-day-hours',
        file: 'paycalc-calc.js',
        find: "hasBoxingDay(p) ? hours('boxH', 'boxM') : 0,",
        replace: "0,",
        breaks: 'Boxing Day pay is left out, on the payslip and in the year so far',
    },
    {
        id: 'year-card-back-pay',
        file: 'paycalc-year-card.js',
        find: 'computeYearSoFar(ty, { taxCode, plan, pgLoan, slPaidOffFromP, bpLump, hppLump })',
        replace: 'computeYearSoFar(ty, { taxCode, plan, pgLoan, slPaidOffFromP, hppLump })',
        breaks: 'a back-pay lump ticked into the take-home is missing from the year so far under it',
    },
    {
        id: 'year-card-loan-stop',
        file: 'paycalc-year-card.js',
        find: 'computeYearSoFar(ty, { taxCode, plan, pgLoan, slPaidOffFromP, bpLump, hppLump })',
        replace: 'computeYearSoFar(ty, { taxCode, plan, pgLoan, bpLump, hppLump })',
        breaks: 'the year so far keeps deducting a loan after the payslip the member said it stopped',
    },
    {
        id: 'year-card-postgrad-loan',
        file: 'paycalc-year-card.js',
        find: 'computeYearSoFar(ty, { taxCode, plan, pgLoan, slPaidOffFromP, bpLump, hppLump })',
        replace: 'computeYearSoFar(ty, { taxCode, plan, pgLoan: false, slPaidOffFromP, bpLump, hppLump })',
        breaks: 'the year so far leaves a Postgraduate Loan out, and disagrees with the take-home above it',
    },
    // The rough Holiday Pay Premium, and a stored premium nobody could read (paycalc-hpp.js).
    {
        id: 'premium-negative-adjustment-stays',
        file: 'paycalc-hpp-rough.js',
        find: 'if (adj > 0) sum += adj;',
        replace: 'sum += adj;',
        breaks: 'a negative payslip adjustment is taken out of the pay that is not premium, adding Holiday Pay Premium nobody earned',
    },
    {
        id: 'premium-short-figure-refused',
        file: 'paycalc-hpp-rough.js',
        find: 'below: taxable - nonPremium < -0.005,',
        replace: 'below: false,',
        breaks: 'a Taxable Pay figure well under the expected pay is answered "£0.00", as a year with no overtime, instead of refused',
    },
    {
        id: 'premium-unread-figure-kept',
        file: 'paycalc-hpp.js',
        find: 'if (!r.ok || r.partial) return;',
        replace: 'if (r.partial) return;',
        breaks: 'an estimate is stored beside a confirmed Holiday Pay Premium that storage would not read',
    },
    {
        id: 'contracted-hours-pro-rated',
        file: 'paycalc-grade-setting.js',
        find: 'const base = getContr(p), factor = getProRateFactor(p);',
        replace: 'const base = getContr(p), factor = 1;',
        breaks: 'a joiner is paid 140 contracted hours for the period they started part way through',
    },
    {
        id: 'pro-rate-secondment',
        file: 'paycalc-grade-setting.js',
        find: 'return !p || member?.noProRate ? 1',
        replace: 'return !p ? 1',
        breaks: 'a member back from secondment has their first payslip\'s London Allowance and pension pro-rated',
    },
    {
        id: 'reset-untold-member',
        file: 'operations-reset.js',
        find: 'const untold = !takenBack && !lost && r.notified === false;',
        replace: 'const untold = false;',
        breaks: 'the admin is not told that the member whose password was reset got no notice of it',
    },

    // ── OPERATIONS: WHO THE PAGE IS BUILT FOR (operations-app.js) ──────────────────────────────
    // Proved in the test audit of 22 Dec 2026, when the page's start-up mock answered yes to anything.
    {
        id: 'operations-refused-start-stops',
        file: 'operations-app.js',
        find: "refuse: () => window.location.replace('./admin.html') })) return;",
        replace: "refuse: () => window.location.replace('./admin.html') })) { /* carry on */ }",
        breaks: 'a page refused its start-up goes on to read the cards that name colleagues: who has no account, who asked for a reset',
    },

    // ── SET UP ACCOUNTS IS SENT AS THE ADMIN, ON A TOKEN FORCED FRESH (operations-account-setup.js) ──
    {
        id: 'account-setup-fresh-token',
        file: 'operations-account-setup.js',
        find: 'try { return await currentUser.getIdTokenResult(/* forceRefresh */ true); }',
        replace: 'try { return await currentUser.getIdTokenResult(/* forceRefresh */ false); }',
        breaks: 'Set up accounts runs on a token up to an hour old, so an admin claim taken away since still creates and disables accounts',
    },
    {
        id: 'account-setup-authorization',
        file: 'operations-account-setup.js',
        find: "headers: { 'Authorization': `Bearer ${fresh.token}`, 'Content-Type': 'application/json' },",
        replace: "headers: { 'Content-Type': 'application/json' },",
        breaks: 'Set up accounts is sent as nobody, and every press is refused with nothing on the card saying why',
    },

    // ── WHICH YEAR'S TABLES A PAYSLIP IS PRICED ON (paycalc-calc.js) ──
    // Two years hold the same figures today, so only identity tells a year handed its own table from one handed 2025/26's.
    {
        id: 'pay-year-own-tables',
        file: 'paycalc-calc.js',
        find: 'if (table[yearLabel]) return table[yearLabel];',
        replace: "if (table[yearLabel]) return table['2025/26'];",
        breaks: 'every tax year is priced on the 2025/26 tables, unseen until the first year whose figures differ',
    },

    // ── THE WEEKLY ROSTER IMPORT'S DEFENCES (roster-review-states.js, functions/roster-sunday-repair.js) ──
    {
        id: 'import-disputed-sunday-unmatched',
        file: 'functions/roster-sunday-repair.js',
        find: 'if (geoStats && geoStats.ran && !unmatched.has(entry.memberName)',
        replace: 'if (geoStats && geoStats.ran',
        breaks: 'a disputed Sunday on a row the grid never found stands as a worked Sunday, saved to that colleague unasked',
    },
    {
        id: 'import-blocked-read-unticked',
        file: 'roster-review-states.js',
        find: 'if (drift || rosterBlocked) return false;',
        replace: 'if (drift) return false;',
        breaks: 'on a read the breaker refuses, the rows of everybody the grid passed start ticked, as if they were about to be saved',
    },
];

/** The entries, each with the command that runs the tests tagged `// @guards <id>` (scripts/mutation-guards.mjs). */
export const MUTATIONS = withGuardCommands(ENTRIES, fileURLToPath(new URL('..', import.meta.url)), process.execPath);
