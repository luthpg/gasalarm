import {
  GAS_RUN_BIGINT_TYPED_ARRAY_SET,
  GAS_RUN_BUILDER_METHOD_SET,
  GAS_RUN_ILLEGAL_CONSTRUCTOR_MAP,
  GAS_RUN_ILLEGAL_CONSTRUCTOR_SET,
  GAS_RUN_ILLEGAL_CONSTRUCTOR_SPECS,
  GAS_RUN_ILLEGAL_TYPED_ARRAY_SET,
  GAS_RUN_TYPED_ARRAY_FACTORY_METHOD_SET,
} from '../../spec.js';
import { getMemberPropertyName, unwrapChainExpression } from '../helpers.js';
import {
  type AstNode,
  isShadowedInScope,
  type RuleContext,
  type RuleModule,
} from '../types.js';

type SpreadMode = 'none' | 'object' | 'iterable';

function unwrapTransparentExpression(
  node: AstNode | undefined,
): AstNode | undefined {
  let current = unwrapChainExpression(node);
  while (current) {
    if (
      current.type === 'ParenthesizedExpression' ||
      current.type === 'TSAsExpression' ||
      current.type === 'TSSatisfiesExpression' ||
      current.type === 'TSNonNullExpression' ||
      current.type === 'TSTypeAssertion'
    ) {
      current = unwrapChainExpression(
        current.expression as AstNode | undefined,
      );
      continue;
    }
    break;
  }
  return current;
}

function isUnshadowedGlobalRoot(
  node: AstNode | undefined,
  names: readonly string[],
  context: RuleContext,
): boolean {
  const unwrapped = unwrapTransparentExpression(node);
  if (
    unwrapped?.type !== 'Identifier' ||
    typeof unwrapped.name !== 'string' ||
    !names.includes(unwrapped.name)
  ) {
    return false;
  }
  return !isShadowedInScope(context, unwrapped, unwrapped.name);
}

/**
 * Resolves an unshadowed global identifier (directly or via `window.` /
 * `globalThis.`) if its name is in `allowedSet`, returning the matched name.
 */
function resolveUnshadowedGlobalName(
  node: AstNode | undefined,
  allowedSet: ReadonlySet<string>,
  context: RuleContext,
): string | null {
  const unwrapped = unwrapTransparentExpression(node);
  if (!unwrapped) return null;
  if (
    unwrapped.type === 'Identifier' &&
    typeof unwrapped.name === 'string' &&
    allowedSet.has(unwrapped.name) &&
    !isShadowedInScope(context, unwrapped, unwrapped.name)
  ) {
    return unwrapped.name;
  }
  if (unwrapped.type === 'MemberExpression') {
    const prop = getMemberPropertyName(unwrapped);
    if (
      prop !== null &&
      allowedSet.has(prop) &&
      isUnshadowedGlobalRoot(
        unwrapped.object as AstNode | undefined,
        ['window', 'globalThis'],
        context,
      )
    ) {
      return prop;
    }
  }
  return null;
}

const REGEXP_SET = new Set(
  GAS_RUN_ILLEGAL_CONSTRUCTOR_SPECS.filter((s) => s.kind === 'regexp').map(
    (s) => s.name,
  ),
);
const BIGINT_SET = new Set(['BigInt']);

/**
 * Matches `google.script.run`, `window.google.script.run`, or
 * `globalThis.google.script.run` (with dot or static bracket notation),
 * optionally chained with `.withSuccessHandler()` / `.withFailureHandler()` /
 * `.withUserObject()`.
 */
