// @ts-check
/**
 * settings-boot.js — 2-line bootstrap for settings.html (AUTH_AND_SESSIONS.md → "The page shell").
 *
 * CSP `script-src 'self'` blocks inline module scripts, so the page cannot call
 * `init()` inline — it loads this tiny module instead, which keeps the coordinator
 * importable without it running. Do not add logic here.
 */
import { init } from './settings-app.js';

init();
