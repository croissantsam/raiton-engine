import { host as zipHost } from 'zip:host';
import { hasToken } from './source-list';
import { base64ToHex } from './url-helpers';
import type {
  ZipCspDoc,
  ZipCspDocument,
  ZipCspExtra,
  ZipCspFields,
  ZipCspGlobals,
  ZipCspPolicy,
  ZipCspPosition,
  ZipCspReportPosition,
} from './types';
import { absoluteUrl, documentUrl, originOf } from './url-helpers';
export function stackPosition(
  document_: ZipCspDoc | null | undefined,
  extra: ZipCspExtra | null | undefined,
): ZipCspPosition {
  try {
    (Error as unknown as { stackTraceLimit: number }).stackTraceLimit = 50;
    var error = new Error();
    var stack =
      extra && typeof extra.stack === 'string' && extra.stack !== ''
        ? extra.stack
        : typeof error.stack === 'string'
          ? error.stack
          : '';
    var doc = documentUrl(document_);
    var lines = stack.split('\n');
    var base = document_ ? document_.__zipCurrentScriptPosition : undefined;
    var anonymous: RegExpExecArray | null = null;
    var sourceDocument: ZipCspDoc | null | undefined = document_;
    try {
      if (
        globalThis.document &&
        (globalThis.document as unknown as ZipCspDocument).__zipCurrentScriptPosition
      ) {
        sourceDocument = globalThis.document;
      }
    } catch (error) {}
    if (sourceDocument !== document_) {
      base = sourceDocument!.__zipCurrentScriptPosition;
      doc = documentUrl(sourceDocument);
    }
    if (!base) {
      try {
        var parentWindow = (globalThis as unknown as ZipCspGlobals).parent;
        if (
          parentWindow &&
          (parentWindow as unknown) !== globalThis &&
          parentWindow.document &&
          (parentWindow.document as unknown as ZipCspDocument).__zipCurrentScriptPosition
        ) {
          sourceDocument = parentWindow.document as ZipCspDocument;
          base = sourceDocument.__zipCurrentScriptPosition;
          doc = documentUrl(sourceDocument);
        }
      } catch (error) {}
    }
    var source =
      sourceDocument && typeof sourceDocument.__zipSourceHTML === 'string'
        ? sourceDocument.__zipSourceHTML
        : '';
    var totalLines = source === '' ? 0 : source.split('\n').length;
    if (base && typeof base.lineNumber === 'number') {
      for (var index = 0; index < lines.length; index++) {
        var match = /((?:https?|file|data|blob):[^\s()]+?):(\d+):(\d+)/.exec(lines[index]!);
        if (match !== null) {
          var sourceFile = match[1]!;
          if (sourceFile.slice(0, 5) === 'data:') sourceFile = 'data';
          else if (sourceFile.slice(0, 5) === 'blob:') sourceFile = 'blob';
          else if (sourceDocument && typeof sourceDocument.__zipCurrentScriptURL === 'string') {
            var currentUrl = sourceDocument.__zipCurrentScriptURL;
            if (currentUrl.slice(0, 5) === 'data:') sourceFile = 'data';
            else if (currentUrl.slice(0, 5) === 'blob:') sourceFile = 'blob';
          }
          return {
            sourceFile: sourceFile,
            lineNumber: Number(match[2]),
            columnNumber: Number(match[3]),
          };
        }
        var anon = /<anonymous>:(\d+):(\d+)/.exec(lines[index]!);
        if (anon !== null) {
          var candidateLine = base.lineNumber! + Number(anon[1]) - 1;
          if (candidateLine > 0 && (totalLines === 0 || candidateLine <= totalLines)) {
            anonymous = anon;
            break;
          }
        }
      }
    }
    if (anonymous !== null && base && typeof base.lineNumber === 'number') {
      var relativeLine = Number(anonymous[1]);
      var relativeColumn = Number(anonymous[2]);
      var absoluteLine = base.lineNumber! + relativeLine - 1;
      var columnNumber = relativeColumn;
      if (relativeLine === 1 && typeof base.columnNumber === 'number' && base.columnNumber > 0) {
        columnNumber = base.columnNumber + relativeColumn - 1;
      }
      var columnSource =
        base && typeof base.sourceText === 'string'
          ? base.sourceText
          : base && typeof base.sourceFile === 'string'
            ? ''
            : source;
      if (columnSource !== '') {
        var sourceLines = columnSource.split('\n');
        if (absoluteLine >= 1 && absoluteLine <= sourceLines.length) {
          var lineText = sourceLines[absoluteLine - 1]!;
          var firstNonSpace = lineText.search(/\S/);
          var atColumn = lineText.charAt(columnNumber - 1);
          if (firstNonSpace >= 0 && (atColumn === '=' || atColumn === ' ' || atColumn === '\t')) {
            columnNumber = firstNonSpace + 1;
          }
        }
      }
      return {
        sourceFile:
          base && typeof base.sourceFile === 'string' && base.sourceFile !== ''
            ? base.sourceFile
            : doc,
        lineNumber: absoluteLine,
        columnNumber: columnNumber,
      };
    }
  } catch (error) {}
  return {};
}

