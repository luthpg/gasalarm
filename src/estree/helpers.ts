import {
  NODE_BUILTIN_SET,
  PROTECTION_CHAINABLE_METHOD_SET,
  PROTECTION_COLLIDING_SHARING_METHOD_SET,
  SIMPLE_TRIGGER_RESTRICTED_METHOD_MAP,
  SIMPLE_TRIGGER_RESTRICTED_SERVICE_SET,
  SIMPLE_TRIGGER_RESTRICTED_UI_METHOD_SET,
  SIMPLE_TRIGGER_SET,
  SIMPLE_TRIGGER_SHARING_METHOD_SET,
} from '../spec.js';
import {
  type AstNode,
  isShadowedInScope,
  isValueScopeVariable,
  type RuleContext,
  type ScopeVariable,
} from './types.js';

export function isNodeBuiltinSpecifier(specifier: string): boolean {
  if (specifier.startsWith('node:')) {
    return true;
  }
  const root = specifier.split('/')[0];
  return NODE_BUILTIN_SET.has(root);
}

export function getStaticStringValue(node: AstNode | undefined): string | null {
  if (!node) return null;
  if (node.type === 'Literal' && typeof node.value === 'string') {
    return node.value;
  }
  if (node.type === 'TemplateLiteral') {
    const expressions = node.expressions;
    const quasis = node.quasis;
    if (
      Array.isArray(expressions) &&
      expressions.length === 0 &&
      Array.isArray(quasis) &&
      quasis.length === 1
    ) {
      const quasi = quasis[0] as AstNode | undefined;
      const value = quasi?.value as { cooked?: unknown } | undefined;
      if (typeof value?.cooked === 'string') {
        return value.cooked;
      }
    }
  }
  return null;
}

/**
 * Extracts the static property name from a dot (`obj.prop`) or static
 * computed string (`obj['prop']`, ``obj[`prop`]``) MemberExpression.
 */
export function getMemberPropertyName(
  member: AstNode | undefined,
): string | null {
  if (member?.type !== 'MemberExpression') return null;
  const prop = member.property as AstNode | undefined;
  if (!member.computed) {
    return prop?.type === 'Identifier' && typeof prop.name === 'string'
      ? prop.name
      : null;
  }
  return getStaticStringValue(prop);
}

export function walkAst(
  node: AstNode | undefined | null,
  visitor: (current: AstNode) => boolean | undefined,
): void {
  if (!node || typeof node.type !== 'string') return;
  if (visitor(node) === false) return;

  for (const [key, value] of Object.entries(node)) {
    if (
      key === 'parent' ||
      key === 'loc' ||
      key === 'range' ||
      key === 'tokens' ||
      key === 'comments'
    ) {
      continue;
    }
    if (Array.isArray(value)) {
      for (const item of value) {
        if (item && typeof item === 'object' && 'type' in item) {
          walkAst(item as AstNode, visitor);
        }
      }
    } else if (value && typeof value === 'object' && 'type' in value) {
      walkAst(value as AstNode, visitor);
    }
  }
}

/**
 * Walks both default parameter expressions and the function body, since
 * default parameter initializers execute when the function is invoked.
 */
export function walkFunctionExecutableParts(
  fnNode: AstNode,
  visitor: (current: AstNode) => boolean | undefined,
): void {
  if (Array.isArray(fnNode.params)) {
    for (const param of fnNode.params as AstNode[]) {
      walkAst(param, visitor);
    }
  }
  walkAst(fnNode.body as AstNode | undefined, visitor);
}

export function unwrapChainExpression(
  node: AstNode | undefined,
): AstNode | undefined {
  let current = node;
  while (current?.type === 'ChainExpression') {
    current = current.expression as AstNode | undefined;
  }
  return current;
}

