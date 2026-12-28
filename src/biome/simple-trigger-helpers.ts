import type {
  AnyJsAstNode,
  Binding,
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
  PROTECTION_CHAINABLE_METHOD_SET,
  PROTECTION_COLLIDING_SHARING_METHOD_SET,
  SIMPLE_TRIGGER_RESTRICTED_METHOD_MAP,
  SIMPLE_TRIGGER_RESTRICTED_SERVICE_SET,
  SIMPLE_TRIGGER_RESTRICTED_UI_METHOD_SET,
  SIMPLE_TRIGGER_SET,
  SIMPLE_TRIGGER_SHARING_METHOD_SET,
} from '../spec.js';
import {
  getMemberPropertyName,
  isValueShadowed,
  skipParenthesizedParents,
  unwrapParenthesized,
} from './helpers.js';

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

/**
 * Walks both default parameter expressions and the function body, since
 * default parameter initializers execute when the function is invoked.
 */
export function walkBiomeFunctionExecutableParts(
  fnNode: BiomeFunctionNode,
  visitor: (current: AnyJsAstNode) => boolean | undefined,
): void {
  walkBiomeAst(fnNode.parameters, visitor);
  walkBiomeAst(fnNode.body, visitor);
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
  walkBiomeFunctionExecutableParts(fnNode, (node) => {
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

const MAX_PROTECTION_BINDING_DEPTH = 4;

const PROTECTION_ELEMENT_FIRST_PARAM_METHODS = new Set<string>([
  'forEach',
  'map',
  'filter',
  'find',
  'findIndex',
  'findLast',
  'findLastIndex',
  'some',
  'every',
  'flatMap',
]);

function containsBindingName(
  pattern: AnyJsAstNode | undefined,
  name: string,
): boolean {
  if (!pattern) return false;
  if (pattern.kind === 'JS_IDENTIFIER_BINDING') {
    return pattern.nameToken === name;
  }
  for (const child of pattern.children()) {
    if (containsBindingName(child, name)) return true;
  }
  return false;
}

function isProtectionCallbackParam(
  fnNode: AnyJsAstNode,
  paramIndex: number,
  model: SemanticModel,
  depth: number,
): boolean {
  if (paramIndex < 0) return false;
  const argList = skipParenthesizedParents(fnNode);
  if (argList?.kind !== 'JS_CALL_ARGUMENT_LIST') return false;
  const callArgs = argList.parent;
  if (callArgs?.kind !== 'JS_CALL_ARGUMENTS') return false;
  const callExpr = callArgs.parent;
  if (callExpr?.kind !== 'JS_CALL_EXPRESSION') return false;

  // Ensure fnNode is the first argument (the callback), not initialValue / thisArg
  const firstArg = unwrapParenthesized(callExpr.arguments?.args[0]);
  if (
    !firstArg ||
    firstArg.kind !== fnNode.kind ||
    firstArg.text !== fnNode.text
  ) {
    return false;
  }

  const callee = unwrapParenthesized(callExpr.callee);
  if (
    callee?.kind !== 'JS_STATIC_MEMBER_EXPRESSION' &&
    callee?.kind !== 'JS_COMPUTED_MEMBER_EXPRESSION'
  ) {
    return false;
  }
  const methodName = getMemberPropertyName(callee);
  if (methodName === null) return false;
  if (!isProtectionDerivedExpr(callee.object, model, depth)) return false;

  if (PROTECTION_ELEMENT_FIRST_PARAM_METHODS.has(methodName)) {
    return paramIndex === 0;
  }
  if (methodName === 'reduce' || methodName === 'reduceRight') {
    if (paramIndex === 1) return true;
    if (paramIndex === 0) {
      const args = callExpr.arguments?.args ?? [];
      if (args.length < 2) return true;
      return isProtectionDerivedExpr(args[1], model, depth);
    }
    return false;
  }
  if (methodName === 'sort') {
    return paramIndex === 0 || paramIndex === 1;
  }
  return false;
}

function isProtectionDerivedBinding(
  binding: Binding,
  model: SemanticModel,
  depth: number,
): boolean {
  if (depth > MAX_PROTECTION_BINDING_DEPTH) return false;

  // 1. Check the declaration site (const p = ..., const [p] = ..., for (const p of ...), callback param)
  const bindingSyntax = binding.syntax();
  let current: AnyJsAstNode | undefined = bindingSyntax;
  while (current?.parent) {
    const parent: AnyJsAstNode = current.parent;
    if (
      parent.kind === 'JS_ARRAY_BINDING_PATTERN_ELEMENT' ||
      parent.kind === 'JS_ARRAY_BINDING_PATTERN_ELEMENT_LIST' ||
      parent.kind === 'JS_ARRAY_BINDING_PATTERN'
    ) {
      current = parent;
      continue;
    }

    if (parent.kind === 'JS_VARIABLE_DECLARATOR') {
      const grand = parent.parent;
      if (
        grand?.kind === 'JS_FOR_VARIABLE_DECLARATION' &&
        grand.parent?.kind === 'JS_FOR_OF_STATEMENT'
      ) {
        if (isProtectionDerivedExpr(grand.parent.expression, model, depth)) {
          return true;
        }
      } else if (
        isProtectionDerivedExpr(parent.initializer?.expression, model, depth)
      ) {
        return true;
      }
      break;
    }

    if (parent.kind === 'JS_ARROW_FUNCTION_EXPRESSION') {
      // Single paren-less arrow parameter `p => ...` is always paramIndex 0
      if (isProtectionCallbackParam(parent, 0, model, depth)) {
        return true;
      }
      break;
    }

    if (parent.kind === 'JS_FORMAL_PARAMETER') {
      const paramList = parent.parent;
      const params = paramList?.parent;
      const fnExpr = params?.parent;
      if (
        params?.kind === 'JS_PARAMETERS' &&
        (fnExpr?.kind === 'JS_ARROW_FUNCTION_EXPRESSION' ||
          fnExpr?.kind === 'JS_FUNCTION_EXPRESSION')
      ) {
        const paramName =
          bindingSyntax.kind === 'JS_IDENTIFIER_BINDING'
            ? bindingSyntax.nameToken
            : undefined;
        let paramIndex = -1;
        if (paramName) {
          for (let i = 0; i < params.items.length; i++) {
            const item = params.items[i];
            if (
              item.kind === 'JS_FORMAL_PARAMETER' &&
              containsBindingName(item.binding, paramName)
            ) {
              paramIndex = i;
              break;
            }
          }
        }
        if (isProtectionCallbackParam(fnExpr, paramIndex, model, depth)) {
          return true;
        }
      }
      break;
    }

    break;
  }

  // 2. Check write sites (e.g. `let p; p = sheet.protect();` or `for (p of sheet.getProtections(...))`)
  for (const write of binding.allWrites()) {
    let target: AnyJsAstNode | undefined = write.syntax();
    while (target?.parent) {
      const parent: AnyJsAstNode = target.parent;
      if (
        parent.kind === 'JS_ARRAY_ASSIGNMENT_PATTERN_ELEMENT' ||
        parent.kind === 'JS_ARRAY_ASSIGNMENT_PATTERN_ELEMENT_LIST' ||
        parent.kind === 'JS_ARRAY_ASSIGNMENT_PATTERN'
      ) {
        target = parent;
        continue;
      }
      if (parent.kind === 'JS_ASSIGNMENT_EXPRESSION') {
        if (isProtectionDerivedExpr(parent.right, model, depth)) {
          return true;
        }
        break;
      }
      if (parent.kind === 'JS_FOR_OF_STATEMENT') {
        if (isProtectionDerivedExpr(parent.expression, model, depth)) {
          return true;
        }
        break;
      }
      break;
    }
  }

  return false;
}

function isProtectionDerivedExpr(
  expr: AnyJsAstNode | undefined,
  model: SemanticModel,
  depth = 0,
): boolean {
  if (depth > MAX_PROTECTION_BINDING_DEPTH) return false;
  const unwrapped = unwrapParenthesized(expr);
  if (!unwrapped) return false;

  if (unwrapped.kind === 'JS_CALL_EXPRESSION') {
    const callee = unwrapParenthesized(unwrapped.callee);
    const methodName = getMemberPropertyName(callee);
    if (methodName === 'protect' || methodName === 'getProtections') {
      return true;
    }
    if (
      (callee?.kind === 'JS_STATIC_MEMBER_EXPRESSION' ||
        callee?.kind === 'JS_COMPUTED_MEMBER_EXPRESSION') &&
      methodName !== null &&
      PROTECTION_CHAINABLE_METHOD_SET.has(methodName)
    ) {
      return isProtectionDerivedExpr(callee.object, model, depth);
    }
    return false;
  }

  if (unwrapped.kind === 'JS_COMPUTED_MEMBER_EXPRESSION') {
    // Only preserve Protection derivation for array element indexing (e.g. `protections[0]`)
    return isProtectionDerivedExpr(unwrapped.object, model, depth);
  }

  if (unwrapped.kind === 'JS_IDENTIFIER_EXPRESSION' && unwrapped.name) {
    const binding = model.binding(unwrapped.name);
    if (!binding) return false;
    return isProtectionDerivedBinding(binding, model, depth + 1);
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
      isProtectionDerivedExpr(obj, model)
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
  model: SemanticModel,
): boolean {
  let current = unwrapParenthesized(receiver);
  while (current) {
    if (current.kind === 'JS_CALL_EXPRESSION') {
      if (classifyBiomeRestrictedCall(current, model) !== null) {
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
  const violations: BiomeRestrictedViolation[] = [];

  walkBiomeFunctionExecutableParts(fnNode, (node) => {
    if (node.kind !== 'JS_CALL_EXPRESSION') return;
    const violation = classifyBiomeRestrictedCall(node, model);
    if (!violation) return;

    const callee = unwrapParenthesized(node.callee);
    if (
      callee?.kind === 'JS_STATIC_MEMBER_EXPRESSION' &&
      hasRestrictedCallInReceiverChain(callee.object, model)
    ) {
      return;
    }
    violations.push(violation);
  });

  return violations;
}
