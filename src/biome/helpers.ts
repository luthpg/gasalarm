import type {
  AnyJsAstNode,
  AnyJsIdentifierReference,
  JsDeclarationKind,
  SemanticModel,
} from '@biomejs/runtime/plugin';
import { NODE_BUILTIN_SET } from '../spec.js';

const TYPE_ONLY_DECLARATION_KINDS = new Set<JsDeclarationKind>([
  'type',
  'interface',
  'importType',
  'generic',
]);

/**
 * Checks whether an identifier reference is shadowed by a value binding in scope.
 * Type-only bindings (`type`, `interface`, `import type`, generic parameters)
 * do not shadow runtime global values.
 */
export function isValueShadowed(
  model: SemanticModel,
  ref: AnyJsIdentifierReference,
): boolean {
  const binding = model.binding(ref);
  if (!binding) return false;
  return !TYPE_ONLY_DECLARATION_KINDS.has(binding.declarationKind());
}

/**
 * Returns true if `node` (ignoring enclosing parenthesized expressions) is the
 * direct operand of a `typeof` unary expression (e.g. `typeof fetch` or
 * `typeof (globalThis.fetch)`).
 */
export function isDirectTypeofOperand(node: AnyJsAstNode): boolean {
  let parent = node.parent;
  while (parent?.kind === 'JS_PARENTHESIZED_EXPRESSION') {
    parent = parent.parent;
  }
  return (
    parent?.kind === 'JS_UNARY_EXPRESSION' && parent.operatorToken === 'typeof'
  );
}

/**
 * Extracts the unquoted string content from a JS string literal or module source node.
 */
export function getStringLiteralText(
  node: AnyJsAstNode | undefined,
): string | null {
  if (!node) return null;
  let raw: string | undefined;
  if (
    node.kind === 'JS_STRING_LITERAL_EXPRESSION' ||
    node.kind === 'JS_MODULE_SOURCE'
  ) {
    raw = node.valueToken;
  } else {
    return null;
  }
  if (!raw || raw.length < 2) return null;
  const first = raw[0];
  const last = raw[raw.length - 1];
  if ((first === "'" && last === "'") || (first === '"' && last === '"')) {
    return raw.slice(1, -1);
  }
  return null;
}

export function isNodeBuiltinSpecifier(specifier: string): boolean {
  if (specifier.startsWith('node:')) {
    return true;
  }
  const root = specifier.split('/')[0];
  return NODE_BUILTIN_SET.has(root);
}
