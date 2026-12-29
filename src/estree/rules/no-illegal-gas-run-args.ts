import { GAS_RUN_BUILDER_METHOD_SET } from '../../spec.js';
import { getMemberPropertyName, unwrapChainExpression } from '../helpers.js';
import {
  type AstNode,
  isShadowedInScope,
  type RuleContext,
  type RuleModule,
} from '../types.js';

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

function isDateConstructorCallee(
  node: AstNode | undefined,
  context: RuleContext,
): boolean {
  const unwrapped = unwrapTransparentExpression(node);
  if (!unwrapped) return false;
  if (isUnshadowedGlobalRoot(unwrapped, ['Date'], context)) {
    return true;
  }
  if (
    unwrapped.type === 'MemberExpression' &&
    getMemberPropertyName(unwrapped) === 'Date'
  ) {
    return isUnshadowedGlobalRoot(
      unwrapped.object as AstNode | undefined,
      ['window', 'globalThis'],
      context,
    );
  }
  return false;
}

function inspectArgumentValue(
  node: AstNode | undefined | null,
  context: RuleContext,
  isObjectSpreadSource = false,
): void {
  if (!node) return;
  const unwrapped = unwrapTransparentExpression(node);
  if (!unwrapped) return;

  if (unwrapped.type === 'NewExpression') {
    if (
      !isObjectSpreadSource &&
      isDateConstructorCallee(unwrapped.callee as AstNode | undefined, context)
    ) {
      context.report({ node: unwrapped, messageId: 'illegalDate' });
    }
    return;
  }

  if (
    unwrapped.type === 'FunctionExpression' ||
    unwrapped.type === 'ArrowFunctionExpression'
  ) {
    if (!isObjectSpreadSource) {
      context.report({ node: unwrapped, messageId: 'illegalFunction' });
    }
    return;
  }

  if (unwrapped.type === 'SpreadElement') {
    inspectArgumentValue(
      unwrapped.argument as AstNode | undefined,
      context,
      isObjectSpreadSource,
    );
    return;
  }

  if (unwrapped.type === 'ArrayExpression') {
    const elements = unwrapped.elements;
    if (Array.isArray(elements)) {
      for (const el of elements as Array<AstNode | null>) {
        if (el) inspectArgumentValue(el, context, false);
      }
    }
    return;
  }

  if (unwrapped.type === 'ObjectExpression') {
    const properties = unwrapped.properties;
    if (Array.isArray(properties)) {
      for (const prop of properties as AstNode[]) {
        if (prop.type === 'SpreadElement') {
          // Spreading a Date or function directly into an object yields `{}` (no own enumerable properties),
          // whereas spreading `{ date: new Date() }` or `[new Date()]` copies those illegal property values.
          inspectArgumentValue(
            prop.argument as AstNode | undefined,
            context,
            true,
          );
          continue;
        }
        if (prop.type !== 'Property') continue;
        if (prop.kind === 'get' || prop.kind === 'set') continue;
        if (prop.method === true) {
          context.report({ node: prop, messageId: 'illegalFunction' });
          continue;
        }
        inspectArgumentValue(prop.value as AstNode | undefined, context, false);
      }
    }
    return;
  }

  if (unwrapped.type === 'ConditionalExpression') {
    inspectArgumentValue(
      unwrapped.consequent as AstNode | undefined,
      context,
      isObjectSpreadSource,
    );
    inspectArgumentValue(
      unwrapped.alternate as AstNode | undefined,
      context,
      isObjectSpreadSource,
    );
    return;
  }

  if (unwrapped.type === 'LogicalExpression') {
    if (unwrapped.operator !== '&&') {
      inspectArgumentValue(
        unwrapped.left as AstNode | undefined,
        context,
        isObjectSpreadSource,
      );
    }
    inspectArgumentValue(
      unwrapped.right as AstNode | undefined,
      context,
      isObjectSpreadSource,
    );
    return;
  }

  if (unwrapped.type === 'SequenceExpression') {
    const expressions = unwrapped.expressions;
    if (Array.isArray(expressions) && expressions.length > 0) {
      inspectArgumentValue(
        expressions[expressions.length - 1] as AstNode | undefined,
        context,
        isObjectSpreadSource,
      );
    }
  }
}

export const noIllegalGasRunArgs: RuleModule = {
  meta: {
    type: 'problem',
    docs: {
      description:
        'Disallow passing Date instances or functions as arguments to google.script.run server calls',
      recommended: false,
    },
    schema: [],
    messages: {
      illegalDate:
        "Passing a 'Date' instance to 'google.script.run' throws a synchronous TypeError at runtime in GAS HtmlService. Convert it to an ISO string (e.g. 'date.toISOString()') or epoch timestamp (e.g. 'date.getTime()') before sending.",
      illegalFunction:
        "Passing a function or method to 'google.script.run' throws a synchronous TypeError at runtime in GAS HtmlService. Only plain JSON-compatible values (excluding Date, functions, and circular references) can be sent; use '.withSuccessHandler()' / '.withFailureHandler()' for callbacks.",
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
          inspectArgumentValue(arg, context);
        }
      },
    };
  },
};
