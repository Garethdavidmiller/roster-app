/**
 * e2e-firebase-stub.js — the Firebase SDK as the browser suites see it (served by e2e/fixtures.js).
 *
 * A valid ES module exporting every name firebase-client.js pulls from the gstatic SDK entrypoints
 * (app, firestore, auth) plus the lazily-imported storage entrypoint. e2e/fixtures.js reads this file
 * and serves it as the body of EVERY gstatic Firebase URL — extra exports an importer does not name are
 * ignored, and each URL is a module instance of its own, so what must be ONE thing on a page (who is signed in,
 * and who is listening) lives on `window.__E2E_AUTH`, never in this module's scope.
 *
 * IT ANSWERS AS THE REAL SERVICE DOES. A stand-in kinder than the thing it stands for hides exactly the bugs it exists
 * to find, so the defaults are the service's: a refusal carries its `code` and the SDK's own words; who may read or
 * write is decided by the token (RULES); a query is filtered, ordered and limited; an update of a document that is not
 * there is 'not-found'; a batch or a transaction lands whole at its commit or not at all; a sign-in and a sign-out
 * change who is signed in and tell whoever is listening. Every departure is a named knob, never the default.
 *
 * It runs IN THE PAGE: a spec steers it only through window.__E2E (each knob is documented beside the export
 * that reads it), set by addInitScript before the page's scripts, or by page.evaluate. Its own suite is
 * test/e2e-firebase-stub.test.mjs.
 * It is a real file so ESLint and the type-checker read it (jsconfig.json); it used to be a template
 * literal, where neither could.
 */
// The app's own roster and its one derivation of an account's address, as this page is served them (fixtures.js points
// these at the page's origin). STATIC, not awaited: a top-level await lets the page finish loading before the app has
// drawn, and splash-watchdog.js rightly takes that for a stuck launch.
import { CONFIG, teamMembers } from '../roster-data.js';
import { nameToEmail } from '../auth-identity.js';

/** The page's global, where every __E2E knob lives. */
const G = /** @type {any} */ (globalThis);
/** The knobs, read at CALL time: a spec may change one after the page has loaded. */
const _e2e = () => G.__E2E || (G.__E2E = {});
const marker = (/** @type {any} */ tag) => ({ __stub: tag });

// ---- what a refusal looks like ----
/** The SDK's own words for each code the app can meet. @type {Record<string, string>} */
const SDK_WORDS = {
  'permission-denied': 'Missing or insufficient permissions.',
  'unavailable': 'Failed to get document because the client is offline.',
  'not-found': 'No document to update',
  'deadline-exceeded': 'Deadline exceeded',
};
const _refusal = (/** @type {string} */ code, /** @type {string} */ words = SDK_WORDS[code] || 'e2e: ' + code) => Object.assign(new Error(words), { name: 'FirebaseError', code });
/** What a failure knob means: `true` is a lost connection, a string is the Firestore CODE — never a message. @param {any} knob */
const _knobFailure = (knob) => {
  const code = knob === true ? 'unavailable' : String(knob);
  if (!SDK_WORDS[code]) throw new Error('e2e: a failure knob takes true or a Firestore code, not "' + code + '"');
  return _refusal(code);
};
// WHAT THE REAL SDK REFUSES IS REFUSED HERE: an `undefined` field (the app does not set `ignoreUndefinedProperties`), a
// filter on `undefined` or on an empty list, and a transaction's read after a write. Taken, each let code that throws on
// every phone pass here, and a spec could not even see the first: `undefined` is dropped on its way out of the page.
const _invalid = (/** @type {string} */ why) => _refusal('invalid-argument', 'e2e: ' + why);
const _checked = (/** @type {any} */ v, at = '') => {
  if (v === undefined) throw _invalid('Unsupported field value: undefined (found in field ' + at + ')');
  if (v && typeof v === 'object' && !v.__stub) for (const k of Object.keys(v)) _checked(v[k], at ? at + '.' + k : k);
  return v;
};
// OFFLINE: a WRITE is applied locally at once and answered only when the signal returns; a TRANSACTION, a sign-in and a
// token refresh fail, as each needs the server; a collection read is answered from the cache and says so; a single
// document nothing seeded cannot be read.
const _offlineNow = () => typeof navigator !== 'undefined' && navigator.onLine === false;

// ---- who is signed in ----
// THE ACCOUNT IS THE SEEDED SESSION'S MEMBER, unless a knob says otherwise. window.__E2E.authUser = true is an account
// this device remembers (it is the session's member's own, or window.__E2E.authUserEmail's); false is nobody, whatever
// the device remembers; unset is whoever last signed in on this device, which another tab and a reload find too.
// window.__E2E.claims replaces what the SERVER holds for the account (the default is the tier the roster gives its
// member, as setupRosterAuth stamps it: { name, member } plus `admin` or `manager`), and window.__E2E.staleToken
// starts the page on a token minted over an hour ago, before the claims it lacks: true for none at all, or an object for
// the ones it has. Only a forced refresh brings the server's.
const SESSION_KEY = 'myb_admin_session', IDENTITY_KEY = '__e2e_identity';
const _stored = (/** @type {string} */ key) => { try { return G.localStorage.getItem(key); } catch { return null; } };
// The session is read ONCE, here, before any page script runs: the app deletes an expired one as it reads it.
// authRestoreDelayMs holds the persisted-user restore open for N ms: currentUser reads null and no listener hears
// anything until then. The instant is ABSOLUTE and PAGE-LOAD-RELATIVE: restarting it per subscription would model
// something the platform never does.
const A = G.__E2E_AUTH || (G.__E2E_AUTH = {
  subs: new Set(), accounts: {}, email: null, last: null,
  session: (() => { try { return JSON.parse(_stored(SESSION_KEY) || 'null')?.name || null; } catch { return null; } })(),
  restoreDue: Date.now() + Number(_e2e().authRestoreDelayMs || 0),
});
const _nameOf = (/** @type {string} */ email) => [A.session, ...CONFIG.ADMIN_NAMES, ...CONFIG.MANAGER_NAMES, ...teamMembers.map(m => m.name)]
  .find(n => n && nameToEmail(n) === email) || null;
