// @ts-check
/**
 * break-mutants.mjs — every SIMPLE FAULT a script can hold, as a list, and the sums a break-it report does with them.
 *
 * `scripts/break-report.mjs` is the runner; this is the part with no side effect, so it can be tested without one.
 *
 * WHAT A FAULT IS. One small edit a tired person could make and a reviewer could miss, in five classes:
 *   · logic      an operator swapped for its neighbour (`<` for `<=`, `+` for `-`, `&&` for `||`, `+=` for `-=`), a `!`
 *                or a leading `-` dropped, `true` for `false`, a number nudged by one, and a call's opposite number
 *                (`Math.max` for `min`, `floor` for `ceil`, `round` for `floor`, `some` for `every`);
 *   · guard      an `if` or a `? :` forced to `true`, then to `false` — the guard that never fires, or always does;
 *   · statement  a call or an assignment that stands alone as a statement, removed;
 *   · text       a string given one more character — a type id, a class name, a line of copy that is no longer the
 *                value another line compares it with;
 *   · pattern    a regular expression loosened or tightened by one mark: `^` or `$` dropped, `+` for `*`, a `?`
 *                dropped, `{2}` for `{3}`, `\d` for `\D`.
 * Every fault is ONE edit at a place read from the parsed tree (acorn), so none can land in a comment, an import or the
 * wrong one of two identical lines — the two ways a hand-made mutation lies (scripts/mutate.mjs says how each bit).
 *
 * WHAT IS LEFT OUT, each because it would be noise and not because it is safe: `console.*` calls and the words of a
 * `new …Error(…)` (developer text no test reads), import and export specifiers (the module would not load), object
 * keys, what stands inside a pattern's `[…]`, loops' own conditions (forced true, a loop never ends), and `return`
 * (any test of the function notices).
 *
 * A fault nothing catches is NOT proof of a missing test. Some change nothing a person could see (a nudged constant
 * that still gives the right Easter for a century). Read it before writing a test for it.
 */
/** @typedef {'logic' | 'guard' | 'statement' | 'text' | 'pattern'} FaultClass */
/** @typedef {{ id: string, cls: FaultClass, line: number, start: number, end: number, to: string, text: string }} Fault
 *  `start`/`end` are offsets into the source and `to` replaces what lies between; `text` is the line, for a person. */

export const FAULT_CLASSES = /** @type {const} */ (['logic', 'guard', 'statement', 'text', 'pattern']);

/** @type {Record<string, string>} each operator, and the neighbour it is swapped for */
const NEIGHBOUR = {
    '===': '!==', '!==': '===', '==': '!=', '!=': '==', '<': '<=', '<=': '<', '>': '>=', '>=': '>',
    '+': '-', '-': '+', '*': '/', '/': '*', '%': '*', '&&': '||', '||': '&&', '??': '||',
    '+=': '-=', '-=': '+=', '*=': '/=', '/=': '*=',
};
/** @type {Record<string, string>} a method, and the one it is mistaken for; the first five only on `Math` */
const OPPOSITE = { min: 'max', max: 'min', floor: 'ceil', ceil: 'floor', round: 'floor', some: 'every', every: 'some' };

/**
 * One-mark changes to a regular expression's pattern, each still a pattern that compiles.
 * @param {string} pattern @param {string} flags @returns {{ at: number, len: number, to: string, what: string }[]}
 */
function patternFaults(pattern, flags) {
    /** @type {{ at: number, len: number, to: string, what: string }[]} */ const out = [];
    const offer = (/** @type {number} */ at, /** @type {number} */ len, /** @type {string} */ to, /** @type {string} */ what) => {
        try { new RegExp(pattern.slice(0, at) + to + pattern.slice(at + len), flags); out.push({ at, len, to, what }); } catch { /* not a pattern */ }
    };
    for (let i = 0; i < pattern.length; i++) {
        const c = pattern[i];
        if (c === '\\') {
            const next = pattern[i + 1] ?? '';
            if (next && 'dws'.includes(next)) offer(i + 1, 1, next.toUpperCase(), `\\${next}→\\${next.toUpperCase()}`);
            i++;
        } else if (c === '[') {
            for (i++; i < pattern.length && pattern[i] !== ']'; i++) if (pattern[i] === '\\') i++;
        } else if (c === '^' || c === '$') offer(i, 1, '', `${c} dropped`);
        else if (c === '+') offer(i, 1, '*', '+→*');
        else if (c === '*') offer(i, 1, '+', '*→+');
        else if (c === '?' && pattern[i - 1] !== '(') offer(i, 1, '', '? dropped');
        else if (c === '{') {
            const m = /^\{(\d+)(,\d*)?\}/.exec(pattern.slice(i));
            if (m) offer(i, m[0].length, `{${Number(m[1]) + 1}${m[2] ?? ''}}`, `${m[0]}→{${Number(m[1]) + 1}${m[2] ?? ''}}`);
        }
    }
    return out;
}

