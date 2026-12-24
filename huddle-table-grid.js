// @ts-check
/**
 * huddle-table-grid.js — WHICH CELLS ARE ACTUALLY IN COLUMN 1 OF A HUDDLE TABLE.
 *
 * ── Why this exists ──
 * The Huddle viewer pins the first column so a row scrolled sideways still says whose it is. `td:first-child` **does
 * not mean "column 1"**: it is the first cell written in this row's markup, and the real Huddle's job cell carries
 * `rowspan="3"`, so on the rows beneath it that is the CALL SIGN. CSS has no answer (`:nth-col()` is unimplemented), so
 * the column is COMPUTED and marked.
 *
 * ── What it computes ──
 * The browser's own HTML table grid: walk rows in order, carrying how many further rows each column is still occupied
 * by a cell spanning down, and place each written cell in the first free column. Column 1 is grid index 0.
 *
 * ── Three rules an edit can quietly break ──
 * **A ROW GROUP ends every span that is still open.** A cell cannot span out of its `<thead>`, `<tbody>` or `<tfoot>`.
 * `table.rows` is FLAT, which loses the boundary, so the caller passes `groupStarts` and the carry is cleared at each.
 *
 * **`rowspan="0"` means "to the end of this row group", not "one row".** The DOM reports 0, so `|| 1` would turn the
 * widest span into the narrowest. It is `Infinity` here, stopped by the group boundary. `colspan="0"` is different:
 * browsers clamp it to 1, and so does this.
 *
 * **The answer is per CELL, never per row or per table.** A row can have no column-1 cell at all.
 *
 * Pure — no DOM, no imports. `wrapTables` in calendar-huddle-viewer.js is the only caller. Tests:
 * huddle-table-grid.test.mjs. Advancing by `colSpan` rather than by 1 is redundant today (the skip loop steps over the
 * carry), so no test can fail on it; kept because narrowing the carry's write would need it back.
 */

/**
 * Which of a table's written cells occupy physical column 1.
 *
 * @param {{ rowSpan?: number, colSpan?: number }[][]} rows one array per row, in document order, holding only the cells
 *   that row actually WRITES (a cell spanned into from above is absent)
 * @param {{ groupStarts?: number[] }} [opts] the row indices that BEGIN a row group (every `<tbody>` after the first,
 *   plus `<tfoot>`). Omitted, the whole table is one group: right for mammoth's single-`<tbody>` tables, wrong for a
 *   `<thead>`.
 * @returns {boolean[][]} the same shape, `true` where that cell starts at grid column 0.
 */
export function firstColumnMask(rows, { groupStarts = [] } = {}) {
    /** @type {number[]} carry[c] = further rows column c is still occupied for, from above. */
    const carry = [];
    const mask = [];
    const starts = new Set(groupStarts);

    for (const [r, row] of rows.entries()) {
        if (starts.has(r)) carry.length = 0;
        const out = [];
        let col = 0;
        for (const cell of row) {
            // Skip every column a cell from an earlier row is still sitting in.
            while ((carry[col] || 0) > 0) col++;
            out.push(col === 0);

            // `rowspan="0"` must never fall through to 1 (see the header).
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
