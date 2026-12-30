import {
  type AnyJsAstNode,
  ast,
  defineRule,
  type SemanticModel,
} from '@biomejs/runtime/plugin';
import {
  GAS_RUN_BIGINT_TYPED_ARRAY_SET,
  GAS_RUN_BUILDER_METHOD_SET,
  GAS_RUN_ILLEGAL_CONSTRUCTOR_MAP,
  GAS_RUN_ILLEGAL_CONSTRUCTOR_SET,
  GAS_RUN_ILLEGAL_CONSTRUCTOR_SPECS,
  GAS_RUN_ILLEGAL_TYPED_ARRAY_SET,
  GAS_RUN_TYPED_ARRAY_FACTORY_METHOD_SET,
} from '../../spec.js';
import { reportBiomeDiagnostic } from '../diagnostic.js';
import {
  getMemberPropertyName,
  isValueShadowed,
  unwrapParenthesized,
} from '../helpers.js';

type SpreadMode = 'none' | 'object' | 'iterable';

function reportIllegalArg(node: AnyJsAstNode, message: string): void {
  reportBiomeDiagnostic('no-illegal-gas-run-args', node, 'error', message);
}

const ILLEGAL_DATE_MSG =
  "Passing a 'Date' instance to 'google.script.run' throws a synchronous TypeError at runtime in GAS HtmlService. Convert it to an ISO string (e.g. 'date.toISOString()') or epoch timestamp (e.g. 'date.getTime()') before sending.";
const ILLEGAL_FUNCTION_MSG =
  "Passing a function or method to 'google.script.run' throws a synchronous TypeError at runtime in GAS HtmlService. Only plain JSON-compatible values (excluding Date, functions, and circular references) can be sent; use '.withSuccessHandler()' / '.withFailureHandler()' for callbacks.";
const ILLEGAL_BIGINT_MSG =
  "Passing a 'BigInt' value to 'google.script.run' throws a synchronous Error ('Unknown type: bigint') at runtime in GAS HtmlService. Convert it to a string (e.g. 'String(value)') or safe number (e.g. 'Number(value)') before sending.";
const ILLEGAL_REGEXP_MSG =
  "Passing a 'RegExp' instance to 'google.script.run' throws a synchronous TypeError at runtime in GAS HtmlService. Pass its pattern and flags as a plain object (e.g. '{ source: re.source, flags: re.flags }') or string before sending.";

function illegalCollectionMsg(type: string): string {
  return `Passing a '${type}' instance to 'google.script.run' throws a synchronous TypeError at runtime in GAS HtmlService. Convert it to a plain object (e.g. 'Object.fromEntries(map)') or plain array (e.g. 'Array.from(set)' / '[...set]') before sending.`;
}

function illegalTypedArrayMsg(type: string): string {
  return `Passing a '${type}' (TypedArray) instance to 'google.script.run' throws a synchronous TypeError at runtime in GAS HtmlService. Convert it to a plain array (e.g. 'Array.from(arr)' for numeric arrays, or 'Array.from(arr, String)' for BigInt64Array/BigUint64Array) or Base64 string before sending.`;
}

const REGEXP_SET = new Set(
  GAS_RUN_ILLEGAL_CONSTRUCTOR_SPECS.filter((s) => s.kind === 'regexp').map(
    (s) => s.name,
  ),
);
const BIGINT_SET = new Set(['BigInt']);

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