/** The claims setupRosterAuth stamps on this account (functions/account-rules.js → claimsForTier). @param {string} email */
const _serverClaims = (email) => {
  if (_e2e().claims) return _e2e().claims;
  const name = _nameOf(email);
  return !name ? {} : { name, member: name,
    ...(CONFIG.ADMIN_NAMES.includes(name) ? { admin: true } : CONFIG.MANAGER_NAMES.includes(name) ? { manager: true } : {}) };
};
/** ONE object per account, as the SDK keeps one: the app asks whether the user is still the SAME user. @param {string} email */
const _account = (email) => {
  if (A.accounts[email]) return A.accounts[email];
  const at = Date.now();
  const stale = _e2e().staleToken;
  let held = stale ? { claims: stale === true ? {} : stale, at: at - 70 * 60_000 } : { claims: _serverClaims(email), at };
  const token = async (/** @type {boolean} */ force) => {
    if (force) {
      if (_offlineNow()) throw _refusal('auth/network-request-failed');
      _e2e().tokenRefreshes = (_e2e().tokenRefreshes || 0) + 1;
      held = { claims: _serverClaims(email), at: Date.now() };
    }
    return { token: 'e2e-token', claims: held.claims, issuedAtTime: new Date(held.at).toUTCString() };
  };
  return (A.accounts[email] = {
    uid: email.split('@')[0], email, isAnonymous: false,
    metadata: { creationTime: new Date(at).toUTCString(), lastSignInTime: new Date(at).toUTCString() },
    claimsHeld: () => held.claims,
    getIdToken: async (/** @type {boolean} */ force) => (await token(force)).token,
    getIdTokenResult: token,
  });
};
const _restored = () => Date.now() >= A.restoreDue;
/** Whose account this device holds when a knob says one is there without saying whose. */
const _expected = () => _e2e().authUserEmail || (A.session && nameToEmail(A.session)) || _stored(IDENTITY_KEY) || nameToEmail(CONFIG.MASTER_ADMIN);
const _user = () => {
  const e2e = _e2e();
  if (!_restored() || e2e.authUser === false) return null;
  if (!A.email) A.email = e2e.authUser ? _expected() : _stored(IDENTITY_KEY);
  return A.email ? _account(A.email) : null;
};
/** Sign this browser in as `email`, or out for null, and tell whoever is still listening — once per change of account. @param {string|null} email */
const _setUser = (email) => {
  const was = _user()?.uid ?? null;
  A.last = A.email || A.last;
  A.email = email;
  _e2e().authUser = !!email;
  try { if (email) G.localStorage.setItem(IDENTITY_KEY, email); else G.localStorage.removeItem(IDENTITY_KEY); } catch { /* private mode */ }
  if ((_user()?.uid ?? null) !== was) for (const sub of [...A.subs]) queueMicrotask(() => { if (A.subs.has(sub)) sub.cb(_user()); });
};
if (_e2e().authUser && _restored()) _setUser(_user()?.email ?? null);   // a second tab restores the same account
// REVOKE SEAM: the member is signed out the way a refused token refresh does it. RESTORE: the same account comes back, or
// the one a sign-in asked for lands late (another tab, say) — the window in which a retry could write a second copy.
// SHARED-PC SEAM: a colleague signs in from another tab — Firebase signs the old account out, then the new one in, and
// every tab hears both.
Object.assign(_e2e(), {
  revokeAuth: () => _setUser(null),
  restoreAuth: () => _setUser(A.last || _expected()),
  otherTabSignIn: () => { _setUser(null); queueMicrotask(() => _setUser('c.example@myb-roster.local')); },
});

// ---- who may read and write what ----
// firestore.rules in one table, by the TOKEN alone, so a page opened as the wrong person is refused here as it is on a
// phone. `member`: any roster member. `own`: the member the document is named for. `office`: the member it is about, or
// a manager. An admin may do all of it but another member's `self`. A collection not listed is the admin's.
// A delete goes by its write's word, unless there is a third. The rules' FIELDS are the rules lane's (`npm run test:rules`),
// which also asks both of them who may read, create, change and delete in every collection.
/** @type {Record<string, [read: string, write: string, remove?: string]>} */
const RULES = {
  overrides: ['member', 'office'], alAllowances: ['member', 'admin'],
  huddles: ['member', 'admin'], circulars: ['member', 'admin'], newsletters: ['member', 'admin'],
  staffContact: ['own', 'own'], passwordStatus: ['own', 'self', 'nobody'], resetRequests: ['admin', 'nobody', 'admin'],
  analytics: ['admin', 'member', 'nobody'], pushSubscriptions: ['nobody', 'member'], clientErrors: ['admin', 'create'],
  errorLogNotice: ['nobody', 'nobody'], oneOffPushes: ['nobody', 'nobody'], recoveryCodes: ['nobody', 'nobody'],   // the server's own
};
/** @param {0|1|2} kind read, write or delete @param {string} col @param {{ id?: string, about?: (string|undefined)[], creates?: boolean }} [doc] */
const _allowed = (kind, col, { id, about = [], creates = false } = {}) => {
  const c = _user()?.claimsHeld();
  if (!c || !(c.member || c.admin)) return false;
  const held = RULES[col] || ['admin', 'admin'], rule = held[kind] ?? held[1];
  if (rule === 'self') return id === c.member;
  if (c.admin || rule === 'member') return rule !== 'nobody';
  return rule === 'own' ? id === c.member
    : rule === 'office' ? !!c.manager || about.every(n => n === c.member)
    : rule === 'create' && creates;
};

