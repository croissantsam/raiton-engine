import { host as zipHost } from 'zip:host';
import { windowState } from '../../../shared/window-state';
import { checkUrl } from './checks';
import { policiesOf } from './policy';
import { nonceMatches } from './source-list';
import type {
  CSPInlineExtra,
  ZipCspAssign,
  ZipCspDoc,
  ZipCspExtra,
  ZipCspNode,
  ZipCspPosition,
} from './types';
import { controllingDirective, inlineHashMatches } from './url-helpers';
import { fireViolation } from './violation';
export function inlinePosition(document_: ZipCspDoc, text: unknown): ZipCspPosition {
  if (
    document_ === null ||
    document_ === undefined ||
    typeof document_.__zipSourceHTML !== 'string' ||
    typeof text !== 'string' ||
    text === ''
  ) {
    return {};
  }
  var source = document_.__zipSourceHTML;
  var cursor = typeof document_.__zipSourceCursor === 'number' ? document_.__zipSourceCursor : 0;
  var index = source.indexOf(text, cursor);
  if (index < 0) index = source.indexOf(text);
  if (index < 0) return {};
  document_.__zipSourceCursor = index + text.length;
  var line = 1;
  var column = 1;
  for (var at = 0; at < index; at++) {
    if (source.charAt(at) === '\n') {
      line += 1;
      column = 1;
    } else {
      column += 1;
    }
  }
  return { lineNumber: line, columnNumber: column };
}

export function installInline(): void {
  (zipHost as unknown as ZipCspAssign).__zipCSPInlinePosition = function (
    document_: ZipCspDoc,
    text: unknown,
  ) {
    return inlinePosition(document_, text);
  };

  (zipHost as unknown as ZipCspAssign).__zipCSPAllowFetch = function (
    document_: ZipCspDoc | null | undefined,
    kind: unknown,
    url: unknown,
    extra: unknown,
  ) {
    if (document_ === null || document_ === undefined) return true;
    if (policiesOf(document_).length === 0) return true;
    return checkUrl(document_, kind, url, (extra || {}) as ZipCspExtra);
  };

  (zipHost as unknown as ZipCspAssign).__zipCSPAllowInline = function (
    document_: ZipCspDoc | null | undefined,
    kind: unknown,
    node: unknown,
    text: unknown,
    extra: unknown,
  ) {
    if (document_ === null || document_ === undefined) return true;
    var policies = policiesOf(document_);
    if (policies.length === 0) return true;
    var names: string[] =
      kind === 'style-attr'
        ? ['style-src-attr', 'style-src', 'default-src']
        : kind === 'style'
          ? ['style-src-elem', 'style-src', 'default-src']
          : ['script-src-elem', 'script-src', 'default-src'];
    var effective =
      kind === 'style-attr'
        ? 'style-src-attr'
        : kind === 'style'
          ? 'style-src-elem'
          : 'script-src-elem';
    var blocked = false;
    for (var index = 0; index < policies.length; index++) {
      var policy = policies[index]!;
      var directive = controllingDirective(policy, names);
      if (directive === null) continue;
      var allowed = false;
      for (var tokenIndex = 0; tokenIndex < directive.list.length; tokenIndex++) {
        var token = String(directive.list[tokenIndex]).toLowerCase();
        if (token === "'unsafe-inline'") {
          allowed = true;
          break;
        }
      }
      if (!allowed && nonceMatches(directive.list, node as ZipCspNode | null | undefined)) {
        allowed = true;
      }
      if (!allowed && typeof text === 'string' && inlineHashMatches(directive.list, text)) {
        allowed = true;
      }
      if (!allowed) {
        fireViolation(document_, policy, effective, 'inline', (extra || {}) as ZipCspExtra);
        if (policy.disposition !== 'report-only') {
          blocked = true;
          break;
        }
      }
    }
    return !blocked;
  };

  (zipHost as unknown as ZipCspAssign).__zipCSPAllowScript = function (
    node: ZipCspNode | null | undefined,
    url: unknown,
    text: unknown,
  ) {
    if (node === null || node === undefined || node.nodeType !== 1) return true;
    var document_: ZipCspDoc | null | undefined = node.ownerDocument || globalThis.document;
    if (document_ === null || document_ === undefined) return true;
    if (policiesOf(document_).length === 0) return true;
    if (url === null || url === undefined) {
      var inlineExtra: CSPInlineExtra = inlinePosition(document_, text || '');
      inlineExtra.element = node;
      try {
        node.__zipCSPInlinePosition = inlineExtra;
      } catch (error) {}
      return zipHost.__zipCSPAllowInline(
        document_,
        'script',
        node,
        text || '',
        inlineExtra,
      ) as boolean;
    }
    return checkUrl(document_, 'script', url, {
      effective: 'script-src-elem',
      element: node,
    });
  };

  (zipHost as unknown as ZipCspAssign).__zipCSPAllowStyle = function (
    node: ZipCspNode | null | undefined,
    url: unknown,
    text: unknown,
    kind: unknown,
  ) {
    if (node === null || node === undefined || node.nodeType !== 1) return true;
    var document_: ZipCspDoc | null | undefined = node.ownerDocument || globalThis.document;
    if (document_ === null || document_ === undefined) return true;
    if (policiesOf(document_).length === 0) return true;
    if (url === null || url === undefined) {
      var inlineKind = kind === 'style-attr' ? 'style-attr' : 'style';
      var inlineStyleExtra: CSPInlineExtra =
        inlineKind === 'style-attr' || (inlineKind === 'style' && node.__zipParserInserted === true)
          ? inlinePosition(document_, text || '')
          : {};
      inlineStyleExtra.element = node;
      return zipHost.__zipCSPAllowInline(
        document_,
        inlineKind,
        node,
        text || '',
        inlineStyleExtra,
      ) as boolean;
    }
    return checkUrl(document_, 'style', url, {
      effective: 'style-src-elem',
      element: node,
    });
  };

  (globalThis as unknown as ZipCspAssign).__zipCSPInherit = function (
    parentDocument: ZipCspDoc | null | undefined,
    childDocument: ZipCspDoc | null | undefined,
  ) {
    if (
      parentDocument === null ||
      parentDocument === undefined ||
      childDocument === null ||
      childDocument === undefined
    ) {
      return;
    }
    var policies = policiesOf(parentDocument);
    if (policies.length === 0) return;
    for (var index = 0; index < policies.length; index++) {
      var policy = policies[index]!;
      (
        windowState(globalThis)['cspAddPolicy'] as
          | ((document_: unknown, text: unknown, disposition: unknown, source?: unknown) => void)
          | undefined
      )?.(
        childDocument,
        policy.raw,
        policy.disposition,
        parentDocument.__zipCSPHasHeaderPolicy === true ? 'header' : undefined,
      );
    }
  };
}
