// @ts-check
// @lane e2e
/**
 * operations-roster-random-steps.spec.js — the weekly roster upload's review through steps nobody chose: sheets and saved records drawn at
 * random, every answer, a shift typed in, Skip all, a colleague or another upload changing a day meanwhile, Save, the same sheet read again. One
 * press of that Save writes everybody's week. The partner of admin-random-steps.spec.js.
 *
 * EIGHT RULES, asked as it goes:
 *  1. A press does what its button says, on its own row (Skip all: that person's rows) and no other.
 *  2. A day holding a change made BY HAND is never replaced, and 25 and 26 December never written, unless somebody says so on that row.
 *  3. Save's button, and the lines above the list, count what the rows say.
 *  4. Save writes what each row SHOWS: the value, or the earlier upload's entry taken off. A day whose row says nothing is left as it was.
 *  5. What changed after the sheet was read is never written over: Save refuses, writes nothing, and every other row keeps its answer.
 *  6. Skip all leaves that person nothing to save; Restore gives each tick back as it was.
 *  7. The same sheet read again has nothing more to say about a day it has just settled.
 *  8. A review with answers on it is not closed by reading again without a question.
 *
 * What a row says is read as a person reads it, never from what the page keeps. A failure names its walk: `WALK=7` runs it alone, `WALKS=40` more.
 */
import { test, expect, withInventedMember } from './fixtures.js';
import { collectFatalErrors, seedSession } from './helpers.js';

const WALKS = process.env.WALK ? [Number(process.env.WALK)] : Array.from({ length: Number(process.env.WALKS ?? 5) }, (_, i) => i + 1);