// ---- firebase-app ----
export const initializeApp = () => marker('app');

// ---- firestore: what the database holds ----
// A collection's rows are seeded in window.__E2E.docsByPath = { clientErrors: [rows] } or docsByQuery (the one asked
// first differs: a query asks docsByQuery first, everything else docsByPath). A collection neither names is answered from
// the shared window.__E2E.docs, an array of { id, ...fields }. A list present and empty is an EMPTY collection.
// window.__E2E.txDocs is the SERVER's view, for transactions: Firestore runs here with persistentLocalCache, so a load can
// be arbitrarily stale, and only a server that disagrees with it can show that a re-check is one.
// window.__E2E.getDocData = { 'staffContact/': {…}, 'analytics/perf_': {…} } seeds SINGLE documents by the start of their
// path. One no seed names does not exist, which is what every new member's records are.
const _split = (/** @type {any} */ path) => { const at = String(path).lastIndexOf('/'); return { col: String(path).slice(0, at), id: String(path).slice(at + 1) }; };
const _own = (/** @type {any} */ map, /** @type {string} */ key) => (map && Object.prototype.hasOwnProperty.call(map, key) ? map[key] || [] : undefined);
const _rows = (/** @type {string} */ col, query = false) => {
  const { docsByPath, docsByQuery, docs } = _e2e();
  return (query ? _own(docsByQuery, col) ?? _own(docsByPath, col) : _own(docsByPath, col) ?? _own(docsByQuery, col)) ?? docs ?? [];
};
/** One document by its path, or null. @param {string} path @param {any[]} [server] */
const _row = (path, server) => {
  const { col, id } = _split(path);
  const row = (Array.isArray(server) ? server : _rows(col)).find((/** @type {any} */ r) => r.id === id);
  if (row || server) return row || null;
  const seeds = _e2e().getDocData || {};
  for (const k of Object.keys(seeds)) if (!k.includes('/')) throw new Error('e2e: getDocData is keyed by the start of a document\'s path ("staffContact/"), not "' + k + '"');
  const key = Object.keys(seeds).filter(k => path.startsWith(k)).sort((a, b) => b.length - a.length)[0];
  return key ? { id, ...seeds[key] } : null;
};
/** A field as the server would hold it: a server timestamp is the commit's time, an increment is added on. @param {any} old @param {any} v @returns {any} */
const _settled = (old, v) => (v?.__stub === 'ts' ? Date.now() : v?.__stub === 'increment' ? (Number(old) || 0) + v.by
  : v && Object.getPrototypeOf(v) === Object.prototype ? _mergedInto(old && typeof old === 'object' ? old : {}, v) : v);
/** @param {any} row @param {any} data @returns {any} */
const _mergedInto = (row, data) => {
  const out = { ...row };
  for (const [k, v] of Object.entries(data)) if (v?.__stub === 'deleteField') delete out[k]; else out[k] = _settled(out[k], v);
  return out;
};
/** An update names FIELDS, each replaced whole; a dotted name (or a FieldPath) reaches inside a map. @param {any} row @param {any} data */
const _updated = (row, data) => {
  const out = { ...row };
  for (const [k, v] of Object.entries(data)) {
    const inside = k.split('.'), last = /** @type {string} */ (inside.pop());
    const at = inside.reduce((o, s) => (o[s] = { ...o[s] }), out);
    if (v?.__stub === 'deleteField') delete at[last]; else at[last] = _settled(v?.__stub ? at[last] : undefined, v);
  }
  return out;
};
/** @typedef {{ kind: 'set'|'update'|'delete', path: string, data?: any, merge?: boolean, added?: boolean }} Write */
// A DELETE takes its row out of every seed, so a card that deletes and reads again sees it gone. window.__E2E.writesLand =
// true makes a set or an update land there too (docsByQuery, the list made if it is not there). OFF by default: a spec
// then reads only what it seeded.
const _land = (/** @type {Write} */ w) => {
  const e2e = _e2e(), { col, id } = _split(w.path);
  if (w.kind === 'delete') {
    for (const [held, k] of [[e2e.docsByPath, col], [e2e.docsByQuery, col], [e2e, 'docs'], [e2e, 'txDocs']]) {
      if (Array.isArray(held?.[k])) held[k] = held[k].filter((/** @type {any} */ r) => r.id !== id);
    }
    return;
  }
  if (!e2e.writesLand) return;
  const map = [e2e.docsByPath, e2e.docsByQuery].find(m => Array.isArray(m?.[col])) || (e2e.docsByQuery = e2e.docsByQuery || {});
  const rows = map[col] = map[col] || [..._rows(col)];
  const at = rows.findIndex((/** @type {any} */ r) => r.id === id);
  const row = { ...(w.kind === 'update' ? _updated(rows[at], w.data) : _mergedInto(w.merge ? rows[at] : {}, w.data)), id };
  if (at >= 0) rows[at] = row; else rows.push(row);
};

