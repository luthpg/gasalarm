export interface AstNode {
  type: string;
  parent?: AstNode | null;
  [key: string]: unknown;
}

export interface RuleReportDescriptor {
  node: AstNode;
  messageId: string;
  data?: Record<string, string>;
}

export interface ScopeVariable {
  name: string;
  defs?: readonly unknown[];
}

export interface ScopeLike {
  type?: string;
  variables?: readonly ScopeVariable[];
  upper?: ScopeLike | null;
}

export interface RuleContext {
  report(descriptor: RuleReportDescriptor): void;
  sourceCode?: {
    getScope?(node: AstNode): ScopeLike | undefined;
  };
}

export interface RuleModule {
  meta: {
    type: 'problem' | 'suggestion' | 'layout';
    docs: {
      description: string;
      recommended?: boolean;
    };
    schema: readonly unknown[];
    messages: Record<string, string>;
  };
  create(context: RuleContext): Record<string, (node: AstNode) => void>;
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
    const matched = scope.variables?.find((v) => v.name === name);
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