export function stripReportToken(token: unknown): string {
  var text = String(token).trim();
  if (
    text.length >= 2 &&
    ((text.charAt(0) === '"' && text.charAt(text.length - 1) === '"') ||
      (text.charAt(0) === "'" && text.charAt(text.length - 1) === "'"))
  ) {
    text = text.slice(1, -1);
  }
  return text;
}

export function parseReportingEndpointsHeader(text: unknown): Record<string, string> {
  var map: Record<string, string> = {};
  if (typeof text !== 'string' || text === '') return map;
  var pattern = /([A-Za-z0-9_.-]+)\s*=\s*"([^"]*)"/g;
  var match: RegExpExecArray | null;
  while ((match = pattern.exec(text)) !== null) {
    map[match[1]!] = match[2]!;
  }
  return map;
}

export function parseReportToHeader(text: unknown): Array<Record<string, unknown>> {
  var entries: Array<Record<string, unknown>> = [];
  if (typeof text !== 'string' || text.trim() === '') return entries;
  try {
    var value = JSON.parse(text);
    if (Array.isArray(value)) {
      for (var index = 0; index < value.length; index++) {
        if (value[index] && typeof value[index] === 'object') {
          entries.push(value[index] as Record<string, unknown>);
        }
      }
    } else if (value && typeof value === 'object') {
      entries.push(value as Record<string, unknown>);
    }
  } catch (error) {}
  return entries;
}

export function reportingEndpointUrls(
  document_: ZipCspDoc | null | undefined,
  groupName: unknown,
): string[] {
  var urls: string[] = [];
  if (typeof groupName !== 'string' || groupName === '') return urls;
  var endpoints = parseReportingEndpointsHeader(
    document_ && typeof document_.__zipReportingEndpoints === 'string'
      ? document_.__zipReportingEndpoints
      : '',
  );
  if (Object.prototype.hasOwnProperty.call(endpoints, groupName) && endpoints[groupName] !== '') {
    var direct = absoluteUrl(endpoints[groupName as string], document_);
    if (/^https?:/i.test(direct)) urls.push(direct);
  }
  if (urls.length > 0) return urls;
  var groups = parseReportToHeader(
    document_ && typeof document_.__zipReportTo === 'string' ? document_.__zipReportTo : '',
  );
  for (var index = 0; index < groups.length; index++) {
    var group = groups[index]!;
    if (String(group['group'] || '') !== groupName) continue;
    var list = Array.isArray(group['endpoints']) ? (group['endpoints'] as unknown[]) : [];
    for (var endpointIndex = 0; endpointIndex < list.length; endpointIndex++) {
      var endpoint = list[endpointIndex] as { url?: unknown } | null | undefined;
      if (!endpoint || typeof endpoint.url !== 'string' || endpoint.url === '') continue;
      var target = absoluteUrl(endpoint.url, document_);
      if (/^https?:/i.test(target)) urls.push(target);
    }
  }
  return urls;
}

export function reportingApiBody(
  policy: ZipCspPolicy,
  fields: ZipCspFields,
  position: ZipCspPosition | ZipCspReportPosition | null | undefined,
  statusCode: number,
): Record<string, unknown> {
  var info = position || {};
  return {
    blockedURL: fields.blockedURI,
    columnNumber: info.columnNumber !== undefined ? info.columnNumber : null,
    disposition: fields.disposition,
    documentURL: fields.documentURI,
    effectiveDirective: fields.effectiveDirective,
    lineNumber: info.lineNumber !== undefined ? info.lineNumber : null,
    originalPolicy: policy.raw,
    referrer: fields.referrer,
    sample: fields.sample || '',
    sourceFile: info.sourceFile !== undefined ? info.sourceFile : null,
    statusCode: statusCode,
  };
}

