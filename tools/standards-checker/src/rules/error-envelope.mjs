// STD-002 — one HTTP error envelope, stable snake_case codes.
import { srcTs } from '../paths.mjs';

const ERROR_STATUS = new RegExp(
  '^(?:[45]\\d\\d|Status\\.(?:BadRequest|Unauthorized|PaymentRequired|Forbidden|NotFound|MethodNotAllowed|' +
    'NotAcceptable|RequestTimeout|Conflict|Gone|PreconditionFailed|PayloadTooLarge|UnsupportedMediaType|' +
    'UnprocessableEntity|UnprocessableContent|TooManyRequests|InternalServerError|InternalError|ServerError|' +
    'NotImplemented|BadGateway|ServiceUnavailable|GatewayTimeout))$',
);
const FORBIDDEN = ['message', 'errors', 'success', 'status'];
const SNAKE = /^[a-z][a-z0-9_]*$/;

// Offsets of the object literals sent as the body of a response with a literal 4xx/5xx status.
function errorBodies(file) {
  const { code } = file;
  const bodies = [];
  const text = ([a, b]) => code.slice(a, b);
  const body = (range) => {
    if (range && code[range[0]] === '{') bodies.push(range[0]);
  };
  const stringified = (range) => {
    const m = range && /^JSON\s*\.\s*stringify\s*\(/.exec(text(range));
    return m ? file.parts(range[0] + m[0].length - 1)[0] : range;
  };
  const statusOption = (range) => {
    if (!range || code[range[0]] !== '{') return false;
    const status = file.object(range[0]).keys.get('status');
    return Boolean(status) && ERROR_STATUS.test(code.slice(status.value, status.end));
  };

  for (const m of code.matchAll(/(?<![\w$])respond\s*\(/g)) {
    const args = file.parts(m.index + m[0].length - 1);
    if (args.length >= 2 && ERROR_STATUS.test(text(args[0]))) body(args[1]);
  }
  for (const m of code.matchAll(/\.\s*status\s*\(\s*([\w.]+)\s*\)\s*\.\s*(?:json|send)\s*\(/g)) {
    if (ERROR_STATUS.test(m[1])) body(file.parts(m.index + m[0].length - 1)[0]);
  }
  for (const m of code.matchAll(/(?<![\w$.])(?:new\s+Response|Response\s*\.\s*json)\s*\(/g)) {
    const args = file.parts(m.index + m[0].length - 1);
    if (statusOption(args[1])) body(stringified(args[0]));
  }
  return bodies;
}

function check(file) {
  const { code } = file;
  const findings = new Map();
  const report = (offset, message) => findings.set(`${offset} ${message}`, { offset, message });

  const checkCode = (offset) => {
    const value = file.stringAt(offset);
    // a template with interpolation is not a literal code
    if (value !== null && !value.includes('${') && !SNAKE.test(value)) {
      report(offset, `error code "${value}" is not snake_case`);
    }
  };
  const checkErrorObject = (open) => {
    const { keys } = file.object(open);
    if (keys.has('code')) checkCode(keys.get('code').value);
    const details = keys.get('details');
    if (details && /^["'`[]/.test(code.slice(details.value, details.end))) {
      report(details.offset, 'error.details must be an object, not a string or array');
    }
  };

  for (const open of errorBodies(file)) {
    const { keys, spread } = file.object(open);
    for (const name of FORBIDDEN) {
      if (keys.has(name)) report(keys.get(name).offset, `error response body has a top-level "${name}" key`);
    }
    if (!keys.has('error') && !spread) report(open, 'error response body lacks an "error" key');
  }

  // any `error: { ... }` object literal, and any thrown object literal
  for (const m of code.matchAll(/(?<![\w$])(?:error["']?\s*:|throw)\s*\{/g)) checkErrorObject(m.index + m[0].length - 1);
  for (const m of code.matchAll(/(?<![\w$])error\s*\.\s*details\s*=(?!=)\s*(?=["'`[])/g)) {
    report(m.index, 'error.details must be an object, not a string or array');
  }

  // `code = "..."` fields of error classes
  for (const m of code.matchAll(/\bclass\b[^{;]*\bextends\s+[A-Za-z_$][\w$]*[^{;]*\{/g)) {
    const open = m.index + m[0].length - 1;
    const body = code.slice(open, file.close(open));
    if (!/Error\b/.test(m[0]) && !/\bstatus\b[^\n;]*=/.test(body)) continue;
    for (const field of body.matchAll(/(?<![\w$.])code\b\s*(?::[^=;\n]*)?=\s*(?=["'`])/g)) {
      const offset = open + field.index;
      if (file.enclosing[offset] === open) checkCode(offset + field[0].length);
    }
  }
  return [...findings.values()];
}

export default { id: 'error-envelope', standard: 'STD-002', appliesTo: srcTs, check };
