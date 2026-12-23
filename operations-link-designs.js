// @ts-check
/**
 * operations-link-designs.js — Operations → Saved link designs: download, as one file, everything the removed Link Designer
 * page had saved in Firestore (owner, 22 Dec 2026: the page may go "as long as the work remains archived").
 *
 * @removeAfter 2027-03-31 operations-link-designs.js, its card, tips and test, with the two link rules and the designer claim (ROADMAP.md → "Link Designer: close the back end")
 *
 * The page's code is kept in the `Linksdesigner` repository; the designs people saved in it were never files, and this is the
 * only way to them. It reads `linkDesigns` (the bin too) and `linkTargetSets`, and changes nothing.
 *
 *  · **WHOLE, OR NOT AT ALL.** Offline, Firestore answers a list from this device's cache, which may hold none or some of
 *    them, and a short archive would look like a full one. So an answer from the cache is refused.
 *  · **NO COLLEAGUE'S NAME LEAVES WITH IT.** Who saved, made or binned a design is left out (`cleaned`).
 *  · Some of these may be ideas nobody has been shown, so the file goes to the owner, never straight to a public repository.
 */

/** @typedef {{ id: string, data: () => Record<string, any> }} Saved */

/** One saved document as the file keeps it: no "By" field, which names a colleague, and each time as text. @param {Saved} d */
export function cleaned(d) {
    return { id: d.id, ...Object.fromEntries(Object.entries(d.data()).filter(([k]) => !/By$/.test(k))
        .map(([k, v]) => [k, typeof v?.toMillis === 'function' ? new Date(v.toMillis()).toISOString() : v])) };
}

/** "1 design" / "3 designs". @param {number} n @param {string} one */
const count = (n, one) => `${n} ${one}${n === 1 ? '' : 's'}`;

/**
 * The file, and what the card says about it.
 * @param {Saved[]} designs @param {Saved[]} setups @param {Date} now
 * @returns {{ name: string, text: string, says: string }}
 */
export function packDesigns(designs, setups, now) {
    const kept = designs.map(cleaned), binned = kept.filter(d => /** @type {Record<string, unknown>} */ (d).deletedAt).length;
    const day = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
    return {
        name: `link-designs-${day}.json`,
        text: JSON.stringify({ savedOn: day, designs: kept, staffingSetups: setups.map(cleaned) }, null, 1),
        says: `Downloaded ${count(kept.length, 'design')}${binned ? ` (${binned} from the bin)` : ''} and ${count(setups.length, 'staffing setup')}. Nothing was deleted.`,
    };
}

/** Hand the reader a file. @param {string} name @param {string} text */
function saveFile(name, text) {
    const url = URL.createObjectURL(new Blob([text], { type: 'application/json' })), a = document.createElement('a');
    a.href = url; a.download = name;
    document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

/**
 * Wire the card. Called once by operations-app.js, which wires its fold with the others.
 * @param {{ fs: { db: any, collection: Function, getDocs: Function }, collections: { linkDesigns: string, linkTargetSets: string },
 *           save?: (name: string, text: string) => void }} deps `fs` is what firebase-client.js re-exports
 */
export function initLinkDesignsCard({ fs, collections, save = saveFile }) {
    const btn = /** @type {HTMLButtonElement|null} */ (document.getElementById('linkDesignsBtn')), out = document.getElementById('linkDesignsResult');
    if (!btn || !out) return;
    /** @param {string} text @param {'ok'|'err'|'working'} tone */
    const show = (text, tone) => { out.className = `huddle-feedback huddle-feedback--${tone}`; out.textContent = text; };
    /** @param {string} name @returns {Promise<Saved[]>} */
    const all = async (name) => {
        const snap = await fs.getDocs(fs.collection(fs.db, name));
        if (snap.metadata?.fromCache) throw new Error(`${name}: answered from this device, which may not hold them all`);
        return snap.docs;
    };
    btn.addEventListener('click', async () => {
        btn.disabled = true;
        show('Collecting the designs', 'working');
        try {
            const [designs, setups] = await Promise.all([all(collections.linkDesigns), all(collections.linkTargetSets)]);
            const file = packDesigns(designs, setups, new Date());
            save(file.name, file.text);
            show(file.says, 'ok');
        } catch (err) {
            console.error('[linkDesigns] could not be collected:', err);
            show('Couldn’t collect them all, so nothing was downloaded — check your connection and try again.', 'err');
        } finally {
            btn.disabled = false;
        }
    });
}