// ---- firestore: references and queries ----
export const initializeFirestore = () => marker('db');
export const getFirestore = () => marker('db');
export const persistentLocalCache = () => marker('cache');
export const collection = (/** @type {any} */ _db, /** @type {any} */ path) => ({ __stub: 'collection', path });
export const query = (/** @type {any} */ ref, /** @type {any[]} */ ...cs) => ({ __stub: 'query', queryOf: ref && ref.path, constraints: cs });
// where() RECORDS its constraint. The staged Admin load's whole claim is about WHICH query runs — one member versus the
// collection — and that is invisible from the rendered DOM: both produce a correct-looking table.
export const where = (/** @type {any} */ field, /** @type {any} */ op, /** @type {any} */ value) => {
  if (value === undefined || (op === 'in' && !(Array.isArray(value) && value.length))) throw _invalid('where() was handed ' + (value === undefined ? 'undefined' : 'an empty list'));
  const e2e = _e2e();
  (e2e.whereCalls = e2e.whereCalls || []).push([field, op, value]);
  return { __stub: 'where', field, op, value };
};
export const orderBy = (/** @type {string} */ field, dir = 'asc') => ({ __stub: 'orderBy', field, dir });
export const limit = (/** @type {number} */ n) => ({ __stub: 'limit', n });
/** Two fields as a query compares them: a time by its instant, and two kinds of value never. @param {any} v */
const _plain = (v) => (v instanceof Date ? v.getTime() : typeof v?.toMillis === 'function' ? v.toMillis() : v);
/** @type {Record<string, (a: any, b: any) => boolean>} */
const OPS = { '==': (a, b) => a === b, '!=': (a, b) => a !== undefined && a !== b, '<': (a, b) => a < b, '<=': (a, b) => a <= b, '>': (a, b) => a > b, '>=': (a, b) => a >= b };
/** The rows a query answers: filtered, ordered (by its orderBy, else by its range's field, then by id) and limited. @param {any[]} rows @param {any[]} [constraints] */
const _answers = (rows, constraints = []) => {
  const wheres = constraints.filter(c => c?.__stub === 'where'), by = constraints.find(c => c?.__stub === 'orderBy');
  const field = by?.field ?? wheres.find(w => /[<>]/.test(w.op))?.field, sign = by?.dir === 'desc' ? -1 : 1;
  const fits = (/** @type {any} */ row, /** @type {any} */ w) => {
    const a = _plain(row[w.field]);
    return w.op === 'in' ? w.value.map(_plain).includes(a) : (/[<>]/.test(w.op) ? typeof a === typeof _plain(w.value) : true) && OPS[w.op](a, _plain(w.value));
  };
  const cmp = (/** @type {any} */ a, /** @type {any} */ b) => (a < b ? -1 : a > b ? 1 : 0);
  return rows.filter(r => wheres.every(w => fits(r, w)) && (!by || r[by.field] !== undefined))
    .sort((a, b) => sign * ((field && cmp(_plain(a[field]), _plain(b[field]))) || cmp(String(a.id), String(b.id))))
    .slice(0, constraints.find(c => c?.__stub === 'limit')?.n);
};
// doc(db, collection, id) carries its PATH and its ID, as the real one does. doc(collectionRef), with ONE argument, is an
// AUTO-ID reference: a document named before it is written, which the leave sheet and the roster import both use.
export const doc = (/** @type {any[]} */ ...a) => {
  if (a.length === 1) return _autoRef(a[0]);
  return { __stub: 'doc', path: a.slice(1).map(String).join('/'), id: String(a[a.length - 1]) };
};
const _autoRef = (/** @type {any} */ col) => {
  const e2e = _e2e();
  const id = 'e2e-added-' + (e2e.addDocSeq = (e2e.addDocSeq || 0) + 1);
  return { __stub: 'doc', path: col.path + '/' + id, id, autoId: true };
};
export const serverTimestamp = () => marker('ts');
export const increment = (by = 1) => ({ __stub: 'increment', by });
export const deleteField = () => marker('deleteField');
/** A field's literal path (the usage counters' daily buckets, one argument to a part). */
export class FieldPath { constructor(/** @type {string[]} */ ...segments) { this.segments = segments; } }

