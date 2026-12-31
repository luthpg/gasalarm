import {
  LOCK_ACQUIRE_METHOD_SET,
  LOCK_RELEASE_METHOD,
  LOCK_SERVICE_GETTER_METHOD_SET,
  LOCK_SERVICE_NAME,
} from '../../spec.js';
import {
  getMemberPropertyName,
  resolveScopeVariable,
  walkAst,
} from '../helpers.js';
import {
  type AstNode,
  isShadowedInScope,
  type RuleContext,
  type RuleModule,
  type ScopeVariable,
} from '../types.js';

const FUNCTION_NODE_TYPES = new Set([
  'FunctionDeclaration',
  'FunctionExpression',
  'ArrowFunctionExpression',
]);

const EXIT_STATEMENT_TYPES = new Set([
  'ReturnStatement',
  'ThrowStatement',
  'ContinueStatement',
  'BreakStatement',
]);

const MAX_ALIAS_DEPTH = 3;

function unwrapExpr(node: AstNode | undefined): AstNode | undefined {
  let current = node;
  while (current) {
    if (
      current.type === 'ChainExpression' ||
      current.type === 'TSAsExpression' ||
      current.type === 'TSNonNullExpression' ||
      current.type === 'TSSatisfiesExpression' ||
      current.type === 'TSTypeAssertion'
    ) {
      current = current.expression as AstNode | undefined;
      continue;
    }
    break;
  }
  return current;
}

function getLockServiceGetterMethod(
  expr: AstNode | undefined,
  context: RuleContext,
): string | null {
  const unwrapped = unwrapExpr(expr);
  if (unwrapped?.type !== 'CallExpression') return null;
  const callee = unwrapExpr(unwrapped.callee as AstNode | undefined);
  if (callee?.type !== 'MemberExpression') return null;

  const method = getMemberPropertyName(callee);
  if (method === null || !LOCK_SERVICE_GETTER_METHOD_SET.has(method)) {
    return null;
  }

  const obj = unwrapExpr(callee.object as AstNode | undefined);
  if (obj?.type === 'Identifier' && obj.name === LOCK_SERVICE_NAME) {
    if (isShadowedInScope(context, obj, LOCK_SERVICE_NAME)) return null;
    return method;
  }
  if (obj?.type === 'MemberExpression') {
    const rootObj = unwrapExpr(obj.object as AstNode | undefined);
    const propName = getMemberPropertyName(obj);
    if (
      rootObj?.type === 'Identifier' &&
      rootObj.name === 'globalThis' &&
      !isShadowedInScope(context, rootObj, 'globalThis') &&
      propName === LOCK_SERVICE_NAME
    ) {
      return method;
    }
  }
  return null;
}

function getEnclosingFunctionOrProgram(node: AstNode): AstNode | null {
  let current = node.parent;
  while (current) {
    if (FUNCTION_NODE_TYPES.has(current.type) || current.type === 'Program') {
      return current;
    }
    current = current.parent;
  }
  return null;
}

function isLockDerivedIdentifier(
  ident: AstNode,
  context: RuleContext,
  depth = 0,
): { derived: boolean; scopeVar: ScopeVariable | null } {
  if (
    ident.type !== 'Identifier' ||
    typeof ident.name !== 'string' ||
    depth > MAX_ALIAS_DEPTH
  ) {
    return { derived: false, scopeVar: null };
  }

  const scopeVar = resolveScopeVariable(context, ident, ident.name);
  if (scopeVar?.defs) {
    for (const def of scopeVar.defs) {
      if (def.node?.type === 'VariableDeclarator') {
        const init = def.node.init as AstNode | undefined;
        if (init && getLockServiceGetterMethod(init, context) !== null) {
          return { derived: true, scopeVar };
        }
        const unwrappedInit = unwrapExpr(init);
        if (
          unwrappedInit?.type === 'Identifier' &&
          isLockDerivedIdentifier(unwrappedInit, context, depth + 1).derived
        ) {
          return { derived: true, scopeVar };
        }
      }
    }
  }

  // Handle `let lock; ... lock = LockService.getScriptLock();` inside the enclosing function
  const container = getEnclosingFunctionOrProgram(ident);
  if (!container) return { derived: false, scopeVar };

  let foundAssignment = false;
  const searchTarget =
    container.type === 'Program'
      ? container
      : (container.body as AstNode | undefined);
  walkAst(searchTarget, (current) => {
    if (foundAssignment) return false;
    if (current !== container && FUNCTION_NODE_TYPES.has(current.type)) {
      return false;
    }
    if (current.type === 'AssignmentExpression' && current.operator === '=') {
      const left = unwrapExpr(current.left as AstNode | undefined);
      if (
        left?.type === 'Identifier' &&
        typeof left.name === 'string' &&
        left.name === ident.name &&
        (!scopeVar ||
          resolveScopeVariable(context, left, left.name) === scopeVar)
      ) {
        const right = current.right as AstNode | undefined;
        if (getLockServiceGetterMethod(right, context) !== null) {
          foundAssignment = true;
          return false;
        }
        const unwrappedRight = unwrapExpr(right);
        if (
          unwrappedRight?.type === 'Identifier' &&
          isLockDerivedIdentifier(unwrappedRight, context, depth + 1).derived
        ) {
          foundAssignment = true;
          return false;
        }
      }
    }
    return undefined;
  });

  return { derived: foundAssignment, scopeVar };
}

