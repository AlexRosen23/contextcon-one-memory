// STD-008 — handlers return through respond(), never touch res.
import { srcTs } from '../paths.mjs';

const HANDLER_FILE = /(^|\/)(handlers?|routes?)\/|[.-](handlers?|routes?)\.[mc]?tsx?$|(^|\/)(handlers|routes)\.[mc]?tsx?$/;

// Is `offset` inside a handler? Either the file holds handlers, or an enclosing function takes
// `res` or is named like one (getInvoice, postPayment, ...).
function inHandler(file, offset) {
  if (HANDLER_FILE.test(file.path)) return true;
  const { code, enclosing } = file;
  for (let open = enclosing[offset]; open !== -1; open = enclosing[open]) {
    if (code[open] !== '{') continue;
    const head = code.slice(Math.max(0, open - 400), open);
    const signature = /(?:\bfunction\b[^(){}]*)?\(([^()]*)\)\s*(?::[^(){}=]*)?(?:=>\s*)?$/.exec(head);
    if (!signature) continue;
    if (/(^|,)\s*res\b/.test(signature[1])) return true;
    if (/\bfunction\s+(get|post|put|patch|delete)[A-Z]\w*/.test(signature[0])) return true;
  }
  return false;
}

function check(file) {
  const { code } = file;
  const findings = [];
  for (const m of code.matchAll(/(?<![\w$])res\s*\??\.\s*(send|json|end|status|write|sendStatus)\s*\(/g)) {
    findings.push({ offset: m.index, message: `handler writes to the response with res.${m[1]}(); return respond()` });
  }
  for (const m of code.matchAll(/(?<![\w$.])(?<!function\s)next\s*\(/g)) {
    const open = m.index + m[0].length - 1;
    const isDefinition = /^\s*(:[^\n;{]*)?\{/.test(code.slice(file.close(open) + 1));
    if (!isDefinition && file.parts(open).length > 0 && inHandler(file, m.index)) {
      findings.push({ offset: m.index, message: 'handler calls next() with an argument; throw an AppError' });
    }
  }
  for (const m of code.matchAll(/(?<![\w$])respond\s*\(/g)) {
    for (const [start, end] of file.parts(m.index + m[0].length - 1)) {
      const argument = code.slice(start, end);
      if (/^[1-5]\d\d$/.test(argument)) {
        findings.push({ offset: start, message: `numeric status ${argument} passed to respond(); use the Status enum` });
      }
    }
  }
  return findings;
}

export default { id: 'handler-shape', standard: 'STD-008', appliesTo: srcTs, check };
