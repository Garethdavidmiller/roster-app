// @ts-check
/**
 * paycalc-check-parts.js — "Check Your Payslip", the pieces its two files of words are built from (paycalc-check-html.js, paycalc-check-owed-html.js):
 * a button, a box, a question's tile, hours said one way, and one hours line put to the payroll office. No rule of its own.
 */

import { listWords } from './paycalc-format.js';
import { fmtHrsMins } from './paycalc-breakdown.js';
import { formatWeekdayDate } from './date-format.js';

/** @typedef {{ week: Date, days: Date[], mins: number }} CalendarWeek */

export const nb = (/** @type {string} */ s) => s.replaceAll(' ', '\u00a0');
/** Minutes as the page says them: "7h 15m", never split across a line, or "none". @param {number} mins */
export const said = mins => (mins > 0 ? nb(fmtHrsMins(mins / 60)) : 'none');
/** Hours as the payslip prints them. @param {number} h */
export const dec = h => h.toFixed(2);

/** An act. `what`: what it changes, on a line of its own; `at`: what the card needs to know with it. @param {string} act @param {string} words @param {string} [what] @param {string|number} [at] */
export const act = (act, words, what = '', at = '') => `<button type="button" class="btn-action btn-secondary" data-do="${act}"${at ? ` data-at="${at}"` : ''}>${words}${what ? `<small>${what}</small>` : ''}</button>`;
export const acts = (/** @type {string[]} */ ...xs) => `<div class="pck-acts">${xs.join('')}</div>`;
export const next = act('next', 'Carry on to the next line');
/** Two answers to one question: equal, side by side. */
export const pair = (/** @type {string} */ a, /** @type {string} */ b) => `<div class="pck-pair">${a}${b}</div>`;
export const link = (/** @type {string} */ to, /** @type {string} */ words) => `<button type="button" class="pck-link" data-do="${to}">${words}</button>`;
export const lead = (/** @type {string} */ words) => `<p class="pck-lead">${words}</p>`;
/** A kind of work, or a lump, in its own colour. @param {string} k @param {string} words */
export const had = (k, words) => `<li data-line="${k}"><span class="pck-chip">${words}</span></li>`;
export const hads = (/** @type {string[]} */ chips) => `<ul class="pck-had" role="list">${chips.join('')}</ul>`;

/** A box to type in. @param {string} label @param {{ hint?: string, code?: boolean, none?: string }} [o] `none`: what “It’s not there” does, '' for no such button */
export const box = (label, { hint = '', code = false, none = '' } = {}) => `<label class="field-eyebrow" for="payCheckIn">${label}</label>`
  + `<div class="pck-ask"><input type="text" id="payCheckIn" autocomplete="off" enterkeyhint="done" ${code ? 'autocapitalize="characters" spellcheck="false"' : 'inputmode="decimal"'}${hint ? ' aria-describedby="payCheckInHint"' : ''}>`
  + `${none ? act(none, 'It’s not there') : ''}</div>${hint ? `<p class="pck-hint" id="payCheckInHint">${hint}</p>` : ''}<div class="pck-which" id="payCheckWhich"></div>`;
/** The name of the line that says why the text in the box cannot be used: the box is read out with it, and it is said once aloud (paycalc-check-card.js → tellWhy). */
export const WHY = 'payCheckWhy';
/** Why the text in the box cannot be used. @param {string} words @param {boolean} [slip] a typing slip, which wears the app's own red; any other is something this page does not know */
export const why = (words, slip = false) => (slip ? `<p class="val-warn show is-fault" id="${WHY}"><span aria-hidden="true">⚠</span> ${words}</p>` : `<p id="${WHY}">${words}</p>`);

/** A line's face: its mark (drawn by the stylesheet), its name with a quiet line under it, and its figure. @param {'same'|'diff'|null} answer @param {string} name @param {string} sub @param {string} figure */
export const face = (answer, name, sub, figure) => `<span class="pck-mark" aria-hidden="true"></span>`
  + `<span><span class="pck-name">${name}</span>${sub ? `<span class="pck-sub">${sub}</span>` : ''}</span><span class="pck-amt">${figure}</span>`
  + (answer ? `<span class="visually-hidden">${answer === 'same' ? 'the same on yours' : 'different on yours'}</span>` : '');
/** A line's row: `data-line` is what it wears its colour by. @param {string} k @param {'same'|'diff'|null} answer @param {string} [more] */
export const row = (k, answer, more = '') => `<li class="pck-line${answer ? ` pck-line--${answer}` : ''}${more}" data-line="${k}">`;

/** @param {CalendarWeek[]} weeks */
export const minsIn = weeks => weeks.reduce((n, w) => n + w.mins, 0);
/** Whether the calendar's hours are the hours on this page: only then can it say which lines to look for. @param {CalendarWeek[]} weeks @param {number|null} hours */
export const agrees = (weeks, hours) => weeks.length > 0 && minsIn(weeks) === Math.round((hours ?? 0) * 60);

/** The days an hours line was worked, in words: only where the calendar's hours are the hours claimed, or they would argue with the figure beside them. @param {CalendarWeek[]} weeks @param {number} mins */
export const daysOn = (weeks, mins) => (agrees(weeks, mins / 60) ? listWords(weeks.flatMap(w => w.days).map(day => formatWeekdayDate(day))) : '');

/** Who puts a payslip right (owner, 27 Dec 2026). */
export const WHO = 'Resources or your manager';
/** @type {Record<'hpp'|'bp', string>} */
export const LUMP = { hpp: 'Holiday Pay Premium', bp: 'pay rise back pay' };

/**
 * One hours line in the note to copy, after "it" or "That one": what the payslip says, what they worked and when. No £.
 * @param {{ line: string, name: string, theirs: number, mine: number, own?: number, plain: boolean, weeks: CalendarWeek[] }} d  minutes; `plain`: that payslip prints no hours;
 *   `own`: the hours of `mine` worked on this payslip, which are the calendar's: an earlier payslip's hours on the line are not its days
 */
export function claimWords({ line, name, theirs, mine, own = mine, plain, weeks }) {
  const days = daysOn(weeks, own);
  const shows = theirs <= 0 ? `shows nothing for ${line}` : plain ? `pays me for ${fmtHrsMins(theirs / 60)} of ${line}` : `shows ${dec(theirs / 60)} hours for ${line}`;
  return `${shows}, and I worked ${mine > 0 ? `${fmtHrsMins(mine / 60)} of` : 'no'} ${name}${days ? ` (${days})` : ''}`;
}
