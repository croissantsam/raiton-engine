// Reads the frame content and applies the response and policy checks.
import { host as zipHost } from 'zip:host';
import { windowState } from '../../../shared/window-state';
import type { FrameDocument, FrameElement, FrameResource } from './types';
import { originOfUrl } from './csp-host';
import { requiredCspEnforced } from './csp-directive';
import { checkFrameAncestors, frameAncestorUrls } from './frame-ancestors';
import { textOf } from './lifecycle';
import { javascriptUrlAllowed } from './url-policy';
import { enforcedCspHasFrameAncestors, xFrameOptionsBlocked } from './x-frame-options';

export interface FrameResponseInput {
  frame: FrameElement;
  source: string;
  url: string;
  loadUrl: string;
  pageUrl: string;
  requestPolicy: string;
  submission: unknown;
  parentCspDocument: FrameDocument | null | undefined;
  frameDirective: string;
  requiredCsp: string;
  popupFrame: boolean;
  content: FrameResource | null;
  frameCspBlocked: boolean;
}

export interface FrameResponse {
  text: string;
  finalUrl: string;
  responseType: string | null;
  responseCharset: string | null;
  responsePolicy: string | null;
  responseRefresh: string | null;
  responseCsp: string | null;
  responseCspReportOnly: string | null;
  responseReportingEndpoints: string | null;
  responseReportTo: string | null;
  responsePermissionsPolicy: string | null;
  frameCspBlocked: boolean;
}

