import type { RuleModule } from '../types.js';

export const noPrivateFields: RuleModule = {
  meta: {
    type: 'problem',
    docs: {
      description:
        'Disallow private class fields/methods (#field) unsupported in GAS V8 runtime',
      recommended: true,
    },
    schema: [],
    messages: {
      privateField:
        "Private class field '{{name}}' causes a syntax/parse error in Google Apps Script V8 runtime. Use a closure, WeakMap, or TypeScript private modifier instead.",
    },
  },
  create(context) {
    return {
      PrivateIdentifier(node) {
        const name =
          typeof node.name === 'string' ? `#${node.name}` : '#private';
        context.report({
          node,
          messageId: 'privateField',
          data: { name },
        });
      },
    };
  },
};
