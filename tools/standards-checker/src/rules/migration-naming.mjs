// STD-005 — migrations are NNNN_verb_noun.sql with up/down sections.
import { basename, isMigration } from '../paths.mjs';

const NAME = /^[0-9]{4}_[a-z]+(_[a-z0-9]+)+\.sql$/;

function check(file) {
  const findings = [];
  const name = basename(file.path);
  if (!NAME.test(name)) findings.push({ offset: 0, message: `migration filename "${name}" is not NNNN_verb_noun.sql` });

  // Markers are comments, so they are read from the raw text.
  const up = /^[ \t]*-- \+up[ \t]*$/m.exec(file.raw);
  const down = /^[ \t]*-- \+down[ \t]*$/m.exec(file.raw);
  if (!up || !down) {
    const missing = [!up && '"-- +up"', !down && '"-- +down"'].filter(Boolean).join(' and ');
    findings.push({ offset: 0, message: `migration lacks the ${missing} marker` });
  } else if (down.index < up.index) {
    findings.push({ offset: down.index, message: 'migration has "-- +down" before "-- +up"' });
  }
  if (down) {
    const end = up && up.index > down.index ? up.index : file.code.length;
    // a statement is a line ending in ";" once comments are removed
    if (!/;[ \t]*$/m.test(file.code.slice(down.index, end))) {
      findings.push({ offset: down.index, message: 'the "-- +down" section contains no SQL statement' });
    }
  }
  return findings;
}

export default { id: 'migration-naming', standard: 'STD-005', appliesTo: isMigration, check };