function isGasRunReceiver(
  node: AstNode | undefined,
  context: RuleContext,
): boolean {
  const unwrapped = unwrapTransparentExpression(node);
  if (!unwrapped) return false;

  if (unwrapped.type === 'CallExpression') {
    const callee = unwrapTransparentExpression(
      unwrapped.callee as AstNode | undefined,
    );
    const method = getMemberPropertyName(callee);
    if (
      callee?.type === 'MemberExpression' &&
      method !== null &&
      GAS_RUN_BUILDER_METHOD_SET.has(method)
    ) {
      return isGasRunReceiver(callee.object as AstNode | undefined, context);
    }
    return false;
  }

  if (unwrapped.type === 'MemberExpression') {
    if (getMemberPropertyName(unwrapped) !== 'run') return false;
    const scriptObj = unwrapTransparentExpression(
      unwrapped.object as AstNode | undefined,
    );
    if (
      scriptObj?.type !== 'MemberExpression' ||
      getMemberPropertyName(scriptObj) !== 'script'
    ) {
      return false;
    }
    const googleObj = unwrapTransparentExpression(
      scriptObj.object as AstNode | undefined,
    );
    if (isUnshadowedGlobalRoot(googleObj, ['google'], context)) {
      return true;
    }
    if (
      googleObj?.type === 'MemberExpression' &&
      getMemberPropertyName(googleObj) === 'google'
    ) {
      return isUnshadowedGlobalRoot(
        googleObj.object as AstNode | undefined,
        ['window', 'globalThis'],
        context,
      );
    }
  }

  return false;
}

function isBigIntLiteralNode(node: AstNode | undefined): boolean {
  if (!node) return false;
  if (node.type === 'BigIntLiteral') return true;
  return node.type === 'Literal' && typeof node.bigint === 'string';
}

function isRegExpLiteralNode(node: AstNode | undefined): boolean {
  return (
    node?.type === 'Literal' &&
    typeof node.regex === 'object' &&
    node.regex !== null
  );
}

function isDirectBigIntExpression(
  node: AstNode | undefined,
  context: RuleContext,
): boolean {
  const unwrapped = unwrapTransparentExpression(node);
  if (!unwrapped) return false;
  if (isBigIntLiteralNode(unwrapped)) return true;
  if (
    unwrapped.type === 'CallExpression' &&
    resolveUnshadowedGlobalName(
      unwrapped.callee as AstNode | undefined,
      BIGINT_SET,
      context,
    ) !== null
  ) {
    return true;
  }
  if (
    unwrapped.type === 'UnaryExpression' &&
    (unwrapped.operator === '-' || unwrapped.operator === '~')
  ) {
    return isDirectBigIntExpression(
      unwrapped.argument as AstNode | undefined,
      context,
    );
  }
  return false;
}

function reportTypedArrayIfIllegal(
  node: AstNode,
  typeName: string,
  spreadMode: SpreadMode,
  context: RuleContext,
): void {
  if (spreadMode === 'none' || GAS_RUN_BIGINT_TYPED_ARRAY_SET.has(typeName)) {
    context.report({
      node,
      messageId: 'illegalTypedArray',
      data: { type: typeName },
    });
  }
}

