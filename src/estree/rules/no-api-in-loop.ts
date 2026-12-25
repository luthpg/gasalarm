import { LOOP_SENSITIVE_API_MAP } from '../../spec.js';
import type { AstNode, RuleModule } from '../types.js';

const LOOP_STATEMENT_TYPES = new Set([
  'ForStatement',
  'ForInStatement',
  'ForOfStatement',
  'WhileStatement',
  'DoWhileStatement',
]);

const ARRAY_ITERATION_METHODS = new Set([
  'forEach',
  'map',
  'reduce',
  'reduceRight',
  'filter',
  'flatMap',
  'some',
  'every',
  'find',
  'findIndex',
]);

function isArrayIterationCallback(fnNode: AstNode): boolean {
  const parent = fnNode.parent;
  if (parent?.type !== 'CallExpression') return false;
  const callee = parent.callee as AstNode | undefined;
  if (callee?.type !== 'MemberExpression' || callee.computed) return false;
  const prop = callee.property as AstNode | undefined;
  return (
    prop?.type === 'Identifier' &&
    typeof prop.name === 'string' &&
    ARRAY_ITERATION_METHODS.has(prop.name)
  );
}

function isInsideLoop(node: AstNode): boolean {
  let current = node.parent;
  while (current) {
    if (LOOP_STATEMENT_TYPES.has(current.type)) {
      return true;
    }
    if (
      current.type === 'ArrowFunctionExpression' ||
      current.type === 'FunctionExpression' ||
      current.type === 'FunctionDeclaration'
    ) {
      if (isArrayIterationCallback(current)) {
        return true;
      }
      return false;
    }
    current = current.parent;
  }
  return false;
}

export const noApiInLoop: RuleModule = {
  meta: {
    type: 'suggestion',
    docs: {
      description:
        'Disallow slow single-cell/single-row GAS API calls inside loops',
      recommended: true,
    },
    schema: [],
    messages: {
      apiInLoop:
        "Avoid calling '{{method}}()' inside a loop (causes severe GAS quota/latency overhead). {{suggestion}}",
    },
  },
  create(context) {
    return {
      CallExpression(node) {
        const callee = node.callee as AstNode | undefined;
        if (callee?.type !== 'MemberExpression' || callee.computed) return;
        const prop = callee.property as AstNode | undefined;
        if (prop?.type !== 'Identifier' || typeof prop.name !== 'string')
          return;

        const spec = LOOP_SENSITIVE_API_MAP.get(prop.name);
        if (!spec) return;
        if (!isInsideLoop(node)) return;

        context.report({
          node,
          messageId: 'apiInLoop',
          data: {
            method: spec.method,
            suggestion: spec.suggestion,
          },
        });
      },
    };
  },
};
