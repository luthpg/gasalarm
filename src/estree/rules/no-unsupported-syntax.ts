import { getStaticStringValue, isNodeBuiltinSpecifier } from '../helpers.js';
import { type AstNode, isShadowedInScope, type RuleModule } from '../types.js';

const FUNCTION_TYPES = new Set([
  'FunctionDeclaration',
  'FunctionExpression',
  'ArrowFunctionExpression',
]);

function isInsideFunction(node: AstNode): boolean {
  let current = node.parent;
  while (current) {
    if (FUNCTION_TYPES.has(current.type)) {
      return true;
    }
    current = current.parent;
  }
  return false;
}

export const noUnsupportedSyntax: RuleModule = {
  meta: {
    type: 'problem',
    docs: {
      description:
        'Disallow modern JS syntax unsupported in the Google Apps Script V8 runtime',
      recommended: true,
    },
    schema: [],
    messages: {
      topLevelAwait:
        "Top-level 'await' is unsupported in Google Apps Script V8 runtime. Run asynchronous logic synchronously or remove top-level await.",
      topLevelForAwait:
        "Top-level 'for await...of' is unsupported in Google Apps Script V8 runtime. Use synchronous iteration instead.",
      dynamicImport:
        "Dynamic 'import()' is unsupported in Google Apps Script V8 runtime. GAS V8 has no module loader.",
      importMeta:
        "'import.meta' is unsupported in Google Apps Script V8 runtime. GAS V8 does not run as native ES modules.",
      staticBlock:
        "Class static initialization block ('static { ... }') is unsupported in Google Apps Script V8 runtime. Initialize static state after the class declaration.",
      accessorProperty:
        "Auto-accessor class field ('accessor') is unsupported in Google Apps Script V8 runtime. Use explicit getter/setter methods instead.",
      usingDeclaration:
        "'using' / 'await using' explicit resource management is unsupported in Google Apps Script V8 runtime. Use try/finally instead.",
      regexpVFlag:
        "RegExp 'v' (unicodeSets) flag is unsupported in Google Apps Script V8 runtime. Use the 'u' flag instead.",
    },
  },
  create(context) {
    const checkRegExpCall = (node: AstNode): void => {
      const callee = node.callee as AstNode | undefined;
      if (callee?.type !== 'Identifier' || callee.name !== 'RegExp') return;
      if (isShadowedInScope(context, callee, 'RegExp')) return;
      const args = node.arguments as AstNode[] | undefined;
      if (!Array.isArray(args) || args.length < 2) return;
      const flags = getStaticStringValue(args[1]);
      if (flags?.includes('v')) {
        context.report({
          node,
          messageId: 'regexpVFlag',
        });
      }
    };

    return {
      AwaitExpression(node) {
        if (!isInsideFunction(node)) {
          context.report({ node, messageId: 'topLevelAwait' });
        }
      },
      ForOfStatement(node) {
        if (node.await === true && !isInsideFunction(node)) {
          context.report({ node, messageId: 'topLevelForAwait' });
        }
      },
      ImportExpression(node) {
        const source = getStaticStringValue(node.source as AstNode | undefined);
        if (source && isNodeBuiltinSpecifier(source)) {
          // Handled by gasalarm/no-node-builtins to avoid duplicate diagnostics
          return;
        }
        context.report({ node, messageId: 'dynamicImport' });
      },
      MetaProperty(node) {
        const meta = node.meta as AstNode | undefined;
        const prop = node.property as AstNode | undefined;
        if (
          meta?.type === 'Identifier' &&
          meta.name === 'import' &&
          prop?.type === 'Identifier' &&
          prop.name === 'meta'
        ) {
          context.report({ node, messageId: 'importMeta' });
        }
      },
      StaticBlock(node) {
        context.report({ node, messageId: 'staticBlock' });
      },
      AccessorProperty(node) {
        context.report({ node, messageId: 'accessorProperty' });
      },
      VariableDeclaration(node) {
        if (node.kind === 'using' || node.kind === 'await using') {
          context.report({ node, messageId: 'usingDeclaration' });
        }
      },
      Literal(node) {
        const regex = node.regex as { flags?: unknown } | undefined;
        if (typeof regex?.flags === 'string' && regex.flags.includes('v')) {
          context.report({ node, messageId: 'regexpVFlag' });
        }
      },
      NewExpression: checkRegExpCall,
      CallExpression: checkRegExpCall,
    };
  },
};
