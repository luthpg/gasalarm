import {
  type AnyJsAstNode,
  ast,
  defineRule,
  nodeKinds,
} from '@biomejs/runtime/plugin';
import {
  ARRAY_ITERATION_METHOD_SET,
  LOOP_SENSITIVE_API_MAP,
} from '../../spec.js';
import { reportBiomeDiagnostic } from '../diagnostic.js';
import { skipParenthesizedParents, unwrapParenthesized } from '../helpers.js';

const LOOP_STATEMENT_KINDS = nodeKinds(
  'JS_FOR_STATEMENT',
  'JS_FOR_IN_STATEMENT',
  'JS_FOR_OF_STATEMENT',
  'JS_WHILE_STATEMENT',
  'JS_DO_WHILE_STATEMENT',
);

const FUNCTION_KINDS = nodeKinds(
  'JS_ARROW_FUNCTION_EXPRESSION',
  'JS_FUNCTION_EXPRESSION',
  'JS_FUNCTION_DECLARATION',
  'JS_FUNCTION_EXPORT_DEFAULT_DECLARATION',
);

const METHOD_OR_ACCESSOR_KINDS = nodeKinds(
  'JS_METHOD_OBJECT_MEMBER',
  'JS_GETTER_OBJECT_MEMBER',
  'JS_SETTER_OBJECT_MEMBER',
  'JS_METHOD_CLASS_MEMBER',
  'JS_GETTER_CLASS_MEMBER',
  'JS_SETTER_CLASS_MEMBER',
  'JS_CONSTRUCTOR_CLASS_MEMBER',
);

const METHOD_NON_BODY_KINDS = nodeKinds(
  'JS_COMPUTED_MEMBER_NAME',
  'JS_METHOD_MODIFIER_LIST',
  'JS_CONSTRUCTOR_MODIFIER_LIST',
);

function isArrayIterationCallback(fnNode: AnyJsAstNode): boolean {
  const argList = skipParenthesizedParents(fnNode);
  if (argList?.kind !== 'JS_CALL_ARGUMENT_LIST') return false;
  const callArgs = argList.parent;
  if (callArgs?.kind !== 'JS_CALL_ARGUMENTS') return false;
  const callExpr = callArgs.parent;
  if (callExpr?.kind !== 'JS_CALL_EXPRESSION') return false;
  const callee = unwrapParenthesized(callExpr.callee);
  if (callee?.kind !== 'JS_STATIC_MEMBER_EXPRESSION') return false;
  const member = callee.member;
  return (
    member?.kind === 'JS_NAME' &&
    member.valueToken !== undefined &&
    ARRAY_ITERATION_METHOD_SET.has(member.valueToken)
  );
}

function isInsideLoop(node: AnyJsAstNode): boolean {
  let prev: AnyJsAstNode = node;
  for (const ancestor of node.ancestors()) {
    if (LOOP_STATEMENT_KINDS.has(ancestor)) {
      return true;
    }
    if (FUNCTION_KINDS.has(ancestor)) {
      return isArrayIterationCallback(ancestor);
    }
    if (METHOD_OR_ACCESSOR_KINDS.has(ancestor)) {
      if (METHOD_NON_BODY_KINDS.has(prev)) {
        prev = ancestor;
        continue;
      }
      return false;
    }
    prev = ancestor;
  }
  return false;
}

export function createNoApiInLoopRule(severity: 'warning' | 'error') {
  return defineRule({
    query: ast('JS_CALL_EXPRESSION'),
    run(node) {
      const callee = unwrapParenthesized(node.callee);
      if (callee?.kind !== 'JS_STATIC_MEMBER_EXPRESSION') return;
      const member = callee.member;
      if (member?.kind !== 'JS_NAME' || !member.valueToken) return;

      const spec = LOOP_SENSITIVE_API_MAP.get(member.valueToken);
      if (!spec) return;
      if (!isInsideLoop(node)) return;

      reportBiomeDiagnostic(
        'no-api-in-loop',
        node,
        severity,
        `Avoid calling '${spec.method}()' inside a loop (causes severe GAS quota/latency overhead). ${spec.suggestion}`,
      );
    },
  });
}
