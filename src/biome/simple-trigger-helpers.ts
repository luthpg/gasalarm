import type {
  AnyJsAstNode,
  JsArrowFunctionExpression,
  JsCallExpression,
  JsFunctionDeclaration,
  JsFunctionExportDefaultDeclaration,
  JsFunctionExpression,
  JsModule,
  JsScript,
  SemanticModel,
} from '@biomejs/runtime/plugin';
import {
  PROTECTION_COLLIDING_SHARING_METHOD_SET,
  SIMPLE_TRIGGER_RESTRICTED_METHOD_MAP,
  SIMPLE_TRIGGER_RESTRICTED_SERVICE_SET,
  SIMPLE_TRIGGER_RESTRICTED_UI_METHOD_SET,
  SIMPLE_TRIGGER_SET,
  SIMPLE_TRIGGER_SHARING_METHOD_SET,
} from '../spec.js';
import { isValueShadowed, unwrapParenthesized } from './helpers.js';

export type BiomeFunctionNode =
  | JsFunctionDeclaration
  | JsFunctionExportDefaultDeclaration
  | JsFunctionExpression
  | JsArrowFunctionExpression;

export function walkBiomeAst(
  node: AnyJsAstNode | undefined,
  visitor: (current: AnyJsAstNode) => boolean | undefined,
): void {
  if (!node) return;
  if (visitor(node) === false) return;
  for (const child of node.children()) {
    walkBiomeAst(child, visitor);
  }
}

function registerTopLevelItem(
  item: AnyJsAstNode,
  map: Map<string, BiomeFunctionNode>,
): void {
  if (
    item.kind === 'JS_FUNCTION_DECLARATION' ||
    item.kind === 'JS_FUNCTION_EXPORT_DEFAULT_DECLARATION'
  ) {
    const id = item.id;
    if (id?.kind === 'JS_IDENTIFIER_BINDING' && id.nameToken) {
      map.set(id.nameToken, item);
    }
    return;
  }

  if (item.kind === 'JS_VARIABLE_STATEMENT') {
    const decl = item.declaration;
    if (!decl) return;
    for (const declarator of decl.declarators) {
      const id = declarator.id;
      const init = unwrapParenthesized(declarator.initializer?.expression);
      if (
        id?.kind === 'JS_IDENTIFIER_BINDING' &&
        id.nameToken &&
        (init?.kind === 'JS_ARROW_FUNCTION_EXPRESSION' ||
          init?.kind === 'JS_FUNCTION_EXPRESSION')
      ) {
        map.set(id.nameToken, init);
      }
    }
    return;
  }

  if (item.kind === 'JS_VARIABLE_DECLARATION_CLAUSE') {
    const decl = item.declaration;
    if (!decl) return;
    for (const declarator of decl.declarators) {
      const id = declarator.id;
      const init = unwrapParenthesized(declarator.initializer?.expression);
      if (
        id?.kind === 'JS_IDENTIFIER_BINDING' &&
        id.nameToken &&
        (init?.kind === 'JS_ARROW_FUNCTION_EXPRESSION' ||
          init?.kind === 'JS_FUNCTION_EXPRESSION')
      ) {
        map.set(id.nameToken, init);
      }
    }
    return;
  }

  if (item.kind === 'JS_EXPORT') {
    const clause = item.exportClause;
    if (!clause) return;
    if (clause.kind === 'JS_EXPORT_DEFAULT_DECLARATION_CLAUSE') {
      if (clause.declaration) {
        registerTopLevelItem(clause.declaration, map);
      }
      return;
    }
    registerTopLevelItem(clause, map);
  }
}

export function collectTopLevelBiomeFunctions(
  root: JsModule | JsScript,
): Map<string, BiomeFunctionNode> {
  const map = new Map<string, BiomeFunctionNode>();
  const items = root.kind === 'JS_MODULE' ? root.items : root.statements;
  for (const item of items) {
    registerTopLevelItem(item, map);
  }
  return map;
}

