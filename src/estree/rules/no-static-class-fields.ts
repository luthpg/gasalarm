import type { AstNode, RuleModule } from '../types.js';

export const noStaticClassFields: RuleModule = {
  meta: {
    type: 'problem',
    docs: {
      description:
        'Disallow static class field declarations unsupported in GAS V8 runtime',
      recommended: true,
    },
    schema: [],
    messages: {
      staticClassField:
        "Static class field '{{name}}' is unsupported in Google Apps Script V8 runtime. Assign static properties after the class definition (e.g., MyClass.{{name}} = ...).",
    },
  },
  create(context) {
    return {
      PropertyDefinition(node) {
        if (node.static !== true) return;
        const key = node.key as AstNode | undefined;
        if (key?.type === 'PrivateIdentifier') return;
        const name =
          key?.type === 'Identifier' && typeof key.name === 'string'
            ? key.name
            : 'property';
        context.report({
          node,
          messageId: 'staticClassField',
          data: { name },
        });
      },
    };
  },
};
