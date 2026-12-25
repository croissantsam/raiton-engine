import { host as zipHost } from 'zip:host';
import { windowState } from '../../../shared/window-state';
import { policiesOf } from './policy';
import type { ZipCspAssign, ZipCspDoc, ZipCspGlobals } from './types';
import { base64ToHex, controllingDirective } from './url-helpers';
import { fireViolation } from './violation';
// ----- eval and WebAssembly -----

export function evalHashMatches(list: ArrayLike<unknown>, text: unknown): boolean {
  if (typeof text !== 'string' || typeof zipHost.__zipCSPDigest !== 'function') {
    return false;
  }
  for (var index = 0; index < list.length; index++) {
    var token = String(list[index]).trim();
    if (token.length < 14 || token.charAt(0) !== "'" || token.charAt(token.length - 1) !== "'") {
      continue;
    }
    var inner = token.slice(1, -1);
    if (inner.slice(0, 5).toLowerCase() !== 'eval-') continue;
    var rest = inner.slice(5);
    var dash = rest.indexOf('-');
    if (dash < 0) continue;
    var algorithm = rest.slice(0, dash).toLowerCase();
    if (algorithm !== 'sha256' && algorithm !== 'sha384' && algorithm !== 'sha512') {
      continue;
    }
    var expected = base64ToHex(rest.slice(dash + 1));
    if (expected === null) continue;
    var computed = String(zipHost.__zipCSPDigest(algorithm, text)).toLowerCase();
    if (computed === expected) return true;
  }
  return false;
}

export function evalAllowed(
  document_: ZipCspDoc | null | undefined,
  text: unknown,
  wasm: unknown,
): boolean {
  if (document_ === null || document_ === undefined) return true;
  var policies = policiesOf(document_);
  if (policies.length === 0) return true;
  var effective = 'script-src';
  var blocked = false;
  for (var index = 0; index < policies.length; index++) {
    var policy = policies[index]!;
    var directive = controllingDirective(policy, ['script-src', 'default-src']);
    if (directive === null) continue;
    var allowed = false;
    var hasEvalHashes = false;
    for (var tokenIndex = 0; tokenIndex < directive.list.length; tokenIndex++) {
      var token = String(directive.list[tokenIndex]).trim().toLowerCase();
      if (token.slice(0, 6) === "'eval-") hasEvalHashes = true;
    }
    if (hasEvalHashes) {
      allowed = evalHashMatches(directive.list, text);
    } else {
      for (var tokenIndex = 0; tokenIndex < directive.list.length; tokenIndex++) {
        var token = String(directive.list[tokenIndex]).trim().toLowerCase();
        if (token === "'unsafe-eval'") allowed = true;
        if (wasm === true && token === "'wasm-unsafe-eval'") allowed = true;
      }
    }
    if (!allowed) {
      fireViolation(document_, policy, effective, wasm === true ? 'wasm-eval' : 'eval', {
        sample: typeof text === 'string' ? text : '',
        directiveName: directive.name,
      });
      if (policy.disposition !== 'report-only') {
        blocked = true;
        break;
      }
    }
  }
  return !blocked;
}

export function installEval(): void {
  var allowEval = function (document_: ZipCspDoc | null | undefined, text: unknown) {
    return evalAllowed(document_, text, false);
  };
  (zipHost as unknown as ZipCspAssign).__zipCSPAllowEval = allowEval;
  (windowState(globalThis) as unknown as { cspAllowEval?: unknown }).cspAllowEval = allowEval;

  (zipHost as unknown as ZipCspAssign).__zipCSPAllowWasmEval = function (
    document_: ZipCspDoc | null | undefined,
    text: unknown,
  ) {
    return evalAllowed(document_, text, true);
  };

  (zipHost as unknown as ZipCspGlobals).__zipCSPBypassOnce = false;

  windowState(globalThis)['evalTrusted'] = function (source: unknown) {
    var native = zipHost.__zipEvalScriptSource;
    if (typeof native === 'function') {
      return native(String(source));
    }
    var previous = (zipHost as unknown as ZipCspGlobals).__zipCSPBypassOnce;
    (zipHost as unknown as ZipCspGlobals).__zipCSPBypassOnce = true;
    try {
      return (0, eval)(String(source));
    } finally {
      (zipHost as unknown as ZipCspGlobals).__zipCSPBypassOnce = previous;
    }
  };
}
