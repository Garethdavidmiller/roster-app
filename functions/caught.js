/**
 * caught.js — the fields a catch block reads off a thrown value, typed for what it really is.
 *
 * Under `strict` a caught value is `unknown`: anything can be thrown, and the SDKs here throw Errors carrying a
 * `code`, a `status` or a `statusCode`. This is the ONE reading of them, in place of a cast in every catch:
 * `fieldsOf(err).code` is `err.code` for every object, and `undefined` for anything else.
 *
 * Every field stays `unknown` on purpose: a caller that BRANCHES on one compares it (`=== 'auth/…'`), and one
 * that does arithmetic narrows it first (`Number.isInteger`), so the checker still sees each decision.
 *
 * Requires nothing, so any module may use it.
 */
'use strict';

/**
 * @typedef {object} CaughtFields
 * @property {unknown} [code]        Firestore and Auth errors (a gRPC number or an `auth/…` string)
 * @property {unknown} [message]     every Error
 * @property {unknown} [status]      the Anthropic SDK's HTTP status
 * @property {unknown} [statusCode]  web-push's HTTP status
 */

/**
 * The thrown value itself when it is an object (an Error, normally), else an empty view.
 * @param {unknown} err  whatever a `catch` received
 * @returns {CaughtFields}
 */
function fieldsOf(err) {
    return typeof err === 'object' && err !== null ? err : {};
}

module.exports = { fieldsOf };
