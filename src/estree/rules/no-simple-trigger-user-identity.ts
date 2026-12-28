import { SIMPLE_TRIGGER_UNRELIABLE_SESSION_METHOD_SET } from '../../spec.js';
import {
  collectHelperCallsInFunction,
  collectTopLevelFunctions,
  findSimpleTriggerFunctions,
  getMemberPropertyName,
  getStaticStringValue,
  unwrapChainExpression,
  walkFunctionExecutableParts,
} from '../helpers.js';
import {
  type AstNode,
  isShadowedInScope,
  isValueScopeVariable,
  type RuleContext,
  type RuleModule,
} from '../types.js';

interface SessionIdentityHit {
  readonly node: AstNode;
  readonly method: string;
}

function findDirectSessionIdentityCalls(
  fnNode: AstNode,
  context: RuleContext,
): SessionIdentityHit[] {
  const hits: SessionIdentityHit[] = [];
  walkFunctionExecutableParts(fnNode, (node) => {
    if (node.type !== 'CallExpression') return;
    const callee = unwrapChainExpression(node.callee as AstNode | undefined);
    const method = getMemberPropertyName(callee);
    if (!callee || method === null) return;
    const obj = unwrapChainExpression(callee.object as AstNode | undefined);
    if (obj?.type !== 'Identifier' || obj.name !== 'Session') return;
    if (!SIMPLE_TRIGGER_UNRELIABLE_SESSION_METHOD_SET.has(method)) return;
    if (isShadowedInScope(context, obj, 'Session')) return;

    hits.push({ node, method });
  });
  return hits;
}

function isShadowedInsideTrigger(
  context: RuleContext,
  identNode: AstNode,
  paramName: string,
  triggerFnNode: AstNode,
): boolean {
  const getScope = context.sourceCode?.getScope;
  if (typeof getScope !== 'function') return false;
  try {
    let scope = getScope.call(context.sourceCode, identNode);
    while (scope) {
      const scopeBlock = (scope as { block?: AstNode }).block;
      if (scopeBlock === triggerFnNode) {
        return false;
      }
      if (
        scope.variables?.some(
          (v) => v.name === paramName && isValueScopeVariable(v),
        )
      ) {
        return true;
      }
      scope = scope.upper ?? undefined;
    }
  } catch {
    return false;
  }
  return false;
}

function isDestructuredUserKey(prop: AstNode): boolean {
  const key = prop.key as AstNode | undefined;
  if (!prop.computed) {
    if (key?.type === 'Identifier' && key.name === 'user') return true;
    return getStaticStringValue(key) === 'user';
  }
  return getStaticStringValue(key) === 'user';
}

function findEventUserReferences(
  fnNode: AstNode,
  context: RuleContext,
): Array<{ node: AstNode; param: string }> {
  const params = fnNode.params;
  if (!Array.isArray(params) || params.length === 0) return [];
  let firstParam = params[0] as AstNode | undefined;
  if (firstParam?.type === 'AssignmentPattern') {
    firstParam = firstParam.left as AstNode | undefined;
  }
  if (!firstParam) return [];

  // Destructured event parameter: function onEdit({ user }) {} or { 'user': u } or { ['user']: u }
  if (
    firstParam.type === 'ObjectPattern' &&
    Array.isArray(firstParam.properties)
  ) {
    const hits: Array<{ node: AstNode; param: string }> = [];
    for (const prop of firstParam.properties as AstNode[]) {
      if (prop.type !== 'Property') continue;
      if (isDestructuredUserKey(prop)) {
        hits.push({ node: prop, param: 'e' });
      }
    }
    return hits;
  }

  if (firstParam.type !== 'Identifier' || typeof firstParam.name !== 'string') {
    return [];
  }
  const paramName = firstParam.name;
  const hits: Array<{ node: AstNode; param: string }> = [];

  walkFunctionExecutableParts(fnNode, (node) => {
    const propName = getMemberPropertyName(node);
    if (propName !== 'user') return;
    const obj = unwrapChainExpression(node.object as AstNode | undefined);
    if (obj?.type !== 'Identifier' || obj.name !== paramName) {
      return;
    }
    if (isShadowedInsideTrigger(context, obj, paramName, fnNode)) return;
    hits.push({ node, param: paramName });
  });

  return hits;
}

