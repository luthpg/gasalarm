import {
  type AnyJsAstNode,
  ast,
  defineRule,
  registerDiagnostic,
  type SemanticModel,
} from '@biomejs/runtime/plugin';
import { GAS_RUN_BUILDER_METHOD_SET } from '../../spec.js';
import {
  getMemberPropertyName,
  isValueShadowed,
  unwrapParenthesized,
} from '../helpers.js';

const ILLEGAL_DATE_MSG =
  "Passing a 'Date' instance to 'google.script.run' throws a synchronous TypeError at runtime in GAS HtmlService. Convert it to an ISO string (e.g. 'date.toISOString()') or epoch timestamp (e.g. 'date.getTime()') before sending.";
const ILLEGAL_FUNCTION_MSG =
  "Passing a function or method to 'google.script.run' throws a synchronous TypeError at runtime in GAS HtmlService. Only plain JSON-compatible values (excluding Date, functions, and circular references) can be sent; use '.withSuccessHandler()' / '.withFailureHandler()' for callbacks.";

function unwrapTransparentExpression(
  node: AnyJsAstNode | undefined,
): AnyJsAstNode | undefined {
  let current = unwrapParenthesized(node);
  while (current) {
    if (
      current.kind === 'TS_AS_EXPRESSION' ||
      current.kind === 'TS_SATISFIES_EXPRESSION' ||
      current.kind === 'TS_NON_NULL_ASSERTION_EXPRESSION' ||
      current.kind === 'TS_TYPE_ASSERTION_EXPRESSION'
    ) {
      current = unwrapParenthesized(current.expression);
      continue;
    }
    break;
  }
  return current;
}

function isUnshadowedGlobalRoot(
  node: AnyJsAstNode | undefined,
  names: readonly string[],
  model: SemanticModel,
): boolean {
  const unwrapped = unwrapTransparentExpression(node);
  if (unwrapped?.kind !== 'JS_IDENTIFIER_EXPRESSION') return false;
  const ref = unwrapped.name;
  const token = ref?.valueToken;
  if (!ref || !token || !names.includes(token)) return false;
  return !isValueShadowed(model, ref);
}

function isMemberExpr(node: AnyJsAstNode | undefined): node is Extract<
  AnyJsAstNode,
  {
    kind: 'JS_STATIC_MEMBER_EXPRESSION' | 'JS_COMPUTED_MEMBER_EXPRESSION';
  }
> {
  return (
    node?.kind === 'JS_STATIC_MEMBER_EXPRESSION' ||
    node?.kind === 'JS_COMPUTED_MEMBER_EXPRESSION'
  );
}

/**
 * Matches `google.script.run`, `window.google.script.run`, or
 * `globalThis.google.script.run` (with dot or static bracket notation),
 * optionally chained with `.withSuccessHandler()` / `.withFailureHandler()` /
 * `.withUserObject()`.
 */
function isGasRunReceiver(
  node: AnyJsAstNode | undefined,
  model: SemanticModel,
): boolean {
  const unwrapped = unwrapTransparentExpression(node);
  if (!unwrapped) return false;

  if (unwrapped.kind === 'JS_CALL_EXPRESSION') {
    const callee = unwrapTransparentExpression(unwrapped.callee);
    const method = getMemberPropertyName(callee);
    if (
      isMemberExpr(callee) &&
      method !== null &&
      GAS_RUN_BUILDER_METHOD_SET.has(method)
    ) {
      return isGasRunReceiver(callee.object, model);
    }
    return false;
  }

  if (isMemberExpr(unwrapped)) {
    if (getMemberPropertyName(unwrapped) !== 'run') return false;
    const scriptObj = unwrapTransparentExpression(unwrapped.object);
    if (
      !isMemberExpr(scriptObj) ||
      getMemberPropertyName(scriptObj) !== 'script'
    ) {
      return false;
    }
    const googleObj = unwrapTransparentExpression(scriptObj.object);
    if (isUnshadowedGlobalRoot(googleObj, ['google'], model)) {
      return true;
    }
    if (
      isMemberExpr(googleObj) &&
      getMemberPropertyName(googleObj) === 'google'
    ) {
      return isUnshadowedGlobalRoot(
        googleObj.object,
        ['window', 'globalThis'],
        model,
      );
    }
  }

  return false;
}

