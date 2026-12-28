// @ts-check
/**
 * settings-tips.js — CARD_TIPS for settings.html's `?` panels: data, no DOM, in the shape `tips-lightbox.js` renders
 * and `tips-content.test.mjs` pins.
 *
 * The Password panel states the new password's minimum as a written figure, not from MIN_PASSWORD_LENGTH:
 * `settings-status.test.mjs` → "the password minimum the page states" reads the figure from THIS file's text, beside
 * the page's and the staff guide's, and fails when any of them differs from the constant.
 */

import { CONFIG } from './roster-data.js';

/** Keyed by the `data-card` attribute on each `.btn-card-tips` button. */
export const CARD_TIPS = {
    'password': {
        title: 'Password',
        sections: [
            { items: [
                { icon: '🔑', html: 'Until you set your own, your password is <strong>your surname</strong>, which anyone who knows your name can guess. Choose one only you know.' },
                { icon: '✏️', html: 'Enter your <strong>current</strong> password (your surname, unless you’ve set your own), then a new one of <strong>at least 8 characters</strong> that isn’t your surname — even with numbers added.' },
                { icon: '↩️', html: '<strong>Forgotten it?</strong> Ask the admin — or, when you’re signed out, the sign-in card can ask them for you. They give you a <strong>one-time code</strong>.<ul><li>On the sign-in card, choose your name, select <strong>“I have a code from the admin”</strong>, and set a new password.</li></ul>' },
                { icon: '🔒', html: 'Your password is never shown to anyone, not even the admin.' },
            ]},
        ],
    },
    'work-email': {
        title: 'Work Email',
        sections: [
            { items: [
                // The field takes the part before the @ and shows the domain beside it (settings.html).
                { icon: '✉️', html: 'Use your <strong>Chiltern work email</strong>. Type only the part before the @ — firstname.surname — and the rest is already shown beside the box.' },
                { icon: '🔑', html: 'It is for <strong>account recovery</strong>: getting back in if you forget your password. Self-service recovery isn’t available yet. For now, ask the admin if you forget your password: they give you a one-time code to set a new one with.' },
                { icon: '🔒', html: 'Only you and the admins can see this email. It is not shown to your manager or to anyone else. It doesn’t change how you sign in.' },
            ]},
        ],
    },
    'notifications': {
        title: 'Notifications',
        sections: [
            // Every kind the card lists (settings.html), and nothing else: a member turning notifications on agrees
            // to this list. tips-content.test.mjs holds the two lists to each other.
            { heading: 'What you’ll get', items: [
                { icon: '📋', html: '<strong>Daily Huddle</strong> — the day’s briefing, usually sent the evening before.' },
                { icon: '📰', html: '<strong>Weekly Retail Circular</strong> — when a new one is posted.' },
                { icon: '🗞️', html: '<strong>Marylebone Newsletter</strong> — when a new one is posted.' },
                { icon: '💷', html: '<strong>Pay reminder</strong> — for CEA and CES colleagues, to enter your hours. It comes on the <strong>pay cut-off</strong>, the Saturday six days before payday: the last day that payslip covers.' },
                { icon: '🔑', html: '<strong>Password reset</strong> — only if the admin resets your password, or it is changed with a one-time code, so you know to sign in again.' },
                // The admin's alone: tips-lightbox.js drops an `adminOnly` item for everyone else.
                { icon: '🙋', adminOnly: true, html: '<strong>Reset requests</strong> — when a colleague asks for a password reset from the sign-in card.' },
                { icon: '🐛', adminOnly: true, html: '<strong>Error Log</strong> — for ' + CONFIG.MASTER_ADMIN + ' only: when new entries are recorded, at most once an hour.' },
                { icon: '🔧', adminOnly: true, html: '<strong>App website</strong> — for ' + CONFIG.MASTER_ADMIN + ' only: when the app’s website stops loading, and when it is back.' },
            ]},
            { heading: 'How it works', items: [
                { icon: '🔔', html: 'A notification is a short message on your phone’s lock screen, even when the roster is closed. Tap it to open the right page.' },
                { icon: '📲', html: 'Select <strong>Turn on notifications</strong> and allow it when your phone asks. That is all.' },
                { icon: '🔕', html: 'Select <strong>Turn off notifications</strong> to stop them at any time. You can turn them back on later.' },
                { icon: '🚫', html: 'If you chose <strong>Don’t allow</strong> when your phone asked, the button cannot ask again — your phone will not let it. Turn them back on in your phone’s or browser’s settings — the card shows you where.' },
            ]},
            { heading: 'On an iPhone or iPad', items: [
                // Browser-neutral: every iOS browser is WebKit. A POINTER, NOT A SECOND COPY of the install steps,
                // which the Install card lists.
                { icon: '🍎', html: 'Notifications only work if the roster has been <strong>added to your Home Screen</strong> first — the <strong>Install on this device</strong> card shows how — then open it from there and turn notifications on.' },
            ]},
        ],
    },
    'install': {
        title: 'Install on this device',
        sections: [
            { items: [
                { icon: '📱', html: 'Installing gives the roster its <strong>own icon</strong>, so it opens like an app — from your home screen, or from a computer’s desktop.' },
                { icon: '🔔', html: 'On an <strong>iPhone or iPad</strong> it is the only way to get notifications: they come only to a roster added to the Home Screen.' },
                { icon: '💾', html: 'Pay Calculator figures:<ul><li>Saved in the installed roster, they are far less likely to be cleared to free up space.</li><li>On an iPhone or iPad the Home Screen app starts <strong>without</strong> the figures saved in Safari — copy them across first with <strong>Move Your Pay Data</strong> on the Pay page.</li></ul>' },
                { icon: '🙂', html: 'On an Android phone or a computer, installing is up to you. This card shows only while your browser can offer it.' },
            ]},
        ],
    },
    'pay-data': {
        title: 'Pay Calculator Data',
        sections: [
            { heading: 'Why this card exists', items: [
                { icon: '💾', html: 'Your pay calculator figures are saved <strong>in this browser on this device</strong>, not to your account — so they do not follow you to a new phone, to another browser or to a different link.' },
                { icon: '🍎', html: 'On an iPhone or iPad, Safari and the Home Screen app each keep their own copy.' },
                { icon: '🔒', html: 'That is deliberate: <strong>pay data is never sent to the server</strong>. So moving it to a new phone is something you do yourself, below.' },
            ]},
            { heading: 'Moving it', items: [
                { icon: '📄', html: 'The button opens the <strong>Move Your Pay Data</strong> card on the Pay page, where you save a copy, send it to yourself and restore it on the new phone. The steps are on that card.' },
                { icon: '⚠️', html: 'Restoring <strong>replaces</strong> what is on the device: the two are not added together. You see what would be lost first, and can undo it until you close the app.' },
                { icon: '🙋', html: 'A backup belongs to the member who made it. Restoring somebody else’s is refused, so pay figures never end up under the wrong name.' },
            ]},
        ],
    },
};