function inspectArgumentValue(
  node: AstNode | undefined | null,
  context: RuleContext,
  spreadMode: SpreadMode = 'none',
): void {
  if (!node) return;
  const unwrapped = unwrapTransparentExpression(node);
  if (!unwrapped) return;

  if (unwrapped.type === 'NewExpression') {
    const callee = unwrapped.callee as AstNode | undefined;
    const ctorName = resolveUnshadowedGlobalName(
      callee,
      GAS_RUN_ILLEGAL_CONSTRUCTOR_SET,
      context,
    );
    if (ctorName !== null) {
      const kind = GAS_RUN_ILLEGAL_CONSTRUCTOR_MAP.get(ctorName);
      if (kind === 'date') {
        if (spreadMode !== 'object') {
          context.report({ node: unwrapped, messageId: 'illegalDate' });
        }
      } else if (kind === 'collection') {
        if (spreadMode === 'none') {
          context.report({
            node: unwrapped,
            messageId: 'illegalCollection',
            data: { type: ctorName },
          });
        }
      } else if (kind === 'regexp') {
        if (spreadMode !== 'object') {
          context.report({ node: unwrapped, messageId: 'illegalRegExp' });
        }
      }
      return;
    }
    const typedArrayName = resolveUnshadowedGlobalName(
      callee,
      GAS_RUN_ILLEGAL_TYPED_ARRAY_SET,
      context,
    );
    if (typedArrayName !== null) {
      reportTypedArrayIfIllegal(unwrapped, typedArrayName, spreadMode, context);
    }
    return;
  }

  if (unwrapped.type === 'CallExpression') {
    const callee = unwrapTransparentExpression(
      unwrapped.callee as AstNode | undefined,
    );
    if (
      spreadMode !== 'object' &&
      resolveUnshadowedGlobalName(callee, BIGINT_SET, context) !== null
    ) {
      context.report({ node: unwrapped, messageId: 'illegalBigInt' });
      return;
    }
    if (
      spreadMode !== 'object' &&
      resolveUnshadowedGlobalName(callee, REGEXP_SET, context) !== null
    ) {
      context.report({ node: unwrapped, messageId: 'illegalRegExp' });
      return;
    }
    if (callee?.type === 'MemberExpression') {
      const factoryMethod = getMemberPropertyName(callee);
      if (
        factoryMethod !== null &&
        GAS_RUN_TYPED_ARRAY_FACTORY_METHOD_SET.has(factoryMethod)
      ) {
        const typedArrayName = resolveUnshadowedGlobalName(
          callee.object as AstNode | undefined,
          GAS_RUN_ILLEGAL_TYPED_ARRAY_SET,
          context,
        );
        if (typedArrayName !== null) {
          reportTypedArrayIfIllegal(
            unwrapped,
            typedArrayName,
            spreadMode,
            context,
          );
        }
      }
    }
    return;
  }

  if (isBigIntLiteralNode(unwrapped)) {
    if (spreadMode !== 'object') {
      context.report({ node: unwrapped, messageId: 'illegalBigInt' });
    }
    return;
  }

  if (isRegExpLiteralNode(unwrapped)) {
    if (spreadMode !== 'object') {
      context.report({ node: unwrapped, messageId: 'illegalRegExp' });
    }
    return;
  }

  if (unwrapped.type === 'UnaryExpression') {
    if (
      spreadMode !== 'object' &&
      (unwrapped.operator === '-' || unwrapped.operator === '~') &&
      isDirectBigIntExpression(
        unwrapped.argument as AstNode | undefined,
        context,
      )
    ) {
      context.report({ node: unwrapped, messageId: 'illegalBigInt' });
    }
    return;
  }

  if (
    unwrapped.type === 'FunctionExpression' ||
    unwrapped.type === 'ArrowFunctionExpression'
  ) {
    if (spreadMode !== 'object') {
      context.report({ node: unwrapped, messageId: 'illegalFunction' });
    }
    return;
  }

  if (unwrapped.type === 'SpreadElement') {
    inspectArgumentValue(
      unwrapped.argument as AstNode | undefined,
      context,
      spreadMode === 'object' ? 'object' : 'iterable',
    );
    return;
  }

  if (unwrapped.type === 'ArrayExpression') {
    const elements = unwrapped.elements;
    if (Array.isArray(elements)) {
      for (const el of elements as Array<AstNode | null>) {
        if (!el) continue;
        if (el.type === 'SpreadElement') {
          inspectArgumentValue(
            el.argument as AstNode | undefined,
            context,
            'iterable',
          );
        } else {
          inspectArgumentValue(el, context, 'none');
        }
      }
    }
    return;
  }

  if (unwrapped.type === 'ObjectExpression') {
    const properties = unwrapped.properties;
    if (Array.isArray(properties)) {
      for (const prop of properties as AstNode[]) {
        if (prop.type === 'SpreadElement') {
          // Spreading a Date, Map, Set, RegExp, BigInt, numeric TypedArray, or function directly
          // into an object yields `{}` or plain numeric properties, whereas spreading `{ date: new Date() }`
          // or `new BigInt64Array([1n])` copies illegal property values.
          inspectArgumentValue(
            prop.argument as AstNode | undefined,
            context,
            'object',
          );
          continue;
        }
        if (prop.type !== 'Property') continue;
        if (prop.kind === 'get' || prop.kind === 'set') continue;
        if (prop.method === true) {
          context.report({ node: prop, messageId: 'illegalFunction' });
          continue;
        }
        inspectArgumentValue(
          prop.value as AstNode | undefined,
          context,
          'none',
        );
      }
    }
    return;
  }

  if (unwrapped.type === 'ConditionalExpression') {
    inspectArgumentValue(
      unwrapped.consequent as AstNode | undefined,
      context,
      spreadMode,
    );
    inspectArgumentValue(
      unwrapped.alternate as AstNode | undefined,
      context,
      spreadMode,
    );
    return;
  }

  if (unwrapped.type === 'LogicalExpression') {
    if (unwrapped.operator !== '&&') {
      inspectArgumentValue(
        unwrapped.left as AstNode | undefined,
        context,
        spreadMode,
      );
    }
    inspectArgumentValue(
      unwrapped.right as AstNode | undefined,
      context,
      spreadMode,
    );
    return;
  }

  if (unwrapped.type === 'SequenceExpression') {
    const expressions = unwrapped.expressions;
    if (Array.isArray(expressions) && expressions.length > 0) {
      inspectArgumentValue(
        expressions[expressions.length - 1] as AstNode | undefined,
        context,
        spreadMode,
      );
    }
  }
}

