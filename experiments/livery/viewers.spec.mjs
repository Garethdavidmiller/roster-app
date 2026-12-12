// THE REST OF THE POP-UPS, today's and Satin's: the sign-in card (the Calendar's front door, and the full-screen
// card a sub-page puts up), the Daily Huddle (read in the app, offered as a file, none yet, could not be read), the
// Circular and Newsletter viewer, and a notice's photo shown whole. Writes out/view-<scene>-<mode>.png.
// The documents are the e2e stub's (window.__E2E.huddleDoc, docsByQuery); the Huddle's words are made up for the
// picture and name nobody.
import { test } from '../../e2e/fixtures.js';
import { readFileSync, mkdirSync } from 'node:fs';
import { openSatinCalendar, satinPopupMarkup } from './satin-dress.mjs';
import { seedSession, suppressCalendarNotices, signInThroughOverlay } from '../../e2e/helpers.js';
import { forcePasswordSet, withOtherStaff } from '../../e2e/fixtures.js';
import { satinChecks } from './satin-checks.mjs';
const OUT = new URL('./out/', import.meta.url).pathname; mkdirSync(OUT, { recursive: true });
const read = f => readFileSync(new URL('./' + f, import.meta.url), 'utf8');
test.use({ deviceScaleFactor: 3, hasTouch: true, isMobile: true });

const PDF = d => `https://firebasestorage.googleapis.com/v0/b/myb-roster.appspot.com/o/${d}.pdf?alt=media&token=e2e`;
const HUDDLE_HTML = [
  '<h1>Daily Huddle — Wednesday 10 February</h1>',
  '<h2>Safety</h2><p>Platform 3’s ramp is under repair until Friday: walk customers needing assistance to platform 4. ',
  'Report any slip hazard on the concourse straight away.</p>',
  '<h2>Today’s service</h2><ul><li>The 09:27 to Birmingham Moor Street runs as six coaches.</li>',
  '<li>Engineering work tonight: the last two trains to Aylesbury are buses from Amersham.</li></ul>',
  '<h2>Cover</h2><table><tr><th>Shift</th><th>Gateline</th><th>Ticket office</th><th>Platforms</th></tr>',
  '<tr><td>Early</td><td>3</td><td>2</td><td>2</td></tr><tr><td>Late</td><td>3</td><td>2</td><td>2</td></tr>',
  '<tr><td>Night</td><td>1</td><td>—</td><td>1</td></tr></table>',
  '<h2>Retail</h2><p>The new railcard offer starts today. Ask every customer buying a return whether they hold one.</p>',
].join('');

/** The Calendar as somebody who has not signed in sees it, dressed for Satin (the masthead in two weights). */
async function openSignedOut(page, mode, path = '/') {
  await page.setViewportSize({ width: 375, height: Number(process.env.SATIN_VH || 812) });
  await page.clock.setFixedTime(new Date(2027, 1, 10, 9, 0));
  await suppressCalendarNotices(page);
  const admin = path.includes('admin');
  const css = admin ? ['../../design/satin/shared/cards.css', '../../design/satin/admin/screen.css', '../../design/satin/shared/overlays.css'] : ['../../design/satin/index/calendar.css', '../../design/satin/shared/overlays.css'];
  await page.route('**/__v.css', r => r.fulfill({ status: 200, contentType: 'text/css', body: css.map(read).join('\n') }));
  await page.goto(path); await page.waitForSelector('#loginCard, .role-card:not(.hidden)', { timeout: 15000 }); await page.waitForTimeout(900);
  if (mode === 'satin') await page.evaluate(isAdmin => new Promise(done => {
    const l = document.createElement('link'); l.rel = 'stylesheet'; l.href = '/__v.css'; l.onload = done; document.head.append(l);
    document.body.classList.add(isAdmin ? 'satinadmin' : 'satinpage');
    const h1 = document.querySelector(isAdmin ? '.app-header h1' : '.header h1');
    if (h1 && isAdmin) h1.innerHTML = '<span class="sp-w1">Marylebone</span><span class="sp-w2">Roster</span>';
    else if (h1) { const icon = h1.querySelector('img'); h1.replaceChildren(icon, Object.assign(document.createElement('span'), { className: 'sp-brand',
      innerHTML: '<span class="sp-name"><span class="sp-w1">Marylebone</span><span class="sp-w2">Roster</span></span>' })); }
  }), admin);
  await page.waitForTimeout(400);
}
const opened = async (page, mode, seed) => {
  if (seed) await page.addInitScript(seed);
  await openSatinCalendar(page, { mode: mode === 'satin' ? 'satinsub' : 'current', CSS: read('../../design/satin/index/calendar.css') });
};
/** The DOM a build would write for Satin: the app's name in two weights; a document's emoji as its TILE, leading the
 *  head; and the issue's date as the head's quiet line, from the record the viewer already holds (the stub's here). */
