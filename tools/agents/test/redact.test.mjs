import assert from 'node:assert/strict';
import os from 'node:os';
import { describe, it } from 'node:test';
import { hasLeak, hasLiteralHomePath, redact } from '../redact.mjs';

const REPO = '/somewhere/the-repo';

describe('redact', () => {
  it('rewrites a path inside the repository to <repo>', () => {
    assert.equal(
      redact(`workdir: ${REPO}/bench/runs/x/workspace`, REPO),
      'workdir: <repo>/bench/runs/x/workspace',
    );
  });

  it('replaces a literal home path elsewhere on the machine', () => {
    assert.equal(redact('cwd /Users/someone/Projects/other', REPO), 'cwd <redacted path>');
  });

  it('replaces a $HOME path — the form an agent writes in a shell command', () => {
    // This is the exact shape that leaked past the first version of this redactor.
    assert.equal(
      redact('python3 -I "$HOME/Desktop/Some Tool/scripts/run.py" find', REPO),
      'python3 -I "<redacted path>" find',
    );
  });

  it('replaces a ${HOME} path', () => {
    assert.equal(redact('ls ${HOME}/.config/thing', REPO), 'ls <redacted path>');
  });

  it('replaces a ~/ path', () => {
    assert.equal(redact('tail ~/.npm/_logs/x.log', REPO), 'tail <redacted path>');
  });

  it('handles a directory name containing a space', () => {
    // Stopping at whitespace left "<redacted path> Skills/skills/..." behind, which still named
    // the tool. The pattern must run past the space.
    const out = redact('"/Users/someone/Desktop/Private Tools/x/y.py"', REPO);
    assert.equal(out, '"<redacted path>"');
    assert.ok(!out.includes('Private'));
  });

  it('leaves a bare ~ and ordinary text alone', () => {
    assert.equal(redact('cd ~ && echo done', REPO), 'cd ~ && echo done');
  });

  it('is idempotent', () => {
    const once = redact('/Users/a/b and $HOME/c', REPO);
    assert.equal(redact(once, REPO), once);
  });
});

describe('the account name, with no path around it', () => {
  // `ls -l` prints the owner in a column. Two committed logs carried the account name that way and
  // passed both path patterns, because an owner column is not a path.
  const me = os.userInfo().username;

  it('redacts the ls -l owner column', () => {
    const line = `drwxr-xr-x@ 6 ${me}  staff  192 Dec 23 18:55 src`;
    const out = redact(line, REPO);
    assert.ok(!out.includes(me), out);
    assert.match(out, /<user>/);
  });

  it('hasLeak flags a bare account name', () => {
    assert.ok(hasLeak(`owner: ${me}`));
  });

  it('leaves a GitHub org name that differs only in capitalisation', () => {
    // The git remote is the one real identifier this repository is allowed to carry.
    const url = 'https://github.com/AlexRosen23/contextcon-one-memory.git';
    assert.equal(redact(url, REPO), url);
  });
});

describe('hasLiteralHomePath', () => {
  it('is true for a literal home path', () => {
    assert.ok(hasLiteralHomePath('see /Users/someone/thing'));
    assert.ok(hasLiteralHomePath('see /home/someone/thing'));
  });

  it('is false for $HOME and ~, which are correct in a shell script', () => {
    assert.ok(!hasLiteralHomePath('export PATH="$HOME/.local/bin:$PATH"'));
    assert.ok(!hasLiteralHomePath('config="${MEKO_HOME:-$HOME/.meko}/config.toml"'));
    assert.ok(!hasLiteralHomePath('Add ~/.local/bin to PATH.'));
  });
});

describe('hasLeak', () => {
  it('is stricter: it also rejects $HOME and ~ forms, for log files', () => {
    assert.ok(hasLeak('$HOME/Desktop/Private Tools/x.py'));
    assert.ok(hasLeak('~/.npm/_logs/x.log'));
    assert.ok(hasLeak('/Users/someone/x'));
    assert.ok(!hasLeak('<repo>/bench/runs/x'));
  });
});
