// @ts-check
/**
 * paycalc-check-owed.js — "Check Your Payslip", what it REMEMBERS: hours an earlier payslip was said to be short of, asked about on the next one,
 * or January's missing hours paid in February look like a mistake in February's. The next is where they come: a payslip arrives on the Wednesday, too
 * late to change the Friday's money (owner, 28 Dec 2026). PURE: paycalc-check-saved.js reads and writes the stored payslips.
 *
 * 1. THE HOURS STAY ON THE PAYSLIP THEY WERE WORKED ON. Paid late they are counted in this check alone, never in this page's estimate, or the
 *    year so far and the Holiday Pay Premium would count them twice. So the end says why the payslip pays more than the page.
 * 2. THE BANK DECIDES. This page can price the payslip with them and without, so the first question is which of the two figures it shows. The line
 *    is looked for only where neither is, or the two are too close to tell apart: nobody has seen how payroll prints hours paid late, and it is never said.
 * 3. AN ANSWER IS A DATED WORD beside this payslip's own (paycalc-check.js → askText): "2026-12-18/rdw:480", the minutes of what 18 December was short
 *    of that this payslip has; 0, none of it yet. A premium's is in pence. An older version of the app passes over a word it does not know.
 * 4. ASKED UNTIL IT IS ANSWERED ON A PAYSLIP THAT HAS IT, for a year of payslips. What a match was made without was not on that one, so it is not asked there.
 * 5. NEVER "STILL MISSING" WITHOUT SAYING WHERE NOBODY HAS LOOKED: a payslip in between that was never checked could be the one that paid it (`unseen`).
 */

/**
 * One stored payslip's check. `matched`: its take-home, or its pay before tax, was said to be the same.
 * @typedef {{ num: number, key: string, payslip: string, ask: ReturnType<typeof import('./paycalc-check.js').readAsk>, own: (cat: string) => number, premiumDue: boolean, matched: boolean, rateDue?: boolean, out?: string[] }} SavedCheck
 *   key — its payday, "2026-12-18"; payslip — the same in words, "18 December"; own — the member's minutes for an hours line; rateDue — it was paid at another grade's rate: never owed as hours, so not looked for on a later one;
 *   out — its lines taken as the payslip's and still more than pence out (paycalc-check.js → movedOut): to ask about, and a £ line is never looked for on a later one either
 *
 * What a payslip is still owed.
 * @typedef {{ id: string, num: number, payslip: string, cat: string, mins: number, own: number, shown: number, kind: import('./paycalc-check-names.js').PayslipKind, unseen: { num: number, payslip: string }|null }} Owed
 *   mins — less than nothing where it paid too many; 1 for a premium, whose £ nobody knows yet; own — the member's minutes for that line there; shown — what it printed of them
 */

/** The lines still to be asked about: hours only while the member's own differ from the payslip's, and a premium only where one is due.
 *  @param {Record<string, number>} slip @param {(cat: string) => number} own their minutes @param {boolean} premiumDue */
export const toAsk = (slip, own, premiumDue) => Object.keys(slip).filter(k => (k === 'hpp' ? premiumDue : own(k) !== slip[k]));

/** What late words come to, by line: minutes, and pence for a premium. @param {Record<string, number>} late @returns {Record<string, number>} */
export function lateBy(late) {
  /** @type {Record<string, number>} */ const by = {};
  for (const [id, n] of Object.entries(late)) { const cat = id.split('/')[1]; by[cat] = (by[cat] ?? 0) + n; }
  return by;
}

/** What `later` payslips have of one thing owed. @param {readonly SavedCheck[]} later @param {string} id */
const foundOn = (later, id) => later.filter(r => r.ask.late[id]);
const total = (/** @type {readonly SavedCheck[]} */ found, /** @type {string} */ id) => found.reduce((n, r) => n + r.ask.late[id], 0);

/** Everything the payslips before number `at` are still owed, each less what any later one put right: `at`'s own answers are left out, for they are what is being
 *  asked, and one after it that has the hours leaves nothing to ask here either. @param {readonly SavedCheck[]} saved oldest first @param {number} at @returns {Owed[]} */
