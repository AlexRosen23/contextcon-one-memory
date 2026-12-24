// Redact machine-specific and personal detail from captured agent output before it is written to
// a file that will be committed.
//
// This exists because headless coding agents are chatty about the machine they are on. A run log
// routinely contains the operator's home directory, and an agent that is told to look for team
// context will sometimes go hunting for *other* context tooling installed on the machine and print
// its path. Both are the operator's private business and neither belongs in a public repository.
//
// The rule is a whitelist, not a blacklist: a path inside the repository is rewritten to a
// repo-relative one, and **every other absolute path under a home directory is replaced
// wholesale**. Blacklisting known-sensitive directory names would only work until an agent found
// one nobody thought of.
//
//   import { redact } from './redact.mjs';
//   writeFileSync(file, redact(stdout, repoRoot));
//
// CLI, for logs captured before this existed:
//   node tools/agents/redact.mjs <file|dir>...   # rewrites in place, reports what changed

import { readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const DEFAULT_ROOT = path.resolve(HERE, '..', '..');

// An absolute path under a Unix or macOS home directory, with its trailing path.
// Stops at whitespace and at the quote characters a shell trace wraps paths in.
// A directory name may contain spaces, so the pattern must allow them — the first redaction pass
// in this repository stopped at whitespace and left "<redacted> Skills/skills/..." behind, which
// still named a private tool. It therefore runs to the end of the line, stopping only at quote
// characters and shell separators. That over-redacts the remainder of some lines; losing a little
// evidence is the right trade against leaking any.
const PATH_TAIL = String.raw`[^\n'"\`;|&>]*`;
const HOME_PATH = new RegExp(String.raw`(?:/Users|/home)/${PATH_TAIL}`, 'g');

/** Also catch `~/…` references, which leak a directory layout even without the user name. */
const TILDE_PATH = new RegExp(String.raw`~/${PATH_TAIL}`, 'g');

/**
 * And `$HOME/…` / `${HOME}/…`. An agent writing a shell command often uses the variable rather
 * than the expanded path, which defeats a pattern that only looks for `/Users/<name>`. This is how
 * the first leak in this repository survived its first redaction pass.
 */
const HOME_VAR_PATH = new RegExp(String.raw`\$\{?HOME\}?/${PATH_TAIL}`, 'g');

/**
 * @param {string} text  captured stdout or stderr
 * @param {string} repoRoot  absolute path of this repository
 */
/**
 * The machine account name, looked up at run time and never written into this file.
 *
 * A path is not the only way a log names its operator. `ls -l` prints the owner in a column, and
 * `whoami`, `stat` and `git config user.name` print it on its own. Two committed Codex logs carried
 * it in exactly that form and sailed past both path patterns, because it is not a path at all.
 *
 * Matched case-sensitively, at word boundaries, so a GitHub org name differing only in
 * capitalisation is untouched -- the git remote is the one real identifier this repo may carry.
 */
const USERNAME = (() => {
  try {
    const name = os.userInfo().username;
    return name && name.length >= 3 && name !== 'root' ? name : null;
  } catch {
    return null;
  }
})();
const USERNAME_RE = USERNAME ? new RegExp(String.raw`\b${USERNAME}\b`, 'g') : null;

export function redact(text, repoRoot = DEFAULT_ROOT) {
  if (!text) return text;
  const root = repoRoot.replace(/\/$/, '');

  let out = text
    // 1. Paths inside the repository become repo-relative. These are useful evidence — they say
    //    which workspace a run used — and carry nothing private once the prefix is gone.
    .split(root)
    .join('<repo>');

  // 2. Any remaining absolute home path is somewhere else on the operator's machine. Replace it
    //  entirely: the fact that some other tool exists, and where, is not ours to publish.
  out = out.replace(HOME_PATH, '<redacted path>');

  // 3. `~/…` is the same leak in shorthand. `~` alone is harmless and is left alone.
  out = out.replace(TILDE_PATH, '<redacted path>');

  // 4. `$HOME/…` and `${HOME}/…`, which an agent writes when composing a shell command.
  out = out.replace(HOME_VAR_PATH, '<redacted path>');

  // 5. The account name on its own, with no path around it — the `ls -l` owner column, `whoami`,
  //    `stat`. Last, so the path rules above have already removed the paths that contain it.
  if (USERNAME_RE) out = out.replace(USERNAME_RE, '<user>');

  return out;
}

/**
 * True when a string contains a LITERAL home path — `/Users/<name>/…` or `/home/<name>/…`.
 *
 * This, not hasLeak, is the test for source files. `$HOME/.local/bin` and `~/.meko` in a shell
 * script are correct, portable code and must not be flagged; only a path with a real user name
 * baked into it is a privacy problem wherever it appears.
 */
export function hasLiteralHomePath(text) {
  return /(?:\/Users|\/home)\/[^/\s'"`]+\//.test(text);
}

/**
 * True when a string contains anything that must not reach a committed LOG. Stricter than
 * hasLiteralHomePath: in captured agent output a `$HOME/…` or `~/…` string still names a
 * directory on the operator's machine, and that is how this repository leaked the path of an
 * unrelated private tool.
 */
export function hasLeak(text) {
  if (USERNAME_RE && USERNAME_RE.test(text)) {
    USERNAME_RE.lastIndex = 0;
    return true;
  }
  USERNAME_RE && (USERNAME_RE.lastIndex = 0);
  return (
    /(?:\/Users|\/home)\/[^/\s'"`]+/.test(text) ||
    /~\/[^\s'"`]+/.test(text) ||
    /\$\{?HOME\}?\//.test(text)
  );
}

// ---------------------------------------------------------------------------- CLI

function* walk(target) {
  if (statSync(target).isFile()) {
    yield target;
    return;
  }
  for (const name of readdirSync(target)) {
    if (name === 'node_modules' || name === '.git') continue;
    yield* walk(path.join(target, name));
  }
}

const invokedDirectly = process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;

if (invokedDirectly) {
  const targets = process.argv.slice(2);
  if (targets.length === 0) {
    process.stderr.write('usage: redact.mjs <file|dir>...\n');
    process.exit(2);
  }
  let changed = 0;
  let scanned = 0;
  for (const target of targets) {
    for (const file of walk(path.resolve(target))) {
      let text;
      try {
        text = readFileSync(file, 'utf8');
      } catch {
        continue; // binary or unreadable
      }
      scanned += 1;
      const clean = redact(text);
      if (clean !== text) {
        writeFileSync(file, clean);
        changed += 1;
        process.stdout.write(`  redacted ${path.relative(process.cwd(), file)}\n`);
      }
    }
  }
  process.stdout.write(`${changed} of ${scanned} file(s) redacted\n`);
}
