import { directiveHasReportSample } from './reports';
import { notifyReportingObservers } from './events';
import { reportCleanBlockedUrl } from './policy';
import { sendViolationReports, stackPosition } from './reports';
import type {
  ZipCspDoc,
  ZipCspExtra,
  ZipCspFields,
  ZipCspNode,
  ZipCspPolicy,
  ZipCspReportPosition,
} from './types';
import { documentUrl, eventProperty } from './url-helpers';
export function fireViolation(
  document_: ZipCspDoc | null | undefined,
  policy: ZipCspPolicy,
  effective: unknown,
  blockedURI: unknown,
  extra: ZipCspExtra | null | undefined,
): void {
  if (
    document_ === null ||
    document_ === undefined ||
    typeof document_.dispatchEvent !== 'function'
  ) {
    return;
  }
  var referrer = '';
  try {
    if (typeof document_.referrer === 'string') referrer = document_.referrer;
  } catch (error) {}
  var sourceFile = extra && extra.sourceFile !== undefined ? String(extra.sourceFile) : '';
  var lineNumber = 0;
  var columnNumber = 0;
  var hasPosition = false;
  var explicit =
    extra &&
    (Object.prototype.hasOwnProperty.call(extra, 'lineNumber') ||
      Object.prototype.hasOwnProperty.call(extra, 'columnNumber'));
  if (explicit) {
    if (extra!.lineNumber !== undefined) lineNumber = Number(extra!.lineNumber) || 0;
    if (extra!.columnNumber !== undefined) columnNumber = Number(extra!.columnNumber) || 0;
    hasPosition = lineNumber > 0 || columnNumber > 0;
  } else if (!(extra && extra.noPosition === true)) {
    var position = stackPosition(document_, extra);
    if (position.sourceFile !== undefined) {
      if (!(extra && extra.sourceFile !== undefined)) {
        sourceFile = position.sourceFile;
      }
      lineNumber = position.lineNumber!;
      columnNumber = position.columnNumber!;
      hasPosition = true;
    }
  }
  var sample = '';
  if (
    extra &&
    extra.sample !== undefined &&
    directiveHasReportSample(policy, extra.directiveName)
  ) {
    sample = String(extra.sample).slice(0, 40);
  }
  var disposition = policy.disposition === 'report-only' ? 'report' : 'enforce';
  var cleanDocumentURI = (documentUrl(document_) || document_.URL || '').split('#')[0]!;
  var init = {
    documentURI: cleanDocumentURI,
    referrer: referrer,
    blockedURI: reportCleanBlockedUrl(blockedURI),
    effectiveDirective: String(effective),
    violatedDirective: String(effective),
    originalPolicy: policy.raw,
    sourceFile: sourceFile,
    sample: sample,
    disposition: disposition,
    statusCode: 200,
    lineNumber: lineNumber,
    columnNumber: columnNumber,
    bubbles: true,
    cancelable: false,
    composed: true,
  };
  var event: Event | null = null;
  try {
    var Ctor = globalThis.SecurityPolicyViolationEvent;
    if (typeof Ctor === 'function') {
      event = new Ctor(
        'securitypolicyviolation',
        init as unknown as SecurityPolicyViolationEventInit,
      );
    } else {
      event = new Event('securitypolicyviolation', init);
    }
  } catch (error) {
    try {
      event = new Event('securitypolicyviolation', init);
    } catch (fallback) {
      event = new Event('securitypolicyviolation');
    }
  }
  eventProperty(event!, 'referrerPolicy', document_!.__zipReferrerPolicy || '');
  eventProperty(event!, 'urlHash', extra && typeof extra.urlHash === 'string' ? extra.urlHash : '');
  eventProperty(
    event!,
    'evalHash',
    extra && typeof extra.evalHash === 'string' ? extra.evalHash : '',
  );
  var violationFields: ZipCspFields = {
    documentURI: init.documentURI,
    referrer: init.referrer,
    effectiveDirective: init.effectiveDirective,
    blockedURI: init.blockedURI,
    sourceFile: init.sourceFile,
    lineNumber: init.lineNumber,
    columnNumber: init.columnNumber,
    sample: init.sample,
    disposition: init.disposition,
    dedupeSample: extra && extra.sample !== undefined ? String(extra.sample) : '',
  };
  var reportPosition: ZipCspReportPosition = {
    sourceFile: hasPosition ? sourceFile : null,
    lineNumber: hasPosition && lineNumber > 0 ? lineNumber : null,
    columnNumber: hasPosition && columnNumber > 0 ? columnNumber : null,
  };
  sendViolationReports(document_, policy, violationFields, reportPosition);
  if (
    typeof document_.__zipCSPNotifyObservers === 'function' &&
    document_ !== globalThis.document
  ) {
    try {
      document_.__zipCSPNotifyObservers(policy, violationFields, reportPosition);
    } catch (error) {}
  } else {
    notifyReportingObservers(policy, violationFields, reportPosition);
  }
  var element = extra && extra.element && extra.element.nodeType === 1 ? extra.element : null;
  var realm = null;
  try {
    if (element !== null && element.ownerDocument && element.ownerDocument.defaultView) {
      realm = element.ownerDocument.defaultView;
    }
  } catch (error) {
    realm = null;
  }
  var view = null;
  try {
    view = document_.defaultView || null;
  } catch (error) {
    view = null;
  }
  var dispatch = function () {
    var target: ZipCspDoc | ZipCspNode = document_;
    if (
      element !== null &&
      element.isConnected === true &&
      element.ownerDocument === document_ &&
      typeof element.dispatchEvent === 'function'
    ) {
      target = element;
    }
    try {
      (target as ZipCspDoc).dispatchEvent!(event!);
    } catch (error) {}
  };
  try {
    var timer = null;
    if (realm !== null && typeof realm.setTimeout === 'function') {
      timer = realm.setTimeout;
    } else if (view !== null && typeof view.setTimeout === 'function') {
      timer = view.setTimeout;
    } else if (typeof setTimeout === 'function') {
      timer = setTimeout;
    }
    if (timer !== null) {
      timer.call(realm || view || globalThis, dispatch, 0);
      return;
    }
  } catch (error) {}
  dispatch();
}