/** Where `op` stands between two operands: the first place outside a comment. @param {string} src @param {number} from @param {number} to @param {string} op */
function operatorAt(src, from, to, op) {
    for (let i = from; i < to; i++) {
        if (src.startsWith('/*', i)) { const end = src.indexOf('*/', i + 2); i = end < 0 ? to : end + 1; continue; }
        if (src.startsWith('//', i)) { const end = src.indexOf('\n', i); i = end < 0 ? to : end; continue; }
        if (src.startsWith(op, i)) return i;
    }
    return -1;
}

/** @param {any} node */
const isConsoleCall = (node) => node?.type === 'CallExpression' && node.callee?.type === 'MemberExpression'
    && node.callee.object?.type === 'Identifier' && node.callee.object.name === 'console';

/**
 * Every fault `source` can hold, in the order they stand in the file.
 * @param {string} source an ES module's text
 * @param {import('./strip-comments.mjs').Parse} parse acorn's `parse`, handed in so this loads with nothing installed
 * @returns {Fault[]}
 */
export function faultsOf(source, parse) {
    const tree = parse(source, { ecmaVersion: 'latest', sourceType: 'module' });
    const lineStarts = [0];
    for (let i = source.indexOf('\n'); i >= 0; i = source.indexOf('\n', i + 1)) lineStarts.push(i + 1);
    const lineOf = (/** @type {number} */ at) => { let lo = 0, hi = lineStarts.length - 1; while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (lineStarts[mid] <= at) lo = mid; else hi = mid - 1; } return lo; };

    /** @type {Fault[]} */ const out = [];
    const add = (/** @type {FaultClass} */ cls, /** @type {number} */ start, /** @type {number} */ end, /** @type {string} */ to, /** @type {string} */ what) => {
        const line = lineOf(start);
        out.push({ id: `${line + 1}:${start - lineStarts[line] + 1} ${cls} ${what}`, cls, line: line + 1, start, end, to,
            text: source.slice(lineStarts[line], lineStarts[line + 1] ?? source.length).trim().slice(0, 140) });
    };

    /** @param {any} node @param {any} parent */
    const visit = (node, parent) => {
        if (!node || typeof node.type !== 'string') return;
        switch (node.type) {
            case 'ImportDeclaration': case 'ExportAllDeclaration': return;
            case 'ExpressionStatement': {
                if (node.directive !== undefined || isConsoleCall(node.expression)) return;
                const e = node.expression.type === 'AwaitExpression' ? node.expression.argument : node.expression;
                if (['CallExpression', 'AssignmentExpression', 'UpdateExpression'].includes(e?.type)) add('statement', node.start, node.end, ';', 'removed');
                break;
            }
            case 'CallExpression': {
                if (isConsoleCall(node)) return;
                const { object, property, computed } = node.callee.type === 'MemberExpression' ? node.callee : {};
                const to = !computed && property?.type === 'Identifier' && Object.hasOwn(OPPOSITE, property.name) ? OPPOSITE[property.name] : '';
                const onMath = object?.type === 'Identifier' && object.name === 'Math';
                if (to && (onMath || property.name === 'some' || property.name === 'every')) add('logic', property.start, property.end, to, `${property.name}→${to}`);
                break;
            }
            case 'AssignmentExpression': {
                const to = NEIGHBOUR[node.operator];
                const at = to ? operatorAt(source, node.left.end, node.right.start, node.operator) : -1;
                if (at >= 0) add('logic', at, at + node.operator.length, to, `${node.operator}→${to}`);
                break;
            }
            case 'NewExpression':
                if (node.callee?.type === 'Identifier' && /Error$/.test(node.callee.name)) {
                    for (const arg of node.arguments) {
                        if (arg.type === 'Literal' && typeof arg.value === 'string') continue;
                        if (arg.type === 'TemplateLiteral') for (const e of arg.expressions) visit(e, arg);
                        else visit(arg, node);
                    }
                    return;
                }
                break;
            case 'BinaryExpression': case 'LogicalExpression': {
                const to = NEIGHBOUR[node.operator];
                const at = to ? operatorAt(source, node.left.end, node.right.start, node.operator) : -1;
                if (at >= 0) add('logic', at, at + node.operator.length, to, `${node.operator}→${to}`);
                break;
            }
            case 'UnaryExpression':
                if (node.operator === '!' || node.operator === '-') add('logic', node.start, node.start + 1, '', `${node.operator} dropped`);
                break;
            case 'IfStatement': case 'ConditionalExpression':
                if (node.test.type !== 'Literal') for (const forced of ['true', 'false']) add('guard', node.test.start, node.test.end, forced, `→${forced}`);
                break;
            case 'TemplateElement':
                if (node.value.raw.trim()) add('text', node.end, node.end, '~', '+~');
                break;
            case 'Literal': {
                const isKey = (parent?.type === 'Property' || parent?.type === 'MethodDefinition' || parent?.type === 'PropertyDefinition') && parent.key === node && !parent.computed;
                const isSpecifier = parent?.source === node;
                if (node.regex) for (const f of patternFaults(node.regex.pattern, node.regex.flags)) add('pattern', node.start + 1 + f.at, node.start + 1 + f.at + f.len, f.to, f.what);
                if (isKey || isSpecifier || node.regex || node.bigint) break;
                if (typeof node.value === 'boolean') add('logic', node.start, node.end, String(!node.value), `${node.value}→${!node.value}`);
                else if (typeof node.value === 'number') add('logic', node.start, node.end, String(node.value + 1), `${node.raw}→${node.value + 1}`);
                else if (typeof node.value === 'string') add('text', node.end - 1, node.end - 1, '~', '+~');
                break;
            }
        }
        for (const key of Object.keys(node)) {
            const child = node[key];
            if (Array.isArray(child)) for (const c of child) visit(c, node);
            else if (child && typeof child.type === 'string') visit(child, node);
        }
    };
    visit(tree, null);
    return out.sort((a, b) => a.start - b.start || a.end - b.end);
}

