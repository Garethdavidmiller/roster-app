// @ts-check
/**
 * satin-boot-calendar.js — starts THE NEW DESIGN (Satin) on the Calendar WITHOUT waiting for calendar-app.js. Loaded only
 * on a device wearing Satin: satin-early.js adds it when its tag says `data-satin-boot="calendar"`, so nobody else
 * downloads it. The card pages have their own starter, satin-boot.js, which says why Satin starts early at all.
 *
 * TRANSITIONAL: it exists only because Satin is dressed over today's Calendar. When Satin is the Calendar's only design
 * the page draws itself in Satin and this file goes, with satin-boot.js and the splash's wait (owner, 10 Dec 2026).
 *
 * ── WHY THE CALENDAR STARTS EARLY (the speed audit, 10 Dec 2026) ──────────────────────────────────────────────
 *
 * The Calendar's dress was started by calendar-app.js, after the page's whole script: on a phone (4G, 4× CPU) the month
 * was drawn at 1.3s in today's design and Satin re-dressed it at 1.5–1.7s, so the month and its header moved (a layout
 * shift of 0.45–0.52; "poor" is 0.25). Started here, the month is drawn into an already-dressed page. It does not wait
 * behind a sheet as the card pages do: the Calendar's own splash covers its load, and lifts only once Satin has
 * dressed the page (satin-flag.js → afterSatinDressed).
 *
 * ── IT IMPORTS ITS DRESS, NEVER `import()`s IT — OR THE INSTANT COPY IS NEVER SEEN (owner, 10 Dec 2026) ────────
 *
 * On a return visit the Calendar draws the member's own stored month at once (calendar-own-copy.js → #calendarSnapshot),
 * before sign-in is confirmed, and replaces it with the live month about 0.2s later. Loaded with `import()`, the dress
 * was answered only after calendar-app.js had run — Satin arrived at 1.25s — so the splash, waiting for the dress,
 * outlasted the copy: it was drawn at 0.81s, gone at 1.01s, and seen on 0 of 7 return visits; the month first showed at
 * 1.25s. Imported statically, the dress is on at 0.7s, before the copy is drawn; the splash lifts a frame after it, at
 * 1.01s, and the copy is seen on 7 of 7 (today's design: 0.91s). Medians of 7, 4G, 4× CPU; offline the same.
 * `e2e/satin-pages.spec.js` → "the Calendar's instant copy is seen on a Satin phone" holds it.
 *
 * ── WHAT IT MAY DO ──────────────────────────────────────────────────────────────────────────────────────────
 *
 * Exactly what calendar-app.js's own call does: `startSatinCalendar()`, once the document is parsed (satin-flag.js → startWhenParsed). calendar-app.js
 * still calls it — the fallback if this fails — and its guard makes the second call do nothing.
 */
// SATIN-FLAG.JS AS A WHOLE, NEVER BY NAME (three iPhones, 11 Dec 2026). satin-early.js adds this starter late, so on a
// phone opening an older version as a new one takes over, it can arrive from the NEW version while satin-flag.js was
// already loaded from the OLD one. A named import the older file lacks stops this module linking at all ("Importing
// binding name 'startWhenParsed' is not found"); taken whole, a missing helper is simply not there, the starter does
// nothing, and the page's own call starts the design as it always does. Its own dress (below) is named: every
// version has had it.
import * as flag from './satin-flag.js';
import { startSatinCalendar } from './satin-dress-calendar.js';

if (typeof document !== 'undefined' && flag.satinWanted?.()) flag.startWhenParsed?.(document, startSatinCalendar);
