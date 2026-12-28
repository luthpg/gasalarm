import {
  type AnyJsAstNode,
  ast,
  defineRule,
  nodeKinds,
  registerDiagnostic,
} from '@biomejs/runtime/plugin';
import {
  ARRAY_ITERATION_METHOD_SET,
  LOOP_SENSITIVE_API_MAP,
} from '../../spec.js';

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

function isArrayIterationCallback(fnNode: AnyJsAstNode): boolean {
  const argList = fnNode.parent;
  if (argList?.kind !== 'JS_CALL_ARGUMENT_LIST') return false;
  const callArgs = argList.parent;
  if (callArgs?.kind !== 'JS_CALL_ARGUMENTS') return false;
  const callExpr = callArgs.parent;
  if (callExpr?.kind !== 'JS_CALL_EXPRESSION') return false;
  const callee = callExpr.callee;
  if (callee?.kind !== 'JS_STATIC_MEMBER_EXPRESSION') return false;
  const member = callee.member;
  return (
    member?.kind === 'JS_NAME' &&
    member.valueToken !== undefined &&
    ARRAY_ITERATION_METHOD_SET.has(member.valueToken)
  );
}

function isInsideLoop(node: AnyJsAstNode): boolean {
  for (const ancestor of node.ancestors()) {
    if (LOOP_STATEMENT_KINDS.has(ancestor)) {
      return true;
    }
    if (FUNCTION_KINDS.has(ancestor)) {
      return isArrayIterationCallback(ancestor);
    }
  }
  return false;
}

export const noApiInLoop = defineRule({
  query: ast('JS_CALL_EXPRESSION'),
  run(node) {
    const callee = node.callee;
    if (callee?.kind !== 'JS_STATIC_MEMBER_EXPRESSION') return;
    const member = callee.member;
    if (member?.kind !== 'JS_NAME' || !member.valueToken) return;

    const spec = LOOP_SENSITIVE_API_MAP.get(member.valueToken);
    if (!spec) return;
    if (!isInsideLoop(node)) return;

    registerDiagnostic(
      node,
      'warning',
      `Avoid calling '${spec.method}()' inside a loop (causes severe GAS quota/latency overhead). ${spec.suggestion}`,
    );
  },
});
