// @ts-check
/**
 * Marylebone Roster — the one script the legacy addresses carry (owner decision).
 *
 * `link-designer.html`, `overtime.html` and `trains.html` are redirect stubs (`REDIRECT_PAGES` in
 * scripts/app-pages.mjs, which says why they stay). On Firebase Hosting a 301 answers them first. A meta refresh can
 * only go to a fixed address, so this carries the ?query and #fragment across, and REPLACES the history entry, so Back
 * does not land on the stub again.
 *
 * WHERE IT GOES: the stub's own `<link rel="canonical">`, which page-contract-parity holds to the meta refresh's
 * target, so no stub states its destination a third time.
 *
 * THE META REFRESH STAYS, for a browser running no script. It does not overtake this navigation: this script blocks the
 * parser, and a refresh waits for the page to finish loading. So this is a classic script, not a module.
 */
{
    const to = document.querySelector('link[rel="canonical"]')?.getAttribute('href');
    if (to) location.replace(to + location.search + location.hash);
}
