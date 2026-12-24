// Registry: id -> { id, standard, appliesTo(filePath), check(file) }.
// check() returns [{ offset, message }]; scan.mjs turns offsets into lines.
import domainErrors from './domain-errors.mjs';
import errorEnvelope from './error-envelope.mjs';
import handlerShape from './handler-shape.mjs';
import migrationNaming from './migration-naming.mjs';
import moneyMinorUnits from './money-minor-units.mjs';
import noAny from './no-any.mjs';
import noOrm from './no-orm.mjs';
import structuredLogging from './structured-logging.mjs';
import testLayout from './test-layout.mjs';
import timestamps from './timestamps.mjs';

export const RULES = Object.fromEntries(
  [
    moneyMinorUnits, // STD-001
    errorEnvelope, // STD-002
    domainErrors, // STD-003
    structuredLogging, // STD-004
    migrationNaming, // STD-005
    testLayout, // STD-006
    noAny, // STD-007
    handlerShape, // STD-008
    timestamps, // STD-009
    noOrm, // ADR-0004
  ].map((rule) => [rule.id, rule]),
);