export function collectTopLevelFunctions(
  program: AstNode,
): Map<string, AstNode> {
  const map = new Map<string, AstNode>();
  const body = program.body;
  if (!Array.isArray(body)) return map;

  const registerFromStatement = (stmt: AstNode): void => {
    if (stmt.type === 'FunctionDeclaration') {
      const id = stmt.id as AstNode | undefined;
      if (id?.type === 'Identifier' && typeof id.name === 'string') {
        map.set(id.name, stmt);
      }
      return;
    }
    if (stmt.type === 'VariableDeclaration') {
      const declarations = stmt.declarations;
      if (!Array.isArray(declarations)) return;
      for (const decl of declarations as AstNode[]) {
        const id = decl.id as AstNode | undefined;
        let init = decl.init as AstNode | undefined;
        while (
          init &&
          (init.type === 'TSAsExpression' ||
            init.type === 'TSNonNullExpression' ||
            init.type === 'TSSatisfiesExpression' ||
            init.type === 'TSTypeAssertion')
        ) {
          init = init.expression as AstNode | undefined;
        }
        if (
          id?.type === 'Identifier' &&
          typeof id.name === 'string' &&
          (init?.type === 'ArrowFunctionExpression' ||
            init?.type === 'FunctionExpression')
        ) {
          map.set(id.name, init);
        }
      }
      return;
    }
    if (
      stmt.type === 'ExportNamedDeclaration' ||
      stmt.type === 'ExportDefaultDeclaration'
    ) {
      const decl = stmt.declaration as AstNode | undefined;
      if (decl) {
        registerFromStatement(decl);
      }
    }
  };

  for (const stmt of body as AstNode[]) {
    registerFromStatement(stmt);
  }
  return map;
}

export function findSimpleTriggerFunctions(
  topLevelFunctions: ReadonlyMap<string, AstNode>,
): Array<{ name: string; fnNode: AstNode }> {
  const result: Array<{ name: string; fnNode: AstNode }> = [];
  for (const [name, fnNode] of topLevelFunctions) {
    if (SIMPLE_TRIGGER_SET.has(name)) {
      result.push({ name, fnNode });
    }
  }
  return result;
}

export function collectHelperCallsInFunction(
  fnNode: AstNode,
  topLevelFunctions: ReadonlyMap<string, AstNode>,
  context: RuleContext,
): Array<{ name: string; callNode: AstNode }> {
  const calls: Array<{ name: string; callNode: AstNode }> = [];
  walkFunctionExecutableParts(fnNode, (node) => {
    if (node.type !== 'CallExpression') return;
    const callee = unwrapChainExpression(node.callee as AstNode | undefined);
    if (callee?.type !== 'Identifier' || typeof callee.name !== 'string') {
      return;
    }
    if (!topLevelFunctions.has(callee.name)) return;
    if (isShadowedByNonTopLevel(context, callee, callee.name)) return;
    calls.push({ name: callee.name, callNode: node });
  });
  return calls;
}

