import { host as zipHost } from 'zip:host';
import { checkUrl } from './checks';
import { policiesOf } from './policy';
import { reportingApiBody, reportingEndpointUrls, stripReportToken } from './reports';
import { urlMatchesSource } from './source-list';
import type {
  ZipCspAssign,
  ZipCspDoc,
  ZipCspDocument,
  ZipCspFields,
  ZipCspGlobals,
  ZipCspPolicy,
  ZipCspReportPosition,
  ZipReport,
  ZipReportingObserverInstance,
} from './types';
import { absoluteUrl, directiveFor, originOf } from './url-helpers';
export var REPORTING_OBSERVERS: ZipReportingObserverInstance[] = [];
export var REPORTING_DELIVERY_PENDING = false;

export function notificationObserversFor(type: string): ZipReportingObserverInstance[] {
  var observers: ZipReportingObserverInstance[] = [];
  for (var index = 0; index < REPORTING_OBSERVERS.length; index++) {
    var observer = REPORTING_OBSERVERS[index]!;
    if (!observer.__zipObserved) continue;
    if (observer.__zipTypes !== null && observer.__zipTypes.indexOf(type) < 0) continue;
    observers.push(observer);
  }
  return observers;
}

export function scheduleReportingDelivery() {
  if (REPORTING_DELIVERY_PENDING) return;
  REPORTING_DELIVERY_PENDING = true;
  var flush = function () {
    REPORTING_DELIVERY_PENDING = false;
    var observers = REPORTING_OBSERVERS.slice();
    for (var index = 0; index < observers.length; index++) {
      var observer = observers[index]!;
      if (!observer.__zipObserved || observer.__zipQueue.length === 0) continue;
      var reports = observer.__zipQueue.splice(0, observer.__zipQueue.length);
      try {
        observer.__zipCallback(reports, observer);
      } catch (error) {}
    }
    for (var again = 0; again < REPORTING_OBSERVERS.length; again++) {
      if (
        REPORTING_OBSERVERS[again]!.__zipObserved &&
        REPORTING_OBSERVERS[again]!.__zipQueue.length > 0
      ) {
        scheduleReportingDelivery();
        break;
      }
    }
  };
  if (typeof setTimeout === 'function') setTimeout(flush, 0);
  else flush();
}

export function notifyReportingObservers(
  policy: ZipCspPolicy,
  fields: ZipCspFields,
  position: ZipCspReportPosition,
): void {
  var observers = notificationObserversFor('csp-violation');
  if (observers.length === 0) return;
  var body: Record<string, unknown> = {
    blockedURL: fields.blockedURI,
    columnNumber: position.columnNumber,
    disposition: fields.disposition,
    documentURL: fields.documentURI,
    effectiveDirective: fields.effectiveDirective,
    lineNumber: position.lineNumber,
    originalPolicy: policy.raw,
    referrer: fields.referrer,
    sample: fields.sample,
    sourceFile: position.sourceFile,
    statusCode: 200,
  };
  var report: ZipReport = {
    type: 'csp-violation',
    url: fields.documentURI,
    body: body,
  };
  for (var index = 0; index < observers.length; index++) {
    observers[index]!.__zipQueue.push(report);
  }
  scheduleReportingDelivery();
}

export function ZipReportingObserver(
  this: ZipReportingObserverInstance,
  callback: unknown,
  options: unknown,
): void {
  if (!(this instanceof ZipReportingObserver)) {
    throw new TypeError("Failed to construct 'ReportingObserver': use 'new'");
  }
  if (typeof callback !== 'function') {
    throw new TypeError("Failed to construct 'ReportingObserver': callback is not a function");
  }
  try {
    var observerDocument = globalThis.document;
    if (
      observerDocument &&
      typeof (observerDocument as unknown as ZipCspDocument).__zipCSPNotifyObservers !== 'function'
    ) {
      Object.defineProperty(observerDocument, '__zipCSPNotifyObservers', {
        value: function (
          policy: ZipCspPolicy,
          fields: ZipCspFields,
          position: ZipCspReportPosition,
        ) {
          notifyReportingObservers(policy, fields, position);
        },
        configurable: true,
      });
    }
  } catch (error) {}
  this.__zipCallback = callback as (
    reports: ZipReport[],
    observer: ZipReportingObserverInstance,
  ) => void;
  this.__zipObserved = false;
  this.__zipQueue = [];
  this.__zipTypes = null;
  if (
    options &&
    typeof options === 'object' &&
    Array.isArray((options as { types?: unknown }).types)
  ) {
    this.__zipTypes = [];
    for (var index = 0; index < (options as { types: unknown[] }).types.length; index++) {
      this.__zipTypes.push(String((options as { types: unknown[] }).types[index]));
    }
  }
}

