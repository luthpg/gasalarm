import { ast, defineRule } from '@biomejs/runtime/plugin';
import { CONTAINER_BOUND_API_MAP } from '../../spec.js';
import { reportBiomeDiagnostic } from '../diagnostic.js';
import {
  getMemberPropertyName,
  isValueShadowed,
  unwrapParenthesized,
} from '../helpers.js';

export const noContainerBoundApi = defineRule({
  query: ast('JS_CALL_EXPRESSION', { semantic: true }),
  run(node, context) {
    const callee = unwrapParenthesized(node.callee);
    if (
      callee?.kind !== 'JS_STATIC_MEMBER_EXPRESSION' &&
      callee?.kind !== 'JS_COMPUTED_MEMBER_EXPRESSION'
    ) {
      return;
    }
    const method = getMemberPropertyName(callee);
    if (method === null) return;
    const obj = unwrapParenthesized(callee.object);
    if (obj?.kind !== 'JS_IDENTIFIER_EXPRESSION' || !obj.name?.valueToken) {
      return;
    }

    const spec = CONTAINER_BOUND_API_MAP.get(
      `${obj.name.valueToken}.${method}`,
    );
    if (!spec) return;
    if (isValueShadowed(context.model, obj.name)) return;

    reportBiomeDiagnostic(
      'no-container-bound-api',
      node,
      'error',
      `'${spec.service}.${spec.method}()' is only available in container-bound GAS projects and returns null or fails in standalone scripts. ${spec.alternative}`,
    );
  },
});
