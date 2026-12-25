// @ts-check
/**
 * THE NOTICE PHOTOGRAPHS — `npm run notice:photos` (owner, 20 Dec 2026).
 *
 * Every notice card the app can show, photographed at phone size, so a change to a notice's words or layout is LOOKED
 * AT before it ships. Its reason: on 20 Dec 2026 a re-worded notice passed every test and still went live looking
 * messy (a title that said the body twice, three bold runs, a menu route broken across two lines) — the tests check
 * what a notice SAYS, and nothing looked at how it READS. The owner found it on a phone.
 *
 * Kept in e2e/, like the signed-in lane's config, so it is never served.
 *
 * Not a test lane: it asserts that every card was found and photographed, nothing about how one looks. The pictures
 * and a contact sheet (`e2e/notice-photos/index.html`, gitignored) are for a person. The cards are found in the pages
 * themselves (e2e/notice-photos.spec.js), so a new notice joins without anybody listing it here.
 */
import { defineConfig, devices } from '@playwright/test';
import { devServer, timezoneId } from './dev-server.mjs';

const DEV = devServer(4001);

export default defineConfig({
    testDir: '.',
    testMatch: ['notice-photos.spec.js'],
    outputDir: '../test-results/notice-photos',
    timeout: 120_000,
    expect: { timeout: 15_000 },
    workers: 1,
    retries: 0,
    forbidOnly: !!process.env.CI,
    reporter: 'list',
    use: {
        baseURL: DEV.baseURL,
        timezoneId,
        serviceWorkers: 'block',
        trace: 'off',
    },
    // A phone, at the width the owner reads on, photographed at twice the pixels so the words are sharp.
    projects: [{ name: 'phone', use: { ...devices['Pixel 5'], viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 } }],
    webServer: DEV.webServer,
    globalSetup: DEV.globalSetup,   // a reused server must prove it serves this checkout (e2e/server-identity.mjs)
});
