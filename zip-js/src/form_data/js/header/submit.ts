import { windowState } from '../../../shared/window-state';
import { host as zipHost } from 'zip:host';
import type { FormControlLike, FormDataLike } from './types';
import {
  absoluteAddress,
  enctypeOf,
  submissionAddress,
  submissionEncoding,
  submissionMethod,
  submissionTarget,
  submitterAttribute,
} from './submission-info';
import { encodeActionUrl, queryOf, submissionPayload, withQuery } from './encoding';
import { FormData } from './formdata';

var PLANNED_NAVIGATIONS = new WeakMap<FormControlLike, number>();
var NEXT_PLANNED = 0;

function clickDispatchActive(): boolean {
  var click = (zipHost as unknown as { __zipClickInProgress?: unknown }).__zipClickInProgress;
  return click !== null && click !== undefined;
}

function cancelPlannedSubmissions(form: FormControlLike | null | undefined): void {
  if (form === null || form === undefined) return;
  PLANNED_NAVIGATIONS.delete(form);
}

function planSubmission(form: FormControlLike, run: () => void): void {
  var host = zipHost as unknown as { __zipDefaultSubmit?: boolean };
  if (!clickDispatchActive() || host.__zipDefaultSubmit === true) {
    run();
    return;
  }
  var token = ++NEXT_PLANNED;
  PLANNED_NAVIGATIONS.set(form, token);
  var execute = function () {
    if (PLANNED_NAVIGATIONS.get(form) !== token) return;
    PLANNED_NAVIGATIONS.delete(form);
    run();
  };
  if (typeof globalThis.queueMicrotask === 'function') globalThis.queueMicrotask(execute);
  else Promise.resolve().then(execute);
}

function submitToHost(
  form: FormControlLike,
  data: FormDataLike,
  method: string,
  target: string,
  url: string,
  encoding: unknown,
): boolean {
  if (typeof zipHost.__zipFormSubmitRequest !== 'function') return false;
  return (
    zipHost.__zipFormSubmitRequest(
      url,
      method,
      target,
      enctypeOf(form),
      queryOf(data, encoding),
    ) === true
  );
}

function formNavigationWindow(target: string): unknown {
  if (
    target === '' ||
    target === '_self' ||
    target === '_top' ||
    target === '_parent' ||
    target === '_blank'
  ) {
    return globalThis;
  }
  var document_ = globalThis.document;
  if (
    document_ === null ||
    document_ === undefined ||
    typeof document_.querySelectorAll !== 'function'
  ) {
    return null;
  }
  var frames = document_.querySelectorAll('iframe,frame');
  for (var index = 0; index < frames.length; index++) {
    var frame = frames[index] as unknown as {
      getAttribute?: (name: string) => string | null;
      contentWindow?: unknown;
    };
    var name = typeof frame.getAttribute === 'function' ? frame.getAttribute('name') : null;
    if (
      name !== null &&
      String(name) === target &&
      frame.contentWindow !== null &&
      frame.contentWindow !== undefined
    ) {
      return frame.contentWindow;
    }
  }
  return null;
}

// The referrer that a form submission sends, as the policy of the form's
// document gives it.
function submissionReferrer(form: FormControlLike, address: string): string {
  var document_ = form.ownerDocument;
  var page = '';
  if (
    document_ &&
    typeof document_.URL === 'string' &&
    document_.URL !== '' &&
    document_.URL !== 'about:blank' &&
    document_.URL !== 'about:srcdoc'
  ) {
    page = document_.URL;
  }
  if (
    page === '' &&
    typeof globalThis.location === 'object' &&
    globalThis.location !== null &&
    typeof globalThis.location.href === 'string' &&
    globalThis.location.href !== 'about:blank' &&
    globalThis.location.href !== 'about:srcdoc'
  ) {
    page = globalThis.location.href;
  }
  var policy = '';
  if (typeof zipHost.__zipReferrerPolicyOf === 'function') {
    try {
      policy = String(zipHost.__zipReferrerPolicyOf(form) || '');
    } catch (error) {}
  }
  if (page !== '' && typeof zipHost.__zipReferrerFor === 'function') {
    return String(
      zipHost.__zipReferrerFor(
        page,
        policy === '' ? 'strict-origin-when-cross-origin' : policy,
        address,
      ) || '',
    );
  }
  return '';
}

// A submission whose target names no frame opens a new top-level window of
// that name, as a browser does, with the referrer of the form's document.
function openNamedTarget(form: FormControlLike, target: string, address: string): boolean {
  if (
    target === '' ||
    target === '_self' ||
    target === '_parent' ||
    target === '_top' ||
    target === '_blank'
  ) {
    return false;
  }
  var topWindow = (globalThis.top || globalThis) as unknown as {
    __zipNavigateFrame?: (target: unknown, address: unknown) => unknown;
    __zipOpenFormTarget?: (
      target: unknown,
      address: unknown,
      referrer: unknown,
      policy: unknown,
    ) => unknown;
  };
  if (
    topWindow !== globalThis &&
    typeof windowState(topWindow)['navigateFrame'] === 'function' &&
    (windowState(topWindow)['navigateFrame'] as (...args: unknown[]) => unknown)(
      target,
      address,
    ) === true
  ) {
    return true;
  }
  if (typeof topWindow.__zipOpenFormTarget !== 'function') {
    return false;
  }
  var policy = '';
  if (typeof zipHost.__zipReferrerPolicyOf === 'function') {
    try {
      policy = String(zipHost.__zipReferrerPolicyOf(form) || '');
    } catch (error) {}
  }
  var referrer = submissionReferrer(form, address);
  return topWindow.__zipOpenFormTarget(target, address, referrer, policy) !== null;
}