/** An Other Staff login's address may be on any domain (owner decision). */
const ANY_DOMAIN_EMAIL_TIP = { icon: '✉️', html: 'Type your <strong>whole work email address</strong>. It does not have to be a Chiltern one.' };

/**
 * The tips for this reader: an Other Staff login's Work Email panel has the any-domain line in place of the Chiltern
 * one, and the Install panel has no pay line for somebody with no Pay Calculator.
 * @param {{ anyDomainEmail: boolean, payFigures: boolean }} reader
 * @returns {typeof CARD_TIPS} CARD_TIPS itself where nothing differs
 */
export function cardTipsFor({ anyDomainEmail, payFigures }) {
    if (!anyDomainEmail && payFigures) return CARD_TIPS;
    /** @template {{ items: Array<{ icon: string, html: string }> }} S @param {{ title: string, sections: S[] }} panel @param {(items: S['items']) => S['items']} change */
    const firstSection = (panel, change) => ({ ...panel, sections: panel.sections.map((sec, i) => (i === 0 ? { ...sec, items: change(sec.items) } : sec)) });
    const tips = { ...CARD_TIPS };
    if (anyDomainEmail) tips['work-email'] = firstSection(CARD_TIPS['work-email'], items => items.map(it => (it.icon === '✉️' ? ANY_DOMAIN_EMAIL_TIP : it)));
    if (!payFigures) tips['install'] = firstSection(CARD_TIPS['install'], items => items.filter(it => it.icon !== '💾'));
    return tips;
}