export const noIllegalGasRunArgs: RuleModule = {
  meta: {
    type: 'problem',
    docs: {
      description:
        'Disallow passing non-serializable values (Date, functions, BigInt, Map, Set, RegExp, TypedArrays) as arguments to google.script.run server calls',
      recommended: false,
    },
    schema: [],
    messages: {
      illegalDate:
        "Passing a 'Date' instance to 'google.script.run' throws a synchronous TypeError at runtime in GAS HtmlService. Convert it to an ISO string (e.g. 'date.toISOString()') or epoch timestamp (e.g. 'date.getTime()') before sending.",
      illegalFunction:
        "Passing a function or method to 'google.script.run' throws a synchronous TypeError at runtime in GAS HtmlService. Only plain JSON-compatible values (excluding Date, functions, and circular references) can be sent; use '.withSuccessHandler()' / '.withFailureHandler()' for callbacks.",
      illegalBigInt:
        "Passing a 'BigInt' value to 'google.script.run' throws a synchronous Error ('Unknown type: bigint') at runtime in GAS HtmlService. Convert it to a string (e.g. 'String(value)') or safe number (e.g. 'Number(value)') before sending.",
      illegalCollection:
        "Passing a '{{type}}' instance to 'google.script.run' throws a synchronous TypeError at runtime in GAS HtmlService. Convert it to a plain object (e.g. 'Object.fromEntries(map)') or plain array (e.g. 'Array.from(set)' / '[...set]') before sending.",
      illegalRegExp:
        "Passing a 'RegExp' instance to 'google.script.run' throws a synchronous TypeError at runtime in GAS HtmlService. Pass its pattern and flags as a plain object (e.g. '{ source: re.source, flags: re.flags }') or string before sending.",
      illegalTypedArray:
        "Passing a '{{type}}' (TypedArray) instance to 'google.script.run' throws a synchronous TypeError at runtime in GAS HtmlService. Convert it to a plain array (e.g. 'Array.from(arr)' for numeric arrays, or 'Array.from(arr, String)' for BigInt64Array/BigUint64Array) or Base64 string before sending.",
    },
  },
  create(context) {
    return {
      CallExpression(node) {
        const callee = unwrapTransparentExpression(
          node.callee as AstNode | undefined,
        );
        const method = getMemberPropertyName(callee);
        if (
          callee?.type !== 'MemberExpression' ||
          method === null ||
          GAS_RUN_BUILDER_METHOD_SET.has(method)
        ) {
          return;
        }
        if (!isGasRunReceiver(callee.object as AstNode | undefined, context)) {
          return;
        }

        const args = node.arguments;
        if (!Array.isArray(args)) return;
        for (const arg of args as AstNode[]) {
          if (arg.type === 'SpreadElement') {
            inspectArgumentValue(
              arg.argument as AstNode | undefined,
              context,
              'iterable',
            );
          } else {
            inspectArgumentValue(arg, context, 'none');
          }
        }
      },
    };
  },
};