export function sendViolationReports(
  document_: ZipCspDoc | null | undefined,
  policy: ZipCspPolicy | null | undefined,
  fields: ZipCspFields,
  position: ZipCspPosition | ZipCspReportPosition | null | undefined,
): void {
  if (
    policy === null ||
    policy === undefined ||
    !policy.directives ||
    typeof zipHost.__zipFetchSync !== 'function'
  ) {
    return;
  }
  var sentStore: Record<string, boolean> | null | undefined = document_!.__zipCSPSentReports;
  if (sentStore === undefined || sentStore === null) {
    sentStore = {};
    try {
      Object.defineProperty(document_, '__zipCSPSentReports', {
        value: sentStore,
        configurable: true,
      });
    } catch (error) {
      return;
    }
  }
  var dedupeKey: string;
  try {
    dedupeKey = JSON.stringify([
      policy.raw,
      fields.effectiveDirective,
      fields.blockedURI,
      fields.sourceFile,
      fields.lineNumber,
      fields.columnNumber,
      fields.disposition,
      fields.dedupeSample || '',
      fields.referrer,
    ]) as string;
  } catch (error) {
    return;
  }
  if (sentStore[dedupeKey] === true) return;
  sentStore[dedupeKey] = true;
  var reportToList = policy.directives['report-to'];
  var useReportTo = !!reportToList && reportToList.length > 0;
  var targets = [];
  if (useReportTo) {
    var group = stripReportToken(reportToList![0]!);
    targets = reportingEndpointUrls(document_, group);
    if (targets.length === 0) return;
  } else {
    var list = policy.directives['report-uri'];
    if (!list || list.length === 0) return;
    for (var listIndex = 0; listIndex < list.length; listIndex++) {
      var token = stripReportToken(list[listIndex]!);
      if (token === '') continue;
      var resolved = absoluteUrl(token, document_);
      if (/^https?:/i.test(resolved)) targets.push(resolved);
    }
  }
  if (targets.length === 0) return;
  var payload;
  var contentType = 'application/csp-report';
  if (useReportTo) {
    contentType = 'application/reports+json';
    var entry = {
      type: 'csp-violation',
      url: fields.documentURI,
      body: reportingApiBody(policy, fields, position, 200),
    };
    try {
      payload = JSON.stringify([entry]);
    } catch (error) {
      return;
    }
  } else {
    var report: Record<string, unknown> = {
      'document-uri': fields.documentURI,
      referrer: fields.referrer,
      'violated-directive': fields.effectiveDirective,
      'effective-directive': fields.effectiveDirective,
      'original-policy': policy.raw,
      'blocked-uri': fields.blockedURI,
      'source-file': fields.sourceFile,
      'line-number': fields.lineNumber,
      'column-number': fields.columnNumber,
      'status-code': 200,
      disposition: fields.disposition,
    };
    if (fields.sample !== '') report['script-sample'] = fields.sample;
    try {
      payload = JSON.stringify({ 'csp-report': report });
    } catch (error) {
      return;
    }
  }
  var documentOrigin = originOf(fields.documentURI);
  var headers = 'content-type\0' + contentType + '\n';
  if (documentOrigin !== '' && documentOrigin !== 'null') {
    headers += 'origin\0' + documentOrigin + '\n';
  }
  for (var index = 0; index < targets.length; index++) {
    try {
      zipHost.__zipFetchSync(
        'POST',
        targets[index]!,
        headers,
        payload,
        'follow',
        fields.referrer,
        document_!.__zipReferrerPolicy || '',
        'no-store',
        'same-origin',
        'no-cors',
        false,
        false,
        fields.documentURI || '',
        'report',
      );
    } catch (error) {}
  }
}

export function urlHashSourceParts(token: unknown): { algorithm: string; hex: string } | null {
  var text = String(token).trim();
  if (text.length < 4 || text.charAt(0) !== "'" || text.charAt(text.length - 1) !== "'")
    return null;
  var inner = text.slice(1, -1);
  var match = /^(url-(sha256|sha384|sha512))-(.+)$/i.exec(inner);
  if (match === null) return null;
  var algorithm = match[2]!.toLowerCase();
  var encoded = match[3]!;
  if (!/^[A-Za-z0-9+/_-]+={0,2}$/.test(encoded)) return null;
  var hex = base64ToHex(encoded);
  if (hex === null) return null;
  var wanted = algorithm === 'sha256' ? 64 : algorithm === 'sha384' ? 96 : 128;
  if (hex.length !== wanted) return null;
  return { algorithm: algorithm, hex: hex };
}

export function hasParseableUrlHash(list: ArrayLike<unknown> | null | undefined): boolean {
  if (!list) return false;
  for (var index = 0; index < list.length; index++) {
    if (urlHashSourceParts(list[index]) !== null) return true;
  }
  return false;
}

export function urlHashMatches(list: ArrayLike<unknown>, urlString: unknown): boolean {
  if (
    typeof urlString !== 'string' ||
    urlString === '' ||
    typeof zipHost.__zipCSPDigest !== 'function'
  )
    return false;
  var computed: Record<string, string> = {};
  for (var index = 0; index < list.length; index++) {
    var parts = urlHashSourceParts(list[index]);
    if (parts === null) continue;
    if (computed[parts.algorithm] === undefined) {
      computed[parts.algorithm] = String(
        zipHost.__zipCSPDigest(parts.algorithm, urlString),
      ).toLowerCase();
    }
    if (computed[parts.algorithm] === parts.hex) return true;
  }
  return false;
}

export function hexToBase64(hex: string): string {
  var binary = '';
  for (var index = 0; index + 1 < hex.length; index += 2) {
    binary += String.fromCharCode(parseInt(hex.slice(index, index + 2), 16));
  }
  try {
    return btoa(binary);
  } catch (error) {
    return '';
  }
}

export function urlHashForReport(urlString: string): string {
  if (typeof zipHost.__zipCSPDigest !== 'function') return '';
  var hex = String(zipHost.__zipCSPDigest('sha256', urlString)).toLowerCase();
  return 'url-sha256-' + hexToBase64(hex);
}

export function directiveHasReportSample(
  policy: ZipCspPolicy | null | undefined,
  directiveName: unknown,
): boolean {
  if (!policy || !policy.directives || !directiveName) return false;
  var list = policy.directives[String(directiveName).toLowerCase()];
  if (!list) return false;
  return hasToken(list, "'report-sample'");
}