// ---- firestore: reads ----
/** Only an EPOCH-SCALE number (>= 1e12 ms, after Sep 2001) is a time: every number made one turned a seeded count: 4 into a Timestamp. @param {any} v */
const _stamp = (v) => (typeof v === 'number' && v >= 1e12 ? { toDate: () => new Date(v), toMillis: () => v } : v);
// A row carrying __pendingWrite: true is THIS device's own save not yet sent: its snapshot says hasPendingWrites, and its
// server timestamp reads null unless the reader asks for the estimate — the shape overrideFromSnapshot exists to read.
/** One document's snapshot; `row` null for one that does not exist. @param {string} id @param {any} row @param {{ fromCache?: boolean, pending?: boolean }} [how] */
const _snapshot = (id, row, { fromCache = !!_e2e().docsFromCache || _offlineNow(), pending = row?.__pendingWrite === true } = {}) => {
  const fields = row && Object.fromEntries(Object.entries(row).filter(([k]) => k !== '__pendingWrite' && k !== 'id').map(([k, v]) => [k, _stamp(v)]));
  return { id, exists: () => !!row, metadata: { hasPendingWrites: pending, fromCache },
    data: (/** @type {any} */ o) => (row ? pending && o?.serverTimestamps !== 'estimate' ? { ...fields, createdAt: null } : fields : undefined) };
};
/** @param {any[]} rows @param {{ fromCache?: boolean }} [how] */
const _snapshots = (rows, how) => {
  const docs = rows.map(r => _snapshot(r.id, r, how));
  // EVERY snapshot says where it came from, the empty one included: a week the cache never held is the case it is worst at.
  return { empty: !docs.length, size: docs.length, docs, metadata: { fromCache: how?.fromCache ?? (!!_e2e().docsFromCache || _offlineNow()) }, forEach: (/** @type {any} */ cb) => docs.forEach(cb) };
};
// READS ARE COUNTED TWICE: as each starts and as it is answered, in a reaction registered before the page's own — so once
// the two agree, every read asked for has been delivered and whatever the page did with it in microtasks has happened
// (helpers.js → waitForReadsToLand). `reads`/`readsSettled` count every kind; docReads/docReadsSettled the collection reads
// alone, which is how a spec says how many an interaction caused. Attaching the reaction marks a rejected read as
// handled, and hides nothing: a failure the page leaves unhandled still surfaces on the promise its own code made.
/** @template T @param {Promise<T>} p @param {boolean} [whole] a collection read @returns {Promise<T>} */
const _counted = (p, whole = false) => {
  const bump = (/** @type {string} */ k) => { const e2e = _e2e(); e2e[k] = (e2e[k] || 0) + 1; };
  bump('reads'); if (whole) bump('docReads');
  const done = () => { bump('readsSettled'); if (whole) bump('docReadsSettled'); };
  p.then(done, done);
  return p;
};
// window.__E2E.failGetDocs fails every collection read: true is a lost connection, 'permission-denied' an ACCESS failure —
// a different branch everywhere that matters (one earns a retry chip, the other re-locks the Calendar).
// failGetDocsByQuery = { alUploads: true } fails the reads of one collection and serves the rest.
// docsDelayMs holds every collection read open for N ms, docsDelayByQuery = { alAllowances: 800 } one collection's, and
// docsHeld = true every one until the SPEC sets it back to false: a delay is a timer, and a spec that has to act BEFORE the
// read lands is then racing it. heldFailWith makes a held read FAIL as it is released, which a knob read when the read
// STARTED cannot express. docsFromCache marks every snapshot as the offline cache's — what a page must refuse to call current.
export const getDocs = (/** @type {any} */ ref) => {
  const e2e = _e2e(), col = String(ref.queryOf || ref.path);
  // WHICH read (test audit, 22 Dec 2026): `whereCalls` says a filter was BUILT; only this says every read that ran carried
  // one — Admin's "boot reads one member" passed with a whole-collection read made beside the filtered one.
  (e2e.docReadLog = e2e.docReadLog || []).push({ collection: col,
    wheres: (ref.constraints || []).filter((/** @type {any} */ c) => c?.__stub === 'where').map((/** @type {any} */ w) => [w.field, w.op, w.value]) });
  const failing = e2e.failGetDocs || e2e.failGetDocsByQuery?.[col];
  if (failing) return _counted(Promise.reject(_knobFailure(failing)), true);
  if (!_offlineNow() && !_allowed(0, col)) return _counted(Promise.reject(_refusal('permission-denied')), true);
  const answer = _snapshots(_answers(_rows(col, !!ref.queryOf), ref.constraints));
  const delayMs = e2e.docsDelayByQuery?.[col] || e2e.docsDelayMs;
  return _counted(!e2e.docsHeld ? delayMs ? new Promise(r => setTimeout(() => r(answer), delayMs)) : Promise.resolve(answer)
    : new Promise((r, j) => {
      const t = setInterval(() => {
        const now = _e2e();
        if (now.docsHeld) return;
        clearInterval(t);
        if (now.heldFailWith) j(_knobFailure(now.heldFailWith)); else r(answer);
      }, 25);
    }), true);
};
// Phase 1 of the calendar's two-phase load (AUTH_AND_SESSIONS.md -> "The two-phase load (E1)") reads the LOCAL cache, which
// answers a QUERY it never held with an EMPTY snapshot (it is the single-document form that rejects). Seed via cacheDocs.
export const getDocsFromCache = (/** @type {any} */ ref) => _counted(Promise.resolve(_snapshots(_answers(_e2e().cacheDocs || [], ref?.constraints), { fromCache: true })));
// The SINGLE-document cache read: a document this device never held REJECTS, as the real one does, and nothing is held but
// a save of its own not yet sent — one queued offline here, or one window.__E2E.pendingIds names.
export const getDocFromCache = (/** @type {any} */ ref) => {
  const queued = _queue().find((/** @type {any} */ w) => w.path === ref.path);
  if (!queued && !(_e2e().pendingIds || []).includes(ref.id)) return Promise.reject(_refusal('unavailable', 'Failed to get document from cache.'));
  return Promise.resolve(_snapshot(ref.id, queued?.kind === 'delete' ? null : queued?.data || {}, { fromCache: true, pending: true }));
};
// Every document asked for is LOGGED in window.__E2E.docGets, by its path. failGetDoc fails every single read (as
// failGetDocs does), which is how the forced set-password overlay is proved to FAIL OPEN. getDocHold holds each one open until
// the test calls window.__E2E.releaseGetDoc() — a GATE, not a timer — and heldFailWith fails it then.
export const getDoc = (/** @type {any} */ ref) => {
  const e2e = _e2e(), path = String(ref.path), { col, id } = _split(path);
  (e2e.docGets = e2e.docGets || []).push(path);
  if (e2e.failGetDoc) return _counted(Promise.reject(_knobFailure(e2e.failGetDoc)));
  if (!_offlineNow() && !_allowed(0, col, { id })) return _counted(Promise.reject(_refusal('permission-denied')));
  if (_offlineNow() && !_row(path)) return _counted(Promise.reject(_refusal('unavailable')));
  const answer = () => { if (e2e.getDocHold && _e2e().heldFailWith) throw _knobFailure(_e2e().heldFailWith); return _snapshot(id, _row(path)); };
  if (e2e.getDocHold && !e2e._getDocGate) e2e._getDocGate = new Promise(r => { e2e.releaseGetDoc = r; });
  return _counted(Promise.resolve(e2e.getDocHold ? e2e._getDocGate : null).then(answer));
};
// The SERVER-only single read, which documents-client.js asks after an upload write is refused: a cached row is no answer to it.
export const getDocFromServer = (/** @type {any} */ ref) => (_offlineNow() ? _counted(Promise.reject(_refusal('unavailable'))) : getDoc(ref));
// COUNTED (snapshotSubs), like getDocs: a locked Calendar must attach no listener at all — the local cache would answer
// one. It is answered from docsByQuery, and as a collection with nothing in it when that names none; huddleDoc, huddleEmpty ('cache' for the local cache's own empty
// answer, which the SDK raises offline), huddleError and huddleSilent (no answer at all) say otherwise. A listener that has been dropped hears nothing.
// The SDK's optional second argument (its listen options) is skipped as the real one skips it.
export const onSnapshot = (/** @type {any} */ ref, /** @type {any[]} */ ...args) => {
  if (args[0] && typeof args[0] === 'object') args.shift();
  const [onNext, onError] = args, e2e = _e2e();
  e2e.snapshotSubs = (e2e.snapshotSubs || 0) + 1;
  let live = true;
  setTimeout(() => {
    if (!live || e2e.huddleSilent) return;
    if (e2e.huddleError || (!_offlineNow() && !_allowed(0, String(ref.queryOf || ref.path)))) { live = false; onError?.(_refusal(e2e.huddleError ? 'unavailable' : 'permission-denied')); return; }
    onNext(_snapshots(e2e.huddleEmpty ? [] : e2e.huddleDoc ? [{ id: e2e.huddleDoc.date || 'x', ...e2e.huddleDoc }] : _answers(_own(e2e.docsByQuery, String(ref.queryOf)) || [], ref.constraints),
      e2e.huddleEmpty ? { fromCache: e2e.huddleEmpty === 'cache' } : undefined));
  }, 0);
  return () => { live = false; };
};

