import {
  type AnyJsAstNode,
  ast,
  defineRule,
  nodeKinds,
} from '@biomejs/runtime/plugin';
import { TOP_LEVEL_SENSITIVE_SERVICE_SET } from '../../spec.js';
import { reportBiomeDiagnostic } from '../diagnostic.js';
import { isValueShadowed, unwrapParenthesized } from '../helpers.js';

const NON_TOP_LEVEL_BOUNDARIES = nodeKinds(
  'JS_ARROW_FUNCTION_EXPRESSION',
  'JS_FUNCTION_EXPRESSION',
  'JS_FUNCTION_DECLARATION',
  'JS_FUNCTION_EXPORT_DEFAULT_DECLARATION',
  'JS_METHOD_OBJECT_MEMBER',
  'JS_GETTER_OBJECT_MEMBER',
  'JS_SETTER_OBJECT_MEMBER',
  'JS_METHOD_CLASS_MEMBER',
  'JS_GETTER_CLASS_MEMBER',
  'JS_SETTER_CLASS_MEMBER',
  'JS_CONSTRUCTOR_CLASS_MEMBER',
  'JS_CLASS_MEMBER_LIST',
);

const COMPUTED_NAME_OBJECT_MEMBER_KINDS = nodeKinds(
  'JS_METHOD_OBJECT_MEMBER',
  'JS_GETTER_OBJECT_MEMBER',
  'JS_SETTER_OBJECT_MEMBER',
);

function isAtTopLevel(node: AnyJsAstNode): boolean {
  let prev: AnyJsAstNode = node;
  let ancestor = node.parent;
  while (ancestor) {
    if (
      prev.kind === 'JS_COMPUTED_MEMBER_NAME' &&
      COMPUTED_NAME_OBJECT_MEMBER_KINDS.has(ancestor)
    ) {
      // Computed object method/getter/setter keys execute in the enclosing scope
      prev = ancestor;
      ancestor = ancestor.parent;
      continue;
    }
    if (NON_TOP_LEVEL_BOUNDARIES.has(ancestor)) {
      return false;
    }
    prev = ancestor;
    ancestor = ancestor.parent;
  }
  return true;
}

export function createNoTopLevelSideEffectsRule(severity: 'warning' | 'error') {
  return defineRule({
    query: ast('JS_CALL_EXPRESSION', { semantic: true }),
    run(node, context) {
      const callee = unwrapParenthesized(node.callee);
      if (callee?.kind !== 'JS_STATIC_MEMBER_EXPRESSION') return;
      const obj = unwrapParenthesized(callee.object);
      if (obj?.kind !== 'JS_IDENTIFIER_EXPRESSION') return;
      const ref = obj.name;
      const service = ref?.valueToken;
      if (!ref || !service) return;
      if (!TOP_LEVEL_SENSITIVE_SERVICE_SET.has(service)) return;
      if (!isAtTopLevel(node)) return;
      if (isValueShadowed(context.model, ref)) return;

      reportBiomeDiagnostic(
        'no-top-level-side-effects',
        node,
        severity,
        `Avoid calling GAS service '${service}' at the top level. Top-level service calls run on every trigger invocation (including simple triggers under AuthMode.LIMITED) and add startup latency. Move the call inside a function.`,
      );
    },
  });
}
