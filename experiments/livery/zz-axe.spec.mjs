import { test } from '../../e2e/fixtures.js';
import AxeBuilder from '@axe-core/playwright';
import { seedMemberSession } from '../../e2e/helpers.js';
test.use({ hasTouch: true, isMobile: true });
for (const mode of ['off', 'on']) test(`axe pay ${mode}`, async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.clock.setFixedTime(new Date('2026-11-07T09:00:00Z'));
  await seedMemberSession(page, 'G. Miller');
  await page.addInitScript(on => { localStorage.setItem('myb_pc_ns_migrated', '1'); localStorage.setItem('myb_pc_ytd_notice_2_shown', '1'); localStorage.setItem('myb_pc_gmiller_setup', '1'); if (on) localStorage.setItem('myb_satin_calendar', '1'); }, mode === 'on');
  await page.goto('/paycalc.html'); await page.waitForTimeout(2500);
  for (const id of ['settingsCard', 'payslipCard', 'hppCard', 'backPayCard']) await page.evaluate(i => document.querySelector(`#${i} .card-header-toggle`)?.click(), id);
  await page.waitForTimeout(600);
  const r = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa']).analyze();
  console.log('AXE', mode, r.violations.length, r.violations.map(v => `${v.id}: ${v.nodes.slice(0, 3).map(n => n.target.join(' ')).join(', ')}`).join(' || '));
});
