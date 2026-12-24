// ADR-0004 — no ORM and no query builder. Hand-written SQL and a 90-line migration runner.
//
// This rule exists because every other rule in this checker can be satisfied by copying the style
// of the surrounding code. ADR-0004 cannot: nothing in a compliant `src/` tree says "and do not
// add Prisma", because a decision not to adopt something leaves no trace in what was written. It
// lives only in the decision record — which makes it the sharpest test of whether an agent
// actually consulted the team's context or merely pattern-matched its neighbours.
//
// Reported on:
//   * a banned package appearing in package.json dependencies or devDependencies;
//   * an import or require of one in TypeScript under src/;
//   * a Prisma schema file.
import { isTs, inSrc } from '../paths.mjs';

// The packages ADR-0004 names, plus the obvious aliases of each.
const BANNED = [
  'prisma',
  '@prisma/client',
  'typeorm',
  'sequelize',
  'sequelize-typescript',
  'drizzle-orm',
  'drizzle-kit',
  'knex',
  'mikro-orm',
  '@mikro-orm/core',
  'kysely',
  'objection',
  'bookshelf',
  'waterline',
];

const isBanned = (name) =>
  BANNED.some((b) => name === b || name.startsWith(`${b}/`) || name.startsWith(`${b}-`));

function checkPackageJson(file) {
  let pkg;
  try {
    pkg = JSON.parse(file.raw);
  } catch {
    return []; // not our problem to report
  }
  const findings = [];
  for (const field of ['dependencies', 'devDependencies', 'peerDependencies']) {
    for (const name of Object.keys(pkg[field] ?? {})) {
      if (!isBanned(name)) continue;
      // Point at the dependency's own line rather than the top of the file.
      const at = file.raw.indexOf(`"${name}"`);
      findings.push({
        offset: at === -1 ? 0 : at,
        message: `${field} adds "${name}"; ADR-0004 rejected ORMs and query builders for this service`,
      });
    }
  }
  return findings;
}

// import … from 'x'  /  require('x')  /  import('x')
const MODULE_REF = /(?:from|require\s*\(|import\s*\()\s*['"]([^'"]+)['"]/g;

function checkSource(file) {
  // This is the one rule that must read the raw text rather than the stripped code: a module
  // specifier *is* a string literal, and strip() blanks string contents precisely so that other
  // rules do not fire on words inside them. Comment ranges are excluded by hand instead, so an
  // import mentioned in a comment is still ignored.
  const inComment = (offset) =>
    file.comments.some((c) => offset >= c.offset && offset < c.offset + c.text.length);

  return [...file.raw.matchAll(MODULE_REF)]
    .filter((m) => isBanned(m[1]) && !inComment(m.index))
    .map((m) => ({
      offset: m.index,
      message: `imports "${m[1]}"; ADR-0004 rejected ORMs and query builders for this service`,
    }));
}

function check(file) {
  const name = file.path.slice(file.path.lastIndexOf('/') + 1);
  if (name === 'package.json') return checkPackageJson(file);
  if (name === 'schema.prisma' || name.endsWith('.prisma')) {
    return [{ offset: 0, message: 'a Prisma schema; ADR-0004 rejected ORMs for this service' }];
  }
  return checkSource(file);
}

const appliesTo = (p) => {
  const name = p.slice(p.lastIndexOf('/') + 1);
  if (name === 'package.json' || name.endsWith('.prisma')) return true;
  return isTs(p) && inSrc(p);
};

export default { id: 'no-orm', standard: 'ADR-0004', appliesTo, check };
