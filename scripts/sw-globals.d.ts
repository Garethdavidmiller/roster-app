/**
 * sw-globals.d.ts — the service worker's own global scope, for `scripts/jsconfig.sw.json`.
 *
 * The WebWorker library types `self` as a plain WorkerGlobalScope. A service worker's scope is the
 * narrower ServiceWorkerGlobalScope, and the library offers no way to say so from a script: `self`
 * cannot be redeclared. So the members the worker reads are merged onto the scope here, and its
 * listeners' events by name, which is what types `event.request` and `event.waitUntil`. `message` is
 * named as narrowly as the dedicated worker's map (which extends this one) allows: an event with `data`.
 * No page loads this: `scripts/**` is outside Firebase Hosting, and the Pages mirror only publishes it with the rest.
 */
export {};

declare global {
    var clients: Clients;
    interface WorkerGlobalScope {
        readonly registration: ServiceWorkerRegistration;
        readonly clients: Clients;
        skipWaiting(): Promise<void>;
    }
    interface WorkerGlobalScopeEventMap {
        install: ExtendableEvent;
        activate: ExtendableEvent;
        fetch: FetchEvent;
        message: Event & { readonly data: any };   // `any` as the library's own MessageEvent has it
        push: PushEvent;
        notificationclick: NotificationEvent;
        pushsubscriptionchange: ExtendableEvent & {
            readonly oldSubscription?: PushSubscription | null;
            readonly newSubscription?: PushSubscription | null;
        };
    }
    /** Chrome's, still honoured there; the library dropped it. The worker sets it so a replacing
     *  notification still alerts (.claude/rules/notifications.md → Icon, badge, tag). */
    interface NotificationOptions {
        renotify?: boolean;
    }
}
