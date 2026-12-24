// STD-004 — structured logging with required fields, never console.
import { srcTs } from '../paths.mjs';

const REQUIRED = ['event', 'request_id', 'actor_id'];

function check(file) {
  const { code } = file;
  const findings = [];
  for (const m of code.matchAll(/(?<![\w$.])console\s*\??\.\s*([A-Za-z]+)\s*\(/g)) {
    findings.push({ offset: m.index, message: `console.${m[1]} bypasses the logging transport` });
  }
  for (const m of code.matchAll(/(?<![\w$])logger\s*\??\.\s*(trace|debug|info|warn|error|fatal)\s*\(/g)) {
    const args = file.parts(m.index + m[0].length - 1);
    if (args.length < 2) {
      findings.push({ offset: m.index, message: `logger.${m[1]} call has no fields object` });
    } else if (code[args[1][0]] === '{') {
      const { keys, spread } = file.object(args[1][0]);
      const missing = REQUIRED.filter((key) => !keys.has(key));
      // a spread may supply any key, so the call cannot be judged
      if (!spread && missing.length > 0) {
        findings.push({ offset: m.index, message: `logger.${m[1]} fields omit ${missing.join(', ')}` });
      }
    }
  }
  return findings;
}

export default { id: 'structured-logging', standard: 'STD-004', appliesTo: srcTs, check };
