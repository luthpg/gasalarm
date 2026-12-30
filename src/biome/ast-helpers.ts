import type {
  AnyJsAstNode,
  Binding,
  JsArrowFunctionExpression,
  JsFunctionDeclaration,
  JsFunctionExportDefaultDeclaration,
  JsFunctionExpression,
  JsModule,
  JsReferenceIdentifier,
  JsScript,
  SemanticModel,
} from '@biomejs/runtime/plugin';
import { unwrapParenthesized } from './helpers.js';

export type BiomeFunctionNode =
  | JsFunctionDeclaration
  | JsFunctionExportDefaultDeclaration
  | JsFunctionExpression
  | JsArrowFunctionExpression;

export function walkBiomeAst(
  node: AnyJsAstNode | undefined,
  visitor: (current: AnyJsAstNode) => boolean | undefined,
): void {
  if (!node) return;
  if (visitor(node) === false) return;
  for (const child of node.children()) {
    walkBiomeAst(child, visitor);
  }
}

/**
 * Unwraps parenthesized expressions and transparent TypeScript type assertions
 * (`expr as T`, `expr!`, `expr satisfies T`, `<T>expr`).
 */
export function unwrapBiomeExpr(
  node: AnyJsAstNode | undefined,
): AnyJsAstNode | undefined {
  let current = node;
  while (current) {
    if (
      current.kind === 'JS_PARENTHESIZED_EXPRESSION' ||
      current.kind === 'TS_AS_EXPRESSION' ||
      current.kind === 'TS_NON_NULL_ASSERTION_EXPRESSION' ||
      current.kind === 'TS_SATISFIES_EXPRESSION' ||
      current.kind === 'TS_TYPE_ASSERTION_EXPRESSION'
    ) {
      current = current.expression;
      continue;
    }
    break;
  }
  return current;
}

/**
 * Walks upward from `node.parent`, skipping parenthesized expressions and
 * transparent TypeScript assertion wrappers.
 */
export function skipBiomeTransparentParents(
  node: AnyJsAstNode,
): AnyJsAstNode | undefined {
  let parent = node.parent;
  while (
    parent &&
    (parent.kind === 'JS_PARENTHESIZED_EXPRESSION' ||
      parent.kind === 'TS_AS_EXPRESSION' ||
      parent.kind === 'TS_NON_NULL_ASSERTION_EXPRESSION' ||
      parent.kind === 'TS_SATISFIES_EXPRESSION' ||
      parent.kind === 'TS_TYPE_ASSERTION_EXPRESSION')
  ) {
    parent = parent.parent;
  }
  return parent;
}

/**
 * Walks both default parameter expressions and the function body.
 */
export function walkBiomeFunctionExecutableParts(
  fnNode: BiomeFunctionNode,
  visitor: (current: AnyJsAstNode) => boolean | undefined,
): void {
  walkBiomeAst(fnNode.parameters, visitor);
  walkBiomeAst(fnNode.body, visitor);
}

function registerTopLevelItem(
  item: AnyJsAstNode,
  map: Map<string, BiomeFunctionNode>,
): void {
  if (
    item.kind === 'JS_FUNCTION_DECLARATION' ||
    item.kind === 'JS_FUNCTION_EXPORT_DEFAULT_DECLARATION'
  ) {
    const id = item.id;
    if (id?.kind === 'JS_IDENTIFIER_BINDING' && id.nameToken) {
      map.set(id.nameToken, item);
    }
    return;
  }

  if (
    item.kind === 'JS_VARIABLE_STATEMENT' ||
    item.kind === 'JS_VARIABLE_DECLARATION_CLAUSE'
  ) {
    const decl = item.declaration;
    if (!decl) return;
    for (const declarator of decl.declarators) {
      const id = declarator.id;
      const init = unwrapParenthesized(declarator.initializer?.expression);
      if (
        id?.kind === 'JS_IDENTIFIER_BINDING' &&
        id.nameToken &&
        (init?.kind === 'JS_ARROW_FUNCTION_EXPRESSION' ||
          init?.kind === 'JS_FUNCTION_EXPRESSION')
      ) {
        map.set(id.nameToken, init);
      }
    }
    return;
  }

  if (item.kind === 'JS_EXPORT') {
    const clause = item.exportClause;
    if (!clause) return;
    if (clause.kind === 'JS_EXPORT_DEFAULT_DECLARATION_CLAUSE') {
      if (clause.declaration) {
        registerTopLevelItem(clause.declaration, map);
      }
      return;
    }
    registerTopLevelItem(clause, map);
  }
}

export function collectTopLevelBiomeFunctions(
  root: JsModule | JsScript,
): Map<string, BiomeFunctionNode> {
  const map = new Map<string, BiomeFunctionNode>();
  const items = root.kind === 'JS_MODULE' ? root.items : root.statements;
  for (const item of items) {
    registerTopLevelItem(item, map);
  }
  return map;
}

export function isShadowedByNonTopLevelBiome(
  model: SemanticModel,
  ref: JsReferenceIdentifier,
): boolean {
  const binding = model.binding(ref);
  if (!binding) return false;
  const effectiveScope =
    model.scopeHoistedTo(binding.syntax()) ?? binding.scope();
  if (effectiveScope.isGlobalScope()) return false;
  const scopeKind = effectiveScope.syntax().kind;
  return scopeKind !== 'JS_MODULE' && scopeKind !== 'JS_SCRIPT';
}

export function isSameBiomeNode(
  a: AnyJsAstNode | undefined,
  b: AnyJsAstNode | undefined,
): boolean {
  if (!a || !b) return false;
  if (a.kind !== b.kind || a.text !== b.text) return false;
  const ancA = a.ancestors();
  const ancB = b.ancestors();
  if (ancA.length !== ancB.length) return false;
  for (let i = 0; i < ancA.length; i++) {
    const nodeA = ancA[i];
    const nodeB = ancB[i];
    if (nodeA.kind !== nodeB.kind || nodeA.text !== nodeB.text) {
      return false;
    }
  }
  return true;
}

export function isSameBiomeBinding(
  a: Binding | undefined,
  b: Binding | undefined,
): boolean {
  if (!a || !b) return false;
  return isSameBiomeNode(a.syntax(), b.syntax());
}
