import {
  type AnyJsAstNode,
  ast,
  defineRule,
  nodeKinds,
} from '@biomejs/runtime/plugin';
import { reportBiomeDiagnostic } from '../diagnostic.js';
import {
  getStringLiteralText,
  isNodeBuiltinSpecifier,
  isValueShadowed,
  unwrapParenthesized,
} from '../helpers.js';

const FUNCTION_BOUNDARY_KINDS = nodeKinds(
  'JS_ARROW_FUNCTION_EXPRESSION',
  'JS_FUNCTION_EXPRESSION',
  'JS_FUNCTION_DECLARATION',
  'JS_FUNCTION_EXPORT_DEFAULT_DECLARATION',
  'JS_METHOD_OBJECT_MEMBER',
  'JS_GETTER_OBJECT_MEMBER',
  'JS_SETTER_OBJECT_MEMBER',
  'JS_METHOD_CLASS_MEMBER',
  'JS_GETTER_CLASS_MEMBER',
  'JS_SETTER_CLASS_MEMBER',
  'JS_CONSTRUCTOR_CLASS_MEMBER',
);

const COMPUTED_NAME_MEMBER_KINDS = nodeKinds(
  'JS_METHOD_OBJECT_MEMBER',
  'JS_GETTER_OBJECT_MEMBER',
  'JS_SETTER_OBJECT_MEMBER',
  'JS_METHOD_CLASS_MEMBER',
  'JS_GETTER_CLASS_MEMBER',
  'JS_SETTER_CLASS_MEMBER',
);

function isInsideFunction(node: AnyJsAstNode): boolean {
  let prev: AnyJsAstNode = node;
  let ancestor = node.parent;
  while (ancestor) {
    if (
      prev.kind === 'JS_COMPUTED_MEMBER_NAME' &&
      COMPUTED_NAME_MEMBER_KINDS.has(ancestor)
    ) {
      // Computed property keys execute in the enclosing scope, not inside the method body
      prev = ancestor;
      ancestor = ancestor.parent;
      continue;
    }
    if (FUNCTION_BOUNDARY_KINDS.has(ancestor)) {
      return true;
    }
    prev = ancestor;
    ancestor = ancestor.parent;
  }
  return false;
}

function getRegexLiteralFlags(raw: string | undefined): string {
  if (!raw) return '';
  const lastSlash = raw.lastIndexOf('/');
  return lastSlash >= 0 ? raw.slice(lastSlash + 1) : '';
}

export const noUnsupportedSyntax = defineRule({
  query: ast(
    'JS_AWAIT_EXPRESSION',
    'JS_FOR_OF_STATEMENT',
    'JS_IMPORT_CALL_EXPRESSION',
    'JS_IMPORT_META_EXPRESSION',
    'JS_STATIC_INITIALIZATION_BLOCK_CLASS_MEMBER',
    'JS_PROPERTY_CLASS_MEMBER',
    'JS_VARIABLE_DECLARATION',
    'JS_FOR_VARIABLE_DECLARATION',
    'JS_REGEX_LITERAL_EXPRESSION',
    'JS_NEW_EXPRESSION',
    'JS_CALL_EXPRESSION',
    { semantic: true },
  ),
  run(node, context) {
    if (node.kind === 'JS_AWAIT_EXPRESSION') {
      if (!isInsideFunction(node)) {
        reportBiomeDiagnostic(
          'no-unsupported-syntax',
          node,
          'error',
          "Top-level 'await' is unsupported in Google Apps Script V8 runtime. Run asynchronous logic synchronously or remove top-level await.",
        );
      }
      return;
    }

    if (node.kind === 'JS_FOR_OF_STATEMENT') {
      if (node.awaitToken !== undefined && !isInsideFunction(node)) {
        reportBiomeDiagnostic(
          'no-unsupported-syntax',
          node,
          'error',
          "Top-level 'for await...of' is unsupported in Google Apps Script V8 runtime. Use synchronous iteration instead.",
        );
      }
      return;
    }

    if (node.kind === 'JS_IMPORT_CALL_EXPRESSION') {
      const firstArg = node.arguments?.args[0];
      const source = getStringLiteralText(firstArg);
      if (source && isNodeBuiltinSpecifier(source)) {
        // Handled by gasalarm/no-node-builtins to avoid duplicate diagnostics
        return;
      }
      reportBiomeDiagnostic(
        'no-unsupported-syntax',
        node,
        'error',
        "Dynamic 'import()' is unsupported in Google Apps Script V8 runtime. GAS V8 has no module loader.",
      );
      return;
    }

    if (node.kind === 'JS_IMPORT_META_EXPRESSION') {
      reportBiomeDiagnostic(
        'no-unsupported-syntax',
        node,
        'error',
        "'import.meta' is unsupported in Google Apps Script V8 runtime. GAS V8 does not run as native ES modules.",
      );
      return;
    }

    if (node.kind === 'JS_STATIC_INITIALIZATION_BLOCK_CLASS_MEMBER') {
      reportBiomeDiagnostic(
        'no-unsupported-syntax',
        node,
        'error',
        "Class static initialization block ('static { ... }') is unsupported in Google Apps Script V8 runtime. Initialize static state after the class declaration.",
      );
      return;
    }

    if (node.kind === 'JS_PROPERTY_CLASS_MEMBER') {
      const hasAccessor = node.modifiers.some(
        (modifier) => modifier.kind === 'JS_ACCESSOR_MODIFIER',
      );
      if (hasAccessor) {
        reportBiomeDiagnostic(
          'no-unsupported-syntax',
          node,
          'error',
          "Auto-accessor class field ('accessor') is unsupported in Google Apps Script V8 runtime. Use explicit getter/setter methods instead.",
        );
      }
      return;
    }

    if (
      node.kind === 'JS_VARIABLE_DECLARATION' ||
      node.kind === 'JS_FOR_VARIABLE_DECLARATION'
    ) {
      if (node.kindToken === 'using') {
        reportBiomeDiagnostic(
          'no-unsupported-syntax',
          node,
          'error',
          "'using' / 'await using' explicit resource management is unsupported in Google Apps Script V8 runtime. Use try/finally instead.",
        );
      }
      return;
    }

    if (node.kind === 'JS_REGEX_LITERAL_EXPRESSION') {
      if (getRegexLiteralFlags(node.valueToken).includes('v')) {
        reportBiomeDiagnostic(
          'no-unsupported-syntax',
          node,
          'error',
          "RegExp 'v' (unicodeSets) flag is unsupported in Google Apps Script V8 runtime. Use the 'u' flag instead.",
        );
      }
      return;
    }

    if (
      node.kind === 'JS_NEW_EXPRESSION' ||
      node.kind === 'JS_CALL_EXPRESSION'
    ) {
      const callee = unwrapParenthesized(node.callee);
      if (callee?.kind !== 'JS_IDENTIFIER_EXPRESSION') return;
      const ref = callee.name;
      if (!ref) return;
      if (ref.valueToken !== 'RegExp') return;
      if (isValueShadowed(context.model, ref)) return;

      const flagsArg = node.arguments?.args[1];
      const flags = getStringLiteralText(flagsArg);
      if (flags?.includes('v')) {
        reportBiomeDiagnostic(
          'no-unsupported-syntax',
          node,
          'error',
          "RegExp 'v' (unicodeSets) flag is unsupported in Google Apps Script V8 runtime. Use the 'u' flag instead.",
        );
      }
    }
  },
});
