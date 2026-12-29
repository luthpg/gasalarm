import { UNSUPPORTED_GLOBAL_MAP } from '../../spec.js';
import { getMemberPropertyName } from '../helpers.js';
import {
  type AstNode,
  isShadowedInScope,
  type RuleContext,
  type RuleModule,
  type RuleSuggestion,
} from '../types.js';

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
  'TSTypeQuery',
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

function getAllowSet(context: RuleContext): Set<string> {
  const allowSet = new Set<string>();
  const rawOption = context.options?.[0];
  if (
    rawOption &&
    typeof rawOption === 'object' &&
    'allow' in rawOption &&
    Array.isArray(rawOption.allow)
  ) {
    for (const item of rawOption.allow) {
      if (typeof item === 'string') {
        allowSet.add(item);
      }
    }
  }
  return allowSet;
}

function getSourceText(context: RuleContext, node: AstNode): string | null {
  const sc = context.sourceCode ?? context.getSourceCode?.();
  if (typeof sc?.getText !== 'function') return null;
  return sc.getText(node);
}

function unwrapParenthesizedUp(node: AstNode): AstNode {
  let current = node;
  while (current.parent?.type === 'ParenthesizedExpression') {
    current = current.parent;
  }
  return current;
}

function getSingleNonSpreadArgCall(
  node: AstNode,
): { callNode: AstNode; argNode: AstNode } | null {
  if (node.optional === true) return null;
  const wrapped = unwrapParenthesizedUp(node);
  const parent = wrapped.parent;
  if (
    parent?.type !== 'CallExpression' ||
    parent.callee !== wrapped ||
    parent.optional === true
  ) {
    return null;
  }
  const args = parent.arguments;
  if (!Array.isArray(args) || args.length !== 1) return null;
  const argNode = args[0] as AstNode | undefined;
  if (!argNode || argNode.type === 'SpreadElement') return null;
  return { callNode: parent, argNode };
}

function getZeroArgMethodCall(
  node: AstNode,
  methodName: string,
): AstNode | null {
  if (node.optional === true) return null;
  const wrappedObj = unwrapParenthesizedUp(node);
  const memberExpr = wrappedObj.parent;
  if (
    memberExpr?.type !== 'MemberExpression' ||
    memberExpr.object !== wrappedObj ||
    memberExpr.optional === true ||
    getMemberPropertyName(memberExpr) !== methodName
  ) {
    return null;
  }
  const wrappedCallee = unwrapParenthesizedUp(memberExpr);
  const callNode = wrappedCallee.parent;
  if (
    callNode?.type !== 'CallExpression' ||
    callNode.callee !== wrappedCallee ||
    callNode.optional === true
  ) {
    return null;
  }
  const args = callNode.arguments;
  if (!Array.isArray(args) || args.length !== 0) return null;
  return callNode;
}

