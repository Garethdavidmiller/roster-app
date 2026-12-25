'use strict';

/**
 * functions/request-helpers.js — the request plumbing every endpoint shares, so none writes out its own body reader or
 * admin gate and drifts.
 *
 * Requires nothing installed at load time — `firebase-admin/auth` is required inside `requireAdmin` — so the pure
 * readers load where no install exists (doc-url-core.js runs in test:hygiene).
 */

const { fieldsOf } = require('./caught');
const { holdsRole } = require('./member-identity');

/**
 * A JSON request body as an object, whatever shape the runtime handed it over in, or `{}`. firebase-functions parses
 * `req.body` only for `Content-Type: application/json`; otherwise it is a Buffer, a string, an empty object or absent,
 * with the bytes in `req.rawBody`. Malformed JSON, an array or a scalar is `{}`: every field read from the result is
 * checked by its own reader.
 *
 * One object is NOT the body: JSON sent as `application/x-www-form-urlencoded` is parsed into a single key holding the
 * whole JSON text (`{ '{"a":true}': '' }`), so it is read from the bytes instead.
 * @param {any} body     `req.body`
 * @param {any} [rawBody] `req.rawBody`
 * @returns {Record<string, any>}
 */
function jsonBodyOf(body, rawBody) {
    if (body && typeof body === 'object' && !Buffer.isBuffer(body) && !Array.isArray(body)
        && Object.keys(body).length && !isFormParsedJson(body)) return body;
    const source = Buffer.isBuffer(body) || (typeof body === 'string' && body) ? body : rawBody;
    const text = Buffer.isBuffer(source) ? source.toString('utf8') : (typeof source === 'string' ? source : '');
    if (!text.trim()) return {};
    try {
        const parsed = JSON.parse(text);
        return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
    } catch (_) {
        return {};
    }
}

/** A form parser's reading of a JSON text: one key that opens like JSON, with an empty value.
 *  @param {Record<string, any>} body @returns {boolean} */
