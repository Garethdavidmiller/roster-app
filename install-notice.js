// @ts-check
/**
 * install-notice.js — THE WORDS OF "PUT THE ROSTER ON YOUR HOME SCREEN". The rest of the notice is its entry in
 * calendar-notice-list.js; when it opens is calendar-notices.js's; what this browser can do is install-prompt.js's.
 *
 * IT DEPENDS ON THE BROWSER, chosen as it opens (Chromium's offer can arrive late): one tap where Chromium handed its
 * offer over; Share → Add to Home Screen on iOS; the browser menu elsewhere.
 * ON AN iPHONE IT SAYS WHAT THE INSTALL COSTS: a Home Screen app has its own storage (sign-in, pay figures and notice
 * flags stay behind). Not said on Android, which shares one storage.
 * THE DURABILITY CLAIM IS ABOUT WHAT IS SAVED IN THE INSTALLED APP, never "your saved pay figures": on an iPhone
 * those stay in the browser, which deletes a site's storage after about seven days of use without a visit.
 * PAY WORDS ONLY FOR A MEMBER THE PAY PAGE PRICES: an Other Staff login has no Pay page, and a Dispatcher's is the refusal card.
 */

/** @typedef {{ how: 'prompt'|'ios'|'menu', pay: boolean, old: { pay: boolean }|null }} InstallMoment
 *   `old`: came in through the old address (old-address.js), and whether pay figures were left there */

/** The card's paragraphs, its steps a numbered list. @param {InstallMoment} m @returns {string[]} */
function words({ how, pay, old }) {
    const say = [];
    if (old) {
        say.push('You came in through the <strong>old address</strong>, which closes on <strong>Thursday 31&nbsp;December</strong>. Put this app on your home screen and use that instead.');
        // Pay figures BEFORE the delete: on an iPhone, deleting the old app deletes what is saved in it.
        // ASKED, not stated: figures are still there however many copies have been restored here, and nothing tells the two apart.
        if (old.pay && pay) say.push('<strong>Are your Pay Calculator figures still at the old address?</strong> Open it and tap <strong>Save my pay figures</strong> by 31&nbsp;December, before you delete the old app. Then restore them in this one: Pay page, 💾&nbsp;Move Your Pay Data.');
    } else {
        say.push(`The roster works better from your home screen: one tap opens it full screen${pay ? ', and the pay figures you save in the home screen app are far less likely to be cleared' : ''}.`);
    }
    if (how === 'ios') {
        say.push('<ol class="step-list" role="list"><li>Tap <strong>Share</strong> — on iOS&nbsp;26 or later, it is under <strong>•••</strong>.</li><li>Tap <strong>Add to Home Screen</strong>.</li></ol>');
        say.push('Already there? Open it from your home screen: notifications work only there.');
        if (!old) say.push('From an email or a chat? Open it in <strong>Safari</strong> first: those apps cannot add it.');
        say.push(`The home screen app keeps its own storage: you sign in there once${pay && !old ? ', and Pay Calculator figures saved in this browser stay behind — copy them first with 💾&nbsp;<strong>Move Your Pay Data</strong> on the Pay page' : ''}.`);
    }
    if (how === 'menu') {
        say.push('<ol class="step-list" role="list"><li>Open your browser’s menu.</li><li>Look for <strong>Install</strong> or <strong>Add to Home screen</strong>.</li></ol>');
        say.push('Already on your home screen? Open it from there instead.');
    }
    return say;
}

/** What App Notices keeps of the steps shown. A one-tap offer is spent once used, so it gives the menu route. */
const HOW_LATER = {
    prompt: 'To add it later, open your browser’s menu and look for Install or Add to Home screen.',
    menu:   'Open your browser’s menu and look for Install or Add to Home screen.',
    ios:    'Tap your browser’s Share button, then Add to Home Screen — on iOS 26 or later, Share is under •••. '
          + 'Opened the roster from an email or a chat? Open it in Safari first. The home screen app keeps its own '
          + 'storage, so you sign in there once.',
};

/** @param {InstallMoment} m @returns {string} */
function recordBody({ how, pay }) {
    return 'The roster works better from your phone’s home screen than from its web address: it opens in one tap and fills the screen'
        + (pay ? ', and the pay figures you save in the home screen app are far less likely to be cleared. ' : '. ')
        + HOW_LATER[how]
        + (pay && how === 'ios' ? ' Pay Calculator figures saved in the browser do not move across by themselves — copy any first with Move Your Pay Data on the Pay page.' : '');
}

/**
 * The notice as this device and this member meet it, over its entry in the list.
 * @param {import('./notice-card.js').Notice} n
 * @param {InstallMoment} m
 * @returns {Partial<import('./notice-card.js').Notice>}
 */
export function installNoticeFor(n, m) {
    return { words: words(m), record: { ...n.record, body: recordBody(m) }, ...(m.how === 'prompt' ? { go: { label: 'Install the app' } } : {}) };
}