/** `source` with the one fault made. @param {string} source @param {Fault} fault */
export function applyFault(source, fault) {
    return source.slice(0, fault.start) + fault.to + source.slice(fault.end);
}

/** At most `max` of `faults`, spread evenly through the file. @template T @param {T[]} faults @param {number} max @returns {T[]} */
export function spread(faults, max) {
    if (!(max > 0) || faults.length <= max) return faults;
    return Array.from({ length: max }, (_, i) => faults[Math.floor(i * faults.length / max)]);
}

/**
 * The smallest set of tests found that still catches every fault any test caught: the greedy cover (take the test
 * that catches the most faults not yet caught, repeat). Not always the true minimum, never an invalid one.
 * @param {Map<string, Set<string>>} caughtBy a test's id → the ids of the faults it caught @returns {string[]} test ids
 */
export function enoughTests(caughtBy) {
    const left = new Set([...caughtBy.values()].flatMap(s => [...s]));
    /** @type {string[]} */ const kept = [];
    while (left.size) {
        let best = '', gain = 0;
        for (const [test, faults] of caughtBy) {
            let n = 0;
            for (const f of faults) if (left.has(f)) n++;
            if (n > gain) { gain = n; best = test; }
        }
        if (!gain) break;
        kept.push(best);
        for (const f of /** @type {Set<string>} */ (caughtBy.get(best))) left.delete(f);
    }
    return kept;
}

/**
 * The faults a script's OWN tests caught in `before` and do not catch in `after`: what a change to the tests has cost.
 * A fault missing from `after` altogether counts as lost — a comparison of two different scripts proves nothing. So
 * does one that named tests caught before and only a whole file failing catches now: a test file that fails as a whole
 * names no test, and a run that merely timed out on a busy machine looks the same. And so does one that only ANOTHER
 * file's tests caught before and nothing catches now: that test was the fault's one witness, wherever it lives.
 * @param {{ faults: { id: string, status: string, by: string[] }[] }} before @param {{ faults: { id: string, status: string, by: string[] }[] }} after
 * @returns {string[]} fault ids
 */
export function lostFaults(before, after) {
    const now = new Map(after.faults.filter(f => f.status === 'own').map(f => [f.id, f.by.length > 0]));
    const caught = new Set(after.faults.filter(f => f.status !== 'missed').map(f => f.id));
    return before.faults.filter(f => f.status === 'own' ? !(now.get(f.id) || (now.has(f.id) && !f.by.length))
        : f.status === 'elsewhere' && !caught.has(f.id)).map(f => f.id);
}
