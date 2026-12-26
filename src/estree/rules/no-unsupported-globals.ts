import { UNSUPPORTED_GLOBAL_MAP } from '../../spec.js';
import { type AstNode, isShadowedInScope, type RuleModule } from '../types.js';

const SKIP_IDENT_PARENT_TYPES = new Set([
  'FunctionDeclaration',
  'FunctionExpression',
  'ClassDeclaration',
  'ClassExpression',
  'ImportSpecifier',
  'ImportDefaultSpecifier',
  'ImportNamespaceSpecifier',
  'ExportSpecifier',
  'LabeledStatement',
  'BreakStatement',
  'ContinueStatement',
  'TSTypeReference',
  'TSPropertySignature',
  'TSMethodSignature',
  'TSInterfaceDeclaration',
  'TSTypeAliasDeclaration',
  'TSTypeParameter',
  'TSQualifiedName',
]);

function isNonReferenceIdentifier(node: AstNode): boolean {
  const parent = node.parent;
  if (!parent) return false;

  if (SKIP_IDENT_PARENT_TYPES.has(parent.type)) {
    return true;
  }

  if (parent.type === 'UnaryExpression' && parent.operator === 'typeof') {
    return true;
  }

  if (
    parent.type === 'MemberExpression' &&
    parent.property === node &&
    !parent.computed
  ) {
    return true;
  }

  if (
    parent.type === 'Property' &&
    parent.key === node &&
    !parent.computed &&
    !parent.shorthand
  ) {
    return true;
  }

  if (
    (parent.type === 'MethodDefinition' ||
      parent.type === 'PropertyDefinition') &&
    parent.key === node &&
    !parent.computed
  ) {
    return true;
  }

  if (parent.type === 'VariableDeclarator' && parent.id === node) {
    return true;
  }

  if (
    (parent.type === 'ArrowFunctionExpression' ||
      parent.type === 'FunctionDeclaration' ||
      parent.type === 'FunctionExpression') &&
    Array.isArray(parent.params) &&
    parent.params.includes(node)
  ) {
    return true;
  }

  return false;
}

export const noUnsupportedGlobals: RuleModule = {
  meta: {
    type: 'problem',
    docs: {
      description:
        'Disallow Web/Node.js globals that are unavailable in the GAS V8 runtime',
      recommended: true,
    },
    schema: [],
    messages: {
      unsupportedGlobal:
        "Global '{{name}}' is unavailable in Google Apps Script V8 runtime. {{alternative}}",
    },
  },
  create(context) {
    return {
      Identifier(node) {
        const name = node.name;
        if (typeof name !== 'string') return;
        const spec = UNSUPPORTED_GLOBAL_MAP.get(name);
        if (!spec) return;
        if (isNonReferenceIdentifier(node)) return;
        if (isShadowedInScope(context, node, name)) return;

        context.report({
          node,
          messageId: 'unsupportedGlobal',
          data: {
            name: spec.name,
            alternative: spec.alternative,
          },
        });
      },
      MemberExpression(node) {
        if (node.computed) return;
        if (
          node.parent?.type === 'UnaryExpression' &&
          node.parent.operator === 'typeof'
        ) {
          return;
        }
        const obj = node.object as AstNode | undefined;
        const prop = node.property as AstNode | undefined;
        if (obj?.type !== 'Identifier' || prop?.type !== 'Identifier') return;
        if (obj.name !== 'globalThis' && obj.name !== 'global') return;
        if (typeof prop.name !== 'string') return;

        const spec = UNSUPPORTED_GLOBAL_MAP.get(prop.name);
        if (!spec) return;
        if (isShadowedInScope(context, obj, obj.name)) return;

        context.report({
          node,
          messageId: 'unsupportedGlobal',
          data: {
            name: `${obj.name}.${spec.name}`,
            alternative: spec.alternative,
          },
        });
      },
    };
  },
};
