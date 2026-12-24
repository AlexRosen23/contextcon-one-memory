// STD-003 — domain failures throw AppError subclasses, never bare Error.
import { srcTs } from '../paths.mjs';

const PATTERNS = [
  [/(?<![\w$.])throw\s+new\s+(Error|TypeError|RangeError)\s*\(/g, (m) => `throw new ${m[1]}(...); throw an AppError subclass`],
  [/(?<![\w$.])throw\s*["'`]/g, () => 'throw of a string literal; throw an AppError subclass'],
  [/(?<![\w$.])throw\s*\{/g, () => 'throw of an object literal; throw an AppError subclass'],
  [
    /(?<![\w$.])class(?:\s+(?!extends\b)[A-Za-z_$][\w$]*)?(?:\s*<[^{]*>)?\s+extends\s+Error\b/g,
    () => 'class extends Error directly; subclass AppError',
  ],
];

function check(file) {
  return PATTERNS.flatMap(([pattern, message]) =>
    [...file.code.matchAll(pattern)].map((m) => ({ offset: m.index, message: message(m) })),
  );
}

export default {
  id: 'domain-errors',
  standard: 'STD-003',
  appliesTo: (p) => srcTs(p) && !/(^|\/)src\/errors\.ts$/.test(p),
  check,
};
