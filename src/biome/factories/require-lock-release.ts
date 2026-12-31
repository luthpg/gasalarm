import {
  type AnyJsAstNode,
  ast,
  type Binding,
  defineRule,
  type JsCallExpression,
  type JsIfStatement,
  type JsTryFinallyStatement,
  nodeKinds,
  type SemanticModel,
} from '@biomejs/runtime/plugin';
import {
  LOCK_ACQUIRE_METHOD_SET,
  LOCK_RELEASE_METHOD,
  LOCK_SERVICE_GETTER_METHOD_SET,
  LOCK_SERVICE_NAME,
} from '../../spec.js';
import {
  isSameBiomeBinding,
  isSameBiomeNode,
  unwrapBiomeExpr,
  walkBiomeAst,
} from '../ast-helpers.js';
import { reportBiomeDiagnostic } from '../diagnostic.js';
import { getMemberPropertyName, isValueShadowed } from '../helpers.js';

const FUNCTION_KINDS = /* @__PURE__ */ nodeKinds(
  'JS_FUNCTION_DECLARATION',
  'JS_FUNCTION_EXPORT_DEFAULT_DECLARATION',
  'JS_FUNCTION_EXPRESSION',
  'JS_ARROW_FUNCTION_EXPRESSION',
  'JS_METHOD_OBJECT_MEMBER',
  'JS_GETTER_OBJECT_MEMBER',
  'JS_SETTER_OBJECT_MEMBER',
  'JS_METHOD_CLASS_MEMBER',
  'JS_GETTER_CLASS_MEMBER',
  'JS_SETTER_CLASS_MEMBER',
  'JS_CONSTRUCTOR_CLASS_MEMBER',
);

const EXIT_STATEMENT_KINDS = /* @__PURE__ */ nodeKinds(
  'JS_RETURN_STATEMENT',
  'JS_THROW_STATEMENT',
  'JS_CONTINUE_STATEMENT',
  'JS_BREAK_STATEMENT',
);

const MAX_ALIAS_DEPTH = 3;

function getLockServiceGetterMethod(
  expr: AnyJsAstNode | undefined,
  model: SemanticModel,
): string | null {
  const unwrapped = unwrapBiomeExpr(expr);
  if (unwrapped?.kind !== 'JS_CALL_EXPRESSION') return null;
  const callee = unwrapBiomeExpr(unwrapped.callee);
  if (
    callee?.kind !== 'JS_STATIC_MEMBER_EXPRESSION' &&
    callee?.kind !== 'JS_COMPUTED_MEMBER_EXPRESSION'
  ) {
    return null;
  }
  const method = getMemberPropertyName(callee);
  if (method === null || !LOCK_SERVICE_GETTER_METHOD_SET.has(method)) {
    return null;
  }

  const obj = unwrapBiomeExpr(callee.object);
  if (
    obj?.kind === 'JS_IDENTIFIER_EXPRESSION' &&
    obj.name?.valueToken === LOCK_SERVICE_NAME
  ) {
    if (isValueShadowed(model, obj.name)) return null;
    return method;
  }

  if (
    obj?.kind === 'JS_STATIC_MEMBER_EXPRESSION' ||
    obj?.kind === 'JS_COMPUTED_MEMBER_EXPRESSION'
  ) {
    const rootObj = unwrapBiomeExpr(obj.object);
    const propName = getMemberPropertyName(obj);
    if (
      rootObj?.kind === 'JS_IDENTIFIER_EXPRESSION' &&
      rootObj.name?.valueToken === 'globalThis' &&
      !isValueShadowed(model, rootObj.name) &&
      propName === LOCK_SERVICE_NAME
    ) {
      return method;
    }
  }
  return null;
}

