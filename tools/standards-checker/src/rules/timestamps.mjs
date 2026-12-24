// STD-009 — timestamps are UTC ISO-8601 strings on *_at fields.
import { columnSql, srcTs } from '../paths.mjs';
import { sqlColumns } from '../declarations.mjs';

// `name: value` in property position (object literal, type member or class field).
const PROPERTY = /(?<![\w$.?])([A-Za-z_$][\w$]*)[ \t]*[?!]?[ \t]*:(?!:)\s*/g;
const BARE = /^(created|updated|timestamp|time|date)$/;

function isProperty(file, offset) {
  const { code, enclosing } = file;
  if (code[enclosing[offset]] !== '{') return false; // parameters and top-level bindings
  let i = offset - 1;
  while (i >= 0 && /[ \t\r]/.test(code[i])) i -= 1;
  const before = code.slice(Math.max(0, i - 8), i + 1);
  if (/[{;,]$/.test(before) || /\b(readonly|public|private|protected|declare)$/.test(before)) return true;
  if (code[i] !== '\n') return false;
  return !/\?\s*$/.test(code.slice(Math.max(0, i - 200), i)); // not the middle of a ternary
}

function check(file) {
  const findings = [];
  const report = (offset, message) => findings.push({ offset, message });

  if (file.path.endsWith('.sql')) {
    for (const { offset, name, type } of sqlColumns(file)) {
      // "timestamp with time zone" is PostgreSQL's long spelling of timestamptz
      if (/_at$/i.test(name) && !/^(timestamptz\b|timestamp(\s*\(\d+\))? with time zone\b)/.test(type)) {
        report(offset, `column "${name}" is not timestamptz`);
      }
    }
    return findings;
  }

  const { code } = file;
  if (!/(^|\/)src\/clock\.ts$/.test(file.path)) {
    for (const m of code.matchAll(/(?<![\w$.])(new\s+Date\s*\(\s*\)|Date\s*\.\s*now\s*\(\s*\))/g)) {
      report(m.index, `${m[1].replace(/\s*([.()])\s*/g, '$1').replace(/\s+/g, ' ')} outside clock.ts; use now()`);
    }
  }
  for (const m of code.matchAll(PROPERTY)) {
    const name = m[1];
    const bare = BARE.test(name);
    if ((!bare && !name.endsWith('_at')) || !isProperty(file, m.index)) continue;
    const value = /^[^;,\n}=)]*/.exec(code.slice(m.index + m[0].length))[0].trim();
    if (bare) {
      if (!/^(boolean|true|false)\b/.test(value)) report(m.index, `time property "${name}" should be named *_at`);
    } else {
      const type = value.split('|').map((part) => part.trim()).find((part) => part === 'Date' || part === 'number');
      if (type) report(m.index, `"${name}" is typed ${type}; timestamps are strings`);
    }
  }
  return findings;
}

export default {
  id: 'timestamps',
  standard: 'STD-009',
  appliesTo: (p) => srcTs(p) || columnSql(p),
  check,
};