// ---- firestore: writes ----
// EVERY WRITE IS RECORDED, with its path: a test that can only see the UI is checking the SUMMARY of a write, not the write.
// setWrites holds every set ({ path, data, merge, added }), updateWrites every update and deletedPaths every delete, whatever
// carried them; batchWrites (the payloads alone) and batchDeletes hold those that went through a batch or a transaction,
// for an Admin save is one online and the other offline, and what a spec asks is what was saved.
// A write the server REFUSED is in none of them, for nothing was saved: it is in refusedWrites ({ kind, path, code }).
/** @param {Write[]} writes @param {string} code @param {string} [words] */
const _turnedDown = (writes, code, words) => {
  const e2e = _e2e();
  (e2e.refusedWrites = e2e.refusedWrites || []).push(...writes.map(({ kind, path }) => ({ kind, path, code })));
  return _refusal(code, words);
};
/** Refuse the whole list, or none of it. @param {Write[]} writes */
const _refuse = (writes) => {
  /** @type {Set<string>} */ const made = new Set();
  for (const w of writes) {
    const { col, id } = _split(w.path), row = _row(w.path, _e2e().txDocs);
    const about = [row, w.kind === 'delete' ? null : { memberName: row?.memberName, ...w.data }].filter(Boolean).map(r => r.memberName);
    if (!_allowed(w.kind === 'delete' ? 2 : 1, col, { id, about, creates: w.kind === 'set' && !row })) throw _turnedDown(writes, 'permission-denied');
    if (w.kind === 'update' && !row && !made.has(w.path)) throw _turnedDown(writes, 'not-found', SDK_WORDS['not-found'] + ': projects/myb-roster/databases/(default)/documents/' + w.path);
    if (w.kind === 'set') made.add(w.path);
  }
};
/** @param {Write[]} writes @param {boolean} grouped a batch's or a transaction's */
const _record = (writes, grouped) => {
  const e2e = _e2e(), log = (/** @type {string} */ k, /** @type {any} */ v) => (e2e[k] = e2e[k] || []).push(v);
  for (const w of writes) {
    if (w.kind === 'set') { log('setWrites', { path: w.path, data: w.data, merge: !!w.merge, ...(w.added ? { added: true } : {}) }); if (grouped) log('batchWrites', w.data); }
    else if (w.kind === 'update') log('updateWrites', { path: w.path, data: w.data });
    else { log('deletedPaths', w.path); if (grouped) log('batchDeletes', w.path); }
    _land(w);
  }
};
const _queue = () => (_e2e()._queued = _e2e()._queued || []);
// OFFLINE, A WRITE WAITS FOR THE SIGNAL, as the real SDK's does: it is in the local cache at once and answered only once the
// server has it — refused then with the code in window.__E2E.queuedSetRefusal when a test sets one. Resolved at once, the stub
// said every queued save had already landed, which is the one thing a queued save cannot know. A page reloaded first never
// answers it.
/** @param {Write[]} writes @param {boolean} [grouped] @returns {Promise<void>} */
const _send = (writes, grouped = false) => {
  if (_offlineNow()) {
    _record(writes, grouped);
    _queue().push(...writes);
    return new Promise((resolve, reject) => G.addEventListener('online', () => {
      _e2e()._queued = _queue().filter((/** @type {any} */ w) => !writes.includes(w));
      const code = _e2e().queuedSetRefusal;
      if (code) reject(_refusal(code)); else resolve();
    }, { once: true }));
  }
  try { _refuse(writes); } catch (err) { return Promise.reject(err); }
  _record(writes, grouped);
  return Promise.resolve();
};
const _set = (/** @type {any} */ ref, /** @type {any} */ data, /** @type {any} */ opts) => {
  if (!opts?.merge && Object.values(data).some(v => v?.__stub === 'deleteField')) throw _invalid('deleteField() cannot be used with set() unless you pass {merge:true}');
  return /** @type {Write} */ ({ kind: 'set', path: ref.path, data: _checked(data), merge: !!opts?.merge, added: !!ref.autoId });
};
/** An update's fields, given as an object or as (field, value, …) pairs. The real SDK throws, before it sends, on a
 *  dotted NAME with an empty part or one of ~ * / [ ] in it: that needs a FieldPath. @param {any} ref @param {any[]} args */
