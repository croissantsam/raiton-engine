// `Node.moveBefore`.
//
// The DOM standard says that a move keeps the state of the node (focus,
// animation, iframe) while `insertBefore` of an attached node removes and
// re-inserts it. Zip has no such state yet, so the method walks the same tree
// steps as the standard, validates them, and then calls `removeChild` and
// `insertBefore` so that the mutation observers and the live ranges see a
// removal and an insertion.
import { host as zipHost } from 'zip:host';

(function () {
  'use strict';

  interface MoveNode {
    nodeType: number;
    parentNode: MoveNode | null;
    localName?: string;
    nonce?: string | null;
    selected?: boolean;
    querySelectorAll?: (selector: string) => ArrayLike<unknown>;
    getAttribute?: (name: string) => string | null;
    setAttribute?: (name: string, value: string) => void;
    removeChild: (child: MoveNode) => MoveNode;
    insertBefore: (node: MoveNode, child: unknown) => MoveNode;
  }

  interface MoveHost {
    __zipShadowHost?: (node: unknown) => unknown;
    __zipEnsureMove: (
      parent: unknown,
      node: unknown,
      child: unknown,
      sameRoot: boolean,
      inside: boolean,
    ) => void;
    __zipSuppressConnection?: unknown;
    __zipSuppressFrameUnload?: unknown;
    __zipSuppressFocusReset?: unknown;
    __zipSuppressFrameDisconnect?: unknown;
    __zipMoveBeforeFormOwners?: (node: unknown) => void;
    __zipCustomElementMoved?: (node: unknown) => void;
    __zipMoveFocusFixup?: (node: unknown) => void;
    __zipMoveHoverFixup?: (node: unknown) => void;
    __zipPrototypes: { element: object; fragment: object };
    __zipParentNode: { moveBefore?: unknown };
  }

  var host = zipHost as unknown as MoveHost;

  // The host of a shadow root, or null for a node in no shadow tree.
  function shadowHost(node: MoveNode): unknown {
    var hook = host.__zipShadowHost;
    return typeof hook === 'function' ? hook(node) : null;
  }

  // The root of a node, following each shadow root to its host.
  function shadowIncludingRoot(node: MoveNode): MoveNode {
    var current = node;
    for (;;) {
      while (current.parentNode !== null) {
        current = current.parentNode;
      }
      var hostNode = shadowHost(current);
      if (hostNode === null || hostNode === undefined) {
        return current;
      }
      current = hostNode as MoveNode;
    }
  }

  // True when `candidate` is `of`, one of its ancestors, or the host of the
  // shadow tree that holds one of its ancestors.
  function hostIncludingInclusiveAncestor(candidate: MoveNode, of: MoveNode): boolean {
    var current = of;
    for (;;) {
      if (current === candidate) {
        return true;
      }
      var parent = current.parentNode;
      if (parent !== null) {
        current = parent;
        continue;
      }
      var hostNode = shadowHost(current);
      if (hostNode === null || hostNode === undefined) {
        return false;
      }
      current = hostNode as MoveNode;
    }
  }

  function moveBefore(this: MoveNode, node: MoveNode, child: unknown): void {
    if (arguments.length < 2) {
      throw new TypeError('2 arguments required, but only ' + arguments.length + ' present.');
    }
    // A move compares shadow-including roots, and the shadow trees live in
    // JavaScript, so the two tree checks run here and the host checks the rest.
    var sameRoot = shadowIncludingRoot(this) === shadowIncludingRoot(node);
    var inside = hostIncludingInclusiveAncestor(node, this);
    host.__zipEnsureMove(this, node, child, sameRoot, inside);
    if (node === child) {
      return;
    }
    // An option keeps the selectedness it had before the move. Writing the
    // current value back marks it as set by the page, so it survives leaving
    // its select, as the selectedness update of the HTML standard says.
    if (node.nodeType === 1 && typeof node.localName === 'string') {
      var options: ArrayLike<unknown> =
        node.localName === 'option'
          ? [node]
          : typeof node.querySelectorAll === 'function'
            ? node.querySelectorAll('option')
            : [];
      for (var optionIndex = 0; optionIndex < options.length; optionIndex += 1) {
        var option = options[optionIndex];
        if (option !== null && typeof option === 'object') {
          var candidate = option as { selected?: unknown };
          if (typeof candidate.selected === 'boolean') {
            var wasSelected = candidate.selected;
            candidate.selected = wasSelected;
          }
        }
      }
    }
    var parent = node.parentNode;
    // A move keeps the nonce of the node, while the insertion at its end
    // hides it. Save both the IDL value and the content attribute, because
    // the test reads the attribute and the insertion clears it.
    var nonce = node.nodeType === 1 && typeof node.nonce === 'string' ? node.nonce : null;
    var rawNonce =
      node.nodeType === 1 && typeof node.getAttribute === 'function'
        ? node.getAttribute('nonce')
        : null;
    // A move runs no post-connection step: an inserted script does not run
    // and a script element that receives text stays quiet.
    var suppressed = host.__zipSuppressConnection;
    var suppressUnload = host.__zipSuppressFrameUnload;
    var suppressFocusReset = host.__zipSuppressFocusReset;
    host.__zipSuppressConnection = true;
    host.__zipSuppressFrameUnload = true;
    host.__zipSuppressFocusReset = true;
    try {
      if (parent !== null) {
        try {
          parent.removeChild(node);
        } catch (error) {
          // A navigateerror handler may detach or adopt the node while the
          // move disconnects it. An adopted node moves from its new parent; a
          // detached node fails the precondition again.
          if (error && (error as { name?: unknown }).name === 'NotFoundError') {
            var updated = node.parentNode;
            if (updated === null) {
              throw new DOMException(
                'the moved node left its parent during the move',
                'HierarchyRequestError',
              );
            }
            updated.removeChild(node);
          } else {
            throw error;
          }
        }
      }
      // The insertion half of a move keeps the frame of the node: only the
      // removal half disconnects it and reports the navigation failure.
      var suppressFrame = host.__zipSuppressFrameDisconnect;
      host.__zipSuppressFrameDisconnect = true;
      try {
        this.insertBefore(node, child);
      } finally {
        host.__zipSuppressFrameDisconnect = suppressFrame;
      }
    } finally {
      host.__zipSuppressConnection = suppressed;
      host.__zipSuppressFrameUnload = suppressUnload;
      host.__zipSuppressFocusReset = suppressFocusReset;
    }
    if (rawNonce !== null && typeof node.setAttribute === 'function') {
      node.setAttribute('nonce', rawNonce);
    }
    if (nonce !== null) {
      node.nonce = nonce;
    }
    // A parser form association survives the move only when the control and
    // its form stay together on the same side of the moved subtree.
    if (typeof host.__zipMoveBeforeFormOwners === 'function') {
      host.__zipMoveBeforeFormOwners(node);
    }

    // A move keeps the custom elements connected and runs their move
    // callbacks, or the disconnected then connected pair.
    if (typeof host.__zipCustomElementMoved === 'function') {
      host.__zipCustomElementMoved(node);
    }

    // The move keeps focus, but the new ancestors can make the focused
    // element inert or hidden, so the focus fixup runs at the frame.
    if (typeof host.__zipMoveFocusFixup === 'function') {
      host.__zipMoveFocusFixup(node);
    }

    // The move puts the node at a new position, so it leaves the hover chain.
    if (typeof host.__zipMoveHoverFixup === 'function') {
      host.__zipMoveHoverFixup(node);
    }
  }

  // `moveBefore` belongs to `ParentNode`, so an element, a fragment and a
  // document have it, and a text node, a comment, a doctype or a processing
  // instruction does not.
  var prototypes = host.__zipPrototypes;
  [prototypes.element, prototypes.fragment].forEach(function (holder) {
    Object.defineProperty(holder, 'moveBefore', {
      value: moveBefore,
      writable: true,
      configurable: true,
    });
  });
  host.__zipParentNode.moveBefore = moveBefore;
})();
