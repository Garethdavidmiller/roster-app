// Print prototype's own runner: the app's config (dev server, Firebase stubs), pointed at this folder.
import base from '../../playwright.config.mjs';
const exe = { launchOptions: { executablePath: process.env.PRINT_CHROMIUM || '/opt/pw-browsers/chromium' } };
export default {
    ...base,
    testDir: '.',
    testMatch: '*.spec.mjs',
    workers: 1,
    timeout: 90_000,
    use: { ...base.use, ...exe },
    projects: [{ name: 'print', use: { ...base.projects[0].use, ...exe } }],
};