function isLockDerivedBinding(
  binding: Binding | undefined,
  model: SemanticModel,
  depth = 0,
): boolean {
  if (!binding || depth > MAX_ALIAS_DEPTH) return false;

  const syntax = binding.syntax();
  if (syntax.parent?.kind === 'JS_VARIABLE_DECLARATOR') {
    const init = syntax.parent.initializer?.expression;
    if (init && getLockServiceGetterMethod(init, model) !== null) {
      return true;
    }
    const unwrappedInit = unwrapBiomeExpr(init);
    if (
      unwrappedInit?.kind === 'JS_IDENTIFIER_EXPRESSION' &&
      unwrappedInit.name &&
      isLockDerivedBinding(model.binding(unwrappedInit.name), model, depth + 1)
    ) {
      return true;
    }
  }

  for (const write of binding.allWrites()) {
    const writeNode = write.syntax();
    const parent = writeNode.parent;
    if (
      parent?.kind === 'JS_ASSIGNMENT_EXPRESSION' &&
      parent.operatorToken === '='
    ) {
      if (getLockServiceGetterMethod(parent.right, model) !== null) {
        return true;
      }
      const unwrappedRight = unwrapBiomeExpr(parent.right);
      if (
        unwrappedRight?.kind === 'JS_IDENTIFIER_EXPRESSION' &&
        unwrappedRight.name &&
        isLockDerivedBinding(
          model.binding(unwrappedRight.name),
          model,
          depth + 1,
        )
      ) {
        return true;
      }
    }
  }

  return false;
}

interface LockTarget {
  readonly name: string;
  readonly binding: Binding | undefined;
}

function isConstBiomeBinding(binding: Binding | undefined): boolean {
  if (!binding) return false;
  const syntax = binding.syntax();
  if (syntax.parent?.kind !== 'JS_VARIABLE_DECLARATOR') return false;
  const list = syntax.parent.parent;
  const decl = list?.parent;
  return decl?.kind === 'JS_VARIABLE_DECLARATION' && decl.kindToken === 'const';
}

function resolveCanonicalLockTarget(
  binding: Binding | undefined,
  name: string,
  model: SemanticModel,
  depth = 0,
): LockTarget {
  if (depth >= MAX_ALIAS_DEPTH || !binding || !isConstBiomeBinding(binding)) {
    return { name, binding };
  }
  const syntax = binding.syntax();
  if (syntax.parent?.kind === 'JS_VARIABLE_DECLARATOR') {
    const init = unwrapBiomeExpr(syntax.parent.initializer?.expression);
    if (init?.kind === 'JS_IDENTIFIER_EXPRESSION' && init.name?.valueToken) {
      const nextBinding = model.binding(init.name);
      if (isConstBiomeBinding(nextBinding)) {
        return resolveCanonicalLockTarget(
          nextBinding,
          init.name.valueToken,
          model,
          depth + 1,
        );
      }
    }
  }
  return { name, binding };
}

function matchesIdentifierBinding(
  expr: AnyJsAstNode | undefined,
  targetName: string,
  targetBinding: Binding | undefined,
  model: SemanticModel,
): boolean {
  const unwrapped = unwrapBiomeExpr(expr);
  if (
    unwrapped?.kind !== 'JS_IDENTIFIER_EXPRESSION' ||
    !unwrapped.name ||
    unwrapped.name.valueToken !== targetName
  ) {
    return false;
  }
  if (!targetBinding) return true;
  return isSameBiomeBinding(model.binding(unwrapped.name), targetBinding);
}

function matchesLockTarget(
  expr: AnyJsAstNode | undefined,
  lockTarget: LockTarget,
  model: SemanticModel,
): boolean {
  const unwrapped = unwrapBiomeExpr(expr);
  if (
    unwrapped?.kind !== 'JS_IDENTIFIER_EXPRESSION' ||
    !unwrapped.name?.valueToken
  ) {
    return false;
  }
  const candidate = resolveCanonicalLockTarget(
    model.binding(unwrapped.name),
    unwrapped.name.valueToken,
    model,
  );
  if (lockTarget.binding && candidate.binding) {
    return isSameBiomeBinding(candidate.binding, lockTarget.binding);
  }
  return candidate.name === lockTarget.name;
}