function isDateConstructorCallee(
  node: AnyJsAstNode | undefined,
  model: SemanticModel,
): boolean {
  const unwrapped = unwrapTransparentExpression(node);
  if (!unwrapped) return false;
  if (isUnshadowedGlobalRoot(unwrapped, ['Date'], model)) {
    return true;
  }
  if (isMemberExpr(unwrapped) && getMemberPropertyName(unwrapped) === 'Date') {
    return isUnshadowedGlobalRoot(
      unwrapped.object,
      ['window', 'globalThis'],
      model,
    );
  }
  return false;
}

function inspectArgumentValue(
  node: AnyJsAstNode | undefined,
  model: SemanticModel,
  isObjectSpreadSource = false,
): void {
  const unwrapped = unwrapTransparentExpression(node);
  if (!unwrapped) return;

  if (unwrapped.kind === 'JS_NEW_EXPRESSION') {
    if (
      !isObjectSpreadSource &&
      isDateConstructorCallee(unwrapped.callee, model)
    ) {
      registerDiagnostic(unwrapped, 'error', ILLEGAL_DATE_MSG);
    }
    return;
  }

  if (
    unwrapped.kind === 'JS_FUNCTION_EXPRESSION' ||
    unwrapped.kind === 'JS_ARROW_FUNCTION_EXPRESSION'
  ) {
    if (!isObjectSpreadSource) {
      registerDiagnostic(unwrapped, 'error', ILLEGAL_FUNCTION_MSG);
    }
    return;
  }

  if (unwrapped.kind === 'JS_SPREAD') {
    inspectArgumentValue(unwrapped.argument, model, isObjectSpreadSource);
    return;
  }

  if (unwrapped.kind === 'JS_ARRAY_EXPRESSION') {
    for (const el of unwrapped.elements) {
      if (el.kind === 'JS_ARRAY_HOLE') continue;
      inspectArgumentValue(el, model, false);
    }
    return;
  }

  if (unwrapped.kind === 'JS_OBJECT_EXPRESSION') {
    for (const member of unwrapped.members) {
      if (member.kind === 'JS_METHOD_OBJECT_MEMBER') {
        registerDiagnostic(member, 'error', ILLEGAL_FUNCTION_MSG);
        continue;
      }
      if (member.kind === 'JS_PROPERTY_OBJECT_MEMBER') {
        inspectArgumentValue(member.value, model, false);
        continue;
      }
      if (member.kind === 'JS_SPREAD') {
        // Spreading a Date or function directly into an object yields `{}` (no own enumerable properties),
        // whereas spreading `{ date: new Date() }` or `[new Date()]` copies those illegal property values.
        inspectArgumentValue(member.argument, model, true);
      }
    }
    return;
  }

  if (unwrapped.kind === 'JS_CONDITIONAL_EXPRESSION') {
    inspectArgumentValue(unwrapped.consequent, model, isObjectSpreadSource);
    inspectArgumentValue(unwrapped.alternate, model, isObjectSpreadSource);
    return;
  }

  if (unwrapped.kind === 'JS_LOGICAL_EXPRESSION') {
    if (unwrapped.operatorToken !== '&&') {
      inspectArgumentValue(unwrapped.left, model, isObjectSpreadSource);
    }
    inspectArgumentValue(unwrapped.right, model, isObjectSpreadSource);
    return;
  }

  if (unwrapped.kind === 'JS_SEQUENCE_EXPRESSION') {
    inspectArgumentValue(unwrapped.right, model, isObjectSpreadSource);
  }
}

export const noIllegalGasRunArgs = defineRule({
  query: ast('JS_CALL_EXPRESSION', { semantic: true }),
  run(node, context) {
    const callee = unwrapTransparentExpression(node.callee);
    const method = getMemberPropertyName(callee);
    if (
      !isMemberExpr(callee) ||
      method === null ||
      GAS_RUN_BUILDER_METHOD_SET.has(method)
    ) {
      return;
    }
    if (!isGasRunReceiver(callee.object, context.model)) {
      return;
    }

    const args = node.arguments?.args;
    if (!args) return;
    for (const arg of args) {
      inspectArgumentValue(arg, context.model);
    }
  },
});