interface LockTarget {
  readonly name: string;
  readonly scopeVar: ScopeVariable | null;
}

function isConstDeclarator(
  defNode: AstNode | undefined,
  defParent: AstNode | undefined,
): boolean {
  const declStmt =
    defParent?.type === 'VariableDeclaration' ? defParent : defNode?.parent;
  return declStmt?.type === 'VariableDeclaration' && declStmt.kind === 'const';
}

function isConstScopeVariable(scopeVar: ScopeVariable | null): boolean {
  if (!scopeVar?.defs || scopeVar.defs.length === 0) return false;
  return scopeVar.defs.every(
    (def) =>
      def.node?.type === 'VariableDeclarator' &&
      isConstDeclarator(def.node, def.parent),
  );
}

function resolveCanonicalLockTarget(
  ident: AstNode,
  context: RuleContext,
  depth = 0,
): LockTarget {
  const name = typeof ident.name === 'string' ? ident.name : '';
  const scopeVar = name ? resolveScopeVariable(context, ident, name) : null;
  if (
    depth >= MAX_ALIAS_DEPTH ||
    !scopeVar ||
    !isConstScopeVariable(scopeVar)
  ) {
    return { name, scopeVar };
  }
  const def = scopeVar.defs?.[0];
  if (def?.node?.type === 'VariableDeclarator') {
    const init = unwrapExpr(def.node.init as AstNode | undefined);
    if (init?.type === 'Identifier' && typeof init.name === 'string') {
      const nextVar = resolveScopeVariable(context, init, init.name);
      if (isConstScopeVariable(nextVar)) {
        return resolveCanonicalLockTarget(init, context, depth + 1);
      }
    }
  }
  return { name, scopeVar };
}

function matchesIdentifierVar(
  ident: AstNode | undefined,
  targetName: string,
  targetVar: ScopeVariable | null,
  context: RuleContext,
): boolean {
  const unwrapped = unwrapExpr(ident);
  if (unwrapped?.type !== 'Identifier' || unwrapped.name !== targetName) {
    return false;
  }
  if (!targetVar) return true;
  return resolveScopeVariable(context, unwrapped, targetName) === targetVar;
}

function matchesLockTarget(
  ident: AstNode | undefined,
  lockTarget: LockTarget,
  context: RuleContext,
): boolean {
  const unwrapped = unwrapExpr(ident);
  if (unwrapped?.type !== 'Identifier' || typeof unwrapped.name !== 'string') {
    return false;
  }
  const candidate = resolveCanonicalLockTarget(unwrapped, context);
  if (lockTarget.scopeVar && candidate.scopeVar) {
    return candidate.scopeVar === lockTarget.scopeVar;
  }
  return candidate.name === lockTarget.name;
}

function finallyReleasesLock(
  finalizer: AstNode | undefined,
  lockTarget: LockTarget,
  context: RuleContext,
): boolean {
  if (!finalizer) return false;
  let released = false;
  walkAst(finalizer, (current) => {
    if (released) return false;
    if (FUNCTION_NODE_TYPES.has(current.type)) {
      return false;
    }
    if (current.type === 'CallExpression') {
      const callee = unwrapExpr(current.callee as AstNode | undefined);
      if (
        callee?.type === 'MemberExpression' &&
        getMemberPropertyName(callee) === LOCK_RELEASE_METHOD &&
        matchesLockTarget(
          callee.object as AstNode | undefined,
          lockTarget,
          context,
        )
      ) {
        released = true;
        return false;
      }
    }
    return undefined;
  });
  return released;
}

