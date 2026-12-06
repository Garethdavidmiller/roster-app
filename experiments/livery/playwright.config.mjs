// Livery's own runner: the app's Playwright config (its dev server, its stubs), pointed at this folder.
// On a machine whose Playwright cannot find its browser, set LIVERY_CHROMIUM to a Chromium binary.
import base from '../../playwright.config.mjs';
const exe = process.env.LIVERY_CHROMIUM ? { launchOptions: { executablePath: process.env.LIVERY_CHROMIUM } } : {};
export default {
    ...base,
    testDir: '.',
    testMatch: 'render.spec.mjs',
    use: { ...base.use, ...exe },
    projects: [{ name: 'livery', use: { ...base.projects[0].use, ...exe } }],
};
