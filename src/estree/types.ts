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

export interface RuleContext {
  report(descriptor: RuleReportDescriptor): void;
  sourceCode?: {
    getScope?(node: AstNode): {
      variables?: Array<{ name: string }>;
      upper?: unknown;
    };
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
  try {
    let scope = context.sourceCode?.getScope?.(node) as
      | { type?: string; variables?: Array<{ name: string }>; upper?: unknown }
      | undefined;
    while (scope) {
      if (scope.type === 'global') {
        return false;
      }
      if (scope.variables?.some((v) => v.name === name)) {
        return true;
      }
      scope = scope.upper as typeof scope;
    }
  } catch {
    // Fallback if runtime scope API differs
  }
  return false;
}
