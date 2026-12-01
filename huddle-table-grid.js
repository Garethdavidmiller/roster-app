// @ts-check
/**
 * huddle-table-grid.js — WHICH CELLS ARE ACTUALLY IN COLUMN 1 OF A HUDDLE TABLE.
 *
 * ── Why this exists ──────────────────────────────────────────────────────────────────────────
 * The Huddle viewer pins the first column so a row scrolled sideways still says whose it is. `td:first-child`
 * **does not mean "column 1"** — it means "the first cell written in this row's markup", and the real
 * Huddle's Gate line job cell carries `rowspan="3"`, so the two rows beneath it write no column-1 cell and
 * `td:first-child` resolves to the CALL SIGN (C17 and C18 were pinned over the job cell's text; reported from
 * a phone, twice). There is no CSS answer — `:nth-col()` is unimplemented everywhere — so the column is
 * COMPUTED and marked. Switching the pin off for any table with a rowspan would cost it exactly where it is
 * worth most: the real Huddle has rowspans.
 *
 * ── What it computes ─────────────────────────────────────────────────────────────────────────
 * The HTML table grid: walk rows in order, carrying forward how many further rows each column is still
 * occupied by a cell spanning down from above, and place each written cell in the first column not already
 * taken. A cell is in column 1 when it lands at grid index 0 — the browser's own slot assignment, so the mask
 * and the render agree by construction.
 *
 * ── Three rules an edit can quietly break ────────────────────────────────────────────────────
 * **A ROW GROUP ends every span that is still open.** `<thead>`, each `<tbody>` and `<tfoot>` are separate
 * grids for spanning: a cell cannot span out of its section. MEASURED — a `rowspan="5"` header cell in a
 * one-row `<thead>` leaves the first `<tbody>` cell in column 1. `table.rows` is FLAT, which loses the
 * boundary, so the caller passes `groupStarts` and the carry is cleared at each.
 *
 * **`rowspan="0"` means "to the end of this row group", not "one row".** The DOM reports it as 0, so `|| 1`
 * defaulting would turn the widest span into the narrowest and every row under it would report a column-1
 * cell it does not have. Represented as `Infinity` here and stopped by the group boundary above, which makes
 * that representation correct. `colspan="0"` is different: browsers clamp it to 1, and so does this.
 *
 * **The answer is per CELL, never per row or per table.** A row can have no column-1 cell at all, and a table
 * can mix the two; one boolean is the `td:first-child` mistake rewritten.
 *
 * Pure — no DOM, no imports — so the algorithm runs in Node over hand-built shapes, including the real
 * Huddle's. `wrapTables` in calendar-huddle-viewer.js is the only caller: it reads `rowSpan`/`colSpan` off
 * the real cells and hands back the marking.
 *
 * Tested by huddle-table-grid.test.mjs, teeth-verified by four mutations. **One cannot be made to fail**:
 * advancing by `colSpan` rather than by 1 is redundant, because the carry is already written across the
 * cell's whole width and the skip loop steps over it. Kept because it states the intent, and anyone narrowing
 * that write would silently need it back.
 */

/**
 * Which of a table's written cells occupy physical column 1.
 *
 * @param {{ rowSpan?: number, colSpan?: number }[][]} rows one array per row, in document order,
 *   holding only the cells that row actually WRITES (a cell spanned into from above is absent —
 *   that is the whole point).
 * @param {{ groupStarts?: number[] }} [opts] `groupStarts` lists the row indices that BEGIN a row
 *   group — every `<tbody>` after the first, plus `<tfoot>`, plus row 0 implicitly. Omitting it
 *   treats the whole table as one group, which is right for the single-`<tbody>` tables mammoth
 *   emits and wrong for anything with a `<thead>` a cell tries to span out of.
 * @returns {boolean[][]} the same shape, `true` where that cell starts at grid column 0.
 */
export function firstColumnMask(rows, { groupStarts = [] } = {}) {
    /** @type {number[]} carry[c] = further rows column c is still occupied for, from above. */
    const carry = [];
    const mask = [];
    const starts = new Set(groupStarts);

    for (const [r, row] of rows.entries()) {
        // A new row group is a fresh grid: nothing spans into it, however large the span was.
        if (starts.has(r)) carry.length = 0;
        const out = [];
        let col = 0;
        for (const cell of row) {
            // Skip every column a cell from an earlier row is still sitting in.
            while ((carry[col] || 0) > 0) col++;
            out.push(col === 0);

            // `colspan="0"` is clamped to 1 by every browser; `rowspan="0"` is not — it runs to the
            // end of the row group, so it must never fall through to 1 (see the header).
            const colSpan = Math.max(1, cell.colSpan || 1);
            const rowSpan = cell.rowSpan === 0 ? Infinity : Math.max(1, cell.rowSpan || 1);
            for (let c = col; c < col + colSpan; c++) carry[c] = rowSpan;
            col += colSpan;
        }
        mask.push(out);
        for (let c = 0; c < carry.length; c++) if (carry[c] > 0) carry[c]--;
    }

    return mask;
}