function submitForm(
  form: FormControlLike | null | undefined,
  submitter: FormControlLike | null | undefined,
): void {
  if (form === null || form === undefined) return;
  if ((form as unknown as { isConnected?: boolean }).isConnected === false) return;
  var encoding = submissionEncoding(form);
  var data = new (FormData as unknown as {
    new (form: unknown, submitter: unknown, encoding: string): FormDataLike;
  })(form, submitter, encoding);
  var method = submissionMethod(form, submitter);
  // A dialog submission closes the ancestor dialog.
  if (method === 'dialog') {
    var dialog = form.parentNode;
    while (
      dialog !== null &&
      dialog !== undefined &&
      (dialog.nodeType !== 1 || dialog.localName !== 'dialog')
    ) {
      dialog = dialog.parentNode;
    }
    if (
      dialog !== null &&
      dialog !== undefined &&
      typeof zipHost.__zipDialogSubmit === 'function'
    ) {
      zipHost.__zipDialogSubmit(dialog, submitter || null);
    }
    return;
  }
  var target = submissionTarget(form, submitter);
  var address = submissionAddress(form, submitter);
  var policyDocument = form.ownerDocument || globalThis.document;
  if (
    policyDocument !== null &&
    policyDocument !== undefined &&
    typeof zipHost.__zipCSPAllowFetch === 'function'
  ) {
    var actionUrl = absoluteAddress(form, address);
    if (
      zipHost.__zipCSPAllowFetch(policyDocument, 'form-action', actionUrl, {
        effective: 'form-action',
        element: form,
      }) === false
    ) {
      return;
    }
  }
  var query = queryOf(data, encoding);
  var payload = method === 'post' ? submissionPayload(form, data, encoding) : null;
  var url: string;
  if (method === 'get') {
    url = withQuery(address, query);
    if (query === '' && url.indexOf('?') < 0) {
      var hash = url.indexOf('#');
      if (hash < 0) url = url + '?';
      else url = url.slice(0, hash) + '?' + url.slice(hash);
    }
  } else {
    url = address;
  }
  url = encodeActionUrl(absoluteAddress(form, url), encoding);
  var actionAttribute = submitterAttribute(submitter, 'formaction');
  if (actionAttribute === null && typeof form.getAttribute === 'function') {
    actionAttribute = form.getAttribute('action') as string | null;
  }
  var replace = method === 'get' && (actionAttribute === null || String(actionAttribute) === '');
  var navigationWindow = (target === '_blank' ? null : formNavigationWindow(target)) as {
    __zipNavigationNavigate?: (...args: unknown[]) => unknown;
  } | null;
  var sourceElement = submitter !== null && submitter !== undefined ? submitter : form;
  var userInitiated = (windowState(globalThis)['userInitiatedClick'] as unknown as boolean) === true;
  if (submitter !== null && submitter !== undefined) cancelPlannedSubmissions(form);
  planSubmission(form, function () {
    if (
      navigationWindow !== null &&
      navigationWindow !== undefined &&
      typeof windowState(navigationWindow)['navigationNavigate'] === 'function'
    ) {
      (windowState(navigationWindow)['navigationNavigate'] as (...args: unknown[]) => unknown)(url, {
        type: replace ? 'replace' : 'push',
        replace: replace,
        crossDocument: true,
        userInitiated: userInitiated,
        sourceElement: sourceElement,
        formData: method === 'post' ? data : null,
        formSubmission: payload,
      });
      return;
    }
    if (target === '_blank') {
      if (typeof globalThis.open === 'function') {
        globalThis.open(url, '_blank');
      }
      return;
    }
    var hostTarget = target === '' || target === '_self' || target === '_parent' || target === '_top';
    // A `POST` carries a body the frame loader cannot send, and a navigation of
    // the page itself needs the engine, so both ask the host first.
    if (method === 'post' || hostTarget) {
      if (submitToHost(form, data, method, target, url, encoding)) return;
      if (method === 'post') return;
    }
    if (
      !hostTarget &&
      typeof windowState(globalThis)['navigateFrame'] === 'function' &&
      (windowState(globalThis)['navigateFrame'] as (...args: unknown[]) => unknown)(
        target,
        url,
      ) === true
    ) {
      return;
    }
    openNamedTarget(form, target, url);
    // `_self`, `_parent` and `_top` need the navigation of the host.
  });
}

export function installSubmit(): void {
  (zipHost as unknown as { __zipFormSubmit: unknown }).__zipFormSubmit = function (
    form: FormControlLike | null | undefined,
    submitter: FormControlLike | null | undefined,
  ) {
    submitForm(form, submitter === undefined ? null : submitter);
  };
}
