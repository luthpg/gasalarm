import { type AnyJsAstNode, ast, defineRule } from '@biomejs/runtime/plugin';
import { reportBiomeDiagnostic } from '../diagnostic.js';
import {
  getStringLiteralText,
  isNodeBuiltinSpecifier,
  unwrapParenthesized,
} from '../helpers.js';

function reportIfNodeBuiltin(
  sourceNode: AnyJsAstNode | undefined,
  reportNode: AnyJsAstNode,
): void {
  const value = getStringLiteralText(sourceNode);
  if (value && isNodeBuiltinSpecifier(value)) {
    reportBiomeDiagnostic(
      'no-node-builtins',
      reportNode,
      'error',
      `Node.js built-in module '${value}' is unavailable in Google Apps Script V8 runtime. Use GAS built-in services (Utilities, DriveApp, UrlFetchApp, etc.) instead.`,
    );
  }
}

export const noNodeBuiltins = defineRule({
  query: ast(
    'JS_IMPORT',
    'JS_EXPORT',
    'JS_IMPORT_CALL_EXPRESSION',
    'JS_CALL_EXPRESSION',
  ),
  run(node) {
    if (node.kind === 'JS_IMPORT') {
      const clause = node.importClause;
      if (!clause) return;

      if (clause.kind === 'JS_IMPORT_BARE_CLAUSE') {
        reportIfNodeBuiltin(clause.source, node);
        return;
      }

      if (
        clause.kind === 'JS_IMPORT_DEFAULT_CLAUSE' ||
        clause.kind === 'JS_IMPORT_NAMESPACE_CLAUSE'
      ) {
        if (clause.typeToken !== undefined) return;
        reportIfNodeBuiltin(clause.source, node);
        return;
      }

      if (clause.kind === 'JS_IMPORT_NAMED_CLAUSE') {
        if (clause.typeToken !== undefined) return;
        const specifiers = clause.namedSpecifiers?.specifiers ?? [];
        if (
          specifiers.length > 0 &&
          specifiers.every(
            (s) =>
              (s.kind === 'JS_NAMED_IMPORT_SPECIFIER' ||
                s.kind === 'JS_SHORTHAND_NAMED_IMPORT_SPECIFIER') &&
              s.typeToken !== undefined,
          )
        ) {
          return;
        }
        reportIfNodeBuiltin(clause.source, node);
        return;
      }

      if (clause.kind === 'JS_IMPORT_COMBINED_CLAUSE') {
        reportIfNodeBuiltin(clause.source, node);
      }
      return;
    }

    if (node.kind === 'JS_EXPORT') {
      const clause = node.exportClause;
      if (!clause) return;

      if (clause.kind === 'JS_EXPORT_FROM_CLAUSE') {
        if (clause.typeToken !== undefined) return;
        reportIfNodeBuiltin(clause.source, node);
        return;
      }

      if (clause.kind === 'JS_EXPORT_NAMED_FROM_CLAUSE') {
        if (clause.typeToken !== undefined) return;
        const specifiers = clause.specifiers;
        if (
          specifiers.length > 0 &&
          specifiers.every((s) => s.typeToken !== undefined)
        ) {
          return;
        }
        reportIfNodeBuiltin(clause.source, node);
      }
      return;
    }

    if (node.kind === 'JS_IMPORT_CALL_EXPRESSION') {
      const firstArg = node.arguments?.args[0];
      reportIfNodeBuiltin(firstArg, node);
      return;
    }

    if (node.kind === 'JS_CALL_EXPRESSION') {
      const callee = unwrapParenthesized(node.callee);
      if (
        callee?.kind !== 'JS_IDENTIFIER_EXPRESSION' ||
        callee.name?.valueToken !== 'require'
      ) {
        return;
      }
      const firstArg = node.arguments?.args[0];
      reportIfNodeBuiltin(firstArg, node);
    }
  },
});