export function stillOwed(saved, at) {
  return saved.filter(r => r.num < at).flatMap(r => {
    const later = saved.filter(l => l.num > r.num && l.num !== at), late = lateBy(r.ask.late), worked = (/** @type {string} */ cat) => r.own(cat) + (late[cat] ?? 0);
    return toAsk(r.ask.slip, worked, r.premiumDue).map(cat => {
      const id = `${r.key}/${cat}`, found = total(foundOn(later, id), id), short = cat === 'hpp' ? 1 : worked(cat) - r.ask.slip[cat], left = cat === 'hpp' ? Number(!found) : short - found;
      const unseen = later.find(l => l.num < at && !(id in l.ask.late) && !l.matched);
      return { id, num: r.num, payslip: r.payslip, cat, kind: r.ask.kind, own: cat === 'hpp' ? 0 : r.own(cat), shown: Math.max(0, r.ask.slip[cat] - (late[cat] ?? 0)), mins: left * short > 0 ? left : 0, unseen: unseen ? { num: unseen.num, payslip: unseen.payslip } : null };
    });
  }).filter(o => o.mins !== 0);
}

/** What later payslips put right of one payslip's own, by line. @param {string} key its payday @param {readonly SavedCheck[]} later
 *  @returns {Record<string, { mins: number, payslips: string[] }>} */
export function putRight(key, later) {
  const ids = [...new Set(later.flatMap(r => Object.keys(r.ask.late)))].filter(id => id.startsWith(`${key}/`));
  return Object.fromEntries(ids.map(id => { const on = foundOn(later, id); return [id.split('/')[1], { mins: total(on, id), payslips: on.map(r => r.payslip) }]; }).filter(([, s]) => /** @type {{ mins: number }} */ (s).mins !== 0));
}

/** Drop an answer about something no longer owed: that payslip was corrected, or cleared, or another has it now. `owed` null: it could not be read, so
 *  nothing is dropped. @param {Record<string, number>} late @param {readonly Owed[]|null} owed */
export function dropLate(late, owed) {
  if (!owed) return;
  for (const [id, n] of Object.entries(late)) {
    const o = owed.find(x => x.id === id);
    if (!o || (o.cat !== 'hpp' && n && (n * o.mins < 0 || Math.abs(n) > Math.abs(o.mins)))) delete late[id];
  }
}

/** Every answer the same: all of it on this payslip, or none. @param {readonly Owed[]} items @param {boolean} here @returns {Record<string, number>} */
export const allOf = (items, here) => Object.fromEntries(items.map(o => [o.id, here ? o.mins : 0]));

/** Hours of one line found here, shared out over what is owed of it, the oldest payslip's first. @param {readonly Owed[]} items that line's @param {number} mins @returns {Record<string, number>} */
export function shareOut(items, mins) {
  let left = mins;
  return Object.fromEntries(items.map(o => { const n = o.mins < 0 ? Math.max(o.mins, Math.min(0, left)) : Math.min(o.mins, Math.max(0, left)); left -= n; return [o.id, n]; }));
}

/**
 * How what is owed stands in this check.
 * @typedef {{ undecided: Owed[], owing: (Owed & { left: number })[], righted: (Owed & { here: number })[], pick: { k: 'bank'|'total', all: number, none: number }|null, look: Owed|null }} OwedView
 *   pick — the two figures to choose between (rule 2); look — else the one to look for, a missing premium before any hours: without its £ no figure can match
 * @param {{ owed: readonly Owed[]|null, late: Record<string, number>, look: boolean, asked: { bank: string|null, total: string|null }, rough: boolean,
 *   none: import('./paycalc-check.js').CheckFigures, all: import('./paycalc-check.js').CheckFigures, room: number }} a
 *   look — neither figure was theirs; asked — the totals' answers so far; none, all — this payslip with none of what is undecided on it, and with all of its hours; room — how far out counts as the same
 * @returns {OwedView}
 */
export function owedView({ owed, late, look, asked, rough, none, all, room }) {
  const items = owed ?? [], undecided = items.filter(o => !(o.id in late)), hpp = undecided.find(o => o.cat === 'hpp');
  const left = (/** @type {Owed} */ o) => (o.cat === 'hpp' ? Number(!late[o.id]) : o.mins - late[o.id]), decided = items.filter(o => o.id in late);
  const k = rough ? 'total' : 'bank', at = k === 'bank' ? 'net' : 'total', apart = Math.abs(all.money[at] - none.money[at]) > 2 * room + 1e-9;
  const pick = !hpp && undecided.length > 0 && !look && apart && asked.bank === null && asked.total === null ? { k: /** @type {'bank'|'total'} */ (k), all: all.money[at], none: none.money[at] } : null;
  return { undecided, owing: decided.map(o => ({ ...o, left: left(o) })).filter(o => o.left !== 0), righted: decided.map(o => ({ ...o, here: late[o.id] })).filter(o => o.here !== 0),
    pick, look: hpp ?? (pick ? null : undecided[0] ?? null) };
}
