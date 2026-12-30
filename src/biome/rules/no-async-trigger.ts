import { ast, defineRule } from '@biomejs/runtime/plugin';
import { GAS_TRIGGER_SET } from '../../spec.js';
import { reportBiomeDiagnostic } from '../diagnostic.js';
import { unwrapParenthesized } from '../helpers.js';

export const noAsyncTrigger = defineRule({
  query: ast(
    'JS_FUNCTION_DECLARATION',
    'JS_FUNCTION_EXPORT_DEFAULT_DECLARATION',
    'JS_VARIABLE_DECLARATOR',
  ),
  run(node) {
    if (
      node.kind === 'JS_FUNCTION_DECLARATION' ||
      node.kind === 'JS_FUNCTION_EXPORT_DEFAULT_DECLARATION'
    ) {
      if (node.asyncToken === undefined) return;
      const id = node.id;
      if (id?.kind !== 'JS_IDENTIFIER_BINDING' || !id.nameToken) return;
      if (!GAS_TRIGGER_SET.has(id.nameToken)) return;

      reportBiomeDiagnostic(
        'no-async-trigger',
        node,
        'error',
        `GAS entrypoint '${id.nameToken}' must not be async. Google Apps Script invokes triggers and doGet/doPost synchronously and ignores returned Promises.`,
      );
      return;
    }

    if (node.kind === 'JS_VARIABLE_DECLARATOR') {
      const id = node.id;
      if (id?.kind !== 'JS_IDENTIFIER_BINDING' || !id.nameToken) return;
      if (!GAS_TRIGGER_SET.has(id.nameToken)) return;

      const init = unwrapParenthesized(node.initializer?.expression);
      if (
        (init?.kind === 'JS_ARROW_FUNCTION_EXPRESSION' ||
          init?.kind === 'JS_FUNCTION_EXPRESSION') &&
        init.asyncToken !== undefined
      ) {
        reportBiomeDiagnostic(
          'no-async-trigger',
          init,
          'error',
          `GAS entrypoint '${id.nameToken}' must not be async. Google Apps Script invokes triggers and doGet/doPost synchronously and ignores returned Promises.`,
        );
      }
    }
  },
});
