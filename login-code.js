// @ts-check
/**
 * login-code.js — signing in with a ONE-TIME CODE on the sign-in card: the code the admin gave, and the member's own new
 * password (`redeemRecoveryCode`; AUTH_AND_SESSIONS.md 27).
 *
 * Owns: the card's second face (`data-mode="code"`; its fields are login-markup.js's and what hides is CSS's, so nothing
 * here has to put back a control another part of the card manages), what it checks and says, and the call.
 * Does NOT own: signing in. A code signs nobody in. Once the password is set the card's ordinary attempt runs with it
 * (`signIn`), so everything after a password — the session, the set-a-password step, opening the page — has one path.
 *
 * ── AN ANSWER THAT NEVER CAME MAY STILL HAVE SET THE PASSWORD ──
 * And the code with it, which works once: pressed again, the server says the code did not work. So the card remembers
 * whom and which password it could not vouch for, and on that refusal signs in with it before believing it. ONLY A
 * PASSWORD FIREBASE REFUSES settles that: no signal, or too many tries, leaves it as unknown as before.
 */
import { validateNewPassword, newPasswordProblemField } from './auth-identity.js';
import { serverAnswer } from './fetch-timeout.js';
import { markFault, setArrowLabel } from './status-text.js';
import { focusStillWith } from './two-tap.js';

const NOT_WHOLE = 'That isn’t a whole code. It has ten letters and numbers, like J7KM-42PX-QT.';

/**
 * Why what was typed cannot be a code, or ''. Its length alone: the server reads it (recovery-code-rules.js), forgiving
 * case, spaces, dashes, and O for 0.
 * @param {string} typed
 */
export function codeProblem(typed) {
    const marks = typed.replace(/[^a-z0-9]/gi, '');
    return !marks ? 'Enter the code the admin gave you.' : marks.length !== 10 ? NOT_WHOLE : '';
}

/** Nobody knows yet whether the password was set. @param {string} first what to do before trying again */
const unknown = (first) => `We couldn’t confirm whether your password changed. ${first}, then select the button again. If you come back later, try your new password first.`;

/**
 * What the card says when a code was not accepted, which box it is about, and whether the password may have been set all
 * the same (`unsure`, header).
 * @param {unknown} err  what `redeemRecoveryCode` threw
 * @returns {{ line: string, at: 'code'|'new'|null, reason: string, unsure: boolean }}
 */
export function codeRefusal(err) {
    const answer = serverAnswer(err);
    let reason = '', said = '';
    try { const b = JSON.parse(answer?.body ?? ''); reason = String(b?.reason ?? ''); said = String(b?.error ?? ''); } catch { /* no answer of the endpoint's own */ }
    /** @param {string} line @param {'code'|'new'|null} [at] @param {boolean} [unsure] */
    const is = (line, at = null, unsure = false) => ({ line, at, reason, unsure });
    switch (reason) {
        case 'code':     return is('That code didn’t work, so check it letter by letter. A code works once, lasts a day, and stops after five wrong tries. If you need another, ask the admin below.', 'code');
        case 'shape':    return is(NOT_WHOLE, 'code');
        case 'password': return is(`${said.replace(/\.$/, '')}.`, 'new');
        case 'account':  return is('Your account can’t be used just now, and your password hasn’t changed. Ask the admin.');
        case 'spent':    return is('Your password hasn’t changed, and that code is now used up. Ask the admin below for another.', 'code');
        case 'trouble':  return is('Something went wrong and your password hasn’t changed. Try again.');
        case 'closed':   return is('Codes can’t be used at the moment. Ask the admin directly.');
    }
    if (answer?.status === 404) return is('Your name isn’t on the app’s list for codes yet. Ask the admin directly.');
    return is(unknown('Check your connection'), null, true);
}

/**
 * Wire the card's code face.
 * @param {{
 *   overlay: HTMLElement,
 *   person: () => { grade: string, name: string },
 *   triggers: { grade: () => HTMLElement|null, name: () => HTMLElement|null },
 *   busy: () => boolean,
 *   hold: (on: boolean) => void,
 *   say: (line: string) => void,
 *   offerAsk: () => void,
 *   signIn: (name: string, password: string, sure: boolean) => Promise<string>,
 *   redeem?: (name: string, code: string, password: string) => Promise<unknown>,
 * }} deps  `busy`: something of the card's is in flight · `hold`: keep the person and the ways out still while this is ·
 *   `offerAsk`: the card's "Ask the admin" as new, for a code that is no use · `signIn`: the card's ordinary attempt, `sure`
 *   when the server said the password is set, answering '' once it opened the page, else the failure's kind (login-core.js)
 */
