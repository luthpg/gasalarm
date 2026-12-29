import {
  ARRAY_ITERATION_METHOD_SET,
  LOOP_SENSITIVE_API_MAP,
  type LoopSensitiveApiSpec,
} from '../../spec.js';
import type { AstNode, RuleContext, RuleModule } from '../types.js';

const DEFAULT_ADDITIONAL_SUGGESTION =
  'Batch or hoist this call outside the loop to reduce GAS quota and latency overhead.';

const LOOP_STATEMENT_TYPES = new Set([
  'ForStatement',
  'ForInStatement',
  'ForOfStatement',
  'WhileStatement',
  'DoWhileStatement',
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
    ARRAY_ITERATION_METHOD_SET.has(prop.name)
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

function resolveApiMap(
  context: RuleContext,
): ReadonlyMap<string, LoopSensitiveApiSpec> {
  const rawOption = context.options?.[0];
  if (!rawOption || typeof rawOption !== 'object') {
    return LOOP_SENSITIVE_API_MAP;
  }

  const allow =
    'allow' in rawOption && Array.isArray(rawOption.allow)
      ? rawOption.allow
      : undefined;
  const additionalMethods =
    'additionalMethods' in rawOption &&
    Array.isArray(rawOption.additionalMethods)
      ? rawOption.additionalMethods
      : undefined;

  if (!allow && !additionalMethods) {
    return LOOP_SENSITIVE_API_MAP;
  }

  const apiMap = new Map<string, LoopSensitiveApiSpec>(LOOP_SENSITIVE_API_MAP);

  if (additionalMethods) {
    for (const entry of additionalMethods) {
      if (typeof entry === 'string' && entry.length > 0) {
        apiMap.set(entry, {
          method: entry,
          suggestion: DEFAULT_ADDITIONAL_SUGGESTION,
        });
      } else if (
        entry &&
        typeof entry === 'object' &&
        'method' in entry &&
        typeof entry.method === 'string' &&
        entry.method.length > 0
      ) {
        const suggestion =
          'suggestion' in entry && typeof entry.suggestion === 'string'
            ? entry.suggestion
            : DEFAULT_ADDITIONAL_SUGGESTION;
        apiMap.set(entry.method, {
          method: entry.method,
          suggestion,
        });
      }
    }
  }

  if (allow) {
    for (const name of allow) {
      if (typeof name === 'string') {
        apiMap.delete(name);
      }
    }
  }

  return apiMap;
}

export const noApiInLoop: RuleModule = {
  meta: {
    type: 'suggestion',
    docs: {
      description:
        'Disallow slow single-cell/single-row GAS API calls inside loops',
      recommended: true,
    },
    schema: [
      {
        type: 'object',
        properties: {
          allow: {
            type: 'array',
            items: { type: 'string' },
            uniqueItems: true,
          },
          additionalMethods: {
            type: 'array',
            items: {
              oneOf: [
                { type: 'string' },
                {
                  type: 'object',
                  properties: {
                    method: { type: 'string' },
                    suggestion: { type: 'string' },
                  },
                  required: ['method'],
                  additionalProperties: false,
                },
              ],
            },
          },
        },
        additionalProperties: false,
      },
    ],
    messages: {
      apiInLoop:
        "Avoid calling '{{method}}()' inside a loop (causes severe GAS quota/latency overhead). {{suggestion}}",
    },
  },
  create(context) {
    const apiMap = resolveApiMap(context);

    return {
      CallExpression(node) {
        const callee = node.callee as AstNode | undefined;
        if (callee?.type !== 'MemberExpression' || callee.computed) return;
        const prop = callee.property as AstNode | undefined;
        if (prop?.type !== 'Identifier' || typeof prop.name !== 'string')
          return;

        const spec = apiMap.get(prop.name);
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