function isFormParsedJson(body) {
    const keys = Object.keys(body);
    return keys.length === 1 && /^\s*[{[]/.test(keys[0]) && body[keys[0]] === '';
}

/** `jsonBodyOf` for a request. @param {import('express').Request & { rawBody?: Buffer }} req @returns {Record<string, any>} */
const readJsonBody = (req) => jsonBodyOf(req && req.body, req && req.rawBody);

/**
 * One request header as text, or `''` when it is absent (or an array, which only `set-cookie` ever is).
 * @param {{ headers: import('http').IncomingHttpHeaders }} req
 * @param {string} name  lower-case, as Node stores them
 * @returns {string}
 */
function headerText(req, name) {
    const value = req.headers[name];
    return typeof value === 'string' ? value : '';
}

/**
 * The token in an `Authorization: Bearer …` header — the scheme matched in any case — or `''`.
 * @param {import('express').Request & { rawBody?: Buffer }} req
 * @returns {string}
 */
function bearerToken(req) {
    const header = (req && req.headers && req.headers['authorization']) || '';
    return String(header).replace(/^Bearer\s+/i, '').trim();
}

/**
 * The gate every admin endpoint asks first. `checkRevoked`: a disabled or revoked admin's cached token must be refused
 * at once, not honoured for up to an hour. The token must hold the admin tier (`holdsRole`), so anything else fails
 * closed. Answers 401/403 itself and returns null; otherwise the decoded token.
 * @param {import('express').Request & { rawBody?: Buffer }} req
 * @param {import('express').Response} res
 * @param {string} [logTag]  logged on a refused token
 * @returns {Promise<Record<string, any>|null>}
 */
async function requireAdmin(req, res, logTag) {
    const token = bearerToken(req);
    if (!token) {
        res.status(401).json({ error: 'Unauthorised' });
        return null;
    }
    const { getAuth } = require('firebase-admin/auth');
    let decoded;
    try {
        decoded = await getAuth().verifyIdToken(token, true);
    } catch (err) {
        if (logTag) console.warn(`[${logTag}] Token verification failed:`, fieldsOf(err).message);
        res.status(401).json({ error: 'Unauthorised' });
        return null;
    }
    if (!holdsRole(decoded, 'admin')) {
        res.status(403).json({ error: 'Forbidden — admin claim required' });
        return null;
    }
    return decoded;
}

/**
 * Read the raw base64 plain-text request body (bypasses the JSON body-size limit), capped at `maxBytes` so an oversized
 * upload is rejected before decoding it could OOM the 512 MiB instance. On v2 the body usually arrives pre-buffered as
 * `req.rawBody`; the streaming branch covers a runtime that hands over none. On any failure it sends the HTTP error
 * itself and returns null. The caller validates and decodes.
 * @param {import('express').Request & { rawBody?: Buffer }} req
 * @param {import('express').Response} res
 * @param {string} logTag  console prefix (the calling function's name)
 * @param {number} maxBytes  the most the body may hold
 * @returns {Promise<string|null>} trimmed body, or null if a response was already sent
 */
async function readRawBody(req, res, logTag, maxBytes) {
    try {
        if (req.rawBody) {
            if (req.rawBody.length > maxBytes) {
                res.status(413).json({ error: 'File exceeds the size limit' });
                return null;
            }
            return req.rawBody.toString('utf8').trim();
        }
        /** @type {Buffer[]} */ const chunks = [];
        let total = 0;
        await new Promise((resolve, reject) => {
            req.on('data', (/** @type {Buffer} */ chunk) => {
                total += chunk.length;
                if (total > maxBytes) {
                    req.destroy();
                    reject(new Error('BODY_TOO_LARGE'));
                    return;
                }
                chunks.push(chunk);
            });
            req.on('end', resolve);
            req.on('error', reject);
        });
        return Buffer.concat(chunks).toString('utf8').trim();
    } catch (err) {
        if (err && /** @type {{ message?: string }} */ (err).message === 'BODY_TOO_LARGE') {
            res.status(413).json({ error: 'File exceeds the size limit' });
            return null;
        }
        console.error(`[${logTag}] Failed to read body:`, err && /** @type {{ message?: string }} */ (err).message);
        res.status(400).json({ error: 'Could not read request body' });
        return null;
    }
}

/**
 * Do an upload's leading bytes match the type its filename claims? Keeps a mislabelled or spoofed file from reaching
 * Storage or the AI parser. PDF starts "%PDF-"; DOCX is a ZIP, "PK\x03\x04".
 * @param {Buffer} buf - decoded file bytes
 * @param {'pdf'|'docx'} fileType - the type claimed by the extension
 * @returns {boolean} true when the signature matches the claimed type
 */
function fileSignatureMatches(buf, fileType) {
    if (!buf || buf.length < 4) return false;
    if (fileType === 'pdf') {
        return buf.length >= 5 &&
            buf[0] === 0x25 && buf[1] === 0x50 && buf[2] === 0x44 && buf[3] === 0x46 && buf[4] === 0x2D;
    }
    if (fileType === 'docx') {
        return buf[0] === 0x50 && buf[1] === 0x4B && buf[2] === 0x03 && buf[3] === 0x04;
    }
    return false;
}

/**
 * Refuse where the staff list this server was released with cannot be used (`resolveRosterAuthConfig`): the admin is told
 * in words, because one covering for the owner can do nothing with a command, and the log says what puts it right.
 * @param {import('express').Response} res @param {string} why its `error`
 */
function refuseBrokenRoster(res, why) {
    console.error(`[roster-members.json] ${why}: run npm run generate:roster-members, and release.`);
    res.status(500).json({ error: `The server’s staff list names ${why === 'empty-admin' ? 'no admin' : 'nobody'}, so nothing was done. Tell whoever looks after the app’s code.` });
}

module.exports = { jsonBodyOf, readJsonBody, headerText, bearerToken, requireAdmin, readRawBody, fileSignatureMatches, refuseBrokenRoster };
