// @ts-check
/**
 * pdf-sheets.js — the facts the print suites read off a `page.pdf()`: how many sheets, the page box, and what the
 * sheets draw (their content streams, and the text in them). Regexes over the file, not a parser: these are the only
 * facts needed, and a print suite should not drag in a PDF library to learn them. One copy for print.spec.js and
 * print-visual.spec.js, which each kept their own (docs-notifs-8).
 */
import zlib from 'node:zlib';

/** How many sheets a PDF is: the page tree's largest `/Count`, or the page objects counted where a file has none.
 *  @param {Buffer} pdf @returns {number} */
export function sheetCount(pdf) {
    const s = pdf.toString('latin1');
    const counts = [...s.matchAll(/\/Count\s+(\d+)/g)].map(m => +m[1]);
    if (counts.length) return Math.max(...counts);
    return (s.match(/\/Type\s*\/Page[^s]/g) || []).length;
}

/** The first sheet's page box in points, to the nearest whole number, from the PDF's own MediaBox.
 *  @param {Buffer} pdf @returns {{ w: number, h: number }} */
export function mediaBox(pdf) {
    const m = /MediaBox\s*\[\s*0\s+0\s+([\d.]+)\s+([\d.]+)\s*\]/.exec(pdf.toString('latin1'));
    if (!m) throw new Error('no MediaBox in the generated PDF');
    return { w: Math.round(+m[1]), h: Math.round(+m[2]) };
}

/** A PDF's content streams, inflated — what the sheets draw; a stream that is not deflated (a font, an image) is skipped.
 *  @param {Buffer} pdf @returns {string[]} */
export function contentStreams(pdf) {
    /** @type {string[]} */ const out = [];
    for (const m of pdf.toString('latin1').matchAll(/stream\r?\n([\s\S]*?)endstream/g)) {
        try { out.push(zlib.inflateSync(Buffer.from(m[1], 'latin1')).toString('latin1')); } catch { /* not a content stream */ }
    }
    return out;
}

/** Text-showing operators in a PDF's content streams: how much text the sheets carry. @param {Buffer} pdf @returns {number} */
export function textRuns(pdf) {
    return contentStreams(pdf).reduce((n, body) => n + (body.match(/\bT[jJ]\b/g) || []).length, 0);
}