function resolveUnshadowedGlobalName(
  node: AnyJsAstNode | undefined,
  allowedSet: ReadonlySet<string>,
  model: SemanticModel,
): string | null {
  const unwrapped = unwrapTransparentExpression(node);
  if (!unwrapped) return null;
  if (unwrapped.kind === 'JS_IDENTIFIER_EXPRESSION') {
    const ref = unwrapped.name;
    const token = ref?.valueToken;
    if (ref && token && allowedSet.has(token) && !isValueShadowed(model, ref)) {
      return token;
    }
    return null;
  }
  if (isMemberExpr(unwrapped)) {
    const prop = getMemberPropertyName(unwrapped);
    if (
      prop !== null &&
      allowedSet.has(prop) &&
      isUnshadowedGlobalRoot(unwrapped.object, ['window', 'globalThis'], model)
    ) {
      return prop;
    }
  }
  return null;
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

function isDirectBigIntExpression(
  node: AnyJsAstNode | undefined,
  model: SemanticModel,
): boolean {
  const unwrapped = unwrapTransparentExpression(node);
  if (!unwrapped) return false;
  if (unwrapped.kind === 'JS_BIGINT_LITERAL_EXPRESSION') return true;
  if (
    unwrapped.kind === 'JS_CALL_EXPRESSION' &&
    resolveUnshadowedGlobalName(unwrapped.callee, BIGINT_SET, model) !== null
  ) {
    return true;
  }
  if (
    unwrapped.kind === 'JS_UNARY_EXPRESSION' &&
    (unwrapped.operatorToken === '-' || unwrapped.operatorToken === '~')
  ) {
    return isDirectBigIntExpression(unwrapped.argument, model);
  }
  return false;
}

function reportTypedArrayIfIllegal(
  node: AnyJsAstNode,
  typeName: string,
  spreadMode: SpreadMode,
): void {
  if (spreadMode === 'none' || GAS_RUN_BIGINT_TYPED_ARRAY_SET.has(typeName)) {
    reportIllegalArg(node, illegalTypedArrayMsg(typeName));
  }
}

function inspectArgumentValue(
  node: AnyJsAstNode | undefined,
  model: SemanticModel,
  spreadMode: SpreadMode = 'none',
): void {
  const unwrapped = unwrapTransparentExpression(node);
  if (!unwrapped) return;

  if (unwrapped.kind === 'JS_NEW_EXPRESSION') {
    const ctorName = resolveUnshadowedGlobalName(
      unwrapped.callee,
      GAS_RUN_ILLEGAL_CONSTRUCTOR_SET,
      model,
    );
    if (ctorName !== null) {
      const kind = GAS_RUN_ILLEGAL_CONSTRUCTOR_MAP.get(ctorName);
      if (kind === 'date') {
        if (spreadMode !== 'object') {
          reportIllegalArg(unwrapped, ILLEGAL_DATE_MSG);
        }
      } else if (kind === 'collection') {
        if (spreadMode === 'none') {
          reportIllegalArg(unwrapped, illegalCollectionMsg(ctorName));
        }
      } else if (kind === 'regexp') {
        if (spreadMode !== 'object') {
          reportIllegalArg(unwrapped, ILLEGAL_REGEXP_MSG);
        }
      }
      return;
    }
    const typedArrayName = resolveUnshadowedGlobalName(
      unwrapped.callee,
      GAS_RUN_ILLEGAL_TYPED_ARRAY_SET,
      model,
    );
    if (typedArrayName !== null) {
      reportTypedArrayIfIllegal(unwrapped, typedArrayName, spreadMode);
    }
    return;
  }

  if (unwrapped.kind === 'JS_CALL_EXPRESSION') {
    const callee = unwrapTransparentExpression(unwrapped.callee);
    if (
      spreadMode !== 'object' &&
      resolveUnshadowedGlobalName(callee, BIGINT_SET, model) !== null
    ) {
      reportIllegalArg(unwrapped, ILLEGAL_BIGINT_MSG);
      return;
    }
    if (
      spreadMode !== 'object' &&
      resolveUnshadowedGlobalName(callee, REGEXP_SET, model) !== null
    ) {
      reportIllegalArg(unwrapped, ILLEGAL_REGEXP_MSG);
      return;
    }
    if (isMemberExpr(callee)) {
      const factoryMethod = getMemberPropertyName(callee);
      if (
        factoryMethod !== null &&
        GAS_RUN_TYPED_ARRAY_FACTORY_METHOD_SET.has(factoryMethod)
      ) {
        const typedArrayName = resolveUnshadowedGlobalName(
          callee.object,
          GAS_RUN_ILLEGAL_TYPED_ARRAY_SET,
          model,
        );
        if (typedArrayName !== null) {
          reportTypedArrayIfIllegal(unwrapped, typedArrayName, spreadMode);
        }
      }
    }
    return;
  }

  if (unwrapped.kind === 'JS_BIGINT_LITERAL_EXPRESSION') {
    if (spreadMode !== 'object') {
      reportIllegalArg(unwrapped, ILLEGAL_BIGINT_MSG);
    }
    return;
  }

  if (unwrapped.kind === 'JS_REGEX_LITERAL_EXPRESSION') {
    if (spreadMode !== 'object') {
      reportIllegalArg(unwrapped, ILLEGAL_REGEXP_MSG);
    }
    return;
  }

  if (unwrapped.kind === 'JS_UNARY_EXPRESSION') {
    if (
      spreadMode !== 'object' &&
      (unwrapped.operatorToken === '-' || unwrapped.operatorToken === '~') &&
      isDirectBigIntExpression(unwrapped.argument, model)
    ) {
      reportIllegalArg(unwrapped, ILLEGAL_BIGINT_MSG);
    }
    return;
  }

  if (
    unwrapped.kind === 'JS_FUNCTION_EXPRESSION' ||
    unwrapped.kind === 'JS_ARROW_FUNCTION_EXPRESSION'
  ) {
    if (spreadMode !== 'object') {
      reportIllegalArg(unwrapped, ILLEGAL_FUNCTION_MSG);
    }
    return;
  }

  if (unwrapped.kind === 'JS_SPREAD') {
    inspectArgumentValue(
      unwrapped.argument,
      model,
      spreadMode === 'object' ? 'object' : 'iterable',
    );
    return;
  }

  if (unwrapped.kind === 'JS_ARRAY_EXPRESSION') {
    for (const el of unwrapped.elements) {
      if (el.kind === 'JS_ARRAY_HOLE') continue;
      if (el.kind === 'JS_SPREAD') {
        inspectArgumentValue(el.argument, model, 'iterable');
      } else {
        inspectArgumentValue(el, model, 'none');
      }
    }
    return;
  }

  if (unwrapped.kind === 'JS_OBJECT_EXPRESSION') {
    for (const member of unwrapped.members) {
      if (member.kind === 'JS_METHOD_OBJECT_MEMBER') {
        reportIllegalArg(member, ILLEGAL_FUNCTION_MSG);
        continue;
      }
      if (member.kind === 'JS_PROPERTY_OBJECT_MEMBER') {
        inspectArgumentValue(member.value, model, 'none');
        continue;
      }
      if (member.kind === 'JS_SPREAD') {
        inspectArgumentValue(member.argument, model, 'object');
      }
    }
    return;
  }

  if (unwrapped.kind === 'JS_CONDITIONAL_EXPRESSION') {
    inspectArgumentValue(unwrapped.consequent, model, spreadMode);
    inspectArgumentValue(unwrapped.alternate, model, spreadMode);
    return;
  }

  if (unwrapped.kind === 'JS_LOGICAL_EXPRESSION') {
    if (unwrapped.operatorToken !== '&&') {
      inspectArgumentValue(unwrapped.left, model, spreadMode);
    }
    inspectArgumentValue(unwrapped.right, model, spreadMode);
    return;
  }

  if (unwrapped.kind === 'JS_SEQUENCE_EXPRESSION') {
    inspectArgumentValue(unwrapped.right, model, spreadMode);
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
      if (arg.kind === 'JS_SPREAD') {
        inspectArgumentValue(arg.argument, context.model, 'iterable');
      } else {
        inspectArgumentValue(arg, context.model, 'none');
      }
    }
  },
});
