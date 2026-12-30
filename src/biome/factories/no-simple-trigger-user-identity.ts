import {
  type AnyJsAstNode,
  ast,
  defineRule,
  type JsCallExpression,
  type SemanticModel,
} from '@biomejs/runtime/plugin';
import { SIMPLE_TRIGGER_UNRELIABLE_SESSION_METHOD_SET } from '../../spec.js';
import { reportBiomeDiagnostic } from '../diagnostic.js';
import {
  getLiteralMemberNameText,
  getMemberPropertyName,
  getStringLiteralText,
  isValueShadowed,
  unwrapParenthesized,
} from '../helpers.js';
import {
  type BiomeFunctionNode,
  collectBiomeHelperCalls,
  collectTopLevelBiomeFunctions,
  findSimpleTriggerBiomeFunctions,
  walkBiomeFunctionExecutableParts,
} from '../simple-trigger-helpers.js';

interface BiomeSessionHit {
  readonly node: JsCallExpression;
  readonly method: string;
}

function findDirectBiomeSessionCalls(
  fnNode: BiomeFunctionNode,
  model: SemanticModel,
): BiomeSessionHit[] {
  const hits: BiomeSessionHit[] = [];
  walkBiomeFunctionExecutableParts(fnNode, (node) => {
    if (node.kind !== 'JS_CALL_EXPRESSION') return;
    const callee = unwrapParenthesized(node.callee);
    if (
      callee?.kind !== 'JS_STATIC_MEMBER_EXPRESSION' &&
      callee?.kind !== 'JS_COMPUTED_MEMBER_EXPRESSION'
    ) {
      return;
    }
    const method = getMemberPropertyName(callee);
    if (method === null) return;
    const obj = unwrapParenthesized(callee.object);
    if (
      obj?.kind !== 'JS_IDENTIFIER_EXPRESSION' ||
      !obj.name ||
      obj.name.valueToken !== 'Session'
    ) {
      return;
    }
    if (!SIMPLE_TRIGGER_UNRELIABLE_SESSION_METHOD_SET.has(method)) {
      return;
    }
    if (isValueShadowed(model, obj.name)) return;
    hits.push({ node, method });
  });
  return hits;
}

function getFirstParamBinding(
  fnNode: BiomeFunctionNode,
): AnyJsAstNode | undefined {
  if (fnNode.kind === 'JS_ARROW_FUNCTION_EXPRESSION') {
    const params = fnNode.parameters;
    if (params?.kind === 'JS_IDENTIFIER_BINDING') {
      return params;
    }
    if (params?.kind === 'JS_PARAMETERS') {
      const first = params.items[0];
      if (first?.kind === 'JS_FORMAL_PARAMETER') {
        return first.binding;
      }
    }
    return undefined;
  }
  const first = fnNode.parameters?.items[0];
  if (first?.kind === 'JS_FORMAL_PARAMETER') {
    return first.binding;
  }
  return undefined;
}

function findBiomeEventUserReferences(
  fnNode: BiomeFunctionNode,
  model: SemanticModel,
): Array<{ node: AnyJsAstNode; param: string }> {
  const firstBinding = getFirstParamBinding(fnNode);
  if (!firstBinding) return [];

  // Destructured parameter: function onEdit({ user }) {}, { 'user': u }, or { ['user']: u }
  if (firstBinding.kind === 'JS_OBJECT_BINDING_PATTERN') {
    const hits: Array<{ node: AnyJsAstNode; param: string }> = [];
    for (const prop of firstBinding.properties) {
      if (
        prop.kind === 'JS_OBJECT_BINDING_PATTERN_SHORTHAND_PROPERTY' &&
        prop.identifier?.kind === 'JS_IDENTIFIER_BINDING' &&
        prop.identifier.nameToken === 'user'
      ) {
        hits.push({ node: prop, param: 'e' });
      } else if (prop.kind === 'JS_OBJECT_BINDING_PATTERN_PROPERTY') {
        if (
          prop.member?.kind === 'JS_LITERAL_MEMBER_NAME' &&
          getLiteralMemberNameText(prop.member.value) === 'user'
        ) {
          hits.push({ node: prop, param: 'e' });
        } else if (
          prop.member?.kind === 'JS_COMPUTED_MEMBER_NAME' &&
          getStringLiteralText(prop.member.expression) === 'user'
        ) {
          hits.push({ node: prop, param: 'e' });
        }
      }
    }
    return hits;
  }

  if (
    firstBinding.kind !== 'JS_IDENTIFIER_BINDING' ||
    !firstBinding.nameToken
  ) {
    return [];
  }

  const paramName = firstBinding.nameToken;
  const paramBinding = model.asBinding(firstBinding);
  const hits: Array<{ node: AnyJsAstNode; param: string }> = [];

  if (paramBinding) {
    for (const ref of paramBinding.allReads()) {
      const identRef = ref.syntax();
      const identExpr = identRef.parent;
      if (identExpr?.kind !== 'JS_IDENTIFIER_EXPRESSION') continue;
      let parent = identExpr.parent;
      while (parent?.kind === 'JS_PARENTHESIZED_EXPRESSION') {
        parent = parent.parent;
      }
      // Static `e.user` or computed `e['user']` (since `member` is a static name or
      // string literal, `identExpr` is guaranteed to be `parent.object`, not `parent.member`)
      if (getMemberPropertyName(parent) === 'user' && parent) {
        hits.push({ node: parent, param: paramName });
      }
    }
    return hits;
  }

  // Fallback walk if semantic binding is unavailable
  walkBiomeFunctionExecutableParts(fnNode, (node) => {
    if (
      node.kind !== 'JS_STATIC_MEMBER_EXPRESSION' &&
      node.kind !== 'JS_COMPUTED_MEMBER_EXPRESSION'
    ) {
      return;
    }
    if (getMemberPropertyName(node) !== 'user') return;
    const obj = unwrapParenthesized(node.object);
    if (
      obj?.kind === 'JS_IDENTIFIER_EXPRESSION' &&
      obj.name?.valueToken === paramName
    ) {
      hits.push({ node, param: paramName });
    }
  });
  return hits;
}

