import type { FormControlLike } from './types';
import { asciiLowerText } from './controls';

function submitterAttribute(
  submitter: FormControlLike | null | undefined,
  name: string,
): string | null {
  if (submitter === null || submitter === undefined || typeof submitter.getAttribute !== 'function')
    return null;
  var value = submitter.getAttribute(name);
  return value === null ? null : String(value);
}

function submissionMethod(
  form: FormControlLike,
  submitter: FormControlLike | null | undefined,
): string {
  var override = submitterAttribute(submitter, 'formmethod');
  var text =
    override !== null
      ? override
      : String(form.method === undefined || form.method === null ? 'get' : form.method);
  text = text.toLowerCase();
  return text === 'post' || text === 'dialog' ? text : 'get';
}

function submissionTarget(
  form: FormControlLike,
  submitter: FormControlLike | null | undefined,
): string {
  var override = submitterAttribute(submitter, 'formtarget');
  if (override !== null) return override;
  return String(form.target === undefined || form.target === null ? '' : form.target);
}

// The address of a submission, as the page writes it. A relative action
// stays relative, so the frame loader resolves it against the address of the
// page, as a browser does. A missing or empty action is the document itself.
function submissionAddress(
  form: FormControlLike,
  submitter: FormControlLike | null | undefined,
): string {
  var attribute = submitterAttribute(submitter, 'formaction');
  if (attribute === null && typeof form.getAttribute === 'function') {
    attribute = form.getAttribute!('action') as string | null;
    if (attribute !== null) attribute = String(attribute);
  }
  if (attribute !== null && attribute !== '') return attribute;
  var document = form.ownerDocument;
  var url = document === null || document === undefined ? null : document.URL;
  return String(url === undefined || url === null ? '' : url);
}

// A window needs an absolute address. A relative action resolves against the
// base URL of the document, while an empty or missing action is already the
// absolute URL of the document from `submissionAddress`.
function absoluteAddress(form: FormControlLike, url: string): string {
  var document = form.ownerDocument;
  var base = document === null || document === undefined ? null : document.baseURI;
  if (typeof base !== 'string' || base === '') {
    base = document === null || document === undefined ? null : document.URL;
  }
  if (typeof base !== 'string' || base === '') return url;
  try {
    return new URL(url, base).href;
  } catch (error) {
    return url;
  }
}

function canonicalEncoding(label: unknown): string {
  var lower = asciiLowerText(String(label).trim());
  if (lower === '' || lower === 'utf-8' || lower === 'utf8' || lower === 'unicode-1-1-utf-8')
    return 'UTF-8';
  if (
    lower === 'iso-8859-1' ||
    lower === 'latin1' ||
    lower === 'iso8859-1' ||
    lower === 'windows-1252' ||
    lower === 'cp1252' ||
    lower === 'us-ascii' ||
    lower === 'ascii'
  )
    return 'windows-1252';
  return String(label).trim();
}

function submissionEncoding(form: FormControlLike | null | undefined): string {
  if (form === null || form === undefined) return 'UTF-8';
  var raw = typeof form.acceptCharset === 'string' ? form.acceptCharset : '';
  var labels = raw.split(',');
  for (var index = 0; index < labels.length; index++) {
    var label = labels[index]!;
    if (label.trim() !== '') return canonicalEncoding(label);
  }
  var document_ = form.ownerDocument;
  if (
    document_ !== null &&
    document_ !== undefined &&
    typeof document_.characterSet === 'string' &&
    document_.characterSet !== ''
  ) {
    return canonicalEncoding(document_.characterSet);
  }
  return 'UTF-8';
}

function enctypeOf(form: FormControlLike): string {
  var value = form.enctype;
  return typeof value === 'string' && value !== '' ? value : 'application/x-www-form-urlencoded';
}

// A submission the realm cannot perform alone reaches the host through this
// hook. A host with no navigation refuses, and the realm keeps the fallbacks.

export {
  submitterAttribute,
  submissionMethod,
  submissionTarget,
  submissionAddress,
  absoluteAddress,
  canonicalEncoding,
  submissionEncoding,
  enctypeOf,
};
