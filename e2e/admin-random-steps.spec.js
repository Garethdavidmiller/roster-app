// @ts-check
// @lane e2e
/**
 * admin-random-steps.spec.js — Admin's week through steps nobody chose: a type picked and picked again, times, Other's choices, a day
 * ticked and several changed at once, Save, Undo, another week, leave booked and a saved change deleted with work still unsaved, a
 * colleague saving the same day unseen, and the page loaded again. Every named test drives one story; this looks for two meeting, as
 * paycalc-random-steps.spec.js does for Pay.
 *
 * SEVEN RULES, asked as it goes:
 *  1. A step changes the days it is about, and no other.
 *  2. A day nobody has touched shows what is saved, and says so.
 *  3. Save writes what each changed day SHOWS, and nothing else; refused, it writes nothing and the week stays as it was.
 *  4. A colleague's change this page has not read is never written over.
 *  5. Undo leaves the database as it was before the save.
 *  6. Unsaved work is never lost without a word: a question before another week, a sentence when a booking clears it, and back after a
 *     reload exactly as it was left.
 *  7. THE LINE BESIDE SAVE PROMISES WHAT SAVE THEN DOES: so many days, or that it will not save. Only a colleague's change this page has not
 *     READ may turn a promise into a refusal. (Over 110 saves before they shared one plan, 19 broke it.)
 *
 * What a day shows is read as a person reads it (the pressed choices and the boxes), never from what the page keeps on the row. It runs
 * inside the page, so a hundred steps take seconds. A failure names its walk and its last steps: `WALK=7` runs that one alone, and
 * `WALKS=40` more than a pull request needs.
 */
import { test, expect, withInventedMember } from './fixtures.js';
import { collectFatalErrors, seedMemberSession, seedMember, waitForReadsToLand } from './helpers.js';
import { reloadPastLeaveSite } from './admin-helpers.js';

const WALKS = process.env.WALK ? [Number(process.env.WALK)] : Array.from({ length: Number(process.env.WALKS ?? 3) }, (_, i) => i + 1);
/** Loads of the page in a walk, and steps between them. */
const LOADS = 4, STEPS = 24;

/**
 * One load's steps, run in the page.
 * @param {{ walk: number, load: number, steps: number, state: any, me: string }} a
 * @returns {Promise<{ state: any, trail: string[], wrong: string }>}
 */
