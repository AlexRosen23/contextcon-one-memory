// STD-007 — no `any` in checked-in TypeScript.
import { isTestFile, srcTs } from '../paths.mjs';

// `any` in type position. The lookbehinds cover `: any`, `<any`, `as any`, `= any`, `| any`,
// `=> any`; the lookaheads cover `any[]`, `any>` and `any,` inside type arguments.
const ANY = /(?<=(?::|<|\bas\s|=|=>|(?<!\|)\|(?!\|)|(?<!&)&(?!&)|\bextends\s)\s*)\bany\b(?!\s*[(.:\w$])|(?<![\w$.])any(?=\s*\[\s*\]|\s*>)/g;

function check(file) {
  const findings = [...file.code.matchAll(ANY)].map((m) => ({ offset: m.index, message: '"any" in type position; use unknown and narrow it' }));
  if (!isTestFile(file.path)) {
    for (const { offset, text } of file.comments) {
      // TypeScript honours a directive only at the start of a comment (its last line, for /* */).
      const lines = text.replace(/\*\/$/, '').trimEnd().split('\n');
      const directive = /^[\s/*]*@ts-(ignore|expect-error)\b/.exec(lines[lines.length - 1]);
      if (directive) {
        const at = offset + text.indexOf(`@ts-${directive[1]}`);
        findings.push({ offset: at, message: `@ts-${directive[1]} silences a type error outside a test` });
      }
    }
  }
  return findings;
}

export default { id: 'no-any', standard: 'STD-007', appliesTo: srcTs, check };
