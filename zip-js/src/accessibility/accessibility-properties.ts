// Accessibility node properties for the WPT test_driver bridge: the role,
// name, description, checked and pressed state, and the accessible child and
// parent links of one element.

import { computedRole, computedStyleValue, htmlTagOf } from './role';
import { computedDescription, computedLabel } from './name';
import type { El, ElList } from './types';

function hiddenForTree(element: El): boolean {
  if (element.hasAttribute && element.hasAttribute('hidden')) return true;
  if (element.getAttribute && element.getAttribute('aria-hidden') === 'true') return true;
  if (computedStyleValue(element, 'display') === 'none') return true;
  var visibility = computedStyleValue(element, 'visibility');
  return visibility === 'hidden' || visibility === 'collapse';
}

function isIgnoredRole(role: string): boolean {
  return role === '' || role === 'none' || role === 'presentation' || role === 'generic';
}

function accessibleChildren(element: El): El[] {
  var out: El[] = [];
  function visit(parent: El): void {
    var nodes = parent.childNodes || ([] as unknown as ElList);
    for (var i = 0; i < nodes.length; i += 1) {
      var child = nodes[i] as El;
      if (child.nodeType !== 1) continue;
      if (hiddenForTree(child)) continue;
      var role = computedRole(child);
      if (isIgnoredRole(role)) {
        visit(child);
        continue;
      }
      out.push(child);
    }
  }
  visit(element);
  return out;
}

function accessibleParent(element: El): El | null {
  var node: El | null | undefined = element.parentElement;
  while (node !== null && node !== undefined) {
    if (node.nodeType === 1 && !hiddenForTree(node) && !isIgnoredRole(computedRole(node))) {
      return node;
    }
    node = node.parentElement;
  }
  return null;
}

function checkedValue(element: El, role: string): string | undefined {
  if (
    role !== 'checkbox' &&
    role !== 'menuitemcheckbox' &&
    role !== 'switch' &&
    role !== 'radio' &&
    role !== 'menuitemradio'
  ) {
    return undefined;
  }
  var raw = element.getAttribute ? element.getAttribute('aria-checked') : null;
  if (raw !== null && raw !== undefined) return String(raw);
  if (htmlTagOf(element) === 'input') {
    if (role === 'checkbox' || role === 'radio') {
      var checked = (element as { checked?: unknown }).checked;
      if (typeof checked === 'boolean') return checked ? 'true' : 'false';
      return element.hasAttribute && element.hasAttribute('checked') ? 'true' : 'false';
    }
  }
  return 'false';
}

function pressedValue(element: El): string | undefined {
  var raw = element.getAttribute ? element.getAttribute('aria-pressed') : null;
  if (raw === null || raw === undefined) return undefined;
  return String(raw);
}

export function accessibilityProperties(value: unknown): Record<string, unknown> {
  var element = value as El | null | undefined;
  if (element === null || element === undefined || element.nodeType !== 1) return {};
  var role = computedRole(element);
  var children = accessibleChildren(element);
  var parent = accessibleParent(element);
  var properties: Record<string, unknown> = {
    accessibilityId: element,
    role: role,
    label: computedLabel(element),
    description: computedDescription(element),
    children: children,
    parent: parent,
  };
  var checked = checkedValue(element, role);
  if (checked !== undefined) properties['checked'] = checked;
  var pressed = pressedValue(element);
  if (pressed !== undefined) properties['pressed'] = pressed;
  return properties;
}