async function walkOn({ walk, load, steps, state, me }) {
    const editor = await import('./admin-week-editor.js'), store = await import('./admin-override-store.js');
    let n = (walk * 7919 + load * 104729) >>> 0 || 1;
    const rnd = () => { n ^= n << 13; n >>>= 0; n ^= n >>> 17; n ^= n << 5; n >>>= 0; return n / 2 ** 32; };
    const pick = a => a[Math.floor(rnd() * a.length)];
    const $ = id => document.getElementById(id), tick = (ms = 0) => new Promise(r => setTimeout(r, ms));
    const until = async (f, what) => { for (let i = 0; i < 400; i++) { if (f()) return; await tick(10); } throw new Error(`never: ${what}; said "${$('formFeedback').textContent}"`); };
    const rows = () => [...$('weekGrid').querySelectorAll('.day-row')];
    const dayOf = row => row.dataset.date;
    const E = () => window.__E2E, server = () => E().docsByQuery.overrides;
    /** What the Calendar would show as saved on a day: a hand change stands over a roster PDF's. */
    const held = date => { const at = server().filter(d => d.memberName === me && d.date === date); return at.find(d => d.source !== 'roster_import') ?? at[0]; };
    const say = rec => (rec ? `${rec.type} ${rec.value}` : '');
    const FIXED = { annual_leave: 'AL', sick: 'SICK', correction: 'RD' };
    const pressed = (row, sel) => row.querySelector(`${sel}[aria-pressed="true"]`);
    /** What a row SHOWS, as somebody reads it: the pill pressed, the choices under it and the times. */
    const see = row => {
        const type = pressed(row, '.type-pill-btn')?.dataset.type; if (!type) return '';
        if (FIXED[type]) return `${type} ${FIXED[type]}`;
        const [s, e] = ['.day-start', '.day-end'].map(q => row.querySelector(q).value), time = s || e ? `${s}-${e}` : '';
        if (type !== 'other') return `${type} ${time}`;
        const f = pressed(row, '.other-flavour-btn')?.dataset.flavour;
        return f === 'SPARE' ? 'spare_shift SPARE' : `other ${[f ?? '?', row.querySelector('.other-rdw-cb').checked ? 'RDW' : '', time].filter(Boolean).join(' ')}`;
    };
    const withAnswer = row => see(row) + (pressed(row, '.al-swap-btn') ? ', using a leave day' : '');
    const badge = row => row.querySelector('.overwrite-badge')?.textContent ?? '';
    const touched = new Set(state.touched ?? []), trail = [], notes = state.notes ??= {};
    const count = k => { notes[k] = (notes[k] ?? 0) + 1; };
    const enter = (box, v) => { box.focus(); box.value = v; box.dispatchEvent(new Event('input', { bubbles: true })); box.dispatchEvent(new Event('change', { bubbles: true })); box.blur(); };
    const idle = async () => { await until(() => !editor.isSaveInFlight(), 'the save ended'); await tick(20); };
    const all = () => JSON.stringify(server().map(d => [d.memberName, d.date, d.type, d.value, d.source, d.replacedType ?? null, d.leaveYear ?? null]).sort());
    const open = () => rows().filter(r => r.querySelector('.type-pill-btn:not([disabled])'));
    /** The days with a change Save would write, as they stood before a write of the page's own. */ let unsavedNow = [];
    const unsaved = () => rows().filter(r => touched.has(dayOf(r)) && (see(r) || badge(r))).map(dayOf);
    let named = [];   // the days this step was about: no other row may change
    /** Days a colleague has changed since this page read them: what the page was showing. */ const stale = new Map();
    /** …and those a later read has brought in, under a week that still shows the old. */ const known = new Set(), unread = (/** @type {string} */ d) => stale.has(d) && !known.has(d);
    /** What each day holds for this person, and every other record as it stands. */
    const byDay = () => { const out = new Map(); for (const d of server()) if (d.memberName === me) out.set(d.date, say(held(d.date))); return out; };
    const changedDays = was => { const now = byDay(); return [...new Set([...was.keys(), ...now.keys()])].filter(d => (was.get(d) ?? '') !== (now.get(d) ?? '')); };
    /** The page's own write landed on these days: a staged change there is let go of, and said. */
    const landedOn = days => { const lost = unsavedNow.filter(d => days.includes(d)); for (const d of days) { touched.delete(d); stale.delete(d); known.delete(d); } return lost; };
    const mend = () => { for (const r of rows()) { if (!touched.has(dayOf(r))) continue; const t = pressed(r, '.type-pill-btn')?.dataset.type, s = r.querySelector('.day-start'), e = r.querySelector('.day-end');
        if (t === 'other' && !pressed(r, '.other-flavour-btn')) pick([...r.querySelectorAll('.other-flavour-btn:not([disabled])')])?.click();
        if (['shift', 'rdw'].includes(t) && !(s.value && e.value) || (t === 'other' && !s.value !== !e.value)) { enter(s, '08:00'); enter(e, '16:00'); }
        const ask = r.querySelector('.al-swap-btn'); if (ask?.offsetParent && ask.getAttribute('aria-pressed') !== 'true') ask.click(); } };
    const STEP = {
        async pill() { const r = pick(open()), p = pick([...r.querySelectorAll('.type-pill-btn:not([disabled])')]); named = [dayOf(r)]; trail.push(`${dayOf(r)} ${p.dataset.type}`); p.click(); touched.add(dayOf(r)); },
        async flavour() { const r = pick(rows().filter(r => pressed(r, '.type-pill-btn')?.dataset.type === 'other')); if (!r) return; const b = pick([...r.querySelectorAll('.other-flavour-btn:not([disabled])')]); if (!b) return; named = [dayOf(r)]; trail.push(`${dayOf(r)} ${b.dataset.flavour}`); b.click(); touched.add(dayOf(r)); },
        async times() { const r = pick(rows().filter(r => ['shift', 'rdw', 'other'].includes(pressed(r, '.type-pill-btn')?.dataset.type ?? '') && r.querySelector('.day-start').offsetParent)); if (!r) return; const [s, e] = pick([['08:00', '16:00'], ['09:30', '17:30'], ['07:00', '15:00'], ['', '']]); named = [dayOf(r)]; trail.push(`${dayOf(r)} ${s}-${e}`); enter(r.querySelector('.day-start'), s); enter(r.querySelector('.day-end'), e); touched.add(dayOf(r)); },
        async rdw() { const r = pick(rows().filter(r => r.querySelector('.other-rdw-cb')?.offsetParent && !r.querySelector('.other-rdw-cb').disabled)); if (!r) return; named = [dayOf(r)]; trail.push(`${dayOf(r)} the RDW tick`); r.querySelector('.other-rdw-cb').click(); touched.add(dayOf(r)); },
        async accept() { const b = pick(rows().map(r => r.querySelector('.al-swap-btn')).filter(b => b?.offsetParent)); if (!b) return; named = [dayOf(b.closest('.day-row'))]; trail.push(`${named[0]} use a leave day`); b.click(); },
        async tick() { const r = pick(rows()), cb = r.querySelector('.day-cb'); named = [dayOf(r)]; trail.push(`${dayOf(r)} ${cb.checked ? 'un' : ''}ticked`); const off = cb.checked; cb.click(); if (off) touched.delete(dayOf(r)); },
        async many() {
            const ticked = rows().filter(r => r.querySelector('.day-cb').checked); if (!ticked.length) return;
            const p = pick([...$('bulkTypePills').querySelectorAll('.type-pill-btn:not([disabled])')]); if (!p.classList.contains('active')) p.click();
            named = ticked.map(dayOf); trail.push(`apply ${p.dataset.type} to ${named.join(', ')}`);
            const was = new Map(rows().map(r => [dayOf(r), see(r)]));
            if (!$('bulkApplyBtn').disabled) { $('bulkApplyBtn').click(); for (const r of rows()) if (see(r) !== was.get(dayOf(r)) || (named.includes(dayOf(r)) && see(r).startsWith(p.dataset.type))) touched.add(dayOf(r)); }
        },
        async save() {
            const b = $('saveBtn'); if (b.disabled) { if (rows().some(r => touched.has(dayOf(r)) && see(r) !== say(held(dayOf(r))))) throw new Error('there is something to save, and Save is off'); return; }
            named = null; if (rnd() < .85) mend();
            const want = new Map(rows().filter(r => touched.has(dayOf(r)) && (see(r) || badge(r))).map(r => [dayOf(r), see(r)])), before = all(), others = JSON.stringify(server().filter(d => d.memberName !== me || !want.has(d.date)));
            const shown = rows().map(see);
            trail.push(`SAVE ${[...want].map(([d, v]) => `${d}=${v || 'nothing'}`).join(', ')}`);
            const line = $('gridPreview').textContent, willNot = /Not ready to save|waiting for “/.test(line), promised = [/change (\d+)\sday/, /remove (\d+)\schange/].reduce((n, q) => n + Number(q.exec(line)?.[1] ?? 0), 0);
            let declined = false; b.click(); await idle();
            if ($('alConfirmBar').classList.contains('visible')) { const go = rnd() < .6; declined = !go; trail.push(go ? 'save anyway' : 'not now'); (go ? $('alConfirmSaveBtn') : $('alConfirmCancelBtn')).click(); await tick(50); await idle(); }
            const said = $('formFeedback').textContent, landed = /^✓/.test(said);
            const behind = [...want.keys()].filter(d => stale.has(d));
            if (behind.some(d => known.has(d)) && !willNot) throw new Error(`the page has read a colleague's change on ${behind}, and the line said "${line}"`);
            if (behind.length && landed) throw new Error(`written over a colleague's change on ${behind}: ${said}`);
            if (behind.length && /Someone else has changed/.test(said)) count('a colleague’s change kept');
            if (landed ? willNot || promised !== Number(/^✓ (\d+) change/.exec(said)?.[1] ?? 0) : !willNot && !behind.length && !declined) throw new Error(`the line beside Save said "${line}", and Save said "${said}"`);
            if (!landed) {
                if (willNot) count('refused, as the line had said');
                count(`refused: ${said.replace(/\w{3} \d+ \w{3}( \d{4})?/g, 'DAY').slice(0, 90)}`);
                if (all() !== before) throw new Error(`refused, and something was written: ${said}`);
                if (JSON.stringify(rows().map(see)) !== JSON.stringify(shown)) throw new Error(`refused, and the week changed: ${said}`);
                return;
            }
            count('saved');
            for (const [d, v] of want) { const now = say(held(d)); if (now !== v && !(v === '' && held(d)?.source === 'roster_import')) throw new Error(`${d} showed "${v}" and "${now}" was saved: ${said}`); }
            if (JSON.stringify(server().filter(d => d.memberName !== me || !want.has(d.date))) !== others) throw new Error(`a day nobody changed was written: ${said}`);
            touched.clear(); state.undo = before; if (rnd() < .35) await STEP.undo();
        },
        async undo() {
            if (!state.undo) return; await tick(1100); const b = [...document.querySelectorAll('#saveToast.visible button')].find(b => b.textContent === 'Undo'); if (!b) { count('no undo offered'); state.undo = null; return; }
            named = null; trail.push('UNDO'); b.click(); await tick(50); await idle(); await until(() => /Undone|nothing was undone/.test($('formFeedback').textContent), 'the undo answered');
            if (all() !== state.undo) throw new Error(`undone, and not as it was: ${$('formFeedback').textContent}\n was ${state.undo}\n now ${all()}`);
            count('undone'); state.undo = null; touched.clear();
        },
        /** A colleague saves a day on this week, and this page is not told. */
        async colleague() {
            const r = pick(rows()), d = dayOf(r); if (touched.has(d) || stale.has(d)) return; const was = say(held(d)), [type, value] = pick([['sick', 'SICK'], ['rdw', '06:00-14:00'], ['annual_leave', 'AL'], ['correction', 'RD']]);
            if (new Date(d).getDay() === 0 && type !== 'rdw') return; if (`${type} ${value}` === was) return;
            trail.push(`a colleague saves ${d} ${type}`); stale.set(d, was); state.undo = null;
            E().docsByQuery.overrides = [...server().filter(x => !(x.memberName === me && x.date === d)), { id: `m_${d}_${encodeURIComponent(me)}`, memberName: me, date: d, type, value, note: '', source: 'manual', changedBy: 'A. Colleague' }];
        },
        /** "All staff", or the signal back: every record read again, under whatever is being changed. */
        async read() { named = null; trail.push('the records read again'); await store.loadOverrides({ everyone: true }); await idle(); for (const d of stale.keys()) known.add(d); },
        /** ✕ in Saved Changes, twice. */
        async remove() {
            if (!$('overrideTableBody').offsetParent) { $('overrideTableBody').closest('.card').querySelector('.card-header-toggle').click(); await tick(500); }   // folded on a phone
            const b = pick([...document.querySelectorAll('#overrideTableBody .btn-delete')].filter(b => server().some(d => d.id === b.dataset.id))); if (!b) return;
            const was = byDay(), day = server().find(d => d.id === b.dataset.id)?.date; named = null; unsavedNow = unsaved(); trail.push(`✕ ${day}`);  const line = () => $('listFeedback').textContent; $('listFeedback').textContent = '';
            b.click(); await tick(900); b.click(); await tick(30); if ($('alConfirmBar').classList.contains('visible')) { $('alConfirmSaveBtn').click(); await tick(50); } await idle();
            await until(line, 'the delete answered'); const days = changedDays(was);
            if (unread(day)) { if (days.length) throw new Error(`✕ took off what a colleague saved on ${day}`); count('a colleague’s change kept from a delete'); return; }
            if (days.join() !== String(day)) throw new Error(`✕ on ${day} changed ${days.join(', ') || 'nothing'}`);
            count('deleted'); state.undo = null; const removal = rows().some(r => dayOf(r) === day && touched.has(day) && !pressed(r, '.type-pill-btn')); const lost = landedOn(days);
            if (lost.length && !removal && !/unsaved change/.test(line())) throw new Error(`the unsaved change on ${lost} went without a word: ${line()}`); if (lost.length) count('an unsaved change cleared, and said');
        },
        /** Leave booked on the Annual Leave card, over days of this week. */
        async leave() {
            if (!$('alRangePicker').offsetParent) { $('alToggleHeader').click(); await tick(500); }
            const all7 = rows().map(dayOf), a = Math.floor(rnd() * 6), from = all7[a], to = all7[Math.min(6, a + Math.floor(rnd() * 3))], cell = iso => document.querySelector(`#alRpGrid .rp-day[data-iso="${iso}"]`);
            for (let i = 0; i < 4 && !(cell(from) && cell(to)); i++) { $(cell(from) || (document.querySelector('#alRpGrid .rp-day[data-iso]')?.dataset.iso ?? '') < from ? 'alRpNext' : 'alRpPrev').click(); await tick(450); }
            if (!cell(from) || !cell(to) || cell(from).disabled || cell(to).disabled) return;
            cell(from).click(); await tick(20); cell(to).click(); await tick(60); if ($('alSaveBtn').disabled) { count('leave: nothing to book'); return; }
            const was = byDay(), looks = new Map(rows().map(r => [dayOf(r), see(r)])); named = null; unsavedNow = unsaved(); trail.push(`book leave ${from} to ${to}`); $('alSaveBtn').click(); await tick(40); await idle(); if ($('alConfirmBar').classList.contains('visible')) { $('alConfirmSaveBtn').click(); await tick(50); await idle(); }
            const said = $('alFeedback').textContent, days = changedDays(was); if (days.some(unread)) throw new Error(`leave ${from} to ${to} went over a colleague's change: ${said}`); if (/Someone else has changed/.test(said)) count('a colleague’s change kept from a booking'); const odd = days.filter(d => d < from || d > to || !['annual_leave AL', 'correction RD'].includes(byDay().get(d) ?? ''));
            if (odd.length) throw new Error(`leave ${from} to ${to} changed ${odd.map(d => `${d} to "${byDay().get(d)}"`)}: ${said}`);
            // Booked again over leave already there, a day holds what it held, and a change staged on it goes all the same.
            const again = rows().filter(r => touched.has(dayOf(r)) && see(r) !== looks.get(dayOf(r)) && see(r) === say(held(dayOf(r)))).map(dayOf);
            count(days.length ? 'leave booked' : 'leave: nothing written'); state.undo = null; const lost = landedOn([...new Set([...days, ...again])]); if (lost.length) { count('an unsaved change cleared, and said'); if (!/unsaved change/.test(said)) throw new Error(`the unsaved change on ${lost} went without a word: ${said}`); }
        },
        async week() {
            const b = pick([$('prevWeekBtn'), $('nextWeekBtn')]), at = $('fieldDate').value, staged = unsaved().length > 0;
            named = null; trail.push(`${b === $('prevWeekBtn') ? 'previous' : 'next'} week`); const shown = rows().map(see); b.click(); await tick(400);
            const q = $('unsavedQuestion');
            if (q) { const leave = rnd() < .6; trail.push(leave ? 'discard' : 'keep editing'); $(leave ? 'unsavedDiscardBtn' : 'unsavedKeepBtn').click(); await until(() => !$('unsavedQuestion'), 'the question closed'); await tick(300);
                if (!leave) { if (JSON.stringify(rows().map(see)) !== JSON.stringify(shown)) throw new Error('kept editing, and the week changed'); return; } }
            else if (staged) throw new Error('a week with changes on it was left without a question');
            if ($('fieldDate').value === at) throw new Error('the week did not move');
            touched.clear(); await until(() => rows().length === 7, 'the week drew');
        },
    };
    const wrongNow = () => {
        for (const r of rows()) { const d = dayOf(r); if (touched.has(d)) continue; let want = say(held(d)); const is = see(r); if (stale.has(d)) { if (is === want) { stale.delete(d); known.delete(d); } else want = stale.get(d); } if (is !== want) return `${d} shows "${is}", and "${want}" is saved`; if (want && !/Saved/.test(badge(r))) return `${d} is as saved, and says "${badge(r)}"`; }
        return '';
    };
    await until(() => rows().length === 7, 'the week drew'); trail.push('opened');
    let wrong = '';
    if (state.check) { for (const d of state.touched) { const r = rows().find(r => dayOf(r) === d); if (!r) wrong ||= `${d} had unsaved work, and its week is not on screen`; else if (withAnswer(r) !== state.seen[d]) wrong ||= `${d} was "${state.seen[d]}" unsaved, and came back "${withAnswer(r)}"`; } count('unsaved work put back'); state.check = false; }
    try {
        wrong ||= wrongNow();
        for (let i = 0; i < steps && !wrong; i++) {
            named = []; const was = new Map(rows().map(r => [dayOf(r), see(r)]));
            const kind = pick(['pill', 'pill', 'pill', 'pill', 'flavour', 'flavour', 'times', 'rdw', 'accept', 'accept', 'tick', 'tick', 'many', 'save', 'save', 'save', 'undo', 'week', 'colleague', 'colleague', 'read', 'remove', 'leave']);
            await STEP[kind](); await tick(10);
            if (named) { const other = rows().find(r => !named.includes(dayOf(r)) && see(r) !== was.get(dayOf(r))); if (other) wrong = `${dayOf(other)} changed from "${was.get(dayOf(other))}" to "${see(other)}"`; }
            wrong ||= wrongNow();
            // Rule 7 between steps: nothing has to be edited before the line is true again, whatever changed it, a saved day outside this week included.
            const line = $('gridPreview').textContent, count = $('stagedCount').textContent; editor.updateSaveBtn();
            if (!wrong && ($('gridPreview').textContent !== line || $('stagedCount').textContent !== count)) wrong = `the line beside Save still said "${line}" (${count}), and should say "${$('gridPreview').textContent}" (${$('stagedCount').textContent})`;
        }
        // LEFT WITH WORK UNFINISHED, four times in five: leave, and its rest-day question answered, as often as not.
        if (!wrong && rnd() < .8) { const r = pick(open()), al = r.querySelector('.pill-annual_leave:not([disabled])'); if (al && !pressed(r, '.pill-annual_leave')) { trail.push(`${dayOf(r)} annual_leave, and not saved`); al.click(); touched.add(dayOf(r)); mend(); } }
    } catch (e) { wrong = String(e.message ?? e); }
    state.touched = unsaved(); state.stale = [...stale.keys()]; state.seen = Object.fromEntries(rows().map(r => [dayOf(r), withAnswer(r)])); state.undo = null;
    sessionStorage.setItem('walkDocs', JSON.stringify(server()));
    return { state, trail, wrong };
}