function isTryFinallyReleasingLock(
  stmt: AstNode | undefined,
  lockTarget: LockTarget,
  context: RuleContext,
): boolean {
  if (stmt?.type !== 'TryStatement') return false;
  const finalizer = stmt.finalizer as AstNode | undefined;
  return finallyReleasesLock(finalizer, lockTarget, context);
}

function getStatementListAndIndex(
  stmt: AstNode,
): { list: AstNode[]; index: number } | null {
  const parent = stmt.parent;
  if (!parent) return null;
  let list: unknown;
  if (parent.type === 'BlockStatement' || parent.type === 'Program') {
    list = parent.body;
  } else if (parent.type === 'SwitchCase') {
    list = parent.consequent;
  }
  if (!Array.isArray(list)) return null;
  const index = list.indexOf(stmt);
  if (index < 0) return null;
  return { list: list as AstNode[], index };
}

function getNextNonEmptyStatement(
  list: readonly AstNode[],
  fromIndex: number,
): { stmt: AstNode; index: number } | null {
  for (let i = fromIndex + 1; i < list.length; i++) {
    const candidate = list[i];
    if (candidate && candidate.type !== 'EmptyStatement') {
      return { stmt: candidate, index: i };
    }
  }
  return null;
}

function getFirstNonEmptyStatement(
  stmt: AstNode | undefined,
): AstNode | undefined {
  if (!stmt) return undefined;
  if (stmt.type === 'BlockStatement') {
    const body = stmt.body as AstNode[] | undefined;
    if (!Array.isArray(body)) return undefined;
    return body.find((item) => item.type !== 'EmptyStatement');
  }
  return stmt.type === 'EmptyStatement' ? undefined : stmt;
}

function statementAlwaysExits(stmt: AstNode | undefined): boolean {
  if (!stmt) return false;
  if (EXIT_STATEMENT_TYPES.has(stmt.type)) return true;
  if (stmt.type === 'BlockStatement') {
    const body = stmt.body as AstNode[] | undefined;
    if (!Array.isArray(body)) return false;
    for (let i = body.length - 1; i >= 0; i--) {
      const item = body[i];
      if (!item || item.type === 'EmptyStatement') continue;
      return statementAlwaysExits(item);
    }
  }
  return false;
}

function classifyBooleanCondition(
  test: AstNode | undefined,
  matchesTarget: (expr: AstNode | undefined) => boolean,
  allowShortCircuit = false,
): 'positive' | 'negated' | null {
  const unwrapped = unwrapExpr(test);
  if (!unwrapped) return null;

  if (matchesTarget(unwrapped)) return 'positive';

  if (
    unwrapped.type === 'UnaryExpression' &&
    unwrapped.operator === '!' &&
    matchesTarget(unwrapExpr(unwrapped.argument as AstNode | undefined))
  ) {
    return 'negated';
  }

  if (
    unwrapped.type === 'BinaryExpression' &&
    (unwrapped.operator === '===' ||
      unwrapped.operator === '==' ||
      unwrapped.operator === '!==' ||
      unwrapped.operator === '!=')
  ) {
    const left = unwrapExpr(unwrapped.left as AstNode | undefined);
    const right = unwrapExpr(unwrapped.right as AstNode | undefined);
    const checkBool = (
      candidate: AstNode | undefined,
      literal: AstNode | undefined,
    ): 'positive' | 'negated' | null => {
      if (
        !matchesTarget(candidate) ||
        literal?.type !== 'Literal' ||
        typeof literal.value !== 'boolean'
      ) {
        return null;
      }
      const isEq = unwrapped.operator === '===' || unwrapped.operator === '==';
      const expectTrue = isEq ? literal.value : !literal.value;
      return expectTrue ? 'positive' : 'negated';
    };
    return checkBool(left, right) ?? checkBool(right, left);
  }

  if (allowShortCircuit && unwrapped.type === 'LogicalExpression') {
    const rhsKind = classifyBooleanCondition(
      unwrapped.right as AstNode | undefined,
      matchesTarget,
      true,
    );
    if (unwrapped.operator === '&&' && rhsKind === 'positive') {
      return 'positive';
    }
    if (unwrapped.operator === '||' && rhsKind === 'negated') {
      return 'negated';
    }
  }

  return null;
}

