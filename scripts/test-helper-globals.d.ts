// The page globals the shared test helpers write from inside a `page.addInitScript` or `page.evaluate` callback,
// for the test-helper type-check (scripts/jsconfig.helpers.json) alone; read only by the type-checker. Those
// callbacks run IN THE PAGE, so they are checked against the DOM, and these are the names the suite adds to it.

interface Window {
    /**
     * The e2e Firebase stub's knobs (test-fixtures/e2e-firebase-stub.js documents each beside the export that
     * reads it). Unknown here because the helpers only write them: the stub is what reads them.
     */
    __E2E?: Record<string, unknown>;
}