export function wireCodeMode({ overlay, person, triggers, busy, hold, say, offerAsk, signIn, redeem }) {
    // Typed as an input: the card, its form and its buttons are asked for nothing an input lacks.
    const byId = (/** @type {string} */ id) => /** @type {HTMLInputElement} */ (overlay.querySelector(`#${id}`));
    const card = byId('loginCard'), codeBox = byId('loginCode'), newBox = byId('loginNewPw'), confirmBox = byId('loginConfirmPw');
    const username = byId('loginCodeUsername'), errorEl = byId('loginCodeError'), submit = byId('loginCodeSubmit'), toggle = byId('loginNewPwToggle');
    const SUBMIT = submit.textContent;
    /** The person whose code and password are in the boxes. */
    let _for = '';
    /** An attempt whose outcome nobody knows (header). @type {{ name: string, password: string }|null} */
    let _unsure = null;

    const isOpen = () => card.dataset.mode === 'code';
    /** The three this face has, and the two pickers above them. */
    const boxes = () => [triggers.grade(), triggers.name(), codeBox, newBox, confirmBox];

    /** @param {string} [line] @param {HTMLElement|null} [at] */
    function showError(line = '', at = null) {
        errorEl.textContent = line;
        errorEl.classList.toggle('visible', !!line);
        delete card.dataset.ask;
        markFault(boxes(), 'loginCodeError', at);
    }
    /** What the server said of the code, over the box it is about; and the way to another code, where only that will do. @param {ReturnType<typeof codeRefusal>} refused */
    function showRefusal({ line, at, reason }) {
        const box = at === 'code' ? codeBox : at === 'new' ? newBox : null;
        showError(line, box);
        if (reason === 'code' || reason === 'spent') { offerAsk(); card.dataset.ask = ''; }
        return box;
    }
    /** @param {boolean} shown */
    function setShown(shown) {
        newBox.type = confirmBox.type = shown ? 'text' : 'password';
        toggle.textContent = shown ? 'Hide' : 'Show';
        toggle.setAttribute('aria-label', shown ? 'Hide passwords' : 'Show passwords');
    }
    function clear() {
        codeBox.value = newBox.value = confirmBox.value = '';
        setShown(false);
        showError();
    }
    function title(/** @type {string} */ words) {
        const t = card.querySelector('.sp-door-title');   // page-shell.js's, built once the card is on the page
        if (t) t.textContent = words;
    }
    /** The first box still to fill, so a keyboard lands where the eye does. */
    function focusFirst() {
        const { grade, name } = person();
        (!grade ? triggers.grade() : !name ? triggers.name() : codeBox)?.focus();
    }
    function open() {
        if (busy()) return;
        _for = person().name;
        card.dataset.mode = 'code';
        title('Sign in with your code');
        focusFirst();
        card.querySelector('.sp-door-head')?.scrollIntoView?.({ block: 'nearest' });   // the way in is at the card's foot: show what it became
    }
    function leave() {
        if (busy()) return;
        close();
        byId('loginUseCode').focus();
    }
    function close() {
        // Hidden, a box keeps the focus until the page next draws, which `focusStillWith` would read as moved on.
        const at = /** @type {HTMLElement|null} */ (document.activeElement);
        if (at && byId('loginCodeForm').contains(at)) at.blur();
        delete card.dataset.mode;
        title('Sign in');
        clear();
    }

    /** What still has to be put right before anything is sent, and the box it is about. @returns {[string, HTMLElement|null]|null} */
    function problem() {
        const { grade, name } = person();
        if (!grade) return ['Choose your grade first.', triggers.grade()];
        if (!name) return ['Choose your name first.', triggers.name()];
        const wrong = codeProblem(codeBox.value);
        if (wrong) return [wrong, codeBox];
        const next = newBox.value.trim(), confirm = confirmBox.value.trim();   // as they are judged and sent
        const weak = validateNewPassword(name, next, confirm);
        return weak ? [weak, newPasswordProblemField(next, confirm) === 'confirm' ? confirmBox : newBox] : null;
    }

    /**
     * Send the code, with the card held still. @param {string} name @param {string} code @param {string} password
     * @returns {Promise<ReturnType<typeof codeRefusal>|null>}  null once the password is set
     */
    async function ask(name, code, password) {
        hold(true);
        submit.disabled = true;
        submit.textContent = 'Checking your code…';
        const slow = setTimeout(() => say('Still checking — this can take a few seconds.'), 4000);
        try {
            let call = redeem;
            try { call ??= (await import('./firebase-client.js')).redeemRecoveryCode; }
            catch (e) {
                console.warn('[Login] the code could not be sent:', e);
                return { line: 'Couldn’t send your code, so nothing has changed. Check your connection and try again.', at: null, reason: 'unsent', unsure: false };
            }
            await call(name, code, password);
            return null;
        } catch (e) {
            console.warn('[Login] the code was not accepted:', e);
            return codeRefusal(e);
        } finally {
            clearTimeout(slow);
            say('');
            submit.disabled = false;
            setArrowLabel(submit, SUBMIT);
            hold(false);
        }
    }

    /** Is the card still up, and still this person's? If not, an answer is not theirs to read. @param {string} name */
    const theirs = (name) => overlay.isConnected && person().name === name;

    async function send() {
        if (busy()) return;
        const { name } = person();
        const code = codeBox.value, password = newBox.value.trim();
        username.value = name;   // for the password manager: whose new password this is
        const stop = problem();
        showError(stop?.[0], stop?.[1]);
        if (stop) { stop[1]?.focus(); return; }
        const hadFocus = document.activeElement === submit;   // a disabled button lets go of the keyboard
        const refused = await ask(name, code, password);
        const mayBeSet = _unsure?.name === name && _unsure.password === password;
        // Noted whoever is in the card now, and kept through every refusal: none of them says what became of it.
        if (refused?.unsure) _unsure = { name, password }; else if (!refused) _unsure = null;
        // Another person is in the card, or it has gone: this answer is not theirs to read, nor its password theirs to use.
        if (!theirs(name) || !isOpen()) return;
        if (refused && !(mayBeSet && refused.reason === 'code')) {
            const box = showRefusal(refused);
            if (box) box.focus();
            else if (hadFocus && focusStillWith(submit)) submit.focus();
            return;
        }
        close();
        const failed = await signIn(name, password, !refused);
        // 'storage': the password opened the account, and this device could not keep it.
        if (!failed || failed === 'storage' || !refused || !theirs(name) || busy()) return;
        open();
        codeBox.value = code; newBox.value = confirmBox.value = password;
        if (failed === 'credential') { _unsure = null; showRefusal(refused); return; }   // the code really was wrong
        showError(unknown(failed === 'timeout' || failed === 'transient' ? 'Check your connection' : 'Wait a few minutes'));
        submit.focus();
    }

    byId('loginUseCode').addEventListener('click', open);
    byId('loginUsePassword').addEventListener('click', leave);
    toggle.addEventListener('click', () => { setShown(newBox.type === 'password'); newBox.focus(); });
    byId('loginCodeForm').addEventListener('submit', (/** @type {Event} */ e) => { e.preventDefault(); void send(); });
    // The return key does what the keyboard labels it: Next moves on, Go sends. Never the Enter that accepts a suggestion.
    byId('loginCodeForm').addEventListener('keydown', (/** @type {KeyboardEvent} */ e) => {
        const next = e.target === codeBox ? newBox : e.target === newBox ? confirmBox : null;
        if (e.key !== 'Enter' || e.isComposing || !next) return;
        e.preventDefault();
        next.focus();
    });

    return {
        isOpen, leave,
        /** The box a tap on a name should put the keyboard on, in this face. @returns {HTMLElement|null} */
        firstBox: () => (isOpen() ? codeBox : null),
        /** Somebody else is in the card: nothing of the last person's may stay. A first choice wipes nothing. @param {string} name */
        personIs(name) {
            if (_for && _for !== name) clear(); else showError();
            _for = name;
        },
    };
}