function finallyReleasesLock(
  finallyBody: AnyJsAstNode | undefined,
  lockTarget: LockTarget,
  model: SemanticModel,
): boolean {
  if (!finallyBody) return false;
  let released = false;
  walkBiomeAst(finallyBody, (current) => {
    if (released) return false;
    if (FUNCTION_KINDS.has(current)) return false;
    if (current.kind === 'JS_CALL_EXPRESSION') {
      const callee = unwrapBiomeExpr(current.callee);
      if (
        (callee?.kind === 'JS_STATIC_MEMBER_EXPRESSION' ||
          callee?.kind === 'JS_COMPUTED_MEMBER_EXPRESSION') &&
        getMemberPropertyName(callee) === LOCK_RELEASE_METHOD &&
        matchesLockTarget(callee.object, lockTarget, model)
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
  stmt: AnyJsAstNode | undefined,
  lockTarget: LockTarget,
  model: SemanticModel,
): boolean {
  if (stmt?.kind !== 'JS_TRY_FINALLY_STATEMENT') return false;
  return finallyReleasesLock(stmt.finallyClause?.body, lockTarget, model);
}

function getFirstNonEmptyStatement(
  stmt: AnyJsAstNode | undefined,
): AnyJsAstNode | undefined {
  if (!stmt) return undefined;
  if (stmt.kind === 'JS_BLOCK_STATEMENT') {
    for (const item of stmt.statements) {
      if (item.kind !== 'JS_EMPTY_STATEMENT') {
        return item;
      }
    }
    return undefined;
  }
  return stmt.kind === 'JS_EMPTY_STATEMENT' ? undefined : stmt;
}

function statementAlwaysExits(stmt: AnyJsAstNode | undefined): boolean {
  if (!stmt) return false;
  if (EXIT_STATEMENT_KINDS.has(stmt)) return true;
  if (stmt.kind === 'JS_BLOCK_STATEMENT') {
    const items = [...stmt.statements];
    for (let i = items.length - 1; i >= 0; i--) {
      const item = items[i];
      if (!item || item.kind === 'JS_EMPTY_STATEMENT') continue;
      return statementAlwaysExits(item);
    }
  }
  return false;
}

function classifyBooleanCondition(
  test: AnyJsAstNode | undefined,
  matchesTarget: (expr: AnyJsAstNode | undefined) => boolean,
  allowShortCircuit = false,
): 'positive' | 'negated' | null {
  const unwrapped = unwrapBiomeExpr(test);
  if (!unwrapped) return null;

  if (matchesTarget(unwrapped)) return 'positive';

  if (
    unwrapped.kind === 'JS_UNARY_EXPRESSION' &&
    unwrapped.operatorToken === '!' &&
    matchesTarget(unwrapBiomeExpr(unwrapped.argument))
  ) {
    return 'negated';
  }

  if (
    unwrapped.kind === 'JS_BINARY_EXPRESSION' &&
    (unwrapped.operatorToken === '===' ||
      unwrapped.operatorToken === '==' ||
      unwrapped.operatorToken === '!==' ||
      unwrapped.operatorToken === '!=')
  ) {
    const left = unwrapBiomeExpr(unwrapped.left);
    const right = unwrapBiomeExpr(unwrapped.right);
    const checkBool = (
      candidate: AnyJsAstNode | undefined,
      literal: AnyJsAstNode | undefined,
    ): 'positive' | 'negated' | null => {
      if (
        !matchesTarget(candidate) ||
        literal?.kind !== 'JS_BOOLEAN_LITERAL_EXPRESSION' ||
        (literal.valueToken !== 'true' && literal.valueToken !== 'false')
      ) {
        return null;
      }
      const litVal = literal.valueToken === 'true';
      const isEq =
        unwrapped.operatorToken === '===' || unwrapped.operatorToken === '==';
      const expectTrue = isEq ? litVal : !litVal;
      return expectTrue ? 'positive' : 'negated';
    };
    return checkBool(left, right) ?? checkBool(right, left);
  }

  if (allowShortCircuit && unwrapped.kind === 'JS_LOGICAL_EXPRESSION') {
    const rhsKind = classifyBooleanCondition(
      unwrapped.right,
      matchesTarget,
      true,
    );
    if (unwrapped.operatorToken === '&&' && rhsKind === 'positive') {
      return 'positive';
    }
    if (unwrapped.operatorToken === '||' && rhsKind === 'negated') {
      return 'negated';
    }
  }

  return null;
}

function isProtectedByIfStatement(
  ifStmt: JsIfStatement,
  nextAfterIf: AnyJsAstNode | undefined,
  condKind: 'positive' | 'negated',
  lockTarget: LockTarget,
  model: SemanticModel,
): boolean {
  if (condKind === 'positive') {
    const firstCons = getFirstNonEmptyStatement(ifStmt.consequent);
    return isTryFinallyReleasingLock(firstCons, lockTarget, model);
  }

  if (
    statementAlwaysExits(ifStmt.consequent) &&
    isTryFinallyReleasingLock(nextAfterIf, lockTarget, model)
  ) {
    return true;
  }
  const alternate = ifStmt.elseClause?.alternate;
  if (alternate) {
    const firstAlt = getFirstNonEmptyStatement(alternate);
    if (isTryFinallyReleasingLock(firstAlt, lockTarget, model)) {
      return true;
    }
  }
  return false;
}

function functionReturnsLock(
  fnNode: AnyJsAstNode | undefined,
  lockTarget: LockTarget,
  model: SemanticModel,
): boolean {
  if (!fnNode) return false;
  let returnsLock = false;
  for (const child of fnNode.children()) {
    walkBiomeAst(child, (current) => {
      if (returnsLock) return false;
      if (FUNCTION_KINDS.has(current)) return false;
      if (
        current.kind === 'JS_RETURN_STATEMENT' &&
        matchesLockTarget(current.argument, lockTarget, model)
      ) {
        returnsLock = true;
        return false;
      }
      return undefined;
    });
    if (returnsLock) return true;
  }
  return false;
}

interface LockAcquireInfo {
  readonly node: JsCallExpression;
  readonly acquireMethod: string;
  readonly directGetter: string | null;
  readonly lockName: string | null;
  readonly lockTarget: LockTarget | null;
}

function inspectLockAcquireCall(
  node: JsCallExpression,
  model: SemanticModel,
): LockAcquireInfo | null {
  const callee = unwrapBiomeExpr(node.callee);
  if (
    callee?.kind !== 'JS_STATIC_MEMBER_EXPRESSION' &&
    callee?.kind !== 'JS_COMPUTED_MEMBER_EXPRESSION'
  ) {
    return null;
  }

  const acquireMethod = getMemberPropertyName(callee);
  if (acquireMethod === null || !LOCK_ACQUIRE_METHOD_SET.has(acquireMethod)) {
    return null;
  }

  const receiver = unwrapBiomeExpr(callee.object);
  if (!receiver) return null;

  const directGetter = getLockServiceGetterMethod(receiver, model);
  if (directGetter !== null) {
    return {
      node,
      acquireMethod,
      directGetter,
      lockName: null,
      lockTarget: null,
    };
  }

  if (
    receiver.kind !== 'JS_IDENTIFIER_EXPRESSION' ||
    !receiver.name?.valueToken
  ) {
    return null;
  }
  const lockName = receiver.name.valueToken;
  const lockBinding = model.binding(receiver.name);
  if (!isLockDerivedBinding(lockBinding, model)) {
    return null;
  }

  return {
    node,
    acquireMethod,
    directGetter: null,
    lockName,
    lockTarget: resolveCanonicalLockTarget(lockBinding, lockName, model),
  };
}

interface WalkContext {
  readonly enclosingFunction: AnyJsAstNode | undefined;
  readonly enclosingTryFinallies: readonly JsTryFinallyStatement[];
}

export function createRequireLockReleaseRule(severity: 'warning' | 'error') {
  return defineRule({
    query: ast('JS_MODULE', 'JS_SCRIPT', { semantic: true }),
    run(root, context) {
      const model = context.model;

      const reportAcquire = (info: LockAcquireInfo): void => {
        if (info.directGetter !== null) {
          reportBiomeDiagnostic(
            'require-lock-release',
            info.node,
            severity,
            `Avoid calling '${info.acquireMethod}()' directly on '${LOCK_SERVICE_NAME}.${info.directGetter}()' without storing the Lock reference. Assign it to a variable and release it in a 'try ... finally { lock.${LOCK_RELEASE_METHOD}(); }' block.`,
          );
          return;
        }
        if (info.lockName !== null) {
          reportBiomeDiagnostic(
            'require-lock-release',
            info.node,
            severity,
            `Lock acquired via '${info.lockName}.${info.acquireMethod}()' must be released with '${info.lockName}.${LOCK_RELEASE_METHOD}()' in an immediately protected 'try ... finally' block so exceptions do not leave the lock held.`,
          );
        }
      };

      const isProtectedByContext = (
        info: LockAcquireInfo,
        ctx: WalkContext,
      ): boolean => {
        if (info.directGetter !== null || info.lockTarget === null) {
          return false;
        }
        for (const tryFinally of ctx.enclosingTryFinallies) {
          if (isTryFinallyReleasingLock(tryFinally, info.lockTarget, model)) {
            return true;
          }
        }
        if (
          functionReturnsLock(ctx.enclosingFunction, info.lockTarget, model)
        ) {
          return true;
        }
        return false;
      };

      const visitNode = (
        node: AnyJsAstNode | undefined,
        ctx: WalkContext,
        skipAcquireNode?: JsCallExpression,
      ): void => {
        if (!node) return;

        if (FUNCTION_KINDS.has(node)) {
          const fnCtx: WalkContext = {
            enclosingFunction: node,
            enclosingTryFinallies: [],
          };
          for (const child of node.children()) {
            if (child.kind === 'JS_COMPUTED_MEMBER_NAME') {
              visitNode(child, ctx, skipAcquireNode);
            } else {
              visitNode(child, fnCtx);
            }
          }
          return;
        }

        if (
          node.kind === 'JS_STATEMENT_LIST' ||
          node.kind === 'JS_MODULE_ITEM_LIST'
        ) {
          visitStatementList([...node.children()], ctx);
          return;
        }

        if (node.kind === 'JS_TRY_FINALLY_STATEMENT') {
          const tryCtx: WalkContext = {
            enclosingFunction: ctx.enclosingFunction,
            enclosingTryFinallies: [...ctx.enclosingTryFinallies, node],
          };
          visitNode(node.body, tryCtx);
          visitNode(node.catchClause, tryCtx);
          visitNode(node.finallyClause, ctx);
          return;
        }

        if (node.kind === 'JS_CALL_EXPRESSION') {
          if (!skipAcquireNode || !isSameBiomeNode(node, skipAcquireNode)) {
            const info = inspectLockAcquireCall(node, model);
            if (info && !isProtectedByContext(info, ctx)) {
              reportAcquire(info);
            }
          }
        }

        for (const child of node.children()) {
          visitNode(child, ctx, skipAcquireNode);
        }
      };

      const getNonEmptyAt = (
        items: readonly AnyJsAstNode[],
        fromIndex: number,
      ): { node: AnyJsAstNode; index: number } | undefined => {
        for (let i = fromIndex; i < items.length; i++) {
          const item = items[i];
          if (item && item.kind !== 'JS_EMPTY_STATEMENT') {
            return { node: item, index: i };
          }
        }
        return undefined;
      };

      const visitStatementList = (
        items: readonly AnyJsAstNode[],
        ctx: WalkContext,
      ): void => {
        for (let i = 0; i < items.length; i++) {
          const stmt = items[i];
          if (!stmt || stmt.kind === 'JS_EMPTY_STATEMENT') continue;
          const nextEntry = getNonEmptyAt(items, i + 1);
          const nextStmt = nextEntry?.node;
          const nextAfterNextStmt = nextEntry
            ? getNonEmptyAt(items, nextEntry.index + 1)?.node
            : undefined;

          // OK-1: `lock.waitLock(10000); try { ... } finally { lock.releaseLock(); }`
          if (stmt.kind === 'JS_EXPRESSION_STATEMENT') {
            const expr = unwrapBiomeExpr(stmt.expression);
            if (expr?.kind === 'JS_CALL_EXPRESSION') {
              const info = inspectLockAcquireCall(expr, model);
              if (
                info &&
                info.directGetter === null &&
                info.lockTarget !== null &&
                (isProtectedByContext(info, ctx) ||
                  isTryFinallyReleasingLock(nextStmt, info.lockTarget, model))
              ) {
                visitNode(stmt, ctx, expr);
                continue;
              }
            }
          }

          // OK-2 / OK-3 (tryLock only; waitLock returns void):
          //   `if (!lock.tryLock(10000)) return; try ... finally`
          //   `if (lock.tryLock(10000)) { try ... finally }`
          //   `if (ready && lock.tryLock(10000)) { try ... finally }`
          if (stmt.kind === 'JS_IF_STATEMENT') {
            let matchedCall: JsCallExpression | undefined;
            const condKind = classifyBooleanCondition(
              stmt.test,
              (expr) => {
                if (expr?.kind !== 'JS_CALL_EXPRESSION') return false;
                const info = inspectLockAcquireCall(expr, model);
                if (
                  !info ||
                  info.directGetter !== null ||
                  info.lockTarget === null ||
                  info.acquireMethod !== 'tryLock'
                ) {
                  return false;
                }
                matchedCall = expr;
                return true;
              },
              true,
            );
            if (condKind && matchedCall) {
              const info = inspectLockAcquireCall(matchedCall, model);
              if (
                info &&
                info.lockTarget !== null &&
                (isProtectedByContext(info, ctx) ||
                  isProtectedByIfStatement(
                    stmt,
                    nextStmt,
                    condKind,
                    info.lockTarget,
                    model,
                  ))
              ) {
                visitNode(stmt.test, ctx, matchedCall);
                visitNode(stmt.consequent, ctx);
                visitNode(stmt.elseClause, ctx);
                continue;
              }
            }
          }

          // OK-1 / OK-2 / OK-3 via boolean variable: `const ok = lock.tryLock(10000);`
          if (stmt.kind === 'JS_VARIABLE_STATEMENT') {
            const declarators = stmt.declaration?.declarators;
            if (declarators && declarators.length === 1) {
              const decl = declarators[0];
              const id = decl?.id;
              const initExpr = unwrapBiomeExpr(decl?.initializer?.expression);
              if (
                id?.kind === 'JS_IDENTIFIER_BINDING' &&
                id.nameToken &&
                initExpr?.kind === 'JS_CALL_EXPRESSION'
              ) {
                const info = inspectLockAcquireCall(initExpr, model);
                if (
                  info &&
                  info.directGetter === null &&
                  info.lockTarget !== null
                ) {
                  const okName = id.nameToken;
                  const okBinding = model.asBinding(id);
                  let isProtected = isProtectedByContext(info, ctx);
                  if (
                    !isProtected &&
                    isTryFinallyReleasingLock(nextStmt, info.lockTarget, model)
                  ) {
                    isProtected = true;
                  }
                  if (
                    !isProtected &&
                    info.acquireMethod === 'tryLock' &&
                    nextStmt?.kind === 'JS_IF_STATEMENT'
                  ) {
                    const condKind = classifyBooleanCondition(
                      nextStmt.test,
                      (expr) =>
                        matchesIdentifierBinding(
                          expr,
                          okName,
                          okBinding,
                          model,
                        ),
                      false,
                    );
                    if (
                      condKind &&
                      isProtectedByIfStatement(
                        nextStmt,
                        nextAfterNextStmt,
                        condKind,
                        info.lockTarget,
                        model,
                      )
                    ) {
                      isProtected = true;
                    }
                  }
                  if (isProtected) {
                    visitNode(stmt, ctx, initExpr);
                    continue;
                  }
                }
              }
            }
          }

          visitNode(stmt, ctx);
        }
      };

      const rootCtx: WalkContext = {
        enclosingFunction: undefined,
        enclosingTryFinallies: [],
      };
      const items =
        root.kind === 'JS_MODULE' ? [...root.items] : [...root.statements];
      visitStatementList(items, rootCtx);
    },
  });
}
