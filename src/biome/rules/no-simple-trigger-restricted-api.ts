import {
  ast,
  defineRule,
  type JsCallExpression,
} from '@biomejs/runtime/plugin';
import { reportBiomeDiagnostic } from '../diagnostic.js';
import {
  type BiomeFunctionNode,
  type BiomeRestrictedViolation,
  collectBiomeHelperCalls,
  collectTopLevelBiomeFunctions,
  findDirectBiomeRestrictedViolations,
  findSimpleTriggerBiomeFunctions,
} from '../simple-trigger-helpers.js';

export const noSimpleTriggerRestrictedApi = defineRule({
  query: ast('JS_MODULE', 'JS_SCRIPT', { semantic: true }),
  run(root, context) {
    const topLevelFunctions = collectTopLevelBiomeFunctions(root);
    const triggers = findSimpleTriggerBiomeFunctions(topLevelFunctions);
    if (triggers.length === 0) return;

    const directCache = new Map<string, BiomeRestrictedViolation[]>();
    const helperCallsCache = new Map<
      string,
      Array<{ name: string; callNode: JsCallExpression }>
    >();

    const getDirect = (name: string, fnNode: BiomeFunctionNode) => {
      let list = directCache.get(name);
      if (!list) {
        list = findDirectBiomeRestrictedViolations(fnNode, context.model);
        directCache.set(name, list);
      }
      return list;
    };

    const getHelperCalls = (name: string, fnNode: BiomeFunctionNode) => {
      let list = helperCallsCache.get(name);
      if (!list) {
        list = collectBiomeHelperCalls(
          fnNode,
          topLevelFunctions,
          context.model,
        );
        helperCallsCache.set(name, list);
      }
      return list;
    };

    const findFirstViolationInHelper = (
      helperName: string,
      visited: Set<string>,
    ): BiomeRestrictedViolation | null => {
      if (visited.has(helperName)) return null;
      visited.add(helperName);

      const helperFn = topLevelFunctions.get(helperName);
      if (!helperFn) return null;

      const direct = getDirect(helperName, helperFn);
      if (direct.length > 0) {
        return direct[0];
      }

      for (const call of getHelperCalls(helperName, helperFn)) {
        const nested = findFirstViolationInHelper(call.name, visited);
        if (nested) return nested;
      }
      return null;
    };

    for (const { name: triggerName, fnNode } of triggers) {
      for (const violation of getDirect(triggerName, fnNode)) {
        reportBiomeDiagnostic(
          'no-simple-trigger-restricted-api',
          violation.node,
          'error',
          `API '${violation.api}' cannot be used inside simple trigger '${triggerName}' (runs under AuthMode.LIMITED without full authorization). ${violation.reason} Use an installable trigger instead.`,
        );
      }

      for (const call of getHelperCalls(triggerName, fnNode)) {
        if (call.name === triggerName) continue;
        const visited = new Set<string>([triggerName]);
        const indirect = findFirstViolationInHelper(call.name, visited);
        if (indirect) {
          reportBiomeDiagnostic(
            'no-simple-trigger-restricted-api',
            call.callNode,
            'error',
            `Calling '${call.name}()' inside simple trigger '${triggerName}' invokes restricted API '${indirect.api}', which fails under AuthMode.LIMITED. ${indirect.reason} Use an installable trigger instead.`,
          );
        }
      }
    }
  },
});
