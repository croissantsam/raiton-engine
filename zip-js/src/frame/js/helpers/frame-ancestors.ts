// The `frame-ancestors` check of a frame document response.
//
// The check walks the ancestor chain of the page that embeds the frame and
// reports a blocked reply or a report-only violation to the CSP host.
import { host as zipHost } from 'zip:host';
import { windowState } from '../../../shared/window-state';
import type { FrameElement } from './types';

// Returns the URLs of the embedding documents, nearest ancestor first.
// The walk starts at the document that owns the frame element, so a frame
// built for a nested document sees its own embedder and not the top page.
export function frameAncestorUrls(frame?: FrameElement): string[] {
  var ancestors: string[] = [];
  var ancestorWindow: unknown = globalThis;
  if (frame !== undefined) {
    try {
      var ownerDocument = (frame as unknown as { ownerDocument?: { defaultView?: unknown } })
        .ownerDocument;
      if (ownerDocument && ownerDocument.defaultView) {
        ancestorWindow = ownerDocument.defaultView;
      }
    } catch (error) {}
  }
  var ancestorGuard = 0;
  while (ancestorWindow && ancestorGuard < 32) {
    ancestorGuard += 1;
    if ((windowState(ancestorWindow)['opaqueOrigin'] as unknown) === true) {
      ancestors.push('null');
    } else {
      var ancestorUrl = '';
      try {
        ancestorUrl =
          ((ancestorWindow as unknown as { location?: { href?: string } }).location &&
            (ancestorWindow as unknown as { location: { href?: string } }).location.href) ||
          '';
      } catch (error) {}
      if (ancestorUrl === '') {
        try {
          ancestorUrl =
            (windowState(ancestorWindow)['realmDocumentUrl'] as string | undefined) || '';
        } catch (error) {}
      }
      ancestors.push(ancestorUrl || 'null');
    }
    var parentWindow: unknown = null;
    try {
      parentWindow = (ancestorWindow as unknown as { parent?: unknown }).parent;
    } catch (error) {
      parentWindow = null;
    }
    if (!parentWindow || parentWindow === ancestorWindow) break;
    ancestorWindow = parentWindow;
  }
  return ancestors;
}

export function checkFrameAncestors(
  frame: FrameElement,
  responseCsp: string | null,
  responseCspReportOnly: string | null,
  finalUrl: string,
  loadUrl: string,
  responseReportingEndpoints: string | null,
  responseReportTo: string | null,
): boolean {
  var frameAncestorsBlocked = false;
  if (
    frame.__zipPopup !== true &&
    (responseCsp !== null || responseCspReportOnly !== null) &&
    typeof zipHost.__zipCSPFrameAncestorsAllowed === 'function'
  ) {
    var ancestors = frameAncestorUrls(frame);
    if (ancestors.length > 0) {
      var reportAncestor = ancestors.length > 0 ? ancestors[0] : '';
      if (
        responseCsp !== null &&
        !zipHost.__zipCSPFrameAncestorsAllowed(responseCsp, ancestors, finalUrl || loadUrl)
      ) {
        frameAncestorsBlocked = true;
        try {
          frame.__zipCspBlocked = true;
        } catch (error) {}
        if (typeof zipHost.__zipCSPReportFrameAncestors === 'function') {
          zipHost.__zipCSPReportFrameAncestors(
            responseCsp,
            'enforce',
            finalUrl || loadUrl,
            reportAncestor,
            responseReportingEndpoints,
            responseReportTo,
          );
        }
      }
      if (
        responseCspReportOnly !== null &&
        !zipHost.__zipCSPFrameAncestorsAllowed(
          responseCspReportOnly,
          ancestors,
          finalUrl || loadUrl,
        ) &&
        typeof zipHost.__zipCSPReportFrameAncestors === 'function'
      ) {
        zipHost.__zipCSPReportFrameAncestors(
          responseCspReportOnly,
          'report-only',
          finalUrl || loadUrl,
          reportAncestor,
          responseReportingEndpoints,
          responseReportTo,
        );
      }
    }
  }
  return frameAncestorsBlocked;
}
