/**
 * firebase-sdk.d.ts — the Firebase SDK's types for the browser modules (the root jsconfig.json).
 *
 * The app imports the SDK from pinned gstatic URLs (firebase-client.js), which the checker cannot
 * follow, so each URL is declared here as the npm `firebase` package's module of the same name. The
 * version in the URL is a wildcard ON PURPOSE: this file names no version, so an SDK bump has nothing
 * here to miss. That the package IS the version the URLs load is dependency-pin-parity.test.mjs's rule.
 * A new SDK module imported by URL fails `npm run typecheck` until it has its line here.
 * No page loads this: `scripts/**` is outside Firebase Hosting, and the Pages mirror only publishes it with the rest.
 */
declare module 'https://www.gstatic.com/firebasejs/*/firebase-app.js' { export * from 'firebase/app'; }
declare module 'https://www.gstatic.com/firebasejs/*/firebase-auth.js' { export * from 'firebase/auth'; }
declare module 'https://www.gstatic.com/firebasejs/*/firebase-firestore.js' { export * from 'firebase/firestore'; }
declare module 'https://www.gstatic.com/firebasejs/*/firebase-storage.js' { export * from 'firebase/storage'; }
