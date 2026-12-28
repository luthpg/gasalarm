import {
  NODE_BUILTIN_SET,
  PROTECTION_COLLIDING_SHARING_METHOD_SET,
  SIMPLE_TRIGGER_RESTRICTED_METHOD_MAP,
  SIMPLE_TRIGGER_RESTRICTED_SERVICE_SET,
  SIMPLE_TRIGGER_RESTRICTED_UI_METHOD_SET,
  SIMPLE_TRIGGER_SET,
  SIMPLE_TRIGGER_SHARING_METHOD_SET,
} from '../spec.js';
import { type AstNode, isShadowedInScope, type RuleContext } from './types.js';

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
        const init = decl.init as AstNode | undefined;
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
  walkAst(fnNode.body as AstNode | undefined, (node) => {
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

function isShadowedByNonTopLevel(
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
      if (scope.variables?.some((v) => v.name === name)) {
        return true;
      }
      scope = scope.upper ?? undefined;
    }
  } catch {
    return false;
  }
  return false;
}

function isDirectProtectionCall(node: AstNode | undefined): boolean {
  const unwrapped = unwrapChainExpression(node);
  if (!unwrapped) return false;
  if (unwrapped.type === 'CallExpression') {
    const callee = unwrapChainExpression(
      unwrapped.callee as AstNode | undefined,
    );
    if (callee?.type === 'MemberExpression' && !callee.computed) {
      const prop = callee.property as AstNode | undefined;
      if (
        prop?.type === 'Identifier' &&
        (prop.name === 'protect' || prop.name === 'getProtections')
      ) {
        return true;
      }
      return isDirectProtectionCall(callee.object as AstNode | undefined);
    }
  }
  if (unwrapped.type === 'MemberExpression') {
    return isDirectProtectionCall(unwrapped.object as AstNode | undefined);
  }
  return false;
}

function collectProtectionDerivedIdentifiers(fnNode: AstNode): Set<string> {
  const derived = new Set<string>();
  const body = fnNode.body as AstNode | undefined;
  if (!body) return derived;

  const isFromProtection = (expr: AstNode | undefined): boolean => {
    const unwrapped = unwrapChainExpression(expr);
    if (!unwrapped) return false;
    if (isDirectProtectionCall(unwrapped)) return true;
    if (unwrapped.type === 'Identifier' && typeof unwrapped.name === 'string') {
      return derived.has(unwrapped.name);
    }
    if (unwrapped.type === 'MemberExpression') {
      return isFromProtection(unwrapped.object as AstNode | undefined);
    }
    if (unwrapped.type === 'CallExpression') {
      const callee = unwrapChainExpression(
        unwrapped.callee as AstNode | undefined,
      );
      if (callee?.type === 'MemberExpression') {
        return isFromProtection(callee.object as AstNode | undefined);
      }
    }
    return false;
  };

  const addPatternIds = (pattern: AstNode | undefined): void => {
    if (!pattern) return;
    if (pattern.type === 'Identifier' && typeof pattern.name === 'string') {
      derived.add(pattern.name);
      return;
    }
    if (pattern.type === 'ArrayPattern' && Array.isArray(pattern.elements)) {
      for (const el of pattern.elements as Array<AstNode | null>) {
        if (el) addPatternIds(el);
      }
    }
  };

  // Two passes allow chained bindings like `const list = sheet.getProtections(...); const p = list[0];`
  for (let pass = 0; pass < 2; pass++) {
    walkAst(body, (node) => {
      if (node.type === 'VariableDeclarator') {
        if (isFromProtection(node.init as AstNode | undefined)) {
          addPatternIds(node.id as AstNode | undefined);
        }
        return;
      }
      if (node.type === 'AssignmentExpression') {
        if (isFromProtection(node.right as AstNode | undefined)) {
          addPatternIds(node.left as AstNode | undefined);
        }
        return;
      }
      if (node.type === 'ForOfStatement') {
        if (isFromProtection(node.right as AstNode | undefined)) {
          const left = node.left as AstNode | undefined;
          if (
            left?.type === 'VariableDeclaration' &&
            Array.isArray(left.declarations)
          ) {
            for (const decl of left.declarations as AstNode[]) {
              addPatternIds(decl.id as AstNode | undefined);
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
        if (
          callee?.type === 'MemberExpression' &&
          isFromProtection(callee.object as AstNode | undefined) &&
          Array.isArray(node.arguments) &&
          node.arguments.length > 0
        ) {
          const firstArg = node.arguments[0] as AstNode | undefined;
          if (
            (firstArg?.type === 'ArrowFunctionExpression' ||
              firstArg?.type === 'FunctionExpression') &&
            Array.isArray(firstArg.params) &&
            firstArg.params.length > 0
          ) {
            addPatternIds(firstArg.params[0] as AstNode | undefined);
          }
        }
      }
    });
  }

  return derived;
}

export interface RestrictedApiViolation {
  readonly node: AstNode;
  readonly api: string;
  readonly reason: string;
}

function classifyRestrictedCall(
  callNode: AstNode,
  protectionIds: ReadonlySet<string>,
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

function isReceiverProtectionDerived(
  receiver: AstNode | undefined,
  protectionIds: ReadonlySet<string>,
): boolean {
  const unwrapped = unwrapChainExpression(receiver);
  if (!unwrapped) return false;
  if (isDirectProtectionCall(unwrapped)) return true;
  if (
    unwrapped.type === 'Identifier' &&
    typeof unwrapped.name === 'string' &&
    protectionIds.has(unwrapped.name)
  ) {
    return true;
  }
  if (unwrapped.type === 'MemberExpression') {
    return isReceiverProtectionDerived(
      unwrapped.object as AstNode | undefined,
      protectionIds,
    );
  }
  if (unwrapped.type === 'CallExpression') {
    const callee = unwrapChainExpression(
      unwrapped.callee as AstNode | undefined,
    );
    if (callee?.type === 'MemberExpression') {
      return isReceiverProtectionDerived(
        callee.object as AstNode | undefined,
        protectionIds,
      );
    }
  }
  return false;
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
 * Finds direct restricted API calls in a function body, deduplicating
 * chained violations so only the innermost violation per chain is returned.
 */
export function findDirectRestrictedApiViolations(
  fnNode: AstNode,
  context: RuleContext,
): RestrictedApiViolation[] {
  const protectionIds = collectProtectionDerivedIdentifiers(fnNode);
  const rawViolations: RestrictedApiViolation[] = [];
  const restrictedCallNodes = new Set<AstNode>();

  walkAst(fnNode.body as AstNode | undefined, (node) => {
    if (node.type !== 'CallExpression') return;
    const violation = classifyRestrictedCall(node, protectionIds, context);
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