const DATES = { 'huddle-read': 'Wednesday 10 February 2027', 'huddle-file': 'Wednesday 10 February 2027',
  circular: '8 February 2027', newsletter: '1 February 2027' };
async function satinViewerMarkup(page, scene) {
  await page.evaluate(date => {
    // Sign in is a section of the page: its title, as Admin's sections have (the masthead names the app and the page).
    // THE DOOR'S HEAD, as a build writes it: the page's tile, the title, the page's name as the quiet line; a card that
    // is not about a page (setting a password) takes its step's tile. And the Calendar's own words, as Admin has
    // (PROPOSED WORDS — `about` on the Calendar's initLoginOverlay; the owner has not yet seen them).
    const onAdmin = document.body.classList.contains('satinadmin');
    const pageTile = (emoji, page) => { const t = Object.assign(document.createElement('span'), { className: 'sp-ptile', textContent: emoji });
      t.dataset.page = page; t.setAttribute('aria-hidden', 'true'); return t; };
    const doorHead = (card, tileEl, titleEl, lineEl) => { if (!card || card.querySelector('.sp-door-head')) return;
      const h = Object.assign(document.createElement('div'), { className: 'sp-door-head' });
      card.prepend(h); h.append(tileEl, titleEl); if (lineEl) h.append(lineEl); };
    const make = (tag, cls, text) => Object.assign(document.createElement(tag), { className: cls, textContent: text });
    const pg = onAdmin ? ['📝', 'admin', 'Admin'] : ['📅', 'calendar', 'Calendar'];
    const login = document.getElementById('loginCard');
    if (login && !login.querySelector('.sp-door-head')) {
      doorHead(login, pageTile(pg[0], pg[1]), make('h2', 'sp-door-title', 'Sign in'), make('div', 'sp-door-line', pg[2]));
      if (!onAdmin && !login.querySelector('.login-about')) {
        const about = make('div', 'login-about', '');
        about.append(make('p', 'login-about-line', 'Your shifts, rest days and leave for any month, and who you’re on with each day.'));
        login.querySelector('.sp-door-head').after(about);
        const foot = make('p', 'login-help login-footnote', 'On a shared screen, sign out from the menu when you finish.');
        login.append(foot);
      }
    }
    const again = document.querySelector('.cal-lock-card');
    if (again) doorHead(again, pageTile('📅', 'calendar'), make('h2', 'sp-door-title', 'Sign in'), again.querySelector('.login-subtitle'));
    const pwf = document.getElementById('pwForceContent');
    if (pwf) doorHead(pwf, pageTile('🔒', 'step'), pwf.querySelector('.login-app-name'), null);
    const role = document.querySelector('.role-card:not(.hidden)');
    if (role) doorHead(role, pageTile(role.querySelector('.role-card-icon')?.textContent.trim() || '📝', 'admin'), role.querySelector('.role-card-title'), null);
    const tile = glyph => { const t = Object.assign(document.createElement('span'), { className: 'sp-ptile', textContent: glyph });
      t.dataset.page = 'doc'; t.setAttribute('aria-hidden', 'true'); return t; };
    const dateLine = () => Object.assign(document.createElement('span'), { className: 'sp-docdate', textContent: date });
    const head = document.getElementById('huddleViewerHeader'), title = document.getElementById('huddleViewerTitle');
    if (head && !head.querySelector('.sp-ptile')) {
      const em = title.querySelector('[aria-hidden]'); head.prepend(tile(em.textContent.trim())); em.remove(); title.textContent = title.textContent.trim();
      if (date) title.after(dateLine());
    }
    const dt = document.getElementById('docViewerTitle');
    if (dt && dt.textContent.trim() && !dt.querySelector('.sp-ptile')) {
      const em = dt.querySelector('[aria-hidden]'); const glyph = em?.textContent.trim() || '📄'; em?.remove();
      const words = Object.assign(document.createElement('span'), { textContent: dt.textContent.trim() });
      dt.replaceChildren(tile(glyph), words); if (date) dt.append(dateLine());
    }
  }, DATES[scene] || '');
}
const pickName = async p => {
  await p.selectOption('#loginGrade', { index: 1 }); await p.waitForTimeout(150);
  await p.selectOption('#loginName', { label: 'G. Miller' }).catch(() => p.selectOption('#loginName', { index: 1 }));
};

