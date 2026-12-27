// A presentation is a zip, read here with the `unzip` command: Node has none of its own. A machine without the command said only
// "spawnSync unzip ENOENT" (the whole-app check, Dec 2026), so it is named, with what to do about it.
import { execFileSync } from 'node:child_process';

/** `unzip` with these arguments, as text. @param {string[]} args */
export const unzip = args => {
  try { return execFileSync('unzip', args, { encoding: 'utf8' }); } catch (e) {
    if (e.code === 'ENOENT') throw new Error('this check reads the presentations with the "unzip" command, and this machine has none: '
      + 'install it (on Linux, "sudo apt install unzip"; Git Bash on Windows and macOS have it) and run again. Nothing is wrong with the record.');
    throw e;
  }
};