export function findSimpleTriggerBiomeFunctions(
  topLevelFunctions: ReadonlyMap<string, BiomeFunctionNode>,
): Array<{ name: string; fnNode: BiomeFunctionNode }> {
  const result: Array<{ name: string; fnNode: BiomeFunctionNode }> = [];
  for (const [name, fnNode] of topLevelFunctions) {
    if (SIMPLE_TRIGGER_SET.has(name)) {
      result.push({ name, fnNode });
    }
  }
  return result;
}

export function collectBiomeHelperCalls(
  fnNode: BiomeFunctionNode,
  topLevelFunctions: ReadonlyMap<string, BiomeFunctionNode>,
  model: SemanticModel,
): Array<{ name: string; callNode: JsCallExpression }> {
  const calls: Array<{ name: string; callNode: JsCallExpression }> = [];
  walkBiomeAst(fnNode.body, (node) => {
    if (node.kind !== 'JS_CALL_EXPRESSION') return;
    const callee = unwrapParenthesized(node.callee);
    if (callee?.kind !== 'JS_IDENTIFIER_EXPRESSION') return;
    const ref = callee.name;
    const name = ref?.valueToken;
    if (!ref || !name || !topLevelFunctions.has(name)) return;

    const binding = model.binding(ref);
    if (binding) {
      const effectiveScope =
        model.scopeHoistedTo(binding.syntax()) ?? binding.scope();
      if (!effectiveScope.isGlobalScope()) {
        // Shadowed by a non-top-level binding inside the function
        const scopeKind = effectiveScope.syntax().kind;
        if (scopeKind !== 'JS_MODULE' && scopeKind !== 'JS_SCRIPT') {
          return;
        }
      }
    }
    calls.push({ name, callNode: node });
  });
  return calls;
}

function isDirectProtectionCall(node: AnyJsAstNode | undefined): boolean {
  const unwrapped = unwrapParenthesized(node);
  if (!unwrapped) return false;
  if (unwrapped.kind === 'JS_CALL_EXPRESSION') {
    const callee = unwrapParenthesized(unwrapped.callee);
    if (callee?.kind === 'JS_STATIC_MEMBER_EXPRESSION') {
      const memberName =
        callee.member?.kind === 'JS_NAME'
          ? callee.member.valueToken
          : undefined;
      if (memberName === 'protect' || memberName === 'getProtections') {
        return true;
      }
      return isDirectProtectionCall(callee.object);
    }
  }
  if (
    unwrapped.kind === 'JS_STATIC_MEMBER_EXPRESSION' ||
    unwrapped.kind === 'JS_COMPUTED_MEMBER_EXPRESSION'
  ) {
    return isDirectProtectionCall(unwrapped.object);
  }
  return false;
}