export function loadFrameResponse(input: FrameResponseInput): FrameResponse | null {
  var frame = input.frame;
  var source = input.source;
  var url = input.url;
  var loadUrl = input.loadUrl;
  var pageUrl = input.pageUrl;
  var requestPolicy = input.requestPolicy;
  var submission = input.submission as { contentType?: unknown; body?: unknown } | null | undefined;
  var parentCspDocument = input.parentCspDocument;
  var frameDirective = input.frameDirective;
  var requiredCsp = input.requiredCsp;
  var popupFrame = input.popupFrame;
  var content = input.content;
  var frameCspBlocked = input.frameCspBlocked;
  var text: string;
  var finalUrl = '';
  var responseType: string | null = null;
  var responseCharset: string | null = null;
  var responsePolicy: string | null = null;
  var responseRefresh: string | null = null;
  var responseCsp: string | null = null;
  var responseCspReportOnly: string | null = null;
  var responseXfo: string[] = [];
  var responseAllowCspFrom: string | null = null;
  var responseReportingEndpoints: string | null = null;
  var responseReportTo: string | null = null;
  var responsePermissionsPolicy: string | null = null;
  var frameAncestorsBlocked = false;
  if (
    source.slice(0, 4) === 'src:' &&
    /^blob:/i.test(url) &&
    typeof zipHost.__zipObjectUrl === 'function' &&
    typeof Blob !== 'undefined' &&
    typeof (Blob as unknown as { __bytes?: unknown }).__bytes === 'function'
  ) {
    var blob = zipHost.__zipObjectUrl(url) as { type?: unknown } | null | undefined;
    if (blob === undefined || blob === null) {
      return null;
    }
    var bytes = (Blob as unknown as { __bytes: (value: unknown) => unknown }).__bytes(blob);
    text = new globalThis.TextDecoder('utf-8').decode(bytes as AllowSharedBufferSource);
    finalUrl = url;
    responseType = typeof blob.type === 'string' && blob.type !== '' ? blob.type : 'text/html';
  } else if (frameCspBlocked) {
    text = '';
    responseType = 'text/html';
    finalUrl = url;
  } else if (content !== null && content !== undefined) {
    if (content.text === null || content.text === undefined) {
      return null;
    }
    text = String(content.text);
    finalUrl = typeof content.url === 'string' ? content.url : '';
    if (typeof content.referrerPolicy === 'string' && content.referrerPolicy !== '') {
      responsePolicy = content.referrerPolicy;
    }
    if (typeof content.refresh === 'string' && content.refresh !== '') {
      responseRefresh = content.refresh;
    }
    if (typeof content.contentSecurityPolicy === 'string' && content.contentSecurityPolicy !== '') {
      responseCsp = content.contentSecurityPolicy;
    }
    if (
      typeof content.contentSecurityPolicyReportOnly === 'string' &&
      content.contentSecurityPolicyReportOnly !== ''
    ) {
      responseCspReportOnly = content.contentSecurityPolicyReportOnly;
    }
    if (typeof content.xFrameOptions === 'string' && content.xFrameOptions !== '') {
      responseXfo = content.xFrameOptions.split('\n');
    }
    if (typeof content.allowCspFrom === 'string' && content.allowCspFrom !== '') {
      responseAllowCspFrom = content.allowCspFrom;
    }
    if (typeof content.reportingEndpoints === 'string' && content.reportingEndpoints !== '') {
      responseReportingEndpoints = content.reportingEndpoints;
    }
    if (typeof content.reportTo === 'string' && content.reportTo !== '') {
      responseReportTo = content.reportTo;
    }
    if (
      typeof (content as Record<string, unknown>)['permissionsPolicy'] === 'string' &&
      (content as Record<string, unknown>)['permissionsPolicy'] !== ''
    ) {
      responsePermissionsPolicy = (content as Record<string, unknown>)[
        'permissionsPolicy'
      ] as string;
    }
    if (typeof content.contentType === 'string') {
      responseCharset =
        typeof zipHost.__zipMimeCharset === 'function'
          ? (zipHost.__zipMimeCharset(content.contentType) as string | null)
          : null;
      responseType = content.contentType.split(';')[0]!.trim().toLowerCase();
    }
    var redirectDirective =
      submission !== undefined && submission !== null ? 'form-action' : frameDirective;
    if (
      finalUrl !== '' &&
      finalUrl !== loadUrl &&
      parentCspDocument !== null &&
      parentCspDocument !== undefined &&
      typeof zipHost.__zipCSPAllowFetch === 'function' &&
      zipHost.__zipCSPAllowFetch(parentCspDocument, redirectDirective, finalUrl, {
        effective: redirectDirective,
        element: frame,
        blockedURI: loadUrl,
      }) === false
    ) {
      frameCspBlocked = true;
      try {
        frame.__zipCspBlocked = true;
      } catch (error) {}
    }
  } else if (source.slice(0, 4) === 'src:' && /^javascript:/i.test(url)) {
    // A `javascript:` URL replaces the frame document with the text of its
    // result, parsed as HTML in the realm of the page. The URL parser first
    // removes line breaks and encodes the characters that a URL carries.
    var code = url.slice(11);
    try {
      var hereHref = globalThis.location && globalThis.location.href;
      var parsedJavascript = new globalThis.URL(url, hereHref || undefined);
      if (parsedJavascript.protocol === 'javascript:') {
        code = parsedJavascript.href.slice('javascript:'.length);
      }
    } catch (error) {}
    try {
      code = decodeURIComponent(code);
    } catch (error) {}
    var value = '';
    var javascriptOwner = frame.ownerDocument || globalThis.document;
    if (javascriptUrlAllowed(javascriptOwner, frame, url)) {
      try {
        var trusted = windowState(globalThis)['evalTrusted'] as unknown;
        if (typeof trusted === 'function') {
          value = String((trusted as (text: string) => unknown)(code));
        } else {
          value = String((0, eval)(code));
        }
      } catch (error) {}
    } else {
      frame.__zipJavascriptBlocked = true;
    }
    text = value;
    responseType = 'text/html';
  } else {
    var sourceText = textOf(source);
    if (sourceText === null) {
      return null;
    }
    text = sourceText;
  }
  if (
    !frameCspBlocked &&
    requiredCsp !== '' &&
    ((content !== null && content !== undefined) ||
      (source.slice(0, 4) === 'src:' && /^blob:/i.test(url)))
  ) {
    var enforcementTexts = [];
    if (responseCsp !== null) {
      var rawPolicies = responseCsp.split('\n');
      for (var rawIndex = 0; rawIndex < rawPolicies.length; rawIndex++) {
        if (rawPolicies[rawIndex]!.trim() !== '') {
          enforcementTexts.push(rawPolicies[rawIndex]!);
        }
      }
    }
    var enforcementDecision = requiredCspEnforced(
      requiredCsp,
      enforcementTexts,
      originOfUrl(finalUrl || loadUrl),
      finalUrl || loadUrl,
      responseAllowCspFrom,
    );
    if (!enforcementDecision.allowed) {
      frameCspBlocked = true;
      try {
        frame.__zipCspBlocked = true;
        frame.__zipCspOpaqueBlocked = true;
      } catch (error) {}
    } else if (enforcementDecision.applyRequired) {
      responseCsp =
        responseCsp === null || responseCsp === '' ? requiredCsp : responseCsp + '\n' + requiredCsp;
    }
  }
  if (frameCspBlocked) {
    text = '';
    responseType = 'text/html';
    finalUrl = url;
    responseCsp = null;
    responseCspReportOnly = null;
    responseXfo = [];
    responseRefresh = null;
  }
  frameAncestorsBlocked = checkFrameAncestors(
    frame,
    responseCsp,
    responseCspReportOnly,
    finalUrl,
    loadUrl,
    responseReportingEndpoints,
    responseReportTo,
  );
  if (frameAncestorsBlocked) {
    return null;
  }
  // X-Frame-Options applies to a document in a frame, and an enforced CSP
  // `frame-ancestors` directive overrides it.
  if (
    !popupFrame &&
    !frameCspBlocked &&
    responseXfo.length > 0 &&
    !enforcedCspHasFrameAncestors(responseCsp) &&
    xFrameOptionsBlocked(responseXfo, finalUrl || loadUrl, frameAncestorUrls(frame))
  ) {
    return null;
  }
  return {
    text: text,
    finalUrl: finalUrl,
    responseType: responseType,
    responseCharset: responseCharset,
    responsePolicy: responsePolicy,
    responseRefresh: responseRefresh,
    responseCsp: responseCsp,
    responseCspReportOnly: responseCspReportOnly,
    responseReportingEndpoints: responseReportingEndpoints,
    responseReportTo: responseReportTo,
    responsePermissionsPolicy: responsePermissionsPolicy,
    frameCspBlocked: frameCspBlocked,
  };
}
