// @ts-check
/**
 * check-complexity-caps.mjs — run by `npm run lint`: every cap in scripts/complexity-caps.mjs is its file's worst function
 * today, so a function made simpler gives its room back at once (that file's header says why). It measures with
 * ESLint's own `complexity` count, so it and the lint rule cannot disagree. Kept apart from the caps because the ESLint
 * config imports them (see there).
 */
import { pathToFileURL } from 'node:url';
import { CEILING, CAPS, SCOPE } from './complexity-caps.mjs';

/** Each file's worst function, by ESLint's own count. @returns {Promise<Record<string, number>>} */
export async function measureWorst() {
    const { ESLint } = await import('eslint');
    const eslint = new ESLint({ overrideConfig: { rules: { complexity: ['warn', 0] } } });
    /** @type {Record<string, number>} */
    const worst = {};
    for (const r of await eslint.lintFiles(SCOPE)) {
        const file = r.filePath.slice(process.cwd().length + 1);
        for (const m of r.messages) {
            const n = m.ruleId === 'complexity' ? Number((/complexity of (\d+)/.exec(m.message) || [])[1]) : NaN;
            if (n > (worst[file] || 0)) worst[file] = n;
        }
    }
    return worst;
}

/** The caps that no longer match what they hold: one too high (room banked), or one no longer needed.
 *  @param {Record<string, number>} worst @param {Record<string, number>} [caps] @returns {string[]} */
export function slack(worst, caps = CAPS) {
    const out = [];
    for (const [file, cap] of Object.entries(caps)) {
        const now = worst[file] ?? 0;
        if (now <= CEILING) out.push(`${file}: its worst function is ${now}, within the ceiling of ${CEILING} — remove its cap`);
        else if (now < cap) out.push(`${file}: its worst function is now ${now} — lower its cap from ${cap} to ${now}`);
    }
    return out;
}

// pathToFileURL, as every other script: a checkout path holding `%` or `#` read as a URL never matched, and the
// check silently did not run under `npm run lint` (whole-app check, 18 Dec 2026).
if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
    const found = slack(await measureWorst());
    if (found.length) {
        console.error(`complexity caps: ${found.length} above what their file holds (scripts/complexity-caps.mjs):\n  ${found.join('\n  ')}`);
        process.exit(1);
    }
    console.log(`complexity caps: ${Object.keys(CAPS).length}, each at its file's worst function; every other function within ${CEILING}.`);
}
