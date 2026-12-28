import { CONTAINER_BOUND_API_MAP } from '../../spec.js';
import { getMemberPropertyName, unwrapChainExpression } from '../helpers.js';
import { type AstNode, isShadowedInScope, type RuleModule } from '../types.js';

export const noContainerBoundApi: RuleModule = {
  meta: {
    type: 'problem',
    docs: {
      description:
        'Disallow container-bound GAS APIs in standalone Google Apps Script projects',
      recommended: false,
    },
    schema: [],
    messages: {
      containerBoundApi:
        "'{{service}}.{{method}}()' is only available in container-bound GAS projects and returns null or fails in standalone scripts. {{alternative}}",
    },
  },
  create(context) {
    return {
      CallExpression(node) {
        const callee = unwrapChainExpression(
          node.callee as AstNode | undefined,
        );
        const method = getMemberPropertyName(callee);
        if (!callee || method === null) return;
        const obj = unwrapChainExpression(callee.object as AstNode | undefined);
        if (obj?.type !== 'Identifier' || typeof obj.name !== 'string') {
          return;
        }
        const spec = CONTAINER_BOUND_API_MAP.get(`${obj.name}.${method}`);
        if (!spec) return;
        if (isShadowedInScope(context, obj, obj.name)) return;

        context.report({
          node,
          messageId: 'containerBoundApi',
          data: {
            service: spec.service,
            method: spec.method,
            alternative: spec.alternative,
          },
        });
      },
    };
  },
};
