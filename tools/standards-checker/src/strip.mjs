// Blank out comments, string contents, template text and regex bodies so that rules never match
// prose. Every blanked character becomes a space and every newline is kept, so an offset in the
// stripped text is the same offset (and the same line) in the original.

const REGEX_KEYWORDS = new Set([
  'return', 'typeof', 'instanceof', 'in', 'of', 'new', 'delete', 'void', 'throw', 'case', 'do',
  'else', 'yield', 'await',
]);

export function strip(source) {
  const out = source.split('');
  const comments = [];
  const templates = []; // brace depth of each open ${ } interpolation
  const n = source.length;
  let lastChar = ''; // last significant character of code
  let lastWord = ''; // set when that character ends a word
  let i = 0;

  const blank = (from, to) => {
    for (let k = from; k < to; k += 1) if (out[k] !== '\n') out[k] = ' ';
  };

  // Scan template text from `from`; stops after a closing backtick or an opening ${.
  const template = (from) => {
    let j = from;
    while (j < n) {
      if (source[j] === '\\') j += 2;
      else if (source[j] === '`') {
        blank(from, j);
        lastChar = '`';
        return j + 1;
      } else if (source[j] === '$' && source[j + 1] === '{') {
        blank(from, j);
        templates.push(0);
        lastChar = '{';
        return j + 2;
      } else j += 1;
    }
    blank(from, n);
    return n;
  };

  // Index of the closing delimiter on the same line, or -1.
  const closing = (from, quote) => {
    let inClass = false;
    for (let j = from; j < n && source[j] !== '\n'; j += 1) {
      const c = source[j];
      if (c === '\\') j += 1;
      else if (quote === '/' && c === '[') inClass = true;
      else if (quote === '/' && c === ']') inClass = false;
      else if (c === quote && !inClass) return j;
    }
    return -1;
  };

  while (i < n) {
    const c = source[i];
    if (c === '/' && source[i + 1] === '/') {
      let end = source.indexOf('\n', i);
      if (end === -1) end = n;
      comments.push({ offset: i, text: source.slice(i, end) });
      blank(i, end);
      i = end;
    } else if (c === '/' && source[i + 1] === '*') {
      let end = source.indexOf('*/', i + 2);
      end = end === -1 ? n : end + 2;
      comments.push({ offset: i, text: source.slice(i, end) });
      blank(i, end);
      i = end;
    } else if (c === '"' || c === "'" || c === '/') {
      const regexAllowed =
        c !== '/' || lastChar === '' || '(,=:[!&|?{};+-*%>~^'.includes(lastChar) || REGEX_KEYWORDS.has(lastWord);
      const end = regexAllowed ? closing(i + 1, c) : -1;
      lastWord = '';
      lastChar = c;
      if (end === -1) i += 1;
      else {
        blank(i + 1, end);
        lastChar = c === '/' ? ')' : c; // a finished regex behaves like a value
        i = end + 1;
      }
    } else if (c === '`') {
      lastWord = '';
      i = template(i + 1);
    } else if (c === '{' && templates.length > 0) {
      templates[templates.length - 1] += 1;
      lastChar = c;
      lastWord = '';
      i += 1;
    } else if (c === '}' && templates.length > 0 && templates[templates.length - 1] === 0) {
      templates.pop();
      lastWord = '';
      i = template(i + 1);
    } else if (/[A-Za-z0-9_$]/.test(c)) {
      let j = i + 1;
      while (j < n && /[A-Za-z0-9_$]/.test(source[j])) j += 1;
      lastWord = source.slice(i, j);
      lastChar = source[j - 1];
      i = j;
    } else {
      if (c === '}' && templates.length > 0) templates[templates.length - 1] -= 1;
      if (!/\s/.test(c)) {
        lastChar = c;
        lastWord = '';
      }
      i += 1;
    }
  }
  return { code: out.join(''), comments };
}

// SQL: `--` and `/* */` comments and the contents of '...' literals.
export function stripSql(source) {
  const code = source.replace(/--[^\n]*|\/\*[\s\S]*?(\*\/|$)|'(?:''|[^'])*'/g, (match) => {
    const spaces = match.replace(/[^\n]/g, ' ');
    return match.startsWith("'") ? `'${spaces.slice(2)}'` : spaces;
  });
  return { code, comments: [] };
}
