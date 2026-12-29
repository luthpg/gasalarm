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

interface ResolvedApiMaps {
  readonly memberApiMap: ReadonlyMap<string, LoopSensitiveApiSpec>;
  readonly bareCallApiMap: ReadonlyMap<string, LoopSensitiveApiSpec>;
}

const EMPTY_API_MAP: ReadonlyMap<string, LoopSensitiveApiSpec> = new Map();

function resolveApiMaps(context: RuleContext): ResolvedApiMaps {
  const rawOption = context.options?.[0];
  if (!rawOption || typeof rawOption !== 'object') {
    return {
      memberApiMap: LOOP_SENSITIVE_API_MAP,
      bareCallApiMap: EMPTY_API_MAP,
    };
  }

  const allow =
    'allow' in rawOption && Array.isArray(rawOption.allow)
      ? rawOption.allow
      : undefined;
  const additionalCalls =
    'additionalCalls' in rawOption && Array.isArray(rawOption.additionalCalls)
      ? rawOption.additionalCalls
      : undefined;

  if (!allow && !additionalCalls) {
    return {
      memberApiMap: LOOP_SENSITIVE_API_MAP,
      bareCallApiMap: EMPTY_API_MAP,
    };
  }

  const memberApiMap = new Map<string, LoopSensitiveApiSpec>(
    LOOP_SENSITIVE_API_MAP,
  );
  const bareCallApiMap = new Map<string, LoopSensitiveApiSpec>();

  if (additionalCalls) {
    for (const entry of additionalCalls) {
      if (typeof entry === 'string' && entry.length > 0) {
        const spec: LoopSensitiveApiSpec = {
          method: entry,
          suggestion: DEFAULT_ADDITIONAL_SUGGESTION,
        };
        memberApiMap.set(entry, spec);
        bareCallApiMap.set(entry, spec);
      } else if (
        entry &&
        typeof entry === 'object' &&
        'name' in entry &&
        typeof entry.name === 'string' &&
        entry.name.length > 0
      ) {
        const suggestion =
          'suggestion' in entry && typeof entry.suggestion === 'string'
            ? entry.suggestion
            : DEFAULT_ADDITIONAL_SUGGESTION;
        const spec: LoopSensitiveApiSpec = {
          method: entry.name,
          suggestion,
        };
        memberApiMap.set(entry.name, spec);
        bareCallApiMap.set(entry.name, spec);
      }
    }
  }

  if (allow) {
    for (const name of allow) {
      if (typeof name === 'string') {
        memberApiMap.delete(name);
        bareCallApiMap.delete(name);
      }
    }
  }

  return { memberApiMap, bareCallApiMap };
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
          additionalCalls: {
            type: 'array',
            items: {
              oneOf: [
                { type: 'string' },
                {
                  type: 'object',
                  properties: {
                    name: { type: 'string' },
                    suggestion: { type: 'string' },
                  },
                  required: ['name'],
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
    const { memberApiMap, bareCallApiMap } = resolveApiMaps(context);

    return {
      CallExpression(node) {
        const callee = node.callee as AstNode | undefined;
        let spec: LoopSensitiveApiSpec | undefined;

        if (callee?.type === 'MemberExpression' && !callee.computed) {
          const prop = callee.property as AstNode | undefined;
          if (prop?.type === 'Identifier' && typeof prop.name === 'string') {
            spec = memberApiMap.get(prop.name);
          }
        } else if (
          callee?.type === 'Identifier' &&
          typeof callee.name === 'string'
        ) {
          spec = bareCallApiMap.get(callee.name);
        }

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