for (const walk of WALKS) test(`admin: ${LOADS * STEPS} steps nobody chose, walk ${walk}: what is saved is what each day showed, and nothing else`, async ({ page }) => {
    test.setTimeout(90_000);
    const errors = collectFatalErrors(page);
    const me = await withInventedMember(page, { name: 'C. Exampleton' });
    await page.clock.install({ time: new Date('2026-07-15T09:00:00Z') });
    await seedMemberSession(page, me); await seedMember(page, me);
    await page.addInitScript(me => {
        const rec = (date, type, value, source = 'manual') => ({ id: source === 'manual' ? `m_${date}_${encodeURIComponent(me)}` : `r_${date}`, memberName: me, date, type, value, note: '', source });
        const seed = [rec('2026-07-13', 'annual_leave', 'AL'), rec('2026-07-14', 'other', 'TRG'), rec('2026-07-16', 'spare_shift', 'SPARE'), rec('2026-07-17', 'rdw', '08:00-16:00'), rec('2026-07-08', 'sick', 'SICK'), rec('2026-07-21', 'shift', '09:00-17:00'), rec('2026-07-22', 'correction', 'RD'), rec('2026-07-24', 'shift', '07:00-15:00', 'roster_import'),
            { ...rec('2026-07-15', 'sick', 'SICK'), id: 'other', memberName: 'A. Colleague' }];
        window.__E2E = { ...(window.__E2E || {}), authUser: true, writesLand: true, docsByQuery: { overrides: JSON.parse(sessionStorage.getItem('walkDocs') ?? 'null') ?? seed } };
    }, me);
    await page.goto('/admin.html'); await page.locator('.day-row').first().waitFor(); await waitForReadsToLand(page);
    let state = {}; const trail = [];
    for (let load = 0; load < LOADS; load++) {
        if (load) {
            await reloadPastLeaveSite(page); trail.push('— the page loaded again —'); await page.locator('.day-row').first().waitFor(); await waitForReadsToLand(page);
            if (state.touched.length) {
                const ask = page.locator('.dialog-overlay .dialog-btn-confirm');
                const back = state.touched.filter((/** @type {string} */ d) => !state.stale.includes(d));
                if (back.length) { await ask.click({ timeout: 5000 }); trail.push('put back'); await expect(page.locator('.dialog-overlay')).toHaveCount(0); } else if (await ask.count()) await ask.click();
                await page.waitForTimeout(500); await waitForReadsToLand(page);
                state.touched = back; state.check = true;
            } else expect(await page.locator('.dialog-overlay').count(), `offered unsaved work there was none of: walk ${walk} ${trail.slice(-8).join(' > ')}`).toBe(0);
        }
        const leg = await page.evaluate(walkOn, { walk, load, steps: STEPS, state, me });
        state = leg.state; trail.push(...leg.trail);
        expect(leg.wrong, `walk ${walk}, after:\n  ${trail.slice(-14).join('\n  ')}\n`).toBe('');
    }
    if (process.env.NOTES) console.log(`WALK ${walk}`, JSON.stringify(state.notes));
    expect(state.notes.saved, 'a walk that saved nothing looked at nothing').toBeGreaterThan(0);
    expect(errors).toHaveLength(0);
});