ZipReportingObserver.prototype.observe = function (
  this: ZipReportingObserverInstance,
  options: unknown,
) {
  if (!this.__zipObserved) {
    this.__zipObserved = true;
    REPORTING_OBSERVERS.push(this);
  }
};

ZipReportingObserver.prototype.disconnect = function (this: ZipReportingObserverInstance) {
  this.__zipObserved = false;
  var at = REPORTING_OBSERVERS.indexOf(this);
  if (at >= 0) REPORTING_OBSERVERS.splice(at, 1);
};

ZipReportingObserver.prototype.takeRecords = function (this: ZipReportingObserverInstance) {
  return this.__zipQueue.splice(0, this.__zipQueue.length);
};

export function installEvents(): void {
  // ----- SecurityPolicyViolationEvent -----

  zipHost.__zipCSPInstallViolationEvent = function () {
    if ((zipHost as unknown as ZipCspGlobals).__zipCSPViolationInstalled === true) return;
    var Base = globalThis.Event;
    if (typeof Base !== 'function') return;
    (zipHost as unknown as ZipCspGlobals).__zipCSPViolationInstalled = true;
    interface ZipCspEventValues {
      [key: string]: string | number;
      documentURI: string;
      referrer: string;
      blockedURI: string;
      effectiveDirective: string;
      violatedDirective: string;
      originalPolicy: string;
      sourceFile: string;
      sample: string;
      disposition: string;
      statusCode: number;
      lineNumber: number;
      columnNumber: number;
    }
    var VALUES = new WeakMap<object, ZipCspEventValues>();
    function fieldValues(receiver: unknown): ZipCspEventValues {
      var values = VALUES.get(receiver as object);
      if (values === undefined) {
        throw new TypeError('Illegal invocation');
      }
      return values;
    }
    var TEXT_FIELDS = [
      'documentURI',
      'referrer',
      'blockedURI',
      'effectiveDirective',
      'violatedDirective',
      'originalPolicy',
      'sourceFile',
      'sample',
    ];
    var NUMBER_FIELDS = ['statusCode', 'lineNumber', 'columnNumber'];
    function SecurityPolicyViolationEvent(type: unknown, init: unknown) {
      if (arguments.length < 1) {
        throw new TypeError(
          "Failed to construct 'SecurityPolicyViolationEvent': " +
            '1 argument required, but only 0 present.',
        );
      }
      if (!new.target) {
        throw new TypeError(
          "Failed to construct 'SecurityPolicyViolationEvent': " +
            "Please use the 'new' operator, this DOM object constructor cannot be called as a function.",
        );
      }
      var dictionary = init === null || init === undefined ? {} : Object(init);
      var eventInit = {
        bubbles: Boolean(dictionary.bubbles),
        cancelable: Boolean(dictionary.cancelable),
        composed: Boolean(dictionary.composed),
      };
      var event = Reflect.construct(Base, [String(type), eventInit], new.target);
      var violated =
        dictionary.violatedDirective === undefined ? '' : String(dictionary.violatedDirective);
      var effective =
        dictionary.effectiveDirective === undefined ? '' : String(dictionary.effectiveDirective);
      var disposition =
        dictionary.disposition === undefined ? 'enforce' : String(dictionary.disposition);
      if (disposition !== 'enforce' && disposition !== 'report') {
        throw new TypeError(
          "Failed to construct 'SecurityPolicyViolationEvent': " +
            "The provided value '" +
            disposition +
            "' is not a valid enum value of type SecurityPolicyViolationEventDisposition.",
        );
      }
      var values = {
        documentURI: dictionary.documentURI === undefined ? '' : String(dictionary.documentURI),
        referrer: dictionary.referrer === undefined ? '' : String(dictionary.referrer),
        blockedURI: dictionary.blockedURI === undefined ? '' : String(dictionary.blockedURI),
        effectiveDirective: effective,
        violatedDirective: violated,
        originalPolicy:
          dictionary.originalPolicy === undefined ? '' : String(dictionary.originalPolicy),
        sourceFile: dictionary.sourceFile === undefined ? '' : String(dictionary.sourceFile),
        sample: dictionary.sample === undefined ? '' : String(dictionary.sample),
        disposition: disposition,
        statusCode:
          dictionary.statusCode === undefined ? 0 : Number(dictionary.statusCode) & 0xffff,
        lineNumber: dictionary.lineNumber === undefined ? 0 : Number(dictionary.lineNumber) >>> 0,
        columnNumber:
          dictionary.columnNumber === undefined ? 0 : Number(dictionary.columnNumber) >>> 0,
      };
      VALUES.set(event, values);
      return event;
    }
    var violationPrototype = Object.create(Base.prototype, {
      constructor: {
        value: SecurityPolicyViolationEvent,
        writable: true,
        configurable: true,
      },
    });
    Object.defineProperty(SecurityPolicyViolationEvent, 'prototype', {
      value: violationPrototype,
      writable: false,
      enumerable: false,
      configurable: false,
    });
    Object.setPrototypeOf(SecurityPolicyViolationEvent, Base);
    Object.defineProperty(violationPrototype, Symbol.toStringTag, {
      value: 'SecurityPolicyViolationEvent',
      configurable: true,
    });
    Object.defineProperty(SecurityPolicyViolationEvent, 'length', {
      value: 1,
      configurable: true,
    });
    function namedAccessor(
      field: string,
      reader: (receiver: unknown) => unknown,
    ): PropertyDescriptor {
      var getter = function (this: unknown) {
        return reader(this);
      };
      Object.defineProperty(getter, 'name', {
        value: 'get ' + field,
        configurable: true,
      });
      return {
        get: getter,
        enumerable: true,
        configurable: true,
      };
    }
    for (var index = 0; index < TEXT_FIELDS.length; index++) {
      (function (field: string) {
        Object.defineProperty(
          SecurityPolicyViolationEvent.prototype,
          field,
          namedAccessor(field, function (receiver: unknown) {
            return fieldValues(receiver)[field];
          }),
        );
      })(TEXT_FIELDS[index]!);
    }
    for (var numberIndex = 0; numberIndex < NUMBER_FIELDS.length; numberIndex++) {
      (function (field: string) {
        Object.defineProperty(
          SecurityPolicyViolationEvent.prototype,
          field,
          namedAccessor(field, function (receiver: unknown) {
            return fieldValues(receiver)[field];
          }),
        );
      })(NUMBER_FIELDS[numberIndex]!);
    }
    Object.defineProperty(
      SecurityPolicyViolationEvent.prototype,
      'disposition',
      namedAccessor('disposition', function (receiver: unknown) {
        return fieldValues(receiver).disposition;
      }),
    );
    try {
      Object.defineProperty(globalThis, 'SecurityPolicyViolationEvent', {
        value: SecurityPolicyViolationEvent,
        writable: true,
        configurable: true,
        enumerable: false,
      });
    } catch (error) {
      (
        globalThis as unknown as { SecurityPolicyViolationEvent?: unknown }
      ).SecurityPolicyViolationEvent = SecurityPolicyViolationEvent;
    }
  };

  (zipHost as unknown as ZipCspAssign).__zipCSPHasPolicies = function (
    document_: ZipCspDoc | null | undefined,
  ) {
    return policiesOf(document_).length > 0;
  };

  (zipHost as unknown as ZipCspAssign).__zipCSPAllowModule = function (
    url: unknown,
    kind: unknown,
  ) {
    var doc = typeof globalThis.document === 'undefined' ? null : globalThis.document;
    if (doc === null || doc === undefined) return true;
    if (kind === 'css') {
      return checkUrl(doc, 'style', url, { effective: 'style-src-elem' });
    }
    if (kind === 'json' || kind === 'text') {
      return checkUrl(doc, 'connect', url, { effective: 'connect-src' });
    }
    return checkUrl(doc, 'script', url, { effective: 'script-src-elem' });
  };

  if (typeof globalThis.ReportingObserver !== 'function') {
    (globalThis as unknown as { ReportingObserver?: unknown }).ReportingObserver =
      ZipReportingObserver;
  }

  (zipHost as unknown as ZipCspAssign).__zipCSPReportFrameAncestors = function (
    policyText: string,
    disposition: string,
    childUrl: string,
    ancestorUrl: string,
    reportingEndpoints: unknown,
    reportTo: unknown,
  ) {
    if (
      typeof policyText !== 'string' ||
      policyText.trim() === '' ||
      typeof zipHost.__zipFetchSync !== 'function'
    )
      return;
    var policies = zipHost.__zipCSPParse(policyText, disposition || 'enforce') as ZipCspPolicy[];
    var fakeDoc: ZipCspDoc = {
      URL: childUrl || '',
      baseURI: childUrl || '',
      __zipReportingEndpoints: typeof reportingEndpoints === 'string' ? reportingEndpoints : '',
      __zipReportTo: typeof reportTo === 'string' ? reportTo : '',
    };
    for (var index = 0; index < policies.length; index++) {
      var policy = policies[index]!;
      var directive = directiveFor(policy, 'frame-ancestors');
      if (directive === null) continue;
      var fields = {
        documentURI: childUrl || '',
        referrer: '',
        effectiveDirective: 'frame-ancestors',
        blockedURI: ancestorUrl || '',
        disposition: policy.disposition === 'report-only' ? 'report' : 'enforce',
      };
      var reportToList = policy.directives['report-to'];
      var useReportTo = !!reportToList && reportToList.length > 0;
      var targets: string[] = [];
      if (useReportTo) {
        var group = stripReportToken(reportToList![0]!);
        targets = reportingEndpointUrls(fakeDoc, group);
        if (targets.length === 0) continue;
      } else {
        var list = policy.directives['report-uri'];
        if (!list || list.length === 0) continue;
        for (var listIndex = 0; listIndex < list.length; listIndex++) {
          var token = stripReportToken(list[listIndex]!);
          if (token === '') continue;
          var resolved = absoluteUrl(token, fakeDoc);
          if (/^https?:/i.test(resolved)) targets.push(resolved);
        }
      }
      if (targets.length === 0) continue;
      var payload: string | undefined;
      var contentType = 'application/csp-report';
      if (useReportTo) {
        contentType = 'application/reports+json';
        var body = reportingApiBody(
          policy,
          {
            documentURI: fields.documentURI,
            referrer: fields.referrer,
            effectiveDirective: 'frame-ancestors',
            blockedURI: fields.blockedURI,
            sample: '',
            disposition: fields.disposition,
          },
          {},
          0,
        );
        try {
          payload = JSON.stringify([
            {
              type: 'csp-violation',
              url: fields.documentURI,
              body: body,
            },
          ]);
        } catch (error) {
          continue;
        }
      } else {
        var report = {
          'document-uri': childUrl || '',
          referrer: '',
          'violated-directive': 'frame-ancestors',
          'effective-directive': 'frame-ancestors',
          'original-policy': policy.raw,
          'blocked-uri': ancestorUrl || '',
          'status-code': 0,
          disposition: fields.disposition,
        };
        try {
          payload = JSON.stringify({ 'csp-report': report });
        } catch (error) {
          continue;
        }
      }
      var documentOrigin = originOf(childUrl || '');
      var headers = 'content-type\0' + contentType + '\n';
      if (documentOrigin !== '' && documentOrigin !== 'null') {
        headers += 'origin\0' + documentOrigin + '\n';
      }
      for (var tokenIndex = 0; tokenIndex < targets.length; tokenIndex++) {
        try {
          zipHost.__zipFetchSync(
            'POST',
            targets[tokenIndex]!,
            headers,
            payload,
            'follow',
            '',
            '',
            'no-store',
            'omit',
            'no-cors',
            false,
            false,
            childUrl || '',
            'report',
          );
        } catch (error) {}
      }
    }
  };

  (zipHost as unknown as ZipCspAssign).__zipCSPFrameAncestorsAllowed = function (
    policyText: string,
    ancestors: ArrayLike<unknown> | null | undefined,
    childUrl: string,
  ) {
    if (typeof policyText !== 'string' || policyText.trim() === '') return true;
    if (!ancestors || ancestors.length === 0) return true;
    var policies = zipHost.__zipCSPParse(policyText, 'enforce') as ZipCspPolicy[];
    var fakeDoc = { URL: childUrl || '', baseURI: childUrl || '' };
    for (var index = 0; index < policies.length; index++) {
      var policy = policies[index]!;
      var directive = directiveFor(policy, 'frame-ancestors');
      if (directive === null) continue;
      for (var a = 0; a < ancestors.length; a++) {
        var ancestor = String(ancestors[a] || '');
        var allowed = false;
        if (ancestor !== 'null' && ancestor !== '') {
          for (var t = 0; t < directive.list.length; t++) {
            if (urlMatchesSource(ancestor, directive.list[t]!, fakeDoc)) {
              allowed = true;
              break;
            }
          }
        }
        if (!allowed) return false;
      }
    }
    return true;
  };
}
