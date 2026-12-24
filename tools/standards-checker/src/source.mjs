// A loaded file plus the small bracket-level queries the rules share. This is not a parser.
import { strip, stripSql } from './strip.mjs';

const OPEN = '([{';
const CLOSE = ')]}';

export function loadSource(abs, path, raw) {
  const text = raw.replace(/\r\n/g, '\n');
  const isSql = path.endsWith('.sql');
  const { code, comments } = isSql ? stripSql(text) : strip(text);

  const starts = [0];
  for (let i = 0; i < text.length; i += 1) if (text[i] === '\n') starts.push(i + 1);

  // enclosing[i] is the offset of the innermost bracket still open at i, or -1.
  const enclosing = new Int32Array(code.length + 1);
  const pairs = new Map();
  const stack = [];
  for (let i = 0; i < code.length; i += 1) {
    if (CLOSE.includes(code[i]) && stack.length > 0) pairs.set(stack.pop(), i);
    enclosing[i] = stack.length > 0 ? stack[stack.length - 1] : -1;
    if (OPEN.includes(code[i])) stack.push(i);
  }

  const file = {
    abs,
    path,
    raw: text,
    code,
    comments,
    enclosing,
    lineOf(offset) {
      let lo = 0;
      let hi = starts.length - 1;
      while (lo < hi) {
        const mid = (lo + hi + 1) >> 1;
        if (starts[mid] <= offset) lo = mid;
        else hi = mid - 1;
      }
      return lo + 1;
    },
    lineText: (line) => text.slice(starts[line - 1], starts[line] ?? text.length).replace(/\n$/, ''),
    close: (open) => pairs.get(open) ?? code.length,

    // Comma-separated parts between an opening bracket and its partner, as [start, end) ranges.
    parts(open) {
      const end = file.close(open);
      const parts = [];
      let from = open + 1;
      for (let i = open + 1; i <= end; i += 1) {
        if (i === end || (code[i] === ',' && enclosing[i] === open)) {
          let a = from;
          let b = i;
          while (a < b && /\s/.test(code[a])) a += 1;
          while (b > a && /\s/.test(code[b - 1])) b -= 1;
          if (a < b) parts.push([a, b]);
          from = i + 1;
        }
      }
      return parts;
    },

    // Top-level keys of the object literal opening at `open`.
    object(open) {
      const keys = new Map();
      let spread = false;
      for (const [start, end] of file.parts(open)) {
        const part = code.slice(start, end);
        if (part.startsWith('...')) {
          spread = true;
          continue;
        }
        const m = /^(?:(["'])( *)\1|([A-Za-z_$][\w$]*))(\s*:\s*|(?=\s*\()|$)/.exec(part);
        if (!m) continue;
        const name = m[3] ?? text.slice(start + 1, start + 1 + m[2].length);
        keys.set(name, { offset: start, value: start + m[0].length, end });
      }
      return { keys, spread };
    },

    // Contents of the string literal that opens at `offset`, or null if there is none.
    stringAt(offset) {
      const quote = code[offset];
      if (quote !== '"' && quote !== "'" && quote !== '`') return null;
      const end = code.indexOf(quote, offset + 1);
      if (end === -1) return null;
      return text.slice(offset + 1, end);
    },
  };
  return file;
}