const _update = (ref, args) => {
  const pairs = args.length === 1 ? Object.entries(args[0]) : Array.from({ length: args.length / 2 }, (_, i) => [args[2 * i], args[2 * i + 1]]);
  const wrong = pairs.find(([k]) => typeof k === 'string' && !k.split('.').every(s => s && !/[~*/[\]]/.test(s)));
  if (wrong) throw _invalid('"' + wrong[0] + '" is not a field path: give a FieldPath');
  const data = Object.fromEntries(pairs.map(([k, v]) => [k instanceof FieldPath ? k.segments.join('.') : k, v]));
  return /** @type {Write} */ ({ kind: 'update', path: ref.path, data: _checked(data) });
};
const _delete = (/** @type {any} */ ref) => /** @type {Write} */ ({ kind: 'delete', path: ref.path });
// failSetCode makes every setDoc REJECT with that code, unrecorded, for a set whose outcome is unknown
// (auth/signed-out-during-request); failDeleteCode is deleteDoc's twin, and leaves the row. deleteDelayMs holds that
// refusal back, so a redraw can land while the delete is out.
export const setDoc = (/** @type {any} */ ref, /** @type {any} */ data, /** @type {any} */ opts) => {
  const write = _set(ref, data, opts), code = _e2e().failSetCode;
  return code ? Promise.reject(_turnedDown([write], code)) : _send([write]);
};
export const addDoc = (/** @type {any} */ col, /** @type {any} */ data) => { const ref = _autoRef(col); return _send([_set(ref, data, null)]).then(() => ref); };
export const updateDoc = (/** @type {any} */ ref, /** @type {any[]} */ ...args) => _send([_update(ref, args)]);
export const deleteDoc = (/** @type {any} */ ref) => {
  const { failDeleteCode: code, deleteDelayMs } = _e2e();
  if (!code) return _send([_delete(ref)]);
  const err = _turnedDown([_delete(ref)], code);
  return new Promise((_r, reject) => { if (deleteDelayMs) setTimeout(() => reject(err), deleteDelayMs); else reject(err); });
};
// HOLD SEAM: with window.__E2E.holdCommits set, a batch's commit and a transaction stay pending until the test calls
// window.__E2E.releaseCommits() — the wait slow-save.js explains. holdBatchCommits holds a BATCH's alone: the leave sheet's
// housekeeping deletes in a batch after its Save's transactions, and only that shows the Save is not waiting for it.
const _heldCommit = () => {
  const e2e = _e2e();
  return new Promise(resolve => {
    (e2e._held = e2e._held || []).push(resolve);
    e2e.releaseCommits = () => { const h = e2e._held || []; e2e._held = []; h.forEach((/** @type {any} */ r) => r()); };
  });
};
export const writeBatch = () => {
  /** @type {Write[]} */ const writes = [];
  return {
    set: (/** @type {any} */ ref, /** @type {any} */ data, /** @type {any} */ opts) => { writes.push(_set(ref, data, opts)); },
    update: (/** @type {any} */ ref, /** @type {any[]} */ ...args) => { writes.push(_update(ref, args)); },
    delete: (/** @type {any} */ ref) => { writes.push(_delete(ref)); },
    commit: () => (_e2e().holdCommits || _e2e().holdBatchCommits ? _heldCommit().then(() => _send(writes, true)) : _send(writes, true)),
  };
};
// txHold holds every transaction open until the test calls window.__E2E.releaseTx(), so a test can act while a save is in
// flight. A GATE, not a timer. txFailOn = { col, code, times, skip } makes the next `times` transactions that read a document of `col`
// REJECT with `code`, so before any of their writes land; `skip` lets that many through first: the leave sheet's Undo
// reads its log before it sends anything. txLoseAnswer makes the NEXT transaction commit and then REJECT 'unavailable', or the code it holds: the
// connection lost between the server's commit and its answer, so the page cannot know the write landed. One-shot.
export const runTransaction = async (/** @type {any} */ _db, /** @type {any} */ fn) => {
  const e2e = _e2e();
  if (e2e.txHold) await (e2e._txGate = e2e._txGate || new Promise(r => { e2e.releaseTx = r; }));
  if (_offlineNow()) throw _refusal('unavailable');
  if (e2e.holdCommits && !e2e.txHold) await _heldCommit();
  /** @type {Write[]} */ const writes = [];
  /** @type {Map<string, boolean>} */ const read = new Map();
  const out = await fn({
    get: async (/** @type {any} */ ref) => {
      if (writes.length) throw _invalid('Firestore transactions require all reads to be executed before all writes.');
      const { col, id } = _split(ref.path), f = e2e.txFailOn;
      if (f?.times > 0 && col === f.col) {
        if (f.skip > 0) f.skip -= 1; else { f.times -= 1; throw _refusal(f.code || 'unavailable'); }
      }
      if (!_allowed(0, col, { id })) throw _refusal('permission-denied');
      const row = _row(ref.path, e2e.txDocs);
      read.set(ref.path, !!row);
      return _snapshot(id, row, { fromCache: false });
    },
    set: (/** @type {any} */ ref, /** @type {any} */ data, /** @type {any} */ opts) => { writes.push(_set(ref, data, opts)); },
    // Updating a document this transaction READ as missing is refused by the SDK itself, before the server is asked.
    update: (/** @type {any} */ ref, /** @type {any[]} */ ...args) => {
      if (read.get(ref.path) === false && !writes.some(w => w.path === ref.path)) throw _invalid('Can\'t update a document that doesn\'t exist.');
      writes.push(_update(ref, args));
    },
    delete: (/** @type {any} */ ref) => { writes.push(_delete(ref)); },
  });
  _refuse(writes);
  _record(writes, true);
  const lost = e2e.txLoseAnswer;
  if (lost) { e2e.txLoseAnswer = false; throw _refusal(lost === true ? 'unavailable' : lost); }
  return out;
};
// waitForPendingWrites(db) answers when THIS DEVICE'S queued writes have reached the server: at once with nothing queued.
// window.__E2E.queuedWrites models a save made before this page loaded that is still in the queue: every wait is COUNTED
// (queueWaits) and stays open until the test calls window.__E2E.sendQueuedWrites() — the signal returning.
export const waitForPendingWrites = () => {
  const e2e = _e2e();
  if (e2e.queuedWrites) {
    e2e.queueWaits = (e2e.queueWaits || 0) + 1;
    return e2e._queueGate = e2e._queueGate || new Promise(r => { e2e.sendQueuedWrites = () => { e2e.queuedWrites = false; r(undefined); }; });
  }
  return _queue().length ? new Promise(r => G.addEventListener('online', () => r(undefined), { once: true })) : Promise.resolve();
};