const SCENES = {
  'signin-calendar': { out: 'cal' },
  'signin-page':     { out: 'admin' },
  'signin-filled':   { out: 'admin', act: async p => { await pickName(p); await p.fill('#loginPassword', 'miller'); } },
  'signin-error':    { out: 'admin', seed: () => { /** @type {any} */ (window).__E2E = { ...(/** @type {any} */ (window).__E2E || {}), failSignIn: true, failSignInCode: 'auth/invalid-credential' }; },
                       act: async p => { await pickName(p); await p.fill('#loginPassword', 'wrong'); await p.click('#loginSubmit'); await p.waitForTimeout(900); } },
  'signin-again':    { act: async p => { await p.evaluate(async () => { (await import('./calendar-access.js')).handleAccessLost(); }); await p.waitForSelector('#calLockWho'); } },
  'set-password':    { out: 'admin', pre: forcePasswordSet, act: async p => { await signInThroughOverlay(p, 'G. Miller'); await p.waitForSelector('#pwForceOverlay.visible, #pwForceOverlay:not([hidden])'); } },
  'not-for-you':     { out: 'admin', role: true, pre: async p => { await withOtherStaff(p, 'Z. Example'); await seedSession(p, 'Z. Example'); } },
  'huddle-read':     { seed: () => { /** @type {any} */ (window).__E2E = { ...(/** @type {any} */ (window).__E2E || {}), authUser: true,
                         huddleDoc: { date: '2027-02-10', fileType: 'docx', storageUrl: 'https://firebasestorage.googleapis.com/v0/b/myb-roster.appspot.com/o/h.docx?alt=media&token=e2e', htmlContent: window.__HUDDLE } }; },
                       html: true, act: p => p.evaluate(() => { location.hash = '#huddle'; }) },
  'huddle-file':     { seed: () => { /** @type {any} */ (window).__E2E = { ...(/** @type {any} */ (window).__E2E || {}), authUser: true,
                         huddleDoc: { date: '2027-02-10', fileType: 'pdf', storageUrl: 'https://firebasestorage.googleapis.com/v0/b/myb-roster.appspot.com/o/h.pdf?alt=media&token=e2e' } }; },
                       act: p => p.evaluate(() => { location.hash = '#huddle'; }) },
  'huddle-none':     { seed: () => { /** @type {any} */ (window).__E2E = { ...(/** @type {any} */ (window).__E2E || {}), authUser: true, huddleEmpty: true }; },
                       act: p => p.evaluate(() => { location.hash = '#huddle'; }) },
  'huddle-error':    { seed: () => { /** @type {any} */ (window).__E2E = { ...(/** @type {any} */ (window).__E2E || {}), authUser: true, huddleError: true }; },
                       act: p => p.evaluate(() => { location.hash = '#huddle'; }) },
  'circular':        { seed: u => { const w = /** @type {any} */ (window); w.__E2E = { ...(w.__E2E || {}), authUser: true,
                         docsByQuery: { circulars: [{ id: '2027-02-08', date: '2027-02-08', fileType: 'pdf', storageUrl: u }] } }; }, arg: PDF('circulars%2F2027-02-08'),
                       act: p => p.evaluate(() => { location.hash = '#circular'; }) },
  'newsletter':      { seed: u => { const w = /** @type {any} */ (window); w.__E2E = { ...(w.__E2E || {}), authUser: true,
                         docsByQuery: { newsletters: [{ id: '2027-02-01', date: '2027-02-01', fileType: 'pdf', storageUrl: u }] } }; }, arg: PDF('newsletters%2F2027-02-01'),
                       act: p => p.evaluate(() => { location.hash = '#newsletter'; }) },
  'doc-none':        { seed: () => { const w = /** @type {any} */ (window); w.__E2E = { ...(w.__E2E || {}), authUser: true, docsByQuery: { circulars: [] } }; },
                       act: p => p.evaluate(() => { location.hash = '#circular'; }) },
  'photo':           { act: async p => {
                         await p.evaluate(() => { const o = document.getElementById('historyNoticeLb'); o.classList.add('visible'); requestAnimationFrame(() => o.classList.add('open')); });
                         await p.waitForTimeout(600); await p.locator('#historyNoticeContent .notice-photo-open').click(); } },
};

for (const [scene, s] of Object.entries(SCENES)) for (const mode of ['current', 'satin']) test(`view ${scene} ${mode}`, async ({ page }) => {
  if (s.html) await page.addInitScript(h => { /** @type {any} */ (window).__HUDDLE = h; }, HUDDLE_HTML);
  if (s.pre) await s.pre(page);
  if (s.out) {
    if (s.seed) await page.addInitScript(s.seed);
    await openSignedOut(page, mode, s.out === 'admin' ? '/admin.html' : '/');
  } else {
    if (s.seed) await page.addInitScript(s.seed, s.arg);
    await opened(page, mode);
  }
  if (mode === 'satin') { await satinViewerMarkup(page, scene); if (!s.out) await satinPopupMarkup(page); }
  if (s.act) await s.act(page);
  await page.waitForTimeout(1200);
  if (mode === 'satin') await satinViewerMarkup(page, scene);
  await page.screenshot({ path: `${OUT}view-${scene}-${mode}.png` });
  if (process.env.VIEW_DUMP) console.log('DUMP', scene, await page.evaluate(q => document.querySelector(q)?.outerHTML.replace(/\s+/g, ' ').slice(0, 3000), process.env.VIEW_DUMP));
  await satinChecks(page, `${mode}-view-${scene}`);
});