/** @param {{ walk: number, steps: number, people: string[] }} a @returns {Promise<{ trail: string[], wrong: string, notes: any }>} */
async function walkOn({ walk, steps, people }) {
    const [{ teamMembers, getBaseShift }, { shiftDisplay, savedShiftDisplay }] = await Promise.all([import('./roster-data.js'), import('./roster-review-table.js')]);
    let n = (walk * 7919 + 104729) >>> 0 || 1;
    const rnd = () => { n ^= n << 13; n >>>= 0; n ^= n >>> 17; n ^= n << 5; n >>>= 0; return n / 2 ** 32; };
    const pick = a => a[Math.floor(rnd() * a.length)], chance = p => rnd() < p;
    const $ = id => document.getElementById(id), tick = (ms = 0) => new Promise(r => setTimeout(r, ms));
    const until = async (f, what) => { for (let i = 0; i < 500; i++) { if (f()) return; await tick(10); } throw new Error(`never: ${what}; said "${$('rosterParseFeedback').textContent} ${$('rosterApplyFeedback').textContent}"`); };
    const trail = [], notes = {}, count = k => { notes[k] = (notes[k] ?? 0) + 1; };
    const server = () => window.__E2E.docsByQuery.overrides, on = key => server().filter(d => `${d.memberName}|${d.date}` === key);
    const dayOf = iso => { const [y, m, d] = iso.split('-').map(Number); return new Date(y, m - 1, d); }, isSunday = iso => dayOf(iso).getDay() === 0;
    const baseOf = key => { const [who, iso] = key.split('|'); return getBaseShift(teamMembers.find(m => m.name === who), dayOf(iso)); };
    /** A shift as the review writes it, in words alone. */
    const plain = html => { const el = document.createElement('div'); el.innerHTML = html; return el.textContent.replace(/[→\s]+/g, ' ').trim(); };
    const shown = (row, sel) => plain(row.querySelector(sel).innerHTML), words = (value, iso) => plain(shiftDisplay(value, iso));
    const saved = d => plain(savedShiftDisplay({ savedValue: d.value, savedType: d.type }, d.date));

    // ── what the sheet prints, and what is saved already ──
    const SHIFTS = ['06:00-14:00', '14:00-22:00', '08:00-16:00', '23:00-06:00'];
    const rest = base => base === 'RD' || base === 'OFF';
    const printed = key => { const base = baseOf(key), other = rest(base) ? 'TRG RDW 09:00-17:00' : 'TRG 09:00-17:00';
        return pick([...(rest(base) ? ['SICK', 'SICK'] : [base, base]), base, base, 'RD', 'AL', 'AL', 'SICK', 'SICK', pick(SHIFTS), pick(SHIFTS), `RDW|${pick(SHIFTS)}`, 'SPARE', other, 'UNKNOWN|XZ9', 'two readings', 'two readings']); };
    let made = 0;
    const record = (key, source) => { const [memberName, date] = key.split('|');
        const [type, value] = pick([['shift', pick(SHIFTS)], ['rdw', pick(SHIFTS)], ['correction', 'RD'], ['annual_leave', 'AL'], ['sick', 'SICK'], ['other', rest(baseOf(key)) ? 'TRG RDW' : 'TRG']]);
        return isSunday(date) && !['rdw', 'correction'].includes(type) ? record(key, source) : { id: `s${++made}`, memberName, date, type, value, note: '', source, changedBy: 'A. Colleague', createdAt: 1.7e12 + made }; };
    let week = '', dates = [], sheet = null, known = new Map(), typed = new Map(), settled = new Set(), ticks = new Map(), answered = false, sent = 0, due = 0;
    const keys = () => people.flatMap(p => dates.map(d => `${p}|${d}`));
    const newWeek = () => {
        week = pick(['2026-08-08', '2026-12-26']); const end = dayOf(week); settled = new Set();
        dates = Array.from({ length: 7 }, (_, i) => { const d = new Date(end.getFullYear(), end.getMonth(), end.getDate() - 6 + i); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; });
        const choices = {}, parsed = people.map(memberName => ({ memberName, shifts: Object.fromEntries(dates.map(d => {
            let v = printed(`${memberName}|${d}`);
            if (v === 'two readings') { const two = [pick(['AL', 'SICK', 'RD', `RDW|${pick(SHIFTS)}`]), pick(SHIFTS)]; choices[`${memberName}|${d}`] = two; v = `UNKNOWN|${two.join(' or ')}? (PDF unclear)`; }
            return [d, v]; })) }));
        sheet = { weekEnding: week, rosterType: 'cea', dates, crossCheck: 'complete', missingMembers: [], choices, parsed };
        window.__E2E.docsByQuery.overrides = [...server().filter(d => !dates.includes(d.date)), ...keys().flatMap(k => (chance(.35) ? [record(k, pick(['manual', 'roster_import'])), ...(chance(.2) ? [record(k, pick(['manual', 'roster_import']))] : [])] : []))];
    };

    // ── what each row says ──
    const CLEAR = 'taken off';
    const rows = () => [...document.querySelectorAll('#rosterReviewSection.visible .roster-change-row')], keyOf = row => row.dataset.key;
    const pressed = (row, sel) => row.querySelector(`${sel}[aria-pressed="true"]`), sectionOf = row => row.closest('.roster-person-section');
    /** The shift in the boxes of a row being typed into, or '' while it is not one. */
    const entry = row => {
        const type = pressed(row, '.roster-entry-pill')?.dataset.entryType, [from, to] = [...row.querySelectorAll('.roster-entry-time')].map(b => b.value), time = from && to ? `${from}-${to}` : '';
        if (type === 'other') return [pressed(row, '.roster-entry-flavour')?.dataset.entryFlavour ?? '?', row.querySelector('.roster-entry-rdw-cb').checked ? 'RDW' : '', time].filter(Boolean).join(' ');
        return { annual_leave: 'AL', sick: 'SICK', correction: 'RD', shift: time, rdw: `RDW|${time}` }[type] ?? '';
    };
    /** What a row says Save will leave on its day: a value in words, CLEAR, or null for nothing. An answer that is the base roster's own day is no record. */
    const says = row => {
        const key = keyOf(row), iso = key.split('|')[1], tag = row.querySelector('.roster-act').textContent.trim();
        const answer = w => (w !== words(baseOf(key), iso) ? w : on(key).some(d => known.has(d.id)) || [...known.values()].some(d => `${d.memberName}|${d.date}` === key) ? CLEAR : null);
        if (row.querySelector('.roster-tick')) return !pressed(row, '.roster-tick') ? null : tag === 'Back to normal' ? CLEAR : shown(row, '.roster-to-val');
        if (row.classList.contains('roster-change-conflict')) return pressed(row, '[data-pick]')?.dataset.pick === 'pdf' ? answer(shown(row, '.roster-cv-pdf')) : null;
        if (tag === 'Will record') return shown(row, '.roster-guard-val.is-recorded');
        if (tag === 'Will clear') { if (byHand(key)) throw new Error(`${key} holds a change made by hand, and a rest day left as it is would take it off`); return CLEAR; }
        if (tag === 'Your choice') return answer(plain(pressed(row, '[data-opt]').innerHTML));
        if (tag === 'Your entry') {
            const ask = row.querySelector('.roster-entry-swap'); if (ask && pressed(ask, '[data-entry-swap]')?.dataset.entrySwap !== 'yes') throw new Error(`${key}: an absence on a rest day will be saved, and nobody has said it was a swapped day`);
            return answer(words(typed.get(key), iso));
        }
        return null;
    };
    const look = () => new Map(rows().map(r => [keyOf(r), r.outerHTML])), allSay = () => new Map(rows().map(r => [keyOf(r), says(r)]));
    const byHand = key => [...known.values()].some(d => `${d.memberName}|${d.date}` === key && d.source !== 'roster_import');
    /** Rule 3. */
    const counted = () => {
        if (!rows().length || $('rosterApplyBtn').hidden) return;
        const all = [...allSay().values()].filter(Boolean), clears = all.filter(v => v === CLEAR).length, line = $('rosterOutcome').textContent, button = $('rosterApplyBtn').textContent;
        const num = re => Number(re.exec(line)?.[1] ?? 0);
        const want = all.length ? `Save ${all.length} change${all.length > 1 ? 's' : ''}` : 'Nothing to save';
        if (button !== want) throw new Error(`the rows come to "${want}" and the button says "${button}"`);
        if (num(/(\d+) days? will be updated/) !== all.length - clears || num(/(\d+) old entr\w+ will be cleared/) !== clears) throw new Error(`${all.length - clears} to update and ${clears} to clear, and the summary says "${line}"`);
    };

    // ── the steps ──
    /** Press something on one row, or for one person, and hold every other row to how it looked. */
    const press = async (row, what, act, whole = false) => {
        const mine = whole ? [...sectionOf(row).querySelectorAll('.roster-change-row')].map(keyOf) : [keyOf(row)], was = look();
        trail.push(`${whole ? sectionOf(row).dataset.member : keyOf(row)}: ${what}`); act(); await tick(5); answered = true;
        const own = rows().find(r => keyOf(r) === mine[0]);
        if (!whole && own.querySelector('.roster-entry')) typed.set(mine[0], entry(own));
        for (const [k, html] of look()) if (!mine.includes(k) && html !== was.get(k)) throw new Error(`${k} changed too`);
    };
    const live = sel => rows().filter(r => !r.inert && !sectionOf(r).classList.contains('roster-blocked')).flatMap(r => [...r.querySelectorAll(sel)].filter(b => !b.disabled).map(b => [r, b]));
    /** An answer pressed is the answer given; a tick, a kind of day or the RDW box turns over. An absence on a rest day asks a question, so it gets more presses. */
    const button = (sel, turns = false) => async () => {
        const all = live(sel), sick = all.filter(([row, b]) => b.dataset.entryType === 'sick' && rest(baseOf(keyOf(row)))), at = pick(sick.length && chance(.5) ? sick : all); if (!at) return; const [row, b] = at, same = [...row.querySelectorAll(sel)].indexOf(b), lit = x => (x.matches('input') ? x.checked : x.getAttribute('aria-pressed') === 'true'), was = lit(b), what = b.textContent.trim() || b.getAttribute('aria-label') || 'the RDW tick';
        await press(row, what, () => b.click()); const now = row.querySelectorAll(sel)[same];
        if (now && lit(now) !== (turns ? !was : true)) throw new Error(`"${what}" was pressed on ${keyOf(row)}, and is ${lit(now) ? '' : 'not '}lit`);
        const ask = b.dataset.entryType === 'sick' && pick([...row.querySelectorAll('.roster-entry-swap-btn')]); if (ask && chance(.7)) await press(row, ask.textContent.trim(), () => ask.click());
    };
    const read = async () => {
        $('rosterWeekEnding').value = week; $('rosterWeekEnding').dispatchEvent(new Event('change', { bubbles: true }));
        const files = new DataTransfer(); files.items.add(new File(['%PDF-1.4 sheet'], 'roster.pdf', { type: 'application/pdf' }));
        $('rosterFileInput').files = files.files; $('rosterFileInput').dispatchEvent(new Event('change', { bubbles: true }));
        due = sent + 1; $('rosterParseBtn').click();
    };
    const asked = () => document.querySelector('.dialog-overlay .dialog-btn-confirm');
    /** The sheet read, and the review as it opens: rules 2 and 7. */
    const opened = async () => {
        await until(() => sent === due && $('rosterParseBtn').textContent === 'Read roster' && $('rosterReviewSection').classList.contains('visible'), 'the review opened');
        known = new Map(server().filter(d => dates.includes(d.date)).map(d => [d.id, { ...d }])); typed = new Map(); ticks = new Map(); answered = false; trail.push(`READ ${week}`); count('read');
        for (const r of rows()) { const k = keyOf(r), v = says(r), now = r.querySelector('.roster-cv-manual'), stands = on(k).sort((a, b) => (a.source === 'roster_import') - (b.source === 'roster_import') || b.createdAt - a.createdAt)[0];
            if (now && plain(now.innerHTML) !== saved(stands)) throw new Error(`${k} is shown as saved "${plain(now.innerHTML)}", and the Calendar shows "${saved(stands)}"`);
            if (v && byHand(k)) throw new Error(`${k} holds a change made by hand, and starts as "${v}"`);
            if (v && /-12-2[56]$/.test(k)) throw new Error(`${k} starts as "${v}"`);
            if (settled.has(k) && (v || r.classList.contains('roster-change-conflict'))) throw new Error(`${k} was settled from this sheet, and read again it says "${v ?? 'your choice'}"`); }
    };
    const STEP = {
        tick: button('.roster-tick', true), conflict: button('[data-pick]'), guarded: button('[data-swap]'), reading: button('[data-opt]:not([data-opt="enter"])'), async enter() { const at = pick(live('[data-opt="enter"]')); if (!at) return; const open = !!at[0].querySelector('.roster-entry'), said = says(at[0]); await press(at[0], at[1].textContent.trim(), () => at[1].click()); if (!!at[0].querySelector('.roster-entry') === open || says(at[0]) !== said) throw new Error(`${keyOf(at[0])}: opening or shutting its boxes ${says(at[0]) !== said ? `changed its answer from "${said}" to "${says(at[0])}"` : 'did nothing'}`); },
        pill: button('.roster-entry-pill', true), flavour: button('.roster-entry-flavour', true), swapped: button('.roster-entry-swap-btn'), rdw: button('.roster-entry-rdw-cb', true),
        async times() {
            const at = pick(live('.roster-entry-times')); if (!at) return; const [from, to] = pick([...SHIFTS.map(s => s.split('-')), ['08:00', ''], ['09:00', '09:00'], ['05:00', '19:00']]);
            await press(at[0], `${from}–${to}`, () => at[1].querySelectorAll('input').forEach((b, i) => { b.focus(); b.value = [from, to][i]; b.dispatchEvent(new InputEvent('input', { bubbles: true })); b.blur(); }));
        },
        async skip(only = '') {
            const at = pick([...document.querySelectorAll(`${only} .roster-skip-all-btn`)].filter(b => !b.disabled && b.offsetParent)); if (!at) return; const first = at.closest('.roster-person-section').querySelector('.roster-change-row');
            const skipping = at.textContent === 'Skip all', was = allSay(), mine = rows().filter(r => sectionOf(r) === sectionOf(first));
            if (skipping) for (const r of mine) if (r.querySelector('.roster-tick')) ticks.set(keyOf(r), !!pressed(r, '.roster-tick'));
            await press(first, at.textContent, () => at.click(), true); count(skipping ? 'skipped' : 'restored');
            for (const r of mine) { if (skipping && says(r)) throw new Error(`${keyOf(r)} is skipped, and still says "${says(r)}" (was "${was.get(keyOf(r))}")`);
                if (!skipping && ticks.has(keyOf(r)) && !!pressed(r, '.roster-tick') !== ticks.get(keyOf(r))) throw new Error(`${keyOf(r)} was ${ticks.get(keyOf(r)) ? '' : 'not '}ticked before Skip all, and Restore did not give that back`); }
        },
        /** A colleague, or another admin's upload, changes a day this review has already read. */
        async meanwhile() {
            const about = rows().filter(says).map(keyOf).filter(k => on(k).length), key = pick(about.length && chance(.5) ? about : keys()), at = on(key); let now = null;   // as often as not, under a row about to be saved
            const what = pick(at.length ? ['changes', 'changes', 'removes', 'adds', 'uploads'] : ['adds', 'uploads']);
            if (what === 'changes') { const d = pick(at); now = { ...record(key, d.source), id: d.id }; if (now.value === d.value && now.type === d.type) return; }
            if (what === 'adds') now = record(key, 'manual'); if (what === 'uploads') now = record(key, 'roster_import');
            settled.delete(key); const gone = what === 'removes' ? pick(at).id : now.id; trail.push(`somebody ${what} ${key}`); count(`somebody ${what}`);
            window.__E2E.docsByQuery.overrides = [...server().filter(d => d.id !== gone), ...(now ? [now] : [])];
        },
        /** Read again with answers on the review: it asks, and "Keep it" keeps them (rule 8). */
        async again() {
            if (!rows().length) return; const was = look();
            const will = [...allSay().values()].some(Boolean); await read(); trail.push('read again'); await until(() => asked() || sent === due, 'it asked, or read');
            if (asked()) { const keep = chance(.6); count(keep ? 'kept the review' : 'closed the review');
                document.querySelector(keep ? '.dialog-overlay .dialog-btn-cancel' : '.dialog-overlay .dialog-btn-confirm').click(); await until(() => !asked(), 'the question closed'); await tick(20);
                if (keep) { trail.push('keep it'); if (JSON.stringify([...look()]) !== JSON.stringify([...was])) throw new Error('kept, and the review changed'); return; } }
            else if (answered && will && [...was].some(([k, html]) => html !== fresh.get(k))) throw new Error('answers were on the review, and it was closed without a question');
            await opened(); fresh = look();
        },
        async save() {
            const b = $('rosterApplyBtn'); if (b.hidden || b.disabled || !rows().length) return;
            const want = allSay(), before = server().map(d => ({ ...d })), now = new Map(before.map(d => [d.id, d])), text = JSON.stringify;
            const moved = d => text([d.type, d.value, d.source]), changedDays = new Set([...known.values()].filter(d => !now.has(d.id) || moved(now.get(d.id)) !== moved(d)).concat(before.filter(d => dates.includes(d.date) && !known.has(d.id))).map(d => `${d.memberName}|${d.date}`));
            const over = [...known.values()].filter(d => want.get(`${d.memberName}|${d.date}`) && now.has(d.id) && moved(now.get(d.id)) !== moved(d)), newer = before.filter(d => d.source === 'roster_import' && !known.has(d.id) && keys().includes(`${d.memberName}|${d.date}`));
            const refuses = over.length + newer.length > 0, skipped = new Set([...document.querySelectorAll('.section-skipped')].map(s => s.dataset.member)); trail.push(`SAVE ${[...want].filter(([, v]) => v).map(([k, v]) => `${k}=${v}`).join(', ')}`);
            b.click(); await until(() => $('rosterApplyFeedback').textContent && !$('rosterFileInput').disabled, 'the save answered'); await tick(10);
            const said = $('rosterApplyFeedback').textContent, done = /^Done/.test(said);
            if (refuses === done) throw new Error(`${refuses ? 'a day changed since the read' : 'nothing had changed'}, and Save said "${said}"`);
            if (refuses) {
                count('refused'); if (text(server()) !== text(before)) throw new Error(`refused, and something was written: ${said}`);
                known = new Map(server().filter(d => dates.includes(d.date)).map(d => [d.id, { ...d }])); for (const k of changedDays) ticks.delete(k); const after = allSay();
                for (const [k, v] of want) if (!changedDays.has(k) && after.get(k) !== v) throw new Error(`${k} said "${v}" before the refusal and "${after.get(k)}" after it: ${said}`);
                for (const [k, v] of after) { if (v && skipped.has(k.split('|')[0])) throw new Error(`${k} was skipped, and after the refusal it says "${v}"`); if (v && changedDays.has(k) && byHand(k)) throw new Error(`${k} changed by hand since, and says "${v}"`); }
                if (chance(.6)) await STEP.skip('.section-skipped'); return;
            }
            count('saved'); const total = [...want.values()].filter(Boolean).length;
            if (!said.startsWith(`Done — ${total} change`)) throw new Error(`${total} changes, and Save said "${said}"`);
            for (const key of new Set([...keys(), ...before.map(d => `${d.memberName}|${d.date}`)])) {
                const v = want.get(key) ?? null, was = before.filter(d => `${d.memberName}|${d.date}` === key), is = on(key), unseen = was.filter(d => !known.has(d.id));
                if (!v) { if (text(is) !== text(was)) throw new Error(`${key} said nothing, and was ${was.map(saved).join(' and ') || 'empty'}, now ${is.map(saved).join(' and ') || 'empty'}`); continue; }
                const mine = is.filter(d => !unseen.some(u => u.id === d.id));
                if (is.length - mine.length !== unseen.length) throw new Error(`${key}: a change this review never showed was deleted`);
                if (v === CLEAR ? mine.length : mine.length !== 1 || saved(mine[0]) !== v || mine[0].source !== 'roster_import') throw new Error(`${key} said "${v}", and now holds ${mine.map(d => `${saved(d)} (${d.source})`).join(' and ') || 'nothing'}`);
                if (!unseen.length && !typed.has(key)) settled.add(key); else settled.delete(key);
            }
            if (chance(.7)) { await read(); await opened(); fresh = look(); } else { newWeek(); await read(); await opened(); fresh = look(); }
        },
    };
    let fresh = new Map(), wrong = '';
    const real = window.fetch; window.fetch = (...a) => (/parseRosterPDF/.test(String(a[0])) ? Promise.resolve(++sent && new Response(JSON.stringify(sheet), { status: 200, headers: { 'Content-Type': 'application/json' } })) : real(...a));
    try {
        newWeek(); await read(); await opened(); fresh = look(); counted();
        for (let i = 0; i < steps; i++) {
            await STEP[pick(['tick', 'tick', 'tick', 'conflict', 'conflict', 'guarded', 'guarded', 'reading', 'reading', 'enter', 'enter', 'enter', 'pill', 'pill', 'pill', 'pill', 'flavour', 'flavour', 'swapped', 'swapped', 'rdw', 'times', 'times', 'times', 'skip', 'skip', 'meanwhile', 'again', 'save'])]();
            counted();
        }
        await STEP.save();
    } catch (e) { wrong = String(e.message ?? e); }
    window.fetch = real;
    return { trail, wrong, notes };
}

