// @ts-check
/**
 * repo-files.mjs — the repository's files, as paths from its root: THE ONE LISTING for a check that reads them all.
 *
 * Git's index where there is one. In a copy with none (an unpacked ZIP of the repository, which is how an outside reviewer
 * runs the suite) `git ls-files` throws — or, unpacked inside another checkout, answers with nothing — so the files on disk
 * are read instead, outside what git never tracks. Laxer only there, as an untracked file then counts: CI always has the
 * index. Four checks have each met this on their own (v24.13, v26.87, v30.19, v30.70); a new one calls this.
 */
import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

const NEVER = /^(?:node_modules|\.git|\.claude\/worktrees|test-results|playwright-report|functions\/node_modules)(?:\/|$)/;

/**
 * @param {string} root an absolute folder @param {{ untracked?: boolean, allowGit?: boolean }} [o] `untracked`: files not yet
 *   added too, never the ignored; `allowGit: false` forces the archive's way, for its test
 * @returns {string[]} only files that exist: the index can still list one deleted in the working tree
 */
export function repoFiles(root, { untracked = false, allowGit = true } = {}) {
    /** @type {string[]} */ let files = [];
    try {
        if (allowGit) files = execFileSync('git', ['ls-files', '-z', ...(untracked ? ['--cached', '--others', '--exclude-standard'] : [])],
            { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], maxBuffer: 1 << 26 }).split('\0').filter(Boolean);   // -z: unasked, git quotes a name with an accent, and the filter below then drops the file
    } catch { /* no index here */ }
    if (!files.length) {
        files = readdirSync(root, { recursive: true, withFileTypes: true }).filter(e => e.isFile())
            .map(e => join(e.parentPath, e.name).slice(root.replace(/\/$/, '').length + 1).replaceAll('\\', '/')).filter(f => !NEVER.test(f));
    }
    return [...new Set(files)].filter(f => existsSync(join(root, f)));   // mid-merge, git lists a file in conflict three times
}