function collectProtectionDerivedIdentifiers(
  fnNode: BiomeFunctionNode,
): Set<string> {
  const derived = new Set<string>();
  const body = fnNode.body;
  if (!body) return derived;

  const isFromProtection = (expr: AnyJsAstNode | undefined): boolean => {
    const unwrapped = unwrapParenthesized(expr);
    if (!unwrapped) return false;
    if (isDirectProtectionCall(unwrapped)) return true;
    if (
      unwrapped.kind === 'JS_IDENTIFIER_EXPRESSION' &&
      unwrapped.name?.valueToken
    ) {
      return derived.has(unwrapped.name.valueToken);
    }
    if (
      unwrapped.kind === 'JS_STATIC_MEMBER_EXPRESSION' ||
      unwrapped.kind === 'JS_COMPUTED_MEMBER_EXPRESSION'
    ) {
      return isFromProtection(unwrapped.object);
    }
    if (unwrapped.kind === 'JS_CALL_EXPRESSION') {
      const callee = unwrapParenthesized(unwrapped.callee);
      if (
        callee?.kind === 'JS_STATIC_MEMBER_EXPRESSION' ||
        callee?.kind === 'JS_COMPUTED_MEMBER_EXPRESSION'
      ) {
        return isFromProtection(callee.object);
      }
    }
    return false;
  };

  const addPatternIds = (pattern: AnyJsAstNode | undefined): void => {
    if (!pattern) return;
    if (pattern.kind === 'JS_IDENTIFIER_BINDING' && pattern.nameToken) {
      derived.add(pattern.nameToken);
      return;
    }
    if (pattern.kind === 'JS_IDENTIFIER_ASSIGNMENT' && pattern.nameToken) {
      derived.add(pattern.nameToken);
      return;
    }
    if (pattern.kind === 'JS_ARRAY_BINDING_PATTERN') {
      for (const el of pattern.elements) {
        if (el.kind === 'JS_ARRAY_BINDING_PATTERN_ELEMENT') {
          addPatternIds(el.pattern);
        }
      }
    }
  };

  for (let pass = 0; pass < 2; pass++) {
    walkBiomeAst(body, (node) => {
      if (node.kind === 'JS_VARIABLE_DECLARATOR') {
        if (isFromProtection(node.initializer?.expression)) {
          addPatternIds(node.id);
        }
        return;
      }
      if (node.kind === 'JS_ASSIGNMENT_EXPRESSION') {
        if (isFromProtection(node.right)) {
          addPatternIds(node.left);
        }
        return;
      }
      if (node.kind === 'JS_FOR_OF_STATEMENT') {
        if (isFromProtection(node.expression)) {
          const init = node.initializer;
          if (init?.kind === 'JS_FOR_VARIABLE_DECLARATION') {
            addPatternIds(init.declarator?.id);
          } else {
            addPatternIds(init);
          }
        }
        return;
      }
      if (node.kind === 'JS_CALL_EXPRESSION') {
        const callee = unwrapParenthesized(node.callee);
        if (
          callee?.kind === 'JS_STATIC_MEMBER_EXPRESSION' &&
          isFromProtection(callee.object)
        ) {
          const firstArg = unwrapParenthesized(node.arguments?.args[0]);
          if (firstArg?.kind === 'JS_ARROW_FUNCTION_EXPRESSION') {
            const params = firstArg.parameters;
            if (params?.kind === 'JS_IDENTIFIER_BINDING') {
              addPatternIds(params);
            } else if (params?.kind === 'JS_PARAMETERS') {
              const firstParam = params.items[0];
              if (firstParam?.kind === 'JS_FORMAL_PARAMETER') {
                addPatternIds(firstParam.binding);
              }
            }
          } else if (firstArg?.kind === 'JS_FUNCTION_EXPRESSION') {
            const firstParam = firstArg.parameters?.items[0];
            if (firstParam?.kind === 'JS_FORMAL_PARAMETER') {
              addPatternIds(firstParam.binding);
            }
          }
        }
      }
    });
  }

  return derived;
}

function isReceiverProtectionDerived(
  receiver: AnyJsAstNode | undefined,
  protectionIds: ReadonlySet<string>,
): boolean {
  const unwrapped = unwrapParenthesized(receiver);
  if (!unwrapped) return false;
  if (isDirectProtectionCall(unwrapped)) return true;
  if (
    unwrapped.kind === 'JS_IDENTIFIER_EXPRESSION' &&
    unwrapped.name?.valueToken &&
    protectionIds.has(unwrapped.name.valueToken)
  ) {
    return true;
  }
  if (
    unwrapped.kind === 'JS_STATIC_MEMBER_EXPRESSION' ||
    unwrapped.kind === 'JS_COMPUTED_MEMBER_EXPRESSION'
  ) {
    return isReceiverProtectionDerived(unwrapped.object, protectionIds);
  }
  if (unwrapped.kind === 'JS_CALL_EXPRESSION') {
    const callee = unwrapParenthesized(unwrapped.callee);
    if (
      callee?.kind === 'JS_STATIC_MEMBER_EXPRESSION' ||
      callee?.kind === 'JS_COMPUTED_MEMBER_EXPRESSION'
    ) {
      return isReceiverProtectionDerived(callee.object, protectionIds);
    }
  }
  return false;
}

export interface BiomeRestrictedViolation {
  readonly node: JsCallExpression;
  readonly api: string;
  readonly reason: string;
}

