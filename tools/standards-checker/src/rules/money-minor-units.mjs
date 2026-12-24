// STD-001 — money is integer minor units plus a currency code.
import { columnSql, srcTs } from '../paths.mjs';
import { sqlColumns, typeMembers } from '../declarations.mjs';

// Monetary names are matched word-by-word, not by substring: a bare substring test reports
// `feedback_id` for "fee" and `coffee_count` for "fee". Identifiers are split on `_`, `-` and
// camelCase boundaries, then each word is compared.
//
// EXACT matches a whole word. SUFFIX additionally matches a word that *ends* with one of these,
// which catches compounds a human would write as one word (`grandtotal`, `unitprice`). `fee` is
// deliberately absent from SUFFIX: too many ordinary words end in it.
const EXACT = new Set([
  'amount', 'amounts', 'price', 'prices', 'fee', 'fees',
  'total', 'totals', 'subtotal', 'subtotals',
  'balance', 'balances', 'cost', 'costs',
]);
const SUFFIX = ['amount', 'price', 'total', 'subtotal', 'balance', 'cost'];

const words = (name) =>
  String(name)
    .replace(/([a-z0-9])([A-Z])/g, '$1_$2')
    .split(/[^A-Za-z0-9]+/)
    .filter(Boolean)
    .map((w) => w.toLowerCase());

const MONEY = {
  test: (name) =>
    words(name).some((w) => EXACT.has(w) || SUFFIX.some((s) => w !== s && w.endsWith(s))),
};

const needsMinor = (name) => MONEY.test(name) && !/_minor$/i.test(name);
const FLOAT_TYPE = /^(numeric|decimal|float\d*|real|double precision)\b/;

// name = 1.5, name += 1.5, name: number = 1.5, { name: 1.5 }
const FLOAT = String.raw`-?\s*(?:\d[\d_]*\.\d*|\.\d+)`;
const ASSIGNED = new RegExp(
  String.raw`([A-Za-z_$][\w$]*)\s*(?:(?:\??\s*:\s*[A-Za-z_$][\w$ |]*)?(?<![=!<>])[-+*/]?=(?!=)|(?<=(?:^|[{,])\s*[A-Za-z_$][\w$]*\s*):)\s*${FLOAT}`,
  'gm',
);

function check(file) {
  const findings = new Map();
  const report = (offset, message) => {
    if (!findings.has(offset)) findings.set(offset, { offset, message });
  };

  if (file.path.endsWith('.sql')) {
    for (const { offset, name, type } of sqlColumns(file)) {
      if (MONEY.test(name) && FLOAT_TYPE.test(type)) {
        report(offset, `money column "${name}" has a non-integer type; use integer minor units`);
      } else if (needsMinor(name)) {
        report(offset, `money column "${name}" does not end in _minor`);
      }
    }
  } else {
    for (const { offset, name } of typeMembers(file)) {
      if (needsMinor(name)) report(offset, `money property "${name}" does not end in _minor`);
    }
    for (const m of file.code.matchAll(ASSIGNED)) {
      if (needsMinor(m[1])) report(m.index, `decimal literal assigned to money name "${m[1]}"`);
    }
  }
  return [...findings.values()];
}

export default {
  id: 'money-minor-units',
  standard: 'STD-001',
  appliesTo: (p) => srcTs(p) || columnSql(p),
  check,
};
