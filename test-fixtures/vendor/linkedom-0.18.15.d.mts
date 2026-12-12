// The one entry test/fake-dom.mjs uses from the vendored linkedom (linkedom-0.18.15.mjs).
export function parseHTML(html: string): { document: Document; window: Window & typeof globalThis };
