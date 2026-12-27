// @ts-check
/**
 * operations-boot.js — starts operations.html (AUTH_AND_SESSIONS.md → "The page shell"). The CSP blocks an inline module
 * script, and the call stays OUT of operations-app.js so a test can import `init` without running it. No logic here.
 */
import { init } from './operations-app.js';

init();