export function createNoSimpleTriggerUserIdentityRule(
  severity: 'information' | 'warning',
) {
  return defineRule({
    query: ast('JS_MODULE', 'JS_SCRIPT', { semantic: true }),
    run(root, context) {
      const topLevelFunctions = collectTopLevelBiomeFunctions(root);
      const triggers = findSimpleTriggerBiomeFunctions(topLevelFunctions);
      if (triggers.length === 0) return;

      const directCache = new Map<string, BiomeSessionHit[]>();
      const helperCallsCache = new Map<
        string,
        Array<{ name: string; callNode: JsCallExpression }>
      >();

      const getDirect = (name: string, fnNode: BiomeFunctionNode) => {
        let list = directCache.get(name);
        if (!list) {
          list = findDirectBiomeSessionCalls(fnNode, context.model);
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

      const findFirstHitInHelper = (
        helperName: string,
        visited: Set<string>,
      ): BiomeSessionHit | null => {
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
          reportBiomeDiagnostic(
            'no-simple-trigger-user-identity',
            hit.node,
            severity,
            `'Session.${hit.method}()' inside simple trigger '${triggerName}' silently returns an empty email for external collaborators under AuthMode.LIMITED. Switching to an installable trigger alone does not guarantee identifying the acting user ('Session.getEffectiveUser()' returns the trigger creator's executing account); use Session.getTemporaryActiveUserKey() for anonymous correlation (it does not prove account identity), or use an application-verified identity from an explicit user-authorized flow when verified account identity is required.`,
          );
        }

        for (const ref of findBiomeEventUserReferences(fnNode, context.model)) {
          reportBiomeDiagnostic(
            'no-simple-trigger-user-identity',
            ref.node,
            severity,
            `'${ref.param}.user' inside simple trigger '${triggerName}' silently returns an empty email for external collaborators under AuthMode.LIMITED. Switching to an installable trigger alone does not guarantee identifying the acting user ('Session.getEffectiveUser()' returns the trigger creator's executing account); use Session.getTemporaryActiveUserKey() for anonymous correlation (it does not prove account identity), or use an application-verified identity from an explicit user-authorized flow when verified account identity is required.`,
          );
        }

        for (const call of getHelperCalls(triggerName, fnNode)) {
          if (call.name === triggerName) continue;
          const visited = new Set<string>([triggerName]);
          const indirect = findFirstHitInHelper(call.name, visited);
          if (indirect) {
            reportBiomeDiagnostic(
              'no-simple-trigger-user-identity',
              call.callNode,
              severity,
              `Calling '${call.name}()' inside simple trigger '${triggerName}' invokes 'Session.${indirect.method}()', which silently returns an empty email for external collaborators under AuthMode.LIMITED. Switching to an installable trigger alone does not guarantee identifying the acting user ('Session.getEffectiveUser()' returns the trigger creator's executing account); use Session.getTemporaryActiveUserKey() for anonymous correlation (it does not prove account identity), or use an application-verified identity from an explicit user-authorized flow when verified account identity is required.`,
            );
          }
        }
      }
    },
  });
}
