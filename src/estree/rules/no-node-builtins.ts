import { getStaticStringValue, isNodeBuiltinSpecifier } from '../helpers.js';
import type { AstNode, RuleModule } from '../types.js';

export const noNodeBuiltins: RuleModule = {
  meta: {
    type: 'problem',
    docs: {
      description:
        'Disallow importing Node.js built-in modules in Google Apps Script code',
      recommended: true,
    },
    schema: [],
    messages: {
      nodeBuiltin:
        "Node.js built-in module '{{source}}' is unavailable in Google Apps Script V8 runtime. Use GAS built-in services (Utilities, DriveApp, UrlFetchApp, etc.) instead.",
    },
  },
  create(context) {
    function checkSource(
      sourceNode: AstNode | undefined,
      reportNode: AstNode,
    ): void {
      const value = getStaticStringValue(sourceNode);
      if (value && isNodeBuiltinSpecifier(value)) {
        context.report({
          node: reportNode,
          messageId: 'nodeBuiltin',
          data: { source: value },
        });
      }
    }

    return {
      ImportDeclaration(node) {
        if (node.importKind === 'type') return;
        const specifiers = node.specifiers as AstNode[] | undefined;
        if (
          Array.isArray(specifiers) &&
          specifiers.length > 0 &&
          specifiers.every((s) => s.importKind === 'type')
        ) {
          return;
        }
        checkSource(node.source as AstNode | undefined, node);
      },
      ExportNamedDeclaration(node) {
        if (node.exportKind === 'type') return;
        const specifiers = node.specifiers as AstNode[] | undefined;
        if (
          Array.isArray(specifiers) &&
          specifiers.length > 0 &&
          specifiers.every((s) => s.exportKind === 'type')
        ) {
          return;
        }
        checkSource(node.source as AstNode | undefined, node);
      },
      ExportAllDeclaration(node) {
        if (node.exportKind === 'type') return;
        checkSource(node.source as AstNode | undefined, node);
      },
      ImportExpression(node) {
        checkSource(node.source as AstNode | undefined, node);
      },
      CallExpression(node) {
        const callee = node.callee as AstNode | undefined;
        if (callee?.type !== 'Identifier' || callee.name !== 'require') return;
        const args = node.arguments as AstNode[] | undefined;
        if (!args || args.length === 0) return;
        checkSource(args[0], node);
      },
    };
  },
};
