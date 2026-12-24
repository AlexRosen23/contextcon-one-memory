// STD-006 — tests are colocated *.test.ts and the outermost describe names an export.
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { isTestFile, underTests } from '../paths.mjs';
import { strip } from '../strip.mjs';

const EXTENSIONS = ['.ts', '.tsx', '.mts', '.cts'];

const moduleFile = (stem) => EXTENSIONS.map((ext) => stem + ext).find((candidate) => existsSync(candidate));

// Identifiers exported by a module, following relative `export * from`.
function exportsOf(abs, seen = new Set()) {
  const names = new Set();
  if (seen.has(abs)) return names;
  seen.add(abs);
  const raw = readFileSync(abs, 'utf8');
  const { code } = strip(raw);
  const declaration =
    /(?<![\w$.])export\s+(?:default\s+)?(?:declare\s+)?(?:abstract\s+)?(?:async\s+)?(?:const\s+enum|const|let|var|function\*?|class|interface|type|enum)\s+([A-Za-z_$][\w$]*)/g;
  for (const m of code.matchAll(declaration)) names.add(m[1]);
  for (const m of code.matchAll(/(?<![\w$.])export\s+(?:type\s+)?\{([^}]*)\}/g)) {
    for (const item of m[1].split(',')) {
      const name = item.trim().split(/\s+/).pop();
      if (name) names.add(name);
    }
  }
  for (const m of code.matchAll(/(?<![\w$.])export\s+\*\s+from\s*(["'])/g)) {
    const from = m.index + m[0].length;
    const specifier = raw.slice(from, raw.indexOf(m[1], from));
    if (!specifier.startsWith('.')) continue;
    const stem = path.resolve(path.dirname(abs), specifier.replace(/\.(js|ts)$/, ''));
    const target = moduleFile(stem) ?? moduleFile(path.join(stem, 'index'));
    if (target) for (const name of exportsOf(target, seen)) names.add(name);
  }
  return names;
}

// Relative, non-type-only imports: [{ offset, stem }].
function relativeImports(file) {
  const found = [];
  const pattern = /(?<![\w$.])(?:import(?!\s+type\b)[^;'"`()]*?(?:\bfrom\s*)?|import\s*\(\s*|require\s*\(\s*)(?=["'])/g;
  for (const m of file.code.matchAll(pattern)) {
    const specifier = file.stringAt(m.index + m[0].length);
    if (specifier?.startsWith('.')) {
      const resolved = path.resolve(path.dirname(file.abs), specifier.replace(/\.(js|ts|tsx|mjs)$/, ''));
      found.push({ offset: m.index, stem: resolved });
    }
  }
  return found;
}

function check(file) {
  const findings = [];
  const dir = path.dirname(file.abs);
  const base = path.basename(file.abs).replace(/(\.(test|spec))?\.[mc]?tsx?$/, '');
  const hasSuffix = /\.(test|spec)\.[mc]?tsx?$/.test(file.path);
  const sibling = hasSuffix ? moduleFile(path.join(dir, base)) : undefined;

  if (!sibling) {
    // Outside the module's directory: a same-named module is imported from elsewhere,
    // or the file imports relative modules and none of them is beside it.
    const imports = relativeImports(file);
    const away = imports.filter((i) => path.dirname(i.stem) !== dir);
    const target = away.find((i) => path.basename(i.stem) === base) ?? (away.length === imports.length ? away[0] : undefined);
    if (target) findings.push({ offset: target.offset, message: 'test file is not in the directory of the module it imports' });
  }
  if (/\.spec\.[mc]?tsx?$/.test(file.path)) findings.push({ offset: 0, message: 'use the .test.ts suffix, not .spec.ts' });
  if (underTests(file.path)) findings.push({ offset: 0, message: 'test file is under a __tests__/ directory' });
  else if (file.path.startsWith('test/')) findings.push({ offset: 0, message: 'test file is under a top-level test/ directory' });

  // A misplaced file has no sibling to compare with; report only where it sits.
  if (!sibling && findings.length > 0) return findings;

  const exported = sibling ? exportsOf(sibling) : new Set();
  let skipUntil = 0;
  for (const m of file.code.matchAll(/(?<![\w$.])describe(?:\s*\.\s*(?:only|skip|concurrent|sequential|shuffle))*\s*\(\s*/g)) {
    if (m.index < skipUntil) continue; // nested
    const open = m.index + m[0].lastIndexOf('(');
    skipUntil = file.close(open);
    const title = file.stringAt(m.index + m[0].length);
    if (title !== null && !exported.has(title)) {
      const why = sibling ? `is not exported by ${path.basename(sibling)}` : `has no sibling module ${base}.ts to name`;
      findings.push({ offset: m.index, message: `outermost describe("${title}") ${why}` });
    }
  }
  return findings;
}

export default { id: 'test-layout', standard: 'STD-006', appliesTo: isTestFile, check };
