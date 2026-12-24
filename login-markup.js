// @ts-check
/**
 * login-markup.js — the sign-in card's markup, and nothing else: no imports, no DOM, no state. Its own module so the
 * unit suites can draw the REAL card (test/fake-dom.mjs), which cannot drift from what login-overlay.js mounts.
 */

/**
 * Label for the reset-request control, restored after every send. MARKUP, not text: each clause is one span, so the
 * line can only break BETWEEN them. No interpolation, so writing it as HTML carries nothing from outside.
 */
export const RESET_BTN_LABEL = '<span class="login-reset-clause">Can’t get in?</span> '
    + '<span class="login-reset-clause">Ask the admin to reset your password</span>';

/**
 * The overlay markup. The caller's own words (`alternative`, `about`, the notice) are filled in with textContent,
 * never interpolated. EVERY card carries the notice line (WHY the card is up), empty unless there is one.
 * @param {string} pageLabel  the subtitle: "Admin" → "Admin · Sign in"
 * @param {{ label: string, hint?: string, lead?: boolean }|null} alternative  a button in place of the back link;
 *   with `lead` it is drawn first, under the notice, and the link stays at the foot
 * @param {import('./login-overlay.js').LoginAbout|null} about
 * @param {boolean} [showBackLink]  false on the Calendar's own front door, where the link only reloads the card.
 *   Still drawn, `hidden`: the Calendar reads the busy class it wears in flight (`signInInFlight`).
 */
export function overlayHtml(pageLabel, alternative, about, showBackLink = true) {
    return `
    <div id="loginCard">
        <img src="icon-v2-192.png" alt="Marylebone Roster">
        <div class="login-app-name">Marylebone Roster</div>
        <div class="login-subtitle" id="loginSubtitle">${pageLabel} · Sign in</div>
        ${about ? '<div class="login-about" id="loginAbout"></div>' : ''}
        <p class="login-hint login-notice" id="loginNotice" role="status"></p>
        ${alternative?.lead ? '<button type="button" class="login-lead" id="loginAlternative"></button>' : ''}
        <!-- A REAL FORM, for the password manager. With no <form> and no username
             field, Safari, Chrome and Android saved the password with no account attached — so it
             was offered on nobody's name. The username is the member's roster name, set from the
             name picker; the form never submits anywhere (the submit handler prevents it) and is
             display:contents, so the card's layout cannot tell it is there. -->
        <form id="loginForm" class="login-form" action="#" method="post" novalidate>
        <input type="text" id="loginUsername" name="username" class="visually-hidden" autocomplete="username" tabindex="-1" aria-hidden="true" readonly>
        <div class="login-field">
            <label for="loginGrade">Grade</label>
            <select id="loginGrade"><option value="" disabled hidden selected>— Select grade —</option></select>
        </div>
        <div class="login-field">
            <label for="loginName">Your name</label>
            <select id="loginName" disabled><option value="">— Select grade first —</option></select>
        </div>
        <div class="login-field">
            <label for="loginPassword">Password</label>
            <div class="login-pw-wrap">
                <input type="password" id="loginPassword" autocomplete="current-password" autocapitalize="off" autocorrect="off" spellcheck="false" enterkeyhint="go" aria-describedby="loginPwHint">
                <button type="button" id="loginPwToggle" class="login-pw-toggle" aria-label="Show password">Show</button>
            </div>
            <div id="loginPwHint" class="login-hint">Your surname in lowercase — or the password you’ve set yourself.</div>
        </div>
        <div aria-live="polite"><div id="loginError" class="login-error"></div></div>
        <button type="submit" id="loginSubmit">Sign in →</button>
        </form>
        <div aria-live="polite"><div id="loginStatus" class="login-status"></div></div>
        <!-- Reset request (AUTH_AND_SESSIONS.md → "The reset-request queue"). ALWAYS VISIBLE since v20.48, and
             BELOW the primary action where a "forgot password" is looked for. It was revealed only
             after two credential failures (v18.93–94), which had the shape of a good idea — don't
             offer a reset to someone who merely mistyped — but got the user wrong: the member who
             KNOWS they have forgotten had to fail twice on purpose to be given the mechanism, and
             until then the card's only advice was the inert "Trouble signing in? Ask the admin",
             which named the remedy without providing it. That footer is gone; this replaces it.
             Filing a request RESETS NOTHING — it records a row and notifies the admin, who decides —
             so a spurious one costs a row the admin clears, while a missing one costs a member their
             access. Those are not the same size of mistake. The repeat throttle and the member-name
             doc id (so the queue can never exceed the roster) are what make the open door safe. -->
        <button type="button" id="loginResetRequest" class="login-reset-request">${RESET_BTN_LABEL}</button>
        <div aria-live="polite"><div id="loginResetStatus" class="login-receipt"></div></div>
        ${alternative && !alternative.lead
            ? `<button type="button" class="login-back" id="loginAlternative"></button>` +
              (alternative.hint ? `<p class="login-help" id="loginAlternativeHint"></p>` : '')
            : `<a href="./" class="login-back"${showBackLink ? '' : ' hidden'}>← Back to calendar</a>`}
        ${about?.footnote ? '<p class="login-help login-footnote" id="loginFootnote"></p>' : ''}
    </div>`;
}
