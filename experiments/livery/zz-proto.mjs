// TEMPORARY — the colour register (SATIN_DESIGN_LANGUAGE.md §3.4) applied to every card page, as one prototype the
// photo spec and the audits both inject (owner, 8 Dec 2026: "write the register and redo the prototype"). Not committed.
//
// Every value is the register's: the Tile recipe (16% / 46%) for a thing that IS; the Quiet tint only where a pill
// already rests; a state told by a sign (a 2px edge, the Saved tag, a dashed edge), never by more tint; no gradients;
// no borrowed colours — a kind of day's colour only for a day, status colours only for a status.

const TILE = 'background: color-mix(in oklab, var(--k) 16%, white); box-shadow: inset 0 0 0 1px color-mix(in oklab, var(--k) 46%, white);';

export const PROTO_CSS = `
/* ── KINDS OF DAY: one map, used by every rule below ── */
.zz-k-early { --k: var(--orange); --ink: var(--orange-text); } .zz-k-late { --k: var(--blue-sky); --ink: color-mix(in oklab, var(--blue-sky) 78%, var(--primary-blue)); }
.zz-k-night { --k: var(--night); --ink: var(--night); } .zz-k-spare { --k: var(--purple); --ink: var(--purple); }
.zz-k-rdw { --k: var(--rdw); --ink: var(--rdw-text); } .zz-k-al { --k: var(--al); --ink: var(--al-text); }
.zz-k-sick { --k: var(--absence); --ink: var(--absence-text); } .zz-k-other { --k: var(--other); --ink: var(--other-text); }
.zz-k-shift { --k: var(--ot); --ink: var(--ot-text); }

/* ── ADMIN · the week: a day row wears its day (the Tile); Rest is outlined and empty, as in the month ── */
body.satinadmin .day-row:not(.active):not(.has-override):has(.col-base .badge-early) { --k: var(--orange); } body.satinadmin .day-row:not(.active):not(.has-override):has(.col-base .badge-late) { --k: var(--blue-sky); }
body.satinadmin .day-row:not(.active):not(.has-override):has(.col-base .badge-night) { --k: var(--night); } body.satinadmin .day-row:not(.active):not(.has-override):has(.col-base .badge-spare) { --k: var(--purple); }
body.satinadmin .day-row:not(.active):not(.has-override):has(.col-base .badge-rdw) { --k: var(--rdw); } body.satinadmin .day-row:not(.active):not(.has-override):has(.col-base .badge-al) { --k: var(--al); }
body.satinadmin .day-row:not(.active):not(.has-override):has(.col-base .badge-sick) { --k: var(--absence); } body.satinadmin .day-row:not(.active):not(.has-override):has(.col-base .badge-other) { --k: var(--other); }
body.satinadmin .day-row:not(.selected):not(.active):not(.has-override):has(.col-base .shift-badge:not(.badge-rest)) { ${TILE} }
body.satinadmin .day-row:not(.selected):not(.active):not(.has-override):has(.col-base .badge-rest) { background: transparent; box-shadow: inset 0 0 0 1px var(--border-mid); }
/* on its day's tint, the base chip is paper */
body.satinadmin .day-row .col-base .shift-badge:not(.badge-rest) { background: white; box-shadow: inset 0 0 0 1px color-mix(in oklab, var(--k) 46%, white); }
/* a saved change: its kind's Tile (the "Saved" tag is the sign); being changed: the NEW kind's Tile, edge 2px */
body.satinadmin .day-row.has-override, body.satinadmin .day-row.has-override.prefilled-existing { ${TILE} }
body.satinadmin .day-row.active { background: color-mix(in oklab, var(--k) 16%, white); box-shadow: inset 0 0 0 2px color-mix(in oklab, var(--k) 70%, white); }
/* today keeps the one gold ring, over whatever the day is */
body.satinadmin .day-row.today:not(.active):not(.selected), body.satinadmin .day-row.today:not(.active):not(.selected):not(.has-override):has(.col-base .shift-badge) { box-shadow: inset 0 0 0 2px var(--accent-gold); }
body.satinadmin .day-row.today:not(.active):not(.selected):not(.has-override):has(.col-base .shift-badge:not(.badge-rest)) { background: color-mix(in oklab, var(--k) 16%, white); }

/* ── ADMIN · the leave picker shows your days; a chosen range keeps its own look on top ── */
#alRangePicker .rp-day.zz-day:not(.rp-from):not(.rp-to):not(.rp-in-range):not(.rp-preview):not(.rp-today):not(.rp-filler) { ${TILE} border-radius: 7px; }
#alRangePicker .rp-day.zz-day.zz-k-rest:not(.rp-from):not(.rp-to):not(.rp-in-range):not(.rp-preview):not(.rp-today) { background: none; box-shadow: inset 0 0 0 1px var(--border-light); color: var(--text-mid); }

/* ── ADMIN · Saved Changes: each change wears its kind ── */
body.satinadmin .override-card.zz-card { ${TILE} }

/* ── SETTINGS · a section's tile wears its status, from its own chip: done green, to do orange, none navy ── */
body.satinsettings .card-header h2 > span[aria-hidden="true"] { --k: var(--primary-blue); display: inline-grid; place-items: center; width: 36px; height: 36px;
  margin-right: 8px; border-radius: 10px; font-size: var(--type-large); vertical-align: middle;
  background: color-mix(in oklab, var(--primary-blue) 5%, white); box-shadow: inset 0 0 0 1px color-mix(in oklab, var(--primary-blue) 13%, white); }
body.satinsettings .card:has(.card-year-chip[data-tone="ok"]) .card-header h2 > span[aria-hidden="true"] { --k: var(--green); ${TILE} }
body.satinsettings .card:has(.card-year-chip:is([data-tone="action"], [data-tone="blocked"])) .card-header h2 > span[aria-hidden="true"] { --k: var(--orange); ${TILE} }
body.satinsettings .card:has(.card-year-chip[data-tone="error"]) .card-header h2 > span[aria-hidden="true"] { --k: var(--error-red); ${TILE} }

/* ── NEW CEA LINK · a "What it means if you…" choice wears the kind of day it is about; the others, none ── */
body.satinnewlink .nl-tile .nl-tile-icon { display: grid; place-items: center; width: 36px; height: 36px; margin: 0 auto 4px; border-radius: 10px;
  background: color-mix(in oklab, var(--primary-blue) 5%, white); box-shadow: inset 0 0 0 1px color-mix(in oklab, var(--primary-blue) 13%, white); }
body.satinnewlink .nl-tile:is([data-persona="earlies"]) .nl-tile-icon { --k: var(--orange); ${TILE} }
body.satinnewlink .nl-tile:is([data-persona="lates"]) .nl-tile-icon { --k: var(--blue-sky); ${TILE} }
body.satinnewlink .nl-tile:is([data-persona="sundays"], [data-persona="swap"]) .nl-tile-icon { --k: var(--rdw); ${TILE} }
body.satinnewlink .nl-tile:is([data-persona="leave"]) .nl-tile-icon { --k: var(--al); ${TILE} }

/* ── LINKS SELECTOR · before the new link starts: your days as they are today — the dashed edge (not part of
      the proposal) in its kind's colour, no fill, the time in quiet ink ── */
body.satinsel .calendar-day.selector-blank.zz-was { background: none; box-shadow: none; border: 1.5px dashed color-mix(in oklab, var(--k) 62%, white); }
body.satinsel .calendar-day.selector-blank.zz-was.zz-k-rest { border-color: var(--border-mid); }
body.satinsel .calendar-day.selector-blank.zz-was.zz-k-early { border-color: color-mix(in oklab, var(--orange) 62%, white); }
body.satinsel .calendar-day.selector-blank.zz-was.zz-k-late { border-color: color-mix(in oklab, var(--blue-sky) 62%, white); }
body.satinsel .calendar-day.selector-blank.zz-was.zz-k-night { border-color: color-mix(in oklab, var(--night) 62%, white); }
body.satinsel .calendar-day.selector-blank.zz-was.zz-k-spare { border-color: color-mix(in oklab, var(--purple) 62%, white); }
body.satinsel .calendar-day.selector-blank.zz-was.zz-k-rdw { border-color: color-mix(in oklab, var(--rdw) 62%, white); }
body.satinsel .calendar-day.selector-blank.zz-was.zz-k-al { border-color: color-mix(in oklab, var(--al) 62%, white); }
body.satinsel .calendar-day.selector-blank.zz-was.zz-k-sick { border-color: color-mix(in oklab, var(--absence) 62%, white); }
body.satinsel .calendar-day.selector-blank.zz-was.zz-k-other { border-color: color-mix(in oklab, var(--other) 62%, white); }
body.satinsel .calendar-day.selector-blank .zz-t { display: block; margin-top: 18px; font-size: var(--type-badge); font-weight: 600; line-height: 1.2; color: var(--text-mid); font-variant-numeric: tabular-nums; }

/* ── TRAINS · a change leads with its status, as a tile: more and new green, fewer and gone red, moved orange ── */
body.satintrains .tr-heads .tr-head { display: grid; grid-template-columns: 48px minmax(0, 1fr) auto; column-gap: 12px; align-items: center; }
body.satintrains .tr-heads .tr-head > .tr-chip { grid-column: 1; grid-row: 1 / span 2; align-self: start; width: 48px; min-height: 48px; box-sizing: border-box;
  display: grid; place-items: center; padding: 4px 2px; border-radius: 10px; text-align: center; white-space: normal; line-height: 1.15;
  font-size: var(--type-badge); font-weight: 700; ${TILE} }
body.satintrains .tr-heads .tr-head > .tr-chip .zz-fig { display: block; font-size: var(--type-body); font-weight: 700; line-height: 1.1; }
body.satintrains .tr-heads .tr-head > .tr-chip .zz-unit { display: block; font-size: var(--type-badge); font-weight: 600; }
body.satintrains .tr-heads .tr-head > .tr-head-text { grid-column: 2; } body.satintrains .tr-heads .tr-head > .tr-head-go { grid-column: 3; grid-row: 1 / span 2; }
`;