function isProtectedByIfStatement(
  ifStmt: AstNode,
  condKind: 'positive' | 'negated',
  lockTarget: LockTarget,
  context: RuleContext,
): boolean {
  const consequent = ifStmt.consequent as AstNode | undefined;
  const alternate = ifStmt.alternate as AstNode | undefined;

  if (condKind === 'positive') {
    const firstCons = getFirstNonEmptyStatement(consequent);
    return isTryFinallyReleasingLock(firstCons, lockTarget, context);
  }

  // Negated condition: `if (!lock.tryLock(...)) { return; } try { ... } finally { lock.releaseLock(); }`
  if (statementAlwaysExits(consequent)) {
    const loc = getStatementListAndIndex(ifStmt);
    if (loc) {
      const next = getNextNonEmptyStatement(loc.list, loc.index);
      if (next && isTryFinallyReleasingLock(next.stmt, lockTarget, context)) {
        return true;
      }
    }
  }
  if (alternate) {
    const firstAlt = getFirstNonEmptyStatement(alternate);
    if (isTryFinallyReleasingLock(firstAlt, lockTarget, context)) {
      return true;
    }
  }
  return false;
}

function isProtectedInsideTryBlock(
  acquireNode: AstNode,
  lockTarget: LockTarget,
  context: RuleContext,
): boolean {
  let prev: AstNode = acquireNode;
  let current = acquireNode.parent;
  while (current) {
    if (FUNCTION_NODE_TYPES.has(current.type)) {
      return false;
    }
    if (
      current.type === 'TryStatement' &&
      (current.block === prev || current.handler === prev) &&
      isTryFinallyReleasingLock(current, lockTarget, context)
    ) {
      return true;
    }
    prev = current;
    current = current.parent;
  }
  return false;
}

function enclosingFunctionReturnsLock(
  acquireNode: AstNode,
  lockTarget: LockTarget,
  context: RuleContext,
): boolean {
  const container = getEnclosingFunctionOrProgram(acquireNode);
  if (!container || container.type === 'Program') return false;

  let returnsLock = false;
  walkAst(container.body as AstNode | undefined, (current) => {
    if (returnsLock) return false;
    if (current !== container && FUNCTION_NODE_TYPES.has(current.type)) {
      return false;
    }
    if (
      current.type === 'ReturnStatement' &&
      matchesLockTarget(
        current.argument as AstNode | undefined,
        lockTarget,
        context,
      )
    ) {
      returnsLock = true;
      return false;
    }
    return undefined;
  });
  return returnsLock;
}

