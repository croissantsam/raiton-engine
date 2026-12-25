import { host as zipHost } from 'zip:host';
import { Document } from './document-class';
import { windowState } from '../../../../shared/window-state';

export function installDesignMode(): void {
  // `document.designMode` is a state of one document: `off` until a script
  // turns it on, and a value other than `on` or `off` is ignored. The command

  // API reads it, and an editing command runs only while it is on.
  var DESIGN_MODE = new WeakMap();
  var COMMANDS: Record<string, boolean> = {
    delete: true,
    forwarddelete: true,
    inserthtml: true,
    inserttext: true,
    insertparagraph: true,
    insertlinebreak: true,
    undo: true,
    redo: true,
    selectall: true,
    bold: true,
    italic: true,
    underline: true,
    strikethrough: true,
    subscript: true,
    superscript: true,
    createlink: true,
    unlink: true,
    formatblock: true,
    indent: true,
    outdent: true,
    copy: true,
    cut: true,
    paste: true,
  };
  Object.defineProperty(Document.prototype, 'designMode', {
    get: function (this: Document) {
      return DESIGN_MODE.get(this) === true ? 'on' : 'off';
    },
    set: function (this: Document, value: unknown) {
      var text = String(value).toLowerCase();
      if (text === 'on') DESIGN_MODE.set(this, true);
      else if (text === 'off') DESIGN_MODE.set(this, false);
    },
    configurable: true,
  });
  zipHost.__zipDesignMode = function (document: Document): boolean {
    return DESIGN_MODE.get(document) === true;
  } as unknown as (...args: unknown[]) => unknown;
  // The command API belongs to an HTML document alone: another document
  // throws `InvalidStateError`, as the standard says.
  function requireHtmlDocument(document: Document): void {
    if (document.contentType !== 'text/html') {
      throw new DOMException('The document is not an HTML document', 'InvalidStateError');
    }
  }
  Document.prototype.queryCommandSupported = function (this: Document, command: unknown) {
    requireHtmlDocument(this);
    return COMMANDS[String(command).toLowerCase()] === true;
  };
  Document.prototype.queryCommandEnabled = function (this: Document, command: unknown) {
    requireHtmlDocument(this);
    var name = String(command).toLowerCase();
    if (COMMANDS[name] !== true) return false;
    if (DESIGN_MODE.get(this) === true) return true;
    return focusedControl(this) !== null;
  };

  // The text control that has the focus of a document, or null. The focus
  // state belongs to `interfaces`, so the read goes through its hook.
  function focusedControl(document: Document):
    | (Element & {
        value?: unknown;
        selectionStart?: number | null;
        selectionEnd?: number | null;
        setRangeText?: (...args: unknown[]) => unknown;
        select?: () => unknown;
      })
    | null {
    var activeElement = windowState(globalThis)['activeElement'];
    var active = (
      typeof activeElement === 'function'
        ? (activeElement as (doc: unknown) => unknown)(document)
        : null
    ) as
      | (Element & {
          value?: unknown;
          selectionStart?: number | null;
          selectionEnd?: number | null;
          setRangeText?: (...args: unknown[]) => unknown;
          select?: () => unknown;
        })
      | null;
    if (active === null || active === undefined || active === document.body) return null;
    return active.localName === 'input' || active.localName === 'textarea' ? active : null;
  }

  // `execCommand('delete')`: the selection goes, or the character before the
  // caret of a focused text control.
  zipHost.__zipDeleteSelection = function (document: Document): boolean {
    var selection = (
      typeof globalThis.getSelection === 'function' ? globalThis.getSelection() : null
    ) as Selection | null | undefined;
    if (selection === null || selection === undefined) return false;
    if (selection.isCollapsed === true) {
      var control = focusedControl(document);
      if (control === null) return false;
      var value = String(control.value);
      var start = control.selectionStart === null ? value.length : control.selectionStart!;
      var end = control.selectionEnd === null ? value.length : control.selectionEnd!;
      if (start === end) {
        if (start === 0) return false;
        control.setRangeText!('', start - 1, end, 'end');
      } else {
        control.setRangeText!('', start, end, 'end');
      }
      return true;
    }
    selection.deleteFromDocument();
    return true;
  } as unknown as (...args: unknown[]) => unknown;

  // `execCommand('insertHTML')`: a focused text control takes the text of the
  // markup, and a design-mode document takes its nodes at the selection.
  zipHost.__zipInsertHTML = function (document: Document, html: unknown): unknown {
    var text = String(html);
    var parsed: Document | null = null;
    try {
      if (typeof globalThis.DOMParser === 'function') {
        parsed = new globalThis.DOMParser().parseFromString(text, 'text/html');
      }
    } catch (error) {
      parsed = null;
    }
    var control = focusedControl(document);
    if (control !== null) {
      var plain = parsed === null || parsed.body === null ? text : parsed.body.textContent;
      return zipHost.__zipInsertText(control, plain === null ? '' : String(plain));
    }
    if (DESIGN_MODE.get(document) !== true) return false;
    var selection = (
      typeof globalThis.getSelection === 'function' ? globalThis.getSelection() : null
    ) as Selection | null | undefined;
    if (selection === null || selection === undefined || selection.rangeCount === 0) return false;
    var body = parsed === null ? null : parsed.body;
    if (body === null) return false;
    var range = selection.getRangeAt(0);
    range.deleteContents();
    var fragment = document.createDocumentFragment();
    while (body.firstChild !== null) fragment.appendChild(body.firstChild);
    range.insertNode(fragment);
    return true;
  } as unknown as (...args: unknown[]) => unknown;

  // `execCommand('selectAll')`: the value of a focused text control, or the
  // contents of the topmost modal dialog, or the body of the document.
  zipHost.__zipSelectAll = function (document: Document): boolean {
    var control = focusedControl(document);
    if (control !== null) {
      control.select!();
      return true;
    }
    var selection = (
      typeof globalThis.getSelection === 'function' ? globalThis.getSelection() : null
    ) as Selection | null | undefined;
    var body = document.body;
    if (selection === null || selection === undefined || body === null) return false;
    var target = body;
    var topLayer = zipHost.__zipDialogTopLayer;
    if (Array.isArray(topLayer)) {
      for (var index = topLayer.length - 1; index >= 0; index--) {
        var dialog = topLayer[index] as Element | null | undefined;
        if (
          dialog !== null &&
          dialog !== undefined &&
          dialog.isConnected === true &&
          dialog.ownerDocument === document &&
          typeof dialog.matches === 'function' &&
          dialog.matches(':modal') === true
        ) {
          target = dialog as HTMLElement;
          break;
        }
      }
    }
    var range = document.createRange();
    range.selectNodeContents(target);
    selection.removeAllRanges();
    selection.addRange(range);
    return true;
  } as unknown as (...args: unknown[]) => unknown;
}
