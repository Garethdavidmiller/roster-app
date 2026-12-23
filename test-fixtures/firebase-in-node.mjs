// @ts-check
/**
 * firebase-in-node.mjs — import this, then `await import()` the module under test (a static import is
 * linked before this runs), and an app module that reaches the Firebase SDK loads in Node: the SDK's web
 * addresses resolve to the browser suites' own stand-in (e2e-firebase-stub.js). For a test that wants a module's DATA, or a
 * rule that never calls Firebase. A test that drives a write mocks `firebase-client.js` and records what it is given.
 */
import { registerHooks } from 'node:module';

const STUB = new URL('./e2e-firebase-stub.js', import.meta.url).href;
/** @type {Record<string, unknown>} */ (/** @type {unknown} */ (globalThis)).window ??= Object.assign(globalThis, { addEventListener() {}, removeEventListener() {} });
registerHooks({ resolve: (what, context, next) => (what.startsWith('https://www.gstatic.com/firebasejs/') ? { url: STUB, format: 'module', shortCircuit: true } : next(what, context)) });
