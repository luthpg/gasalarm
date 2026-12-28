import {
  collectHelperCallsInFunction,
  collectTopLevelFunctions,
  findDirectRestrictedApiViolations,
  findSimpleTriggerFunctions,
  type RestrictedApiViolation,
} from '../helpers.js';
import type { AstNode, RuleModule } from '../types.js';

export const noSimpleTriggerRestrictedApi: RuleModule = {
  meta: {
    type: 'problem',
    docs: {
      description:
        'Disallow GAS APIs that fail or return empty results under AuthMode.LIMITED inside simple triggers (onOpen, onEdit, onSelectionChange)',
      recommended: true,
    },
    schema: [],
    messages: {
      restrictedApi:
        "API '{{api}}' cannot be used inside simple trigger '{{trigger}}' (runs under AuthMode.LIMITED without full authorization). {{reason}} Use an installable trigger instead.",
      restrictedApiIndirect:
        "Calling '{{helper}}()' inside simple trigger '{{trigger}}' invokes restricted API '{{api}}', which fails under AuthMode.LIMITED. {{reason}} Use an installable trigger instead.",
    },
  },
  create(context) {
    return {
      Program(program) {
        const topLevelFunctions = collectTopLevelFunctions(program);
        const triggers = findSimpleTriggerFunctions(topLevelFunctions);
        if (triggers.length === 0) return;

        const directCache = new Map<string, RestrictedApiViolation[]>();
        const helperCallsCache = new Map<
          string,
          Array<{ name: string; callNode: AstNode }>
        >();

        const getDirect = (name: string, fnNode: AstNode) => {
          let list = directCache.get(name);
          if (!list) {
            list = findDirectRestrictedApiViolations(fnNode, context);
            directCache.set(name, list);
          }
          return list;
        };

        const getHelperCalls = (name: string, fnNode: AstNode) => {
          let list = helperCallsCache.get(name);
          if (!list) {
            list = collectHelperCallsInFunction(
              fnNode,
              topLevelFunctions,
              context,
            );
            helperCallsCache.set(name, list);
          }
          return list;
        };

        const findFirstViolationInHelper = (
          helperName: string,
          visited: Set<string>,
        ): RestrictedApiViolation | null => {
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
            context.report({
              node: violation.node,
              messageId: 'restrictedApi',
              data: {
                api: violation.api,
                trigger: triggerName,
                reason: violation.reason,
              },
            });
          }

          for (const call of getHelperCalls(triggerName, fnNode)) {
            if (call.name === triggerName) continue;
            const visited = new Set<string>([triggerName]);
            const indirect = findFirstViolationInHelper(call.name, visited);
            if (indirect) {
              context.report({
                node: call.callNode,
                messageId: 'restrictedApiIndirect',
                data: {
                  helper: call.name,
                  trigger: triggerName,
                  api: indirect.api,
                  reason: indirect.reason,
                },
              });
            }
          }
        }
      },
    };
  },
};
