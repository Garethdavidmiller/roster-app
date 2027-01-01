// @ts-check
/**
 * login-markup.js — the sign-in card's markup, and nothing else: no DOM, no state, one constant imported. Its own module so the
 * unit suites can draw the REAL card (test/fake-dom.mjs), which cannot drift from what login-overlay.js mounts.
 */
import { MIN_PASSWORD_LENGTH } from './auth-identity.js';

/**
 * Label for the reset-request control, restored after every send. MARKUP, not text: each clause is one span, so the
 * line can only break BETWEEN them. No interpolation, so writing it as HTML carries nothing from outside.
 */
export const RESET_BTN_LABEL = '<span class="login-reset-clause">Can’t get in?</span> '
    + '<span class="login-reset-clause">Ask the admin to reset your password</span>';
/** What somebody holding a one-time code selects. The admin's pop-up quotes it (operations-code.js). */
export const HAVE_CODE_LABEL = 'I have a code from the admin';

/**
 * The overlay markup. The caller's own words (`alternative`, `about`, the notice) are filled in with textContent,
 * never interpolated. EVERY card carries the notice line (WHY the card is up), empty unless there is one.
 * @param {string} pageLabel  the subtitle: "Admin" → "Admin · Sign in"
 * @param {{ label: string, hint?: string, lead?: boolean }|null} alternative  a button in place of the back link;
 *   with `lead` it is drawn first, under the notice, and the link stays at the foot
 * @param {import('./login-overlay.js').LoginAbout|null} about
 * @param {boolean} [showBackLink]  false on the Calendar's own front door, where the link only reloads the card.
 *   Still drawn, `hidden`: the Calendar reads the busy class it wears in flight (`signInInFlight`).
 *
 * No comment goes in the markup itself: inside the string it would be downloaded and drawn on every sign-in.
 *   · A REAL FORM, for the password manager: with no <form> and no username field, a saved password was filed under
 *     nobody. The username is the member's roster name, set from the name picker; the form never submits anywhere, and
 *     is `display: contents`, so the layout cannot tell it is there.
 *   · THE RESET REQUEST IS ALWAYS THERE, below the sign-in button, never only after failures: somebody who KNOWS they
 *     have forgotten would have to fail on purpose to be offered it. It resets nothing: it records a request and tells
 *     the admin, who decides (AUTH_AND_SESSIONS.md → "The reset-request queue").
 *   · A CODE HAS A FORM OF ITS OWN (login-code.js), with its own username: a password manager files a NEW password under
 *     the username in the same form. The card shows one form's boxes at a time (`data-mode`, shared-login.css), under the
 *     one pair of pickers.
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
        <form id="loginForm" class="login-form" action="#" method="post" novalidate>
        <input type="text" id="loginUsername" name="username" class="visually-hidden" autocomplete="username" tabindex="-1" aria-hidden="true" readonly>
        <div class="login-field">
            <label for="loginGrade">Grade</label>
            <select autocomplete="off" id="loginGrade"><option value="" disabled hidden selected>Choose your grade</option></select>
        </div>
        <div class="login-field">
            <label for="loginName">Your name</label>
            <select autocomplete="off" id="loginName" disabled><option value="">Choose your grade first</option></select>
        </div>
        <div class="login-field login-pw-field">
            <label for="loginPassword">Password</label>
            <div class="login-pw-wrap">
                <input type="password" id="loginPassword" autocomplete="current-password" autocapitalize="off" autocorrect="off" spellcheck="false" enterkeyhint="go" aria-describedby="loginPwHint">
                <button type="button" id="loginPwToggle" class="login-pw-toggle" aria-label="Show password">Show</button>
            </div>
            <div id="loginPwHint" class="login-hint">Your surname in lowercase — or the password you’ve set yourself.</div>
        </div>
        <div aria-live="polite"><div id="loginError" class="login-error"></div></div>
        <button type="submit" id="loginSubmit">Sign in <span aria-hidden="true">→</span></button>
        </form>
        <form id="loginCodeForm" class="login-form" action="#" method="post" novalidate>
        <input type="text" id="loginCodeUsername" name="username" class="visually-hidden" autocomplete="username" tabindex="-1" aria-hidden="true" readonly>
        <div class="login-field">
            <label for="loginCode">Your code</label>
            <input type="text" id="loginCode" autocomplete="one-time-code" autocapitalize="characters" autocorrect="off" spellcheck="false" enterkeyhint="next" maxlength="24" aria-describedby="loginCodeHint">
            <div id="loginCodeHint" class="login-hint">Ten letters and numbers, like <span>J7KM-42PX-QT</span>.</div>
        </div>
        <div class="login-field">
            <label for="loginNewPw">New password</label>
            <div class="login-pw-wrap">
                <input type="password" id="loginNewPw" autocomplete="new-password" autocapitalize="off" autocorrect="off" spellcheck="false" enterkeyhint="next" aria-describedby="loginNewPwHint">
                <button type="button" id="loginNewPwToggle" class="login-pw-toggle" aria-label="Show passwords">Show</button>
            </div>
            <div id="loginNewPwHint" class="login-hint">At least ${MIN_PASSWORD_LENGTH} characters, and not your surname — even with numbers added.</div>
        </div>
        <div class="login-field">
            <label for="loginConfirmPw">Confirm new password</label>
            <input type="password" id="loginConfirmPw" autocomplete="new-password" autocapitalize="off" autocorrect="off" spellcheck="false" enterkeyhint="go">
        </div>
        <div aria-live="polite"><div id="loginCodeError" class="login-error"></div></div>
        <button type="submit" id="loginCodeSubmit">Set password and sign in <span aria-hidden="true">→</span></button>
        </form>
        <div aria-live="polite"><div id="loginStatus" class="login-status"></div></div>
        <button type="button" id="loginResetRequest" class="login-reset-request">${RESET_BTN_LABEL}</button>
        <div aria-live="polite"><div id="loginResetStatus" class="login-receipt"></div></div>
        <button type="button" id="loginUseCode" class="pwf-escape">${HAVE_CODE_LABEL}</button>
        <button type="button" id="loginUsePassword" class="pwf-escape">Sign in with a password instead</button>
        ${alternative && !alternative.lead
            ? `<button type="button" class="login-back" id="loginAlternative"></button>` +
              (alternative.hint ? `<p class="login-help" id="loginAlternativeHint"></p>` : '')
            : `<a href="./" class="login-back"${showBackLink ? '' : ' hidden'}><span aria-hidden="true">←</span> Back to calendar</a>`}
        ${about?.footnote ? '<p class="login-help login-footnote" id="loginFootnote"></p>' : ''}
    </div>`;
}
