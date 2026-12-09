// The share of a screen that wears COLOUR — a hue that is not the frame's navy, a grey or white — measured from the
// pixels of a screenshot, so today's and Satin's can be compared by number (owner, 9 Dec 2026: "What happened to the use
// of colour on the operations page"). A pixel counts when its chroma is real (max−min ≥ 40 of 255) and it is not navy
// (blue-dominant and dark). Returns { colour: % of pixels, byHue: % per hue family, tint: % }.
// `colour` counts STRONG colour — a solid badge, a filled button. `tint` counts every pixel with a visible hue at all
// (max−min ≥ 10): Satin says a kind with a 16% tint rather than a solid fill, which `colour` barely sees, so a fair
// comparison reads both — strong colour where a thing is chosen or acts, tint where a thing is.
/** @param {import('@playwright/test').Page} page @param {Buffer} png */
export const colourShare = (page, png) => page.evaluate(async b64 => {
    const img = new Image(); img.src = `data:image/png;base64,${b64}`; await img.decode();
    const c = document.createElement('canvas'); c.width = img.width; c.height = img.height;
    const g = /** @type {CanvasRenderingContext2D} */ (c.getContext('2d')); g.drawImage(img, 0, 0);
    const { data } = g.getImageData(0, 0, c.width, c.height);
    let n = 0, coloured = 0, tinted = 0; const fam = { red: 0, orange: 0, yellow: 0, green: 0, teal: 0, blue: 0, purple: 0, pink: 0 };
    for (let i = 0; i < data.length; i += 16) {   // every 4th pixel
        const r = data[i], gg = data[i + 1], b = data[i + 2]; n++;
        const mx = Math.max(r, gg, b), mn = Math.min(r, gg, b), ch = mx - mn;
        if (b === mx && mx < 110 && ch >= 10) continue;  // the frame's navy
        if (ch >= 10) tinted++;
        if (ch < 40) continue;
        coloured++;
        let h = mx === r ? ((gg - b) / ch) % 6 : mx === gg ? (b - r) / ch + 2 : (r - gg) / ch + 4; h = (h * 60 + 360) % 360;
        const k = h < 15 || h >= 345 ? 'red' : h < 40 ? 'orange' : h < 65 ? 'yellow' : h < 160 ? 'green' : h < 195 ? 'teal' : h < 255 ? 'blue' : h < 300 ? 'purple' : 'pink';
        fam[k]++;
    }
    return { colour: +(100 * coloured / n).toFixed(1), tint: +(100 * tinted / n).toFixed(1), byHue: Object.fromEntries(Object.entries(fam).filter(([, v]) => v).map(([k, v]) => [k, +(100 * v / n).toFixed(1)])) };
}, png.toString('base64'));