for (const walk of WALKS) test(`operations: 200 steps nobody chose in the roster review, walk ${walk}: what is saved is what each row showed`, async ({ page }) => {
    test.setTimeout(90_000);
    const errors = collectFatalErrors(page), people = [];
    for (const row of [{ name: 'A. Firstexample', currentWeek: 3 }, { name: 'B. Secondexample', rosterType: 'fixed' }, { name: 'C. Thirdexample', currentWeek: 9 }, { name: 'D. Newexample', rosterType: 'fixed', startDate: new Date(2026, 7, 5) }]) people.push(await withInventedMember(page, row));
    await page.addInitScript(() => { const w = /** @type {any} */ (window); w.__E2E = { ...(w.__E2E || {}), authUser: true, writesLand: true, docs: [], docsByQuery: { overrides: [] } }; });
    await page.route(/getAccountSetupGaps|getSignInStats/, route => route.abort('failed'));
    await seedSession(page, 'G. Miller');
    await page.goto('/operations.html');
    await expect(page.locator('#rosterUploadCard')).toBeVisible();
    await page.evaluate(() => { if (!document.getElementById('rosterUploadBody')?.classList.contains('open')) document.getElementById('rosterUploadToggleHeader')?.click(); });
    await expect(page.locator('#rosterParseBtn')).toBeVisible();
    const { trail, wrong, notes } = await page.evaluate(walkOn, { walk, steps: 200, people });
    if (process.env.NOTES) console.log(`WALK ${walk}`, JSON.stringify(notes));
    expect(wrong, `walk ${walk}, after:\n  ${trail.slice(-14).join('\n  ')}\n`).toBe('');
    expect(notes.saved, 'a walk that saved nothing looked at nothing').toBeGreaterThan(0);
    expect(errors).toHaveLength(0);
});