/** Runs in the page: paints what needs the data (a day's shift, a change's kind), and keeps painting after a redraw. */
export function protoInPage() {
  const w = /** @type {any} */ (window);
  if (w.__zzProto) return w.__zzProto();
  let rd = null;
  const kindOf = (/** @type {string} */ badge) => (badge.match(/badge-([a-z]+)/) || [, 'rest'])[1];
  const paint = async () => {
    rd ||= await import('/roster-data.js');
    const me = rd.teamMembers.find(m => m.name === 'G. Miller');
    // Admin's leave picker
    for (const c of document.querySelectorAll('#alRangePicker .rp-day[data-iso]:not(.rp-filler):not(.zz-day)')) {
      const [y, mo, d] = c.dataset.iso.split('-').map(Number);
      c.classList.add('zz-day', `zz-k-${kindOf(rd.getShiftBadge(rd.getBaseShift(me, new Date(y, mo - 1, d))))}`);
    }
    // Saved Changes
    for (const card of document.querySelectorAll('.override-card:not(.zz-card)')) { const t = card.textContent || '';
      const k = /annual leave/i.test(t) ? 'al' : /rest day working/i.test(t) ? 'rdw' : /absent/i.test(t) ? 'sick' : /other|training/i.test(t) ? 'other' : /spare/i.test(t) ? 'spare' : /shift/i.test(t) ? 'shift' : '';
      if (k) card.classList.add('zz-card', `zz-k-${k}`); }
    // Trains: a change's figure over its unit, in the tile
    for (const c of document.querySelectorAll('.tr-heads .tr-head > .tr-chip:not(.zz-split)')) { c.classList.add('zz-split');
      const m = (c.textContent || '').trim().match(/^([+−–-]\d+)\s+(.+)$/); if (m) c.innerHTML = `<span class="zz-fig">${m[1]}</span><span class="zz-unit">${m[2]}</span>`; }
    // The Links Selector's days before the link starts
    for (const c of document.querySelectorAll('.calendar-day.selector-blank:not(.zz-was)')) {
      const m = (c.getAttribute('aria-label') || '').match(/ (\d+) — .* — (\w+) (\d{4})/); if (!m) continue;
      const date = new Date(`${m[2]} ${m[1]}, ${m[3]}`); const s = rd.getBaseShift(me, date); const k = kindOf(rd.getShiftBadge(s));
      c.classList.add('zz-was', `zz-k-${k}`);
      const t = Object.assign(document.createElement('span'), { className: 'zz-t' }); t.setAttribute('aria-hidden', 'true');
      t.innerHTML = /^\d/.test(s) ? s.replace('-', '<br>') : k === 'rest' ? 'Rest' : k[0].toUpperCase() + k.slice(1);
      c.append(t);
    }
  };
  let queued = false;
  new MutationObserver(() => { if (queued) return; queued = true; requestAnimationFrame(() => { queued = false; paint(); }); })
    .observe(document.body, { childList: true, subtree: true });
  w.__zzProto = paint;
  return paint();
}

/** @param {import('@playwright/test').Page} page */
export async function applyProto(page) {
  await page.addStyleTag({ content: PROTO_CSS });
  await page.evaluate(protoInPage);
  await page.waitForTimeout(250);
}