export function isShadowedByNonTopLevel(
  context: RuleContext,
  node: AstNode,
  name: string,
): boolean {
  const getScope = context.sourceCode?.getScope;
  if (typeof getScope !== 'function') return false;
  try {
    let scope = getScope.call(context.sourceCode, node);
    while (scope) {
      if (scope.type === 'module' || scope.type === 'global') {
        return false;
      }
      if (
        scope.variables?.some((v) => v.name === name && isValueScopeVariable(v))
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

export function resolveScopeVariable(
  context: RuleContext,
  node: AstNode,
  name: string,
): ScopeVariable | null {
  const getScope = context.sourceCode?.getScope;
  if (typeof getScope !== 'function') return null;
  try {
    let scope = getScope.call(context.sourceCode, node);
    while (scope) {
      const matched = scope.variables?.find(
        (v) => v.name === name && isValueScopeVariable(v),
      );
      if (matched) return matched;
      scope = scope.upper ?? undefined;
    }
  } catch {
    return null;
  }
  return null;
}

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

interface ProtectionBindings {
  readonly variables: Set<ScopeVariable>;
  readonly fallbackNames: Set<string>;
}

function isProtectionDerivedExpr(
  expr: AstNode | undefined,
  bindings: ProtectionBindings,
  context: RuleContext,
): boolean {
  const unwrapped = unwrapChainExpression(expr);
  if (!unwrapped) return false;

  if (unwrapped.type === 'CallExpression') {
    const callee = unwrapChainExpression(
      unwrapped.callee as AstNode | undefined,
    );
    const methodName = getMemberPropertyName(callee);
    if (methodName === 'protect' || methodName === 'getProtections') {
      return true;
    }
    if (
      callee?.type === 'MemberExpression' &&
      methodName !== null &&
      PROTECTION_CHAINABLE_METHOD_SET.has(methodName)
    ) {
      return isProtectionDerivedExpr(
        callee.object as AstNode | undefined,
        bindings,
        context,
      );
    }
    return false;
  }

  if (unwrapped.type === 'MemberExpression') {
    // Only preserve Protection derivation for array element indexing (e.g. `protections[0]`)
    if (unwrapped.computed) {
      return isProtectionDerivedExpr(
        unwrapped.object as AstNode | undefined,
        bindings,
        context,
      );
    }
    return false;
  }

  if (unwrapped.type === 'Identifier' && typeof unwrapped.name === 'string') {
    const variable = resolveScopeVariable(context, unwrapped, unwrapped.name);
    if (variable) {
      return bindings.variables.has(variable);
    }
    return bindings.fallbackNames.has(unwrapped.name);
  }

  return false;
}

function collectProtectionDerivedBindings(
  fnNode: AstNode,
  context: RuleContext,
): ProtectionBindings {
  const bindings: ProtectionBindings = {
    variables: new Set<ScopeVariable>(),
    fallbackNames: new Set<string>(),
  };

  const addPatternIds = (
    pattern: AstNode | undefined,
    scopeAnchor?: AstNode,
  ): void => {
    if (!pattern) return;
    if (pattern.type === 'Identifier' && typeof pattern.name === 'string') {
      const variable = resolveScopeVariable(
        context,
        scopeAnchor ?? pattern,
        pattern.name,
      );
      if (variable) {
        bindings.variables.add(variable);
      } else {
        bindings.fallbackNames.add(pattern.name);
      }
      return;
    }
    if (pattern.type === 'ArrayPattern' && Array.isArray(pattern.elements)) {
      for (const el of pattern.elements as Array<AstNode | null>) {
        if (el) addPatternIds(el, scopeAnchor);
      }
    }
  };

  // Two passes allow chained bindings like `const list = sheet.getProtections(...); const p = list[0];`
  for (let pass = 0; pass < 2; pass++) {
    walkFunctionExecutableParts(fnNode, (node) => {
      if (node.type === 'VariableDeclarator') {
        if (
          isProtectionDerivedExpr(
            node.init as AstNode | undefined,
            bindings,
            context,
          )
        ) {
          addPatternIds(node.id as AstNode | undefined, node);
        }
        return;
      }
      if (node.type === 'AssignmentExpression') {
        if (
          isProtectionDerivedExpr(
            node.right as AstNode | undefined,
            bindings,
            context,
          )
        ) {
          addPatternIds(node.left as AstNode | undefined);
        }
        return;
      }
      if (node.type === 'ForOfStatement') {
        if (
          isProtectionDerivedExpr(
            node.right as AstNode | undefined,
            bindings,
            context,
          )
        ) {
          const left = node.left as AstNode | undefined;
          if (
            left?.type === 'VariableDeclaration' &&
            Array.isArray(left.declarations)
          ) {
            for (const decl of left.declarations as AstNode[]) {
              addPatternIds(decl.id as AstNode | undefined, node);
            }
          } else {
            addPatternIds(left);
          }
        }
        return;
      }
      if (node.type === 'CallExpression') {
        const callee = unwrapChainExpression(
          node.callee as AstNode | undefined,
        );
        const methodName = getMemberPropertyName(callee);
        if (
          callee?.type === 'MemberExpression' &&
          methodName !== null &&
          isProtectionDerivedExpr(
            callee.object as AstNode | undefined,
            bindings,
            context,
          ) &&
          Array.isArray(node.arguments) &&
          node.arguments.length > 0
        ) {
          const firstArg = node.arguments[0] as AstNode | undefined;
          if (
            (firstArg?.type === 'ArrowFunctionExpression' ||
              firstArg?.type === 'FunctionExpression') &&
            Array.isArray(firstArg.params)
          ) {
            const params = firstArg.params as AstNode[];
            if (PROTECTION_ELEMENT_FIRST_PARAM_METHODS.has(methodName)) {
              if (params.length > 0) {
                addPatternIds(params[0], firstArg);
              }
            } else if (
              methodName === 'reduce' ||
              methodName === 'reduceRight'
            ) {
              // For reduce/reduceRight: params[1] is the Protection element;
              // params[0] (accumulator) is only Protection-derived when initialValue is omitted or Protection-derived.
              if (params.length > 1) {
                addPatternIds(params[1], firstArg);
              }
              if (params.length > 0) {
                const hasInitialValue = node.arguments.length >= 2;
                if (
                  !hasInitialValue ||
                  isProtectionDerivedExpr(
                    node.arguments[1] as AstNode | undefined,
                    bindings,
                    context,
                  )
                ) {
                  addPatternIds(params[0], firstArg);
                }
              }
            } else if (methodName === 'sort') {
              if (params.length > 0) addPatternIds(params[0], firstArg);
              if (params.length > 1) addPatternIds(params[1], firstArg);
            }
          }
        }
      }
    });
  }

  return bindings;
}

export interface RestrictedApiViolation {
  readonly node: AstNode;
  readonly api: string;
  readonly reason: string;
}

function classifyRestrictedCall(
  callNode: AstNode,
  protectionBindings: ProtectionBindings,
  context: RuleContext,
): RestrictedApiViolation | null {
  const callee = unwrapChainExpression(callNode.callee as AstNode | undefined);
  if (callee?.type !== 'MemberExpression' || callee.computed) return null;
  const prop = callee.property as AstNode | undefined;
  if (prop?.type !== 'Identifier' || typeof prop.name !== 'string') return null;

  const method = prop.name;
  const obj = unwrapChainExpression(callee.object as AstNode | undefined);

  // 1 & 2. Direct <Service>.<method>(...)
  if (obj?.type === 'Identifier' && typeof obj.name === 'string') {
    const service = obj.name;
    if (!isShadowedInScope(context, obj, service)) {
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

  // 3. Restricted Ui methods (showSidebar / showModalDialog / showModelessDialog)
  if (SIMPLE_TRIGGER_RESTRICTED_UI_METHOD_SET.has(method)) {
    return {
      node: callNode,
      api: `${method}()`,
      reason: `Ui.${method}() requires container UI authorization unavailable in AuthMode.LIMITED.`,
    };
  }

  // 4. Sharing modification methods (excluding Protection.addEditor / removeEditor etc.)
  if (SIMPLE_TRIGGER_SHARING_METHOD_SET.has(method)) {
    if (
      PROTECTION_COLLIDING_SHARING_METHOD_SET.has(method) &&
      isProtectionDerivedExpr(obj, protectionBindings, context)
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
  receiver: AstNode | undefined,
  restrictedCallNodes: ReadonlySet<AstNode>,
): boolean {
  let current = unwrapChainExpression(receiver);
  while (current) {
    if (current.type === 'CallExpression') {
      if (restrictedCallNodes.has(current)) return true;
      const callee = unwrapChainExpression(
        current.callee as AstNode | undefined,
      );
      if (callee?.type === 'MemberExpression') {
        current = unwrapChainExpression(callee.object as AstNode | undefined);
        continue;
      }
      return false;
    }
    if (current.type === 'MemberExpression') {
      current = unwrapChainExpression(current.object as AstNode | undefined);
      continue;
    }
    return false;
  }
  return false;
}

/**
 * Finds direct restricted API calls in a function (including default parameter
 * expressions), deduplicating chained violations so only the innermost
 * violation per chain is returned.
 */
export function findDirectRestrictedApiViolations(
  fnNode: AstNode,
  context: RuleContext,
): RestrictedApiViolation[] {
  const protectionBindings = collectProtectionDerivedBindings(fnNode, context);
  const rawViolations: RestrictedApiViolation[] = [];
  const restrictedCallNodes = new Set<AstNode>();

  walkFunctionExecutableParts(fnNode, (node) => {
    if (node.type !== 'CallExpression') return;
    const violation = classifyRestrictedCall(node, protectionBindings, context);
    if (violation) {
      rawViolations.push(violation);
      restrictedCallNodes.add(node);
    }
  });

  return rawViolations.filter((v) => {
    const callee = unwrapChainExpression(v.node.callee as AstNode | undefined);
    if (callee?.type !== 'MemberExpression') return true;
    return !hasRestrictedCallInReceiverChain(
      callee.object as AstNode | undefined,
      restrictedCallNodes,
    );
  });
}
