// @ts-check
/**
 * notice-page.mjs — A PAGE FOR THE NOTICE TESTS: storage, a document (fake-dom.mjs) for the cards notice-card.js builds, and an
 * overlay.js that keeps what it is given. The list, the card, the engine, the archive and its dates are all REAL, so a test
 * drives what ships. (What a browser does with a card is e2e/calendar-notices.spec.js's; overlay.js has tests of its own.)
 *
 * `new NoticePage(mock)` must run before the module under test is imported. Everything it saw is on it.
 */
/* global document */
import { domFrom, installDom } from '../test/fake-dom.mjs';

const ROOT = new URL('../', import.meta.url);
/** A lightbox as overlay.js hands it out. @typedef {{ open: () => void, close: () => Promise<void> }} Lightbox */
/** What a notice gives `createLightbox`. @typedef {{ overlay: HTMLElement, content: unknown, closeBtn: unknown, onOpen?: () => void, onClose?: () => void }} LightboxConfig */

export class NoticePage {
    /** @type {Record<string, string>} */ store = {};
    storageWorks = true;
    /** Every key written since the load. @type {string[]} */ writes = [];
    /** The notices opened, and closed, by id. @type {string[]} */ opened = [];
    /** @type {string[]} */ closed = [];
    /** Links handed to `followLinkOutOf`. @type {Array<{ lb: unknown, click: Event }>} */ followed = [];
    /** The page's own controls a notice pressed. @type {string[]} */ pressed = [];
    /** @type {Map<string, Lightbox>} */ lightboxes = new Map();
    screenTaken = false;

    /** @param {import('node:test').MockTracker} mock */
    constructor(mock) {
        let throughTheHelper = false;
        mock.module(new URL('ls.js', ROOT).href, { namedExports: {
            lsGet: (/** @type {string} */ k) => this.store[k] ?? null,
            lsSet: (/** @type {string} */ k, /** @type {string} */ v) => { if (this.storageWorks) { this.writes.push(k); this.store[k] = v; } },
            lsDel: (/** @type {string} */ k) => { delete this.store[k]; },
            lsKeys: () => Object.keys(this.store), lsAvailable: () => this.storageWorks,
        } });
        mock.module(new URL('overlay.js', ROOT).href, { namedExports: {
            createLightbox: (/** @type {LightboxConfig} */ { overlay, content, closeBtn, onOpen, onClose }) => {
                if (!overlay || !content || !closeBtn) throw new Error('a card without its content or its ✕');
                const id = overlay.id.replace(/Lb$/, '');
                const lb = {
                    open: () => {
                        if (!throughTheHelper) throw new Error(`${id} opened without openNoticeIfClear: it can stack on another overlay`);
                        this.opened.push(id); onOpen?.();
                    },
                    close: () => { this.closed.push(id); onClose?.(); return Promise.resolve(); },
                };
                this.lightboxes.set(id, lb);
                return lb;
            },
            followLinkOutOf: (/** @type {Lightbox} */ lb, /** @type {Event} */ click) => { this.followed.push({ lb, click }); return true; },
            whenHistorySettled: (/** @type {() => void} */ fn) => fn(),
            // Its real contract: true when it opened the notice, false when the screen was not clear; and a notice takes the screen.
            openNoticeIfClear: (/** @type {{ open: () => void }} */ lb) => {
                if (this.screenTaken) return false;
                throughTheHelper = true;
                try { lb.open(); } finally { throughTheHelper = false; }
                return this.screenTaken = true;
            },
        } });
        this.load();
    }

    /** The page as a load finds it, with this much in storage. @param {Record<string, string>} [store] */
    load(store = {}) {
        Object.assign(this, { store: { ...store }, storageWorks: true, writes: [], opened: [], closed: [], followed: [], pressed: [],
            lightboxes: new Map(), screenTaken: false });
        const { document, window } = domFrom('<button id="teamViewBtn"></button>');   // the one control of the page a notice presses
        document.getElementById('teamViewBtn')?.addEventListener('click', () => this.pressed.push('teamViewBtn'));
        installDom(document, window);
    }

    /** The flags set since the load: every write but the archive's own. */
    get flags() { return this.writes.filter(k => k !== 'myb_app_notices'); }
    /** What App Notices holds now. @returns {Array<{ id: string, title: string, body: string }>} */
    get filed() { return JSON.parse(this.store.myb_app_notices ?? '[]'); }
    /** A notice's card, by its id. @param {string} id */
    card(id) { return document.getElementById(`${id}Lb`); }
    /** @param {string} id */
    words(id) { return readable(this.card(id)?.innerHTML ?? ''); }
    /** Close a notice, as its ✕ does. @param {string} id */
    close(id) { return this.lightboxes.get(id)?.close(); }
    /** Press what a notice's card offers: its one act, or the link that goes to `href`. @param {string} id @param {string} [href] */
    press(id, href) {
        const card = this.card(id);
        const act = href ? [...(card?.querySelectorAll('a') ?? [])].find(a => a.getAttribute('href') === href) : card?.querySelector('.notice-actions :is(a, button)');
        if (!act) throw new Error(`${id} offers nothing to press${href ? ` at ${href}` : ''}`);
        act.dispatchEvent(new Event('click'));
    }
}

/** A card's words as a reader meets them: tags gone, spaces collapsed. @param {string} html */
export const readable = html => html.replace(/<[^>]+>/g, ' ').replace(/&nbsp;|&#160;|\u00a0/g, ' ').replace(/&rarr;/g, '→').replace(/\u2011/g, '-')
    .replace(/\s+/g, ' ').replace(/ ([.,?])/g, '$1').trim();