export const noSimpleTriggerUserIdentity: RuleModule = {
  meta: {
    type: 'suggestion',
    docs: {
      description:
        'Warn on Session.getActiveUser()/getEffectiveUser() and event.user references inside simple triggers where external collaborators silently get empty strings',
      recommended: false,
    },
    schema: [],
    messages: {
      unreliableSession:
        "'Session.{{method}}()' inside simple trigger '{{trigger}}' silently returns an empty email for external collaborators under AuthMode.LIMITED. Switching to an installable trigger alone does not guarantee identifying the acting user ('Session.getEffectiveUser()' returns the trigger creator's executing account); use Session.getTemporaryActiveUserKey() for anonymous correlation (it does not prove account identity), or use an application-verified identity from an explicit user-authorized flow when verified account identity is required.",
      unreliableSessionIndirect:
        "Calling '{{helper}}()' inside simple trigger '{{trigger}}' invokes 'Session.{{method}}()', which silently returns an empty email for external collaborators under AuthMode.LIMITED. Switching to an installable trigger alone does not guarantee identifying the acting user ('Session.getEffectiveUser()' returns the trigger creator's executing account); use Session.getTemporaryActiveUserKey() for anonymous correlation (it does not prove account identity), or use an application-verified identity from an explicit user-authorized flow when verified account identity is required.",
      unreliableEventUser:
        "'{{param}}.user' inside simple trigger '{{trigger}}' silently returns an empty email for external collaborators under AuthMode.LIMITED. Switching to an installable trigger alone does not guarantee identifying the acting user ('Session.getEffectiveUser()' returns the trigger creator's executing account); use Session.getTemporaryActiveUserKey() for anonymous correlation (it does not prove account identity), or use an application-verified identity from an explicit user-authorized flow when verified account identity is required.",
    },
  },
  create(context) {
    return {
      Program(program) {
        const topLevelFunctions = collectTopLevelFunctions(program);
        const triggers = findSimpleTriggerFunctions(topLevelFunctions);
        if (triggers.length === 0) return;

        const directCache = new Map<string, SessionIdentityHit[]>();
        const helperCallsCache = new Map<
          string,
          Array<{ name: string; callNode: AstNode }>
        >();

        const getDirect = (name: string, fnNode: AstNode) => {
          let list = directCache.get(name);
          if (!list) {
            list = findDirectSessionIdentityCalls(fnNode, context);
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

        const findFirstHitInHelper = (
          helperName: string,
          visited: Set<string>,
        ): SessionIdentityHit | null => {
          if (visited.has(helperName)) return null;
          visited.add(helperName);

          const helperFn = topLevelFunctions.get(helperName);
          if (!helperFn) return null;

          const direct = getDirect(helperName, helperFn);
          if (direct.length > 0) {
            return direct[0];
          }

          for (const call of getHelperCalls(helperName, helperFn)) {
            const nested = findFirstHitInHelper(call.name, visited);
            if (nested) return nested;
          }
          return null;
        };

        for (const { name: triggerName, fnNode } of triggers) {
          for (const hit of getDirect(triggerName, fnNode)) {
            context.report({
              node: hit.node,
              messageId: 'unreliableSession',
              data: { method: hit.method, trigger: triggerName },
            });
          }

          for (const ref of findEventUserReferences(fnNode, context)) {
            context.report({
              node: ref.node,
              messageId: 'unreliableEventUser',
              data: { param: ref.param, trigger: triggerName },
            });
          }

          for (const call of getHelperCalls(triggerName, fnNode)) {
            if (call.name === triggerName) continue;
            const visited = new Set<string>([triggerName]);
            const indirect = findFirstHitInHelper(call.name, visited);
            if (indirect) {
              context.report({
                node: call.callNode,
                messageId: 'unreliableSessionIndirect',
                data: {
                  helper: call.name,
                  trigger: triggerName,
                  method: indirect.method,
                },
              });
            }
          }
        }
      },
    };
  },
};
