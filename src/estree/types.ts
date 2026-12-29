export interface AstNode {
  type: string;
  parent?: AstNode | null;
  [key: string]: unknown;
}

export interface RuleFix {
  range: readonly [number, number];
  text: string;
}

export interface RuleFixer {
  replaceText(node: AstNode, text: string): RuleFix;
  replaceTextRange(range: readonly [number, number], text: string): RuleFix;
  insertTextBefore(node: AstNode, text: string): RuleFix;
  insertTextAfter(node: AstNode, text: string): RuleFix;
  remove(node: AstNode): RuleFix;
}

export interface RuleSuggestion {
  messageId: string;
  data?: Record<string, string>;
  fix(fixer: RuleFixer): RuleFix | readonly RuleFix[] | null;
}

export interface RuleReportDescriptor {
  node: AstNode;
  messageId: string;
  data?: Record<string, string>;
  suggest?: readonly RuleSuggestion[];
}

export interface ScopeDefinition {
  readonly type?: string;
  readonly isTypeDefinition?: boolean;
  readonly isVariableDefinition?: boolean;
  readonly node?: AstNode;
  readonly parent?: AstNode;
}

export interface ScopeVariable {
  name: string;
  isValueVariable?: boolean;
  defs?: readonly ScopeDefinition[];
}

export interface ScopeLike {
  type?: string;
  variables?: readonly ScopeVariable[];
  upper?: ScopeLike | null;
}

export interface SourceCodeLike {
  getScope?(node: AstNode): ScopeLike | undefined;
  getText?(node?: AstNode): string;
}

export interface RuleContext {
  options?: readonly unknown[];
  report(descriptor: RuleReportDescriptor): void;
  sourceCode?: SourceCodeLike;
  getSourceCode?(): SourceCodeLike | undefined;
}

export interface RuleModule {
  meta: {
    type: 'problem' | 'suggestion' | 'layout';
    docs: {
      description: string;
      recommended?: boolean;
    };
    hasSuggestions?: boolean;
    schema: readonly unknown[];
    messages: Record<string, string>;
  };
  create(context: RuleContext): Record<string, (node: AstNode) => void>;
}

function isTypeOnlyOrAmbientDef(def: ScopeDefinition): boolean {
  if (
    def.type === 'ImportBinding' &&
    (def.node?.importKind === 'type' || def.parent?.importKind === 'type')
  ) {
    return true;
  }
  if (def.node?.declare === true || def.parent?.declare === true) {
    return true;
  }
  return false;
}

/**
 * Returns true if a scope variable represents a runtime value binding rather
 * than a TypeScript type-only or ambient declaration (`type`, `interface`,
 * `import type`, `declare const/function/...`, or generic type parameter).
 */
export function isValueScopeVariable(variable: ScopeVariable): boolean {
  if (variable.isValueVariable === false) {
    return false;
  }
  if (Array.isArray(variable.defs) && variable.defs.length > 0) {
    return variable.defs.some(
      (def) =>
        def.isVariableDefinition !== false && !isTypeOnlyOrAmbientDef(def),
    );
  }
  return true;
}

export function isShadowedInScope(
  context: RuleContext,
  node: AstNode,
  name: string,
): boolean {
  const getScope = context.sourceCode?.getScope;
  if (typeof getScope !== 'function') {
    return false;
  }

  let scope = getScope.call(context.sourceCode, node);
  while (scope) {
    const matched = scope.variables?.find(
      (v) => v.name === name && isValueScopeVariable(v),
    );
    if (matched) {
      if (scope.type === 'global') {
        // In script mode, top-level declarations live in global scope with non-empty defs
        return Array.isArray(matched.defs) && matched.defs.length > 0;
      }
      return true;
    }
    if (scope.type === 'global') {
      return false;
    }
    scope = scope.upper ?? undefined;
  }
  return false;
}
