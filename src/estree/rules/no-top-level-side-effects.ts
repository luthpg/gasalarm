import { TOP_LEVEL_SENSITIVE_SERVICE_SET } from '../../spec.js';
import { unwrapChainExpression } from '../helpers.js';
import { type AstNode, isShadowedInScope, type RuleModule } from '../types.js';

const NON_TOP_LEVEL_BOUNDARIES = new Set([
  'FunctionDeclaration',
  'FunctionExpression',
  'ArrowFunctionExpression',
  'ClassBody',
]);

function isAtTopLevel(node: AstNode): boolean {
  let current = node.parent;
  while (current) {
    if (NON_TOP_LEVEL_BOUNDARIES.has(current.type)) {
      return false;
    }
    current = current.parent;
  }
  return true;
}

export const noTopLevelSideEffects: RuleModule = {
  meta: {
    type: 'suggestion',
    docs: {
      description:
        'Disallow calling GAS services at the top level outside functions',
      recommended: true,
    },
    schema: [],
    messages: {
      topLevelSideEffect:
        "Avoid calling GAS service '{{service}}' at the top level. Top-level service calls run on every trigger invocation (including simple triggers under AuthMode.LIMITED) and add startup latency. Move the call inside a function.",
    },
  },
  create(context) {
    return {
      CallExpression(node) {
        const callee = unwrapChainExpression(
          node.callee as AstNode | undefined,
        );
        if (callee?.type !== 'MemberExpression' || callee.computed) return;
        const obj = unwrapChainExpression(callee.object as AstNode | undefined);
        if (obj?.type !== 'Identifier' || typeof obj.name !== 'string') return;
        if (!TOP_LEVEL_SENSITIVE_SERVICE_SET.has(obj.name)) return;
        if (!isAtTopLevel(node)) return;
        if (isShadowedInScope(context, obj, obj.name)) return;

        context.report({
          node,
          messageId: 'topLevelSideEffect',
          data: { service: obj.name },
        });
      },
    };
  },
};