function isLockAcquireProtected(
  acquireNode: AstNode,
  acquireMethod: string,
  lockTarget: LockTarget,
  context: RuleContext,
): boolean {
  // OK-4: acquired inside `try { ... } catch { ... } finally { lock.releaseLock(); }`
  if (isProtectedInsideTryBlock(acquireNode, lockTarget, context)) {
    return true;
  }

  // OK-5: factory/helper function returning the acquired lock to its caller
  if (enclosingFunctionReturnsLock(acquireNode, lockTarget, context)) {
    return true;
  }

  // Walk up through transparent wrappers (ChainExpression / TS casts) to enclosing statement
  let exprTop: AstNode = acquireNode;
  while (
    exprTop.parent &&
    (exprTop.parent.type === 'ChainExpression' ||
      exprTop.parent.type === 'TSAsExpression' ||
      exprTop.parent.type === 'TSNonNullExpression' ||
      exprTop.parent.type === 'TSSatisfiesExpression' ||
      exprTop.parent.type === 'TSTypeAssertion')
  ) {
    exprTop = exprTop.parent;
  }
  const parent = exprTop.parent;

  // OK-1: `lock.waitLock(10000); try { ... } finally { lock.releaseLock(); }`
  if (parent?.type === 'ExpressionStatement') {
    const loc = getStatementListAndIndex(parent);
    if (!loc) return false;
    const next = getNextNonEmptyStatement(loc.list, loc.index);
    return (
      next !== null && isTryFinallyReleasingLock(next.stmt, lockTarget, context)
    );
  }

  // OK-2 / OK-3 (tryLock only; waitLock returns void):
  //   `if (!lock.tryLock(10000)) return; try ... finally`
  //   `if (lock.tryLock(10000)) { try ... finally }`
  //   `if (ready && lock.tryLock(10000)) { try ... finally }`
  if (acquireMethod === 'tryLock') {
    let testChild: AstNode = exprTop;
    let testAncestor: AstNode | null | undefined = parent;
    while (testAncestor) {
      if (
        testAncestor.type === 'UnaryExpression' ||
        testAncestor.type === 'BinaryExpression'
      ) {
        testChild = testAncestor;
        testAncestor = testAncestor.parent;
        continue;
      }
      if (
        testAncestor.type === 'LogicalExpression' &&
        (testAncestor.operator === '&&' || testAncestor.operator === '||') &&
        testAncestor.right === testChild
      ) {
        testChild = testAncestor;
        testAncestor = testAncestor.parent;
        continue;
      }
      break;
    }
    if (testAncestor?.type === 'IfStatement') {
      const condKind = classifyBooleanCondition(
        testAncestor.test as AstNode | undefined,
        (expr) => unwrapExpr(expr) === acquireNode,
        true,
      );
      if (condKind) {
        return isProtectedByIfStatement(
          testAncestor,
          condKind,
          lockTarget,
          context,
        );
      }
    }
  }

  // OK-1 / OK-2 / OK-3 via boolean variable: `const ok = lock.tryLock(10000);`
  if (parent?.type === 'VariableDeclarator' && parent.init === exprTop) {
    const id = parent.id as AstNode | undefined;
    const declStmt = parent.parent;
    if (
      id?.type === 'Identifier' &&
      typeof id.name === 'string' &&
      declStmt?.type === 'VariableDeclaration' &&
      Array.isArray(declStmt.declarations) &&
      declStmt.declarations.length === 1
    ) {
      const okName = id.name;
      const okVar = resolveScopeVariable(context, id, okName);
      const loc = getStatementListAndIndex(declStmt);
      if (!loc) return false;
      const next = getNextNonEmptyStatement(loc.list, loc.index);
      if (!next) return false;

      if (isTryFinallyReleasingLock(next.stmt, lockTarget, context)) {
        return true;
      }
      if (acquireMethod === 'tryLock' && next.stmt.type === 'IfStatement') {
        const condKind = classifyBooleanCondition(
          next.stmt.test as AstNode | undefined,
          (expr) => matchesIdentifierVar(expr, okName, okVar, context),
          false,
        );
        if (condKind) {
          return isProtectedByIfStatement(
            next.stmt,
            condKind,
            lockTarget,
            context,
          );
        }
      }
    }
  }

  return false;
}

export const requireLockRelease: RuleModule = {
  meta: {
    type: 'suggestion',
    docs: {
      description:
        'Require LockService locks acquired via tryLock()/waitLock() to be released in a try...finally block',
      recommended: true,
    },
    schema: [],
    messages: {
      directChainLockAcquire:
        "Avoid calling '{{acquireMethod}}()' directly on 'LockService.{{getterMethod}}()' without storing the Lock reference. Assign it to a variable and release it in a 'try ... finally { lock.releaseLock(); }' block.",
      missingLockRelease:
        "Lock acquired via '{{lockName}}.{{acquireMethod}}()' must be released with '{{lockName}}.releaseLock()' in an immediately protected 'try ... finally' block so exceptions do not leave the lock held.",
    },
  },
  create(context) {
    return {
      CallExpression(node) {
        const callee = unwrapExpr(node.callee as AstNode | undefined);
        if (callee?.type !== 'MemberExpression') return;

        const acquireMethod = getMemberPropertyName(callee);
        if (
          acquireMethod === null ||
          !LOCK_ACQUIRE_METHOD_SET.has(acquireMethod)
        ) {
          return;
        }

        const receiver = unwrapExpr(callee.object as AstNode | undefined);
        if (!receiver) return;

        // NG-1: direct unreleasable chain `LockService.getScriptLock().waitLock(...)`
        const directGetter = getLockServiceGetterMethod(receiver, context);
        if (directGetter !== null) {
          context.report({
            node,
            messageId: 'directChainLockAcquire',
            data: {
              getterMethod: directGetter,
              acquireMethod,
            },
          });
          return;
        }

        // NG-2..NG-7: lock variable derived from `LockService.get*Lock()`
        if (
          receiver.type !== 'Identifier' ||
          typeof receiver.name !== 'string'
        ) {
          return;
        }
        const { derived } = isLockDerivedIdentifier(receiver, context);
        if (!derived) return;

        const lockTarget = resolveCanonicalLockTarget(receiver, context);
        if (isLockAcquireProtected(node, acquireMethod, lockTarget, context)) {
          return;
        }

        context.report({
          node,
          messageId: 'missingLockRelease',
          data: {
            lockName: receiver.name,
            acquireMethod,
          },
        });
      },
    };
  },
};