function classifyBiomeRestrictedCall(
  callNode: JsCallExpression,
  protectionIds: ReadonlySet<string>,
  model: SemanticModel,
): BiomeRestrictedViolation | null {
  const callee = unwrapParenthesized(callNode.callee);
  if (callee?.kind !== 'JS_STATIC_MEMBER_EXPRESSION') return null;
  const member = callee.member;
  if (member?.kind !== 'JS_NAME' || !member.valueToken) return null;

  const method = member.valueToken;
  const obj = unwrapParenthesized(callee.object);

  if (obj?.kind === 'JS_IDENTIFIER_EXPRESSION') {
    const objRef = obj.name;
    const service = objRef?.valueToken;
    if (objRef && service && !isValueShadowed(model, objRef)) {
      if (SIMPLE_TRIGGER_RESTRICTED_SERVICE_SET.has(service)) {
        return {
          node: callNode,
          api: `${service}.${method}()`,
          reason: `${service} requires full OAuth authorization.`,
        };
      }
      const methodSpec = SIMPLE_TRIGGER_RESTRICTED_METHOD_MAP.get(
        `${service}.${method}`,
      );
      if (methodSpec) {
        return {
          node: callNode,
          api: `${service}.${method}()`,
          reason: methodSpec.reason,
        };
      }
    }
  }

  if (SIMPLE_TRIGGER_RESTRICTED_UI_METHOD_SET.has(method)) {
    return {
      node: callNode,
      api: `${method}()`,
      reason: `Ui.${method}() requires container UI authorization unavailable in AuthMode.LIMITED.`,
    };
  }

  if (SIMPLE_TRIGGER_SHARING_METHOD_SET.has(method)) {
    if (
      PROTECTION_COLLIDING_SHARING_METHOD_SET.has(method) &&
      isReceiverProtectionDerived(obj, protectionIds)
    ) {
      return null;
    }
    return {
      node: callNode,
      api: `${method}()`,
      reason:
        'Modifying file sharing settings is forbidden inside simple triggers.',
    };
  }

  return null;
}

function hasRestrictedCallInReceiverChain(
  receiver: AnyJsAstNode | undefined,
  protectionIds: ReadonlySet<string>,
  model: SemanticModel,
): boolean {
  let current = unwrapParenthesized(receiver);
  while (current) {
    if (current.kind === 'JS_CALL_EXPRESSION') {
      if (classifyBiomeRestrictedCall(current, protectionIds, model) !== null) {
        return true;
      }
      const callee = unwrapParenthesized(current.callee);
      if (
        callee?.kind === 'JS_STATIC_MEMBER_EXPRESSION' ||
        callee?.kind === 'JS_COMPUTED_MEMBER_EXPRESSION'
      ) {
        current = unwrapParenthesized(callee.object);
        continue;
      }
      return false;
    }
    if (
      current.kind === 'JS_STATIC_MEMBER_EXPRESSION' ||
      current.kind === 'JS_COMPUTED_MEMBER_EXPRESSION'
    ) {
      current = unwrapParenthesized(current.object);
      continue;
    }
    return false;
  }
  return false;
}

export function findDirectBiomeRestrictedViolations(
  fnNode: BiomeFunctionNode,
  model: SemanticModel,
): BiomeRestrictedViolation[] {
  const protectionIds = collectProtectionDerivedIdentifiers(fnNode);
  const violations: BiomeRestrictedViolation[] = [];

  walkBiomeAst(fnNode.body, (node) => {
    if (node.kind !== 'JS_CALL_EXPRESSION') return;
    const violation = classifyBiomeRestrictedCall(node, protectionIds, model);
    if (!violation) return;

    const callee = unwrapParenthesized(node.callee);
    if (
      callee?.kind === 'JS_STATIC_MEMBER_EXPRESSION' &&
      hasRestrictedCallInReceiverChain(callee.object, protectionIds, model)
    ) {
      return;
    }
    violations.push(violation);
  });

  return violations;
}