function buildSuggestions(
  specName: string,
  node: AstNode,
  context: RuleContext,
): RuleSuggestion[] | undefined {
  if (node.optional === true) return undefined;

  if (specName === 'fetch') {
    if (!getSingleNonSpreadArgCall(node)) return undefined;
    if (isShadowedInScope(context, node, 'UrlFetchApp')) return undefined;
    return [
      {
        messageId: 'suggestUrlFetchApp',
        fix(fixer) {
          return fixer.replaceText(node, 'UrlFetchApp.fetch');
        },
      },
    ];
  }

  if (specName === 'btoa') {
    if (!getSingleNonSpreadArgCall(node)) return undefined;
    if (isShadowedInScope(context, node, 'Utilities')) return undefined;
    return [
      {
        messageId: 'suggestBase64Encode',
        fix(fixer) {
          return fixer.replaceText(node, 'Utilities.base64Encode');
        },
      },
    ];
  }

  if (specName === 'atob') {
    const match = getSingleNonSpreadArgCall(node);
    if (!match) return undefined;
    if (isShadowedInScope(context, node, 'Utilities')) return undefined;
    const argText = getSourceText(context, match.argNode);
    if (argText === null) return undefined;
    const formattedArg =
      match.argNode.type === 'SequenceExpression' ? `(${argText})` : argText;
    return [
      {
        messageId: 'suggestBase64Decode',
        fix(fixer) {
          return fixer.replaceText(
            match.callNode,
            `Utilities.newBlob(Utilities.base64Decode(${formattedArg})).getDataAsString()`,
          );
        },
      },
    ];
  }

  if (specName === 'crypto') {
    const callNode = getZeroArgMethodCall(node, 'randomUUID');
    if (!callNode) return undefined;
    if (isShadowedInScope(context, node, 'Utilities')) return undefined;
    return [
      {
        messageId: 'suggestGetUuid',
        fix(fixer) {
          return fixer.replaceText(callNode, 'Utilities.getUuid()');
        },
      },
    ];
  }

  if (specName === 'structuredClone') {
    const match = getSingleNonSpreadArgCall(node);
    if (!match) return undefined;
    if (isShadowedInScope(context, node, 'JSON')) return undefined;
    const argText = getSourceText(context, match.argNode);
    if (argText === null) return undefined;
    const formattedArg =
      match.argNode.type === 'SequenceExpression' ? `(${argText})` : argText;
    return [
      {
        messageId: 'suggestJsonDeepClone',
        fix(fixer) {
          return fixer.replaceText(
            match.callNode,
            `JSON.parse(JSON.stringify(${formattedArg}))`,
          );
        },
      },
    ];
  }

  if (specName === 'performance') {
    const callNode = getZeroArgMethodCall(node, 'now');
    if (!callNode) return undefined;
    if (isShadowedInScope(context, node, 'Date')) return undefined;
    return [
      {
        messageId: 'suggestDateNow',
        fix(fixer) {
          return fixer.replaceText(callNode, 'Date.now()');
        },
      },
    ];
  }

  return undefined;
}

export const noUnsupportedGlobals: RuleModule = {
  meta: {
    type: 'problem',
    docs: {
      description:
        'Disallow Web/Node.js globals that are unavailable in the GAS V8 runtime',
      recommended: true,
    },
    hasSuggestions: true,
    schema: [
      {
        type: 'object',
        properties: {
          allow: {
            type: 'array',
            items: { type: 'string' },
            uniqueItems: true,
          },
        },
        additionalProperties: false,
      },
    ],
    messages: {
      unsupportedGlobal:
        "Global '{{name}}' is unavailable in Google Apps Script V8 runtime. {{alternative}}",
      suggestUrlFetchApp:
        "Replace with 'UrlFetchApp.fetch' (note: returns a synchronous HTTPResponse instead of Promise<Response>).",
      suggestBase64Encode: "Replace with 'Utilities.base64Encode'.",
      suggestBase64Decode:
        "Replace with 'Utilities.newBlob(Utilities.base64Decode(...)).getDataAsString()' (note: decodes as UTF-8 text rather than a Latin-1 binary string; for raw bytes use Utilities.base64Decode()).",
      suggestGetUuid: "Replace with 'Utilities.getUuid()'.",
      suggestJsonDeepClone:
        "Replace with 'JSON.parse(JSON.stringify(...))' (plain JSON-compatible values only).",
      suggestDateNow:
        "Replace with 'Date.now()' (note: returns epoch milliseconds rather than high-resolution elapsed time).",
    },
  },
  create(context) {
    const allowSet = getAllowSet(context);

    return {
      Identifier(node) {
        const name = node.name;
        if (typeof name !== 'string') return;
        const spec = UNSUPPORTED_GLOBAL_MAP.get(name);
        if (!spec || allowSet.has(spec.name)) return;
        if (isNonReferenceIdentifier(node)) return;
        if (isShadowedInScope(context, node, name)) return;

        const suggest = buildSuggestions(spec.name, node, context);
        context.report({
          node,
          messageId: 'unsupportedGlobal',
          data: {
            name: spec.name,
            alternative: spec.alternative,
          },
          ...(suggest ? { suggest } : {}),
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
        if (!spec || allowSet.has(spec.name)) return;
        if (isShadowedInScope(context, obj, obj.name)) return;

        const suggest = buildSuggestions(spec.name, node, context);
        context.report({
          node,
          messageId: 'unsupportedGlobal',
          data: {
            name: `${obj.name}.${spec.name}`,
            alternative: spec.alternative,
          },
          ...(suggest ? { suggest } : {}),
        });
      },
    };
  },
};
