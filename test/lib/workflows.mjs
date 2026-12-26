// @ts-check
/**
 * workflows.mjs — a workflow file as its jobs RUN it: each call of the shared browser set-up
 * (.github/actions/browser-ready) replaced by that action's own steps, as GitHub does.
 *
 * So a rule about a job ("it caches npm", "it takes the comments out before its tests") reads the steps that run,
 * wherever they are written, and moving a step into the action can neither break such a rule nor slip past it.
 */
import { readFileSync } from 'node:fs';

const ROOT = new URL('../../', import.meta.url);
const read = (/** @type {string} */ f) => readFileSync(new URL(f, ROOT), 'utf8');

/** The shared browser set-up, as a workflow calls it. */
export const BROWSER_READY = './.github/actions/browser-ready';
const ACTION = `${BROWSER_READY}/action.yml`;

/** A workflow's own text. @param {string} file */
export const workflowSource = (file) => read(`.github/workflows/${file}`);

/**
 * The action's steps for one call, at a workflow's indent, with the inputs filled in and the steps they switch off left
 * out. A condition it cannot read is a throw: guessing one would let a step that does not run count as one that does.
 * @param {{ browsers: string, emulators: string }} inputs @returns {string}
 */
export function browserReadySteps({ browsers, emulators }) {
    const src = read(ACTION);
    const steps = src.slice(src.indexOf('\n  steps:\n') + '\n  steps:\n'.length).split(/^(?=(?: {4}#[^\n]*\n)* {4}- )/m)
        .filter(s => /^ {4}- /m.test(s));
    return steps.filter(step => {
        const cond = /^ {6}if: (.+)$/m.exec(step)?.[1];
        const engine = /^contains\(inputs\.browsers, '(\w+)'\)$/.exec(cond ?? '')?.[1];
        if (!cond || cond === "steps.pw-cache.outputs.cache-hit != 'true'") return true;
        if (engine) return browsers.split(' ').includes(engine);
        if (cond === "inputs.emulators == 'true'") return emulators === 'true';
        throw new Error(`browser-ready has a condition this reader does not know: ${cond}`);
    }).map(step => step.replace(/^ {6}if: (?:contains\(inputs|inputs)[^\n]*\n/m, '').replace(/^(?=.)/gm, '  ')
        .replaceAll('${{ inputs.browsers }}', browsers).replaceAll('${{ steps.names.outputs.key }}', browsers.replaceAll(' ', '-'))
        .replace(/npx playwright install \$BROWSERS[^\n]*/, `npx playwright install ${browsers}`)).join('');
}

/** Each call of the action in a workflow's own text: the whole step, and what it asks for. @param {string} src */
export const browserReadyCalls = (src) => [...src.matchAll(/^ {6}- name: [^\n]*\n(?: {8,}[^\n]*\n)*/gm)].map(m => m[0])
    .filter(step => step.includes(`uses: ${BROWSER_READY}\n`))
    .map(step => ({ step, browsers: /^ {10}browsers: (.+)$/m.exec(step)?.[1].trim() ?? '',
        emulators: /^ {10}emulators: '(\w+)'$/m.exec(step)?.[1] ?? 'false' }));

/** A workflow as its jobs run it. @param {string} file */
export function workflow(file) {
    const src = workflowSource(file);
    return browserReadyCalls(src).reduce((s, call) => s.replace(call.step, () => browserReadySteps(call)), src);
}
