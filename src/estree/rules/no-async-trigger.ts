import { GAS_TRIGGER_SET } from '../../spec.js';
import type { AstNode, RuleModule } from '../types.js';

export const noAsyncTrigger: RuleModule = {
  meta: {
    type: 'problem',
    docs: {
      description:
        'Disallow async GAS trigger and web app entrypoint functions',
      recommended: true,
    },
    schema: [],
    messages: {
      asyncTrigger:
        "GAS entrypoint '{{name}}' must not be async. Google Apps Script invokes triggers and doGet/doPost synchronously and ignores returned Promises.",
    },
  },
  create(context) {
    return {
      FunctionDeclaration(node) {
        if (node.async !== true) return;
        const id = node.id as AstNode | undefined;
        if (id?.type !== 'Identifier' || typeof id.name !== 'string') return;
        if (!GAS_TRIGGER_SET.has(id.name)) return;

        context.report({
          node,
          messageId: 'asyncTrigger',
          data: { name: id.name },
        });
      },
      VariableDeclarator(node) {
        const id = node.id as AstNode | undefined;
        const init = node.init as AstNode | undefined;
        if (id?.type !== 'Identifier' || typeof id.name !== 'string') return;
        if (!GAS_TRIGGER_SET.has(id.name)) return;
        if (
          (init?.type === 'ArrowFunctionExpression' ||
            init?.type === 'FunctionExpression') &&
          init.async === true
        ) {
          context.report({
            node: init,
            messageId: 'asyncTrigger',
            data: { name: id.name },
          });
        }
      },
    };
  },
};