// ---- auth ----
const _untilRestored = () => new Promise(r => setTimeout(r, Math.max(0, A.restoreDue - Date.now()) + 1));   // a timer can come a moment before the clock agrees
export const getAuth = () => ({ get currentUser() { return _user(); }, authStateReady: () => (_restored() ? Promise.resolve() : _untilRestored()) });
// firebase-client.js initialises Auth WITHOUT the popup/redirect resolver; same instance shape.
export const initializeAuth = getAuth;
// The first emission says who is signed in once the restore has finished; after it a listener hears every change of account
// until it is dropped, and nothing after.
export const onAuthStateChanged = (/** @type {any} */ _auth, /** @type {any} */ cb) => {
  const sub = { cb };
  const first = () => { if (sub.cb) { A.subs.add(sub); sub.cb(_user()); } };
  if (_restored()) queueMicrotask(first); else void _untilRestored().then(first);
  return () => { sub.cb = null; A.subs.delete(sub); };
};
// Every sign-in is RECORDED in window.__E2E.signIns as { email, password }: a stub that ignored its arguments let the
// overlay stop passing the typed password with every lane green. failSignIn refuses it with a persistent code (not retried),
// or with failSignInCode — 'auth/network-request-failed' is a connection failure, which must never count towards the lockout.
// hangSignIn never answers (the overlay's in-flight state), and wins over failSignIn.
export const signInWithEmailAndPassword = (/** @type {any} */ _auth, /** @type {any} */ email, /** @type {any} */ password) => {
  const e2e = _e2e();
  (e2e.signIns = e2e.signIns || []).push({ email, password });
  if (e2e.hangSignIn) return new Promise(() => {});
  if (e2e.failSignIn || _offlineNow()) return Promise.reject(_refusal(e2e.failSignIn ? e2e.failSignInCode || 'auth/invalid-credential' : 'auth/network-request-failed'));
  delete A.accounts[email];   // a sign-in mints a new token, and a new user object with it
  _setUser(email);
  return Promise.resolve({ user: _user() });
};
export const signOut = () => {
  _e2e().signOutCount = (_e2e().signOutCount || 0) + 1;
  _setUser(null);
  return Promise.resolve();
};
export const setPersistence = () => Promise.resolve();
export const indexedDBLocalPersistence = marker('idb');
export const browserLocalPersistence = marker('local');
export const browserSessionPersistence = marker('session');
// Both password calls WRITE DOWN what they were handed (passwordsSet, reauths: the account and the password), so a spec can tell a
// card that checks the NEW password and sets the OLD one from one that works. updateFailCode refuses the WRITE: a failure
// AFTER re-authentication, which must never read as a wrong current password. hangPasswordWrite makes it hang until the
// test releases it with window.__E2E_releasePasswordWrite(ok, code), the only way to the INDETERMINATE state: the
// deadline passes, the UI must say it could not confirm, and the original call settles late.
export const updatePassword = (/** @type {any} */ user, /** @type {any} */ password) => {
  const e2e = _e2e();
  (e2e.passwordsSet = e2e.passwordsSet || []).push({ account: user && user.email, password });
  if (e2e.updateFailCode) return Promise.reject(_refusal(e2e.updateFailCode));
  if (!e2e.hangPasswordWrite) return Promise.resolve();
  return new Promise((/** @type {(v?: unknown) => void} */ resolve, reject) => {
    G.__E2E_releasePasswordWrite = (/** @type {any} */ ok, code = 'auth/internal-error') => (ok === false ? reject(_refusal(code)) : resolve());
  });
};
// reauthFailCode REFUSES with that code — the only way to "Current password incorrect" under the stub — and reauthDelayMs holds the answer
// back N ms, so a spec can act while it is out.
export const reauthenticateWithCredential = async (/** @type {any} */ user, /** @type {any} */ credential) => {
  const e2e = _e2e();
  (e2e.reauths = e2e.reauths || []).push({ account: user && user.email, credential: credential && credential.__stub });
  if (e2e.reauthDelayMs) await new Promise(r => setTimeout(r, e2e.reauthDelayMs));
  if (e2e.reauthFailCode) throw _refusal(e2e.reauthFailCode);
  return { user };
};
export const EmailAuthProvider = { credential: (/** @type {any} */ email, /** @type {any} */ password) => marker('cred:' + email + ':' + password) };

// ---- storage (only operations upload uses these; included for completeness) ----
export const getStorage = () => marker('storage');
export const ref = () => marker('ref');
export const uploadBytes = () => Promise.resolve();
export const getDownloadURL = () => Promise.resolve('about:blank');
export const deleteObject = () => Promise.resolve();
