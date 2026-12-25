// Builds a frame document: plans the request, reads the response, parses it
// and opens and configures its realm.
import { host as zipHost } from 'zip:host';
import { windowState } from '../../../shared/window-state';
import type { FrameDocument, FrameElement, FrameWindow } from './types';
import { planFrameRequest } from './build-request';
import { loadFrameResponse } from './build-response';
import { parseFrameDocument } from './build-parse';
import { configureFrameWindow } from './build-window';
import { finishFrameNavigation } from './build-finish';

// Parses the source into a document of the session store and opens the realm
// of the frame over it. A frame owns one realm per document, as a browser
// gives one realm per window, so its scripts, its globals and its node
// wrappers belong to the frame and not to the page.
export function buildFrame(frame: FrameElement, source: string): FrameDocument | boolean | null {
  var plan = planFrameRequest(frame, source);
  var response = loadFrameResponse({
    frame: frame,
    source: source,
    url: plan.url,
    loadUrl: plan.loadUrl,
    pageUrl: plan.pageUrl,
    requestPolicy: plan.requestPolicy,
    submission: plan.submission,
    parentCspDocument: plan.parentCspDocument,
    frameDirective: plan.frameDirective,
    requiredCsp: plan.requiredCsp,
    popupFrame: plan.popupFrame,
    content: plan.content,
    frameCspBlocked: plan.frameCspBlocked,
  });
  if (response === null) {
    return false;
  }
  var parsed = parseFrameDocument(response.text, plan.path, response.responseType);
  if (parsed === null) {
    return false;
  }
  // The realm of the frame opens first, so the one wrapper of its document is
  // built in that realm. The page and the frame then read the same object,
  // and it carries the prototypes of the frame, as a browser gives one
  // wrapper per node whichever window reads it.
  var window_ = zipHost.__zipOpenFrameRealm(parsed.__node) as FrameWindow | null | undefined;
  if (window_ !== undefined && window_ !== null) {
    // The storage event broadcast walks the child windows of a document
    // without a DOM scan on every mutation.
    try {
      var parentState = windowState(globalThis);
      var childWindows = parentState['storageChildWindows'];
      if (!Array.isArray(childWindows)) {
        childWindows = [];
        parentState['storageChildWindows'] = childWindows;
      }
      var previousWindow = (frame as unknown as { __zipStorageWindow?: unknown })
        .__zipStorageWindow;
      if (previousWindow !== undefined && previousWindow !== null) {
        var previousIndex = (childWindows as unknown[]).indexOf(previousWindow);
        if (previousIndex >= 0) (childWindows as unknown[]).splice(previousIndex, 1);
      }
      (frame as unknown as { __zipStorageWindow?: unknown }).__zipStorageWindow = window_;
      (childWindows as unknown[]).push(window_);
    } catch (error) {}
  }
  if (window_ === undefined || window_ === null) {
    return false;
  }
  configureFrameWindow({
    frame: frame,
    window_: window_,
    responseType: response.responseType,
    responseCharset: response.responseCharset,
    url: plan.url,
    isSrcdoc: plan.isSrcdoc,
    isJavascript: plan.isJavascript,
    finalUrl: response.finalUrl,
    pageUrl: plan.pageUrl,
  });
  var document_ = window_.document;
  finishFrameNavigation({
    frame: frame,
    window_: window_,
    document_: document_,
    parsed: parsed,
    source: source,
    url: plan.url,
    isSrcdoc: plan.isSrcdoc,
    isJavascript: plan.isJavascript,
    finalUrl: response.finalUrl,
    loadUrl: plan.loadUrl,
    pageUrl: plan.pageUrl,
    requestPolicy: plan.requestPolicy,
    content: plan.content,
    referrer: plan.referrer,
    responsePolicy: response.responsePolicy,
    responsePermissionsPolicy: response.responsePermissionsPolicy,
    frameCspBlocked: response.frameCspBlocked,
    requiredCsp: plan.requiredCsp,
    responseReportingEndpoints: response.responseReportingEndpoints,
    responseReportTo: response.responseReportTo,
    responseCsp: response.responseCsp,
    responseCspReportOnly: response.responseCspReportOnly,
    responseRefresh: response.responseRefresh,
    text: response.text,
    access: plan.access,
  });
  return true;
}
