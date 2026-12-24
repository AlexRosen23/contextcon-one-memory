// Finds type members (TypeScript) and column definitions (SQL).

// Offset of the statement end for a type alias whose right-hand side starts at `from`.
function aliasEnd(file, from) {
  const { code, enclosing } = file;
  const outer = enclosing[from];
  for (let i = from; i < code.length; i += 1) {
    if (enclosing[i] !== outer) continue;
    if (code[i] === ';') return i;
    if (code[i] === '}' || code[i] === ')') return i;
    if (code[i] === '\n') {
      const before = code.slice(from, i).trimEnd();
      const after = code.slice(i).trimStart();
      if (before && !/[=|&<,(]$/.test(before) && !/^[|&>?:]/.test(after)) return i;
    }
  }
  return code.length;
}

// Ranges [open, close] of every interface body and every object type inside a type alias.
function typeBlocks(file) {
  const { code } = file;
  const blocks = [];
  for (const m of code.matchAll(/\binterface\s+[A-Za-z_$][\w$]*[^{;=()]*\{/g)) {
    const open = m.index + m[0].length - 1;
    blocks.push([open, file.close(open)]);
  }
  for (const m of code.matchAll(/(?<![.\w$])type\s+[A-Za-z_$][\w$]*\s*(<[^=;(]*(=[^=;(]*)*>)?\s*=(?!>)/g)) {
    const from = m.index + m[0].length;
    const end = aliasEnd(file, from);
    for (let i = from; i < end; i += 1) {
      if (code[i] !== '{') continue;
      blocks.push([i, file.close(i)]);
      i = file.close(i);
    }
  }
  return blocks;
}

// Properties of interfaces and type aliases, including nested object types.
// Method signatures, function-typed members and parameters are not properties.
export function typeMembers(file) {
  const { code, enclosing } = file;
  const members = new Map();
  for (const [open, close] of typeBlocks(file)) {
    const body = code.slice(open, close);
    const pattern = /(?<=[{;,\n]\s*(?:readonly\s+)?)(?:(["'])( *)\1|([A-Za-z_$][\w$]*))\s*\??\s*:\s*/g;
    for (const m of body.matchAll(pattern)) {
      const offset = open + m.index;
      if (code[enclosing[offset]] !== '{') continue;
      if (/^[(<]/.test(body.slice(m.index + m[0].length))) continue;
      const name = m[3] ?? file.raw.slice(offset + 1, offset + 1 + m[2].length);
      members.set(offset, { name, offset });
    }
  }
  return [...members.values()].sort((a, b) => a.offset - b.offset);
}

const NOT_A_COLUMN = /^(constraint|primary|foreign|unique|check|exclude|like)\b/i;

// Columns from CREATE TABLE bodies, ADD [COLUMN] and ALTER COLUMN ... TYPE.
export function sqlColumns(file) {
  const { code } = file;
  const columns = [];
  const add = (offset, name, rest) => {
    columns.push({ offset, name: name.replace(/"/g, ''), type: rest.trim().replace(/\s+/g, ' ').toLowerCase() });
  };
  // Quoted identifiers survive stripping because only '...' literals are blanked.
  const column = /^("[^"]+"|[A-Za-z_]\w*)\s+([\s\S]+)$/;

  for (const m of code.matchAll(/\bcreate\s+(?:\w+\s+)*?table\b[^(;]*\(/gi)) {
    for (const [start, end] of file.parts(m.index + m[0].length - 1)) {
      const part = code.slice(start, end);
      const c = column.exec(part);
      if (c && !NOT_A_COLUMN.test(part)) add(start, c[1], c[2]);
    }
  }

  const addColumn = /\badd\s+(column\s+)?(?:if\s+not\s+exists\s+)?("[^"]+"|[A-Za-z_]\w*)\s+([^,;]*(?:\([^)]*\)[^,;]*)?)/gi;
  for (const m of code.matchAll(addColumn)) {
    if (!m[1] && NOT_A_COLUMN.test(m[2])) continue;
    add(m.index + m[0].indexOf(m[2], 3), m[2], m[3]);
  }

  const alterColumn = /\balter\s+column\s+("[^"]+"|[A-Za-z_]\w*)\s+(?:set\s+data\s+)?type\s+([^,;]+)/gi;
  for (const m of code.matchAll(alterColumn)) add(m.index + m[0].indexOf(m[1], 12), m[1], m[2]);

  return columns;
}
