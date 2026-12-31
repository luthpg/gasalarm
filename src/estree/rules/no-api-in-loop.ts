import {
  ARRAY_ITERATION_METHOD_SET,
  getCrossSheetLoopSuggestion,
  LOOP_SENSITIVE_API_MAP,
  type LoopSensitiveApiSpec,
} from '../../spec.js';
import {
  collectTopLevelFunctions,
  getMemberPropertyName,
  isShadowedByNonTopLevel,
  resolveScopeVariable,
  walkAst,
  walkFunctionExecutableParts,
} from '../helpers.js';
import type {
  AstNode,
  RuleContext,
  RuleModule,
  ScopeVariable,
} from '../types.js';

const DEFAULT_ADDITIONAL_SUGGESTION =
  'Batch or hoist this call outside the loop to reduce GAS quota and latency overhead.';

const MAX_HELPER_DEPTH = 3;
const MAX_BINDING_DEPTH = 4;

const LOOP_STATEMENT_TYPES = new Set([
  'ForStatement',
  'ForInStatement',
  'ForOfStatement',
  'WhileStatement',
  'DoWhileStatement',
]);

const FUNCTION_NODE_TYPES = new Set([
  'ArrowFunctionExpression',
  'FunctionExpression',
  'FunctionDeclaration',
]);

const ARRAY_COLLECTION_PASSTHROUGH_METHODS = new Set([
  'filter',
  'slice',
  'concat',
  'reverse',
  'sort',
  'toReversed',
  'toSorted',
  'toSpliced',
]);

const ELEMENT_FIRST_PARAM_METHODS = new Set([
  'forEach',
  'map',
  'filter',
  'find',
  'findIndex',
  'some',
  'every',
  'flatMap',
]);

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

function getArrayIterationCall(
  fnNode: AstNode,
): { callNode: AstNode; method: string } | null {
  const parent = fnNode.parent;
  if (parent?.type !== 'CallExpression') return null;
  const callee = unwrapExpr(parent.callee as AstNode | undefined);
  if (callee?.type !== 'MemberExpression' || callee.computed) return null;
  const prop = callee.property as AstNode | undefined;
  if (
    prop?.type === 'Identifier' &&
    typeof prop.name === 'string' &&
    ARRAY_ITERATION_METHOD_SET.has(prop.name)
  ) {
    return { callNode: parent, method: prop.name };
  }
  return null;
}

interface InnermostLoopContext {
  readonly kind: 'statement' | 'callback';
  readonly loopNode: AstNode;
  readonly callbackFn?: AstNode;
  readonly callbackMethod?: string;
}

function getInnermostLoopContext(node: AstNode): InnermostLoopContext | null {
  let current = node.parent;
  while (current) {
    if (LOOP_STATEMENT_TYPES.has(current.type)) {
      return { kind: 'statement', loopNode: current };
    }
    if (FUNCTION_NODE_TYPES.has(current.type)) {
      const iterCall = getArrayIterationCall(current);
      if (iterCall) {
        return {
          kind: 'callback',
          loopNode: iterCall.callNode,
          callbackFn: current,
          callbackMethod: iterCall.method,
        };
      }
      return null;
    }
    current = current.parent;
  }
  return null;
}

function isGetSheetsCollectionExpr(
  expr: AstNode | undefined,
  context: RuleContext,
  depth = 0,
): boolean {
  if (!expr || depth > MAX_BINDING_DEPTH) return false;
  const unwrapped = unwrapExpr(expr);
  if (!unwrapped) return false;

  if (unwrapped.type === 'CallExpression') {
    const callee = unwrapExpr(unwrapped.callee as AstNode | undefined);
    if (callee?.type === 'MemberExpression') {
      const propName = getMemberPropertyName(callee);
      if (propName === 'getSheets') {
        return true;
      }
      if (
        propName !== null &&
        ARRAY_COLLECTION_PASSTHROUGH_METHODS.has(propName)
      ) {
        return isGetSheetsCollectionExpr(
          callee.object as AstNode | undefined,
          context,
          depth + 1,
        );
      }
    }
    return false;
  }

  if (unwrapped.type === 'Identifier' && typeof unwrapped.name === 'string') {
    const scopeVar = resolveScopeVariable(context, unwrapped, unwrapped.name);
    if (!scopeVar?.defs) return false;
    for (const def of scopeVar.defs) {
      if (def.node?.type === 'VariableDeclarator') {
        const init = def.node.init as AstNode | undefined;
        if (init && isGetSheetsCollectionExpr(init, context, depth + 1)) {
          return true;
        }
      }
    }
  }
  return false;
}

function getCrossSheetLoopInfo(
  loopCtx: InnermostLoopContext,
  context: RuleContext,
): {
  readonly isGetSheetsLoop: boolean;
  readonly elementVar: ScopeVariable | null;
  readonly elementName: string | null;
} {
  if (loopCtx.kind === 'statement') {
    if (loopCtx.loopNode.type === 'ForOfStatement') {
      const right = loopCtx.loopNode.right as AstNode | undefined;
      if (!isGetSheetsCollectionExpr(right, context)) {
        return { isGetSheetsLoop: false, elementVar: null, elementName: null };
      }
      const left = loopCtx.loopNode.left as AstNode | undefined;
      let idNode: AstNode | undefined;
      if (left?.type === 'VariableDeclaration') {
        const decls = left.declarations as AstNode[] | undefined;
        idNode = decls?.[0]?.id as AstNode | undefined;
      } else if (left?.type === 'Identifier') {
        idNode = left;
      }
      if (idNode?.type === 'Identifier' && typeof idNode.name === 'string') {
        return {
          isGetSheetsLoop: true,
          elementVar: resolveScopeVariable(context, idNode, idNode.name),
          elementName: idNode.name,
        };
      }
      return { isGetSheetsLoop: true, elementVar: null, elementName: null };
    }
    return { isGetSheetsLoop: false, elementVar: null, elementName: null };
  }

  // Callback loop: check callee.object of the array iteration call
  const callee = unwrapExpr(loopCtx.loopNode.callee as AstNode | undefined);
  if (callee?.type !== 'MemberExpression') {
    return { isGetSheetsLoop: false, elementVar: null, elementName: null };
  }
  if (
    !isGetSheetsCollectionExpr(callee.object as AstNode | undefined, context)
  ) {
    return { isGetSheetsLoop: false, elementVar: null, elementName: null };
  }

  const params = loopCtx.callbackFn?.params as AstNode[] | undefined;
  const method = loopCtx.callbackMethod ?? '';
  const paramIndex = ELEMENT_FIRST_PARAM_METHODS.has(method)
    ? 0
    : method === 'reduce' || method === 'reduceRight'
      ? 1
      : -1;
  const rawParam = paramIndex >= 0 ? params?.[paramIndex] : undefined;
  const paramId =
    rawParam?.type === 'AssignmentPattern'
      ? (rawParam.left as AstNode | undefined)
      : rawParam;
  if (paramId?.type === 'Identifier' && typeof paramId.name === 'string') {
    return {
      isGetSheetsLoop: true,
      elementVar: resolveScopeVariable(context, paramId, paramId.name),
      elementName: paramId.name,
    };
  }
  return { isGetSheetsLoop: true, elementVar: null, elementName: null };
}

function isConstantLiteralExpr(expr: AstNode | undefined): boolean {
  const unwrapped = unwrapExpr(expr);
  if (!unwrapped) return false;
  if (unwrapped.type === 'Literal') return true;
  if (
    unwrapped.type === 'UnaryExpression' &&
    (unwrapped.operator === '-' || unwrapped.operator === '+')
  ) {
    const arg = unwrapExpr(unwrapped.argument as AstNode | undefined);
    return arg?.type === 'Literal';
  }
  return false;
}

function isDerivedFromCrossSheetLoop(
  expr: AstNode | undefined,
  loopInfo: {
    readonly isGetSheetsLoop: boolean;
    readonly elementVar: ScopeVariable | null;
    readonly elementName: string | null;
  },
  context: RuleContext,
  depth = 0,
): boolean {
  if (!expr || depth > MAX_BINDING_DEPTH) return false;
  const unwrapped = unwrapExpr(expr);
  if (!unwrapped) return false;

  // Indexed access into a getSheets() collection inside a classic for-loop: sheets[i].getRange(...)
  if (unwrapped.type === 'MemberExpression') {
    if (
      unwrapped.computed &&
      !isConstantLiteralExpr(unwrapped.property as AstNode | undefined) &&
      isGetSheetsCollectionExpr(
        unwrapped.object as AstNode | undefined,
        context,
        depth + 1,
      )
    ) {
      return true;
    }
    return isDerivedFromCrossSheetLoop(
      unwrapped.object as AstNode | undefined,
      loopInfo,
      context,
      depth + 1,
    );
  }

  if (unwrapped.type === 'CallExpression') {
    const callee = unwrapExpr(unwrapped.callee as AstNode | undefined);
    if (callee?.type === 'MemberExpression') {
      const propName = getMemberPropertyName(callee);
      const firstArg = Array.isArray(unwrapped.arguments)
        ? (unwrapped.arguments[0] as AstNode | undefined)
        : undefined;
      if (
        (propName === 'pop' ||
          propName === 'shift' ||
          (propName === 'at' &&
            firstArg !== undefined &&
            !isConstantLiteralExpr(firstArg))) &&
        isGetSheetsCollectionExpr(
          callee.object as AstNode | undefined,
          context,
          depth + 1,
        )
      ) {
        return true;
      }
      return isDerivedFromCrossSheetLoop(
        callee.object as AstNode | undefined,
        loopInfo,
        context,
        depth + 1,
      );
    }
    return false;
  }

  if (unwrapped.type === 'Identifier' && typeof unwrapped.name === 'string') {
    const scopeVar = resolveScopeVariable(context, unwrapped, unwrapped.name);
    if (loopInfo.isGetSheetsLoop) {
      if (loopInfo.elementVar && scopeVar === loopInfo.elementVar) {
        return true;
      }
      if (!loopInfo.elementVar && loopInfo.elementName === unwrapped.name) {
        return true;
      }
    }
    if (scopeVar?.defs) {
      for (const def of scopeVar.defs) {
        if (def.node?.type === 'VariableDeclarator') {
          const init = def.node.init as AstNode | undefined;
          if (
            init &&
            isDerivedFromCrossSheetLoop(init, loopInfo, context, depth + 1)
          ) {
            return true;
          }
        }
      }
    }
  }
  return false;
}

interface ResolvedApiMaps {
  readonly memberApiMap: ReadonlyMap<string, LoopSensitiveApiSpec>;
  readonly bareCallApiMap: ReadonlyMap<string, LoopSensitiveApiSpec>;
}

const EMPTY_API_MAP: ReadonlyMap<string, LoopSensitiveApiSpec> = new Map();

function resolveApiMaps(context: RuleContext): ResolvedApiMaps {
  const rawOption = context.options?.[0];
  if (!rawOption || typeof rawOption !== 'object') {
    return {
      memberApiMap: LOOP_SENSITIVE_API_MAP,
      bareCallApiMap: EMPTY_API_MAP,
    };
  }

  const allow =
    'allow' in rawOption && Array.isArray(rawOption.allow)
      ? rawOption.allow
      : undefined;
  const additionalCalls =
    'additionalCalls' in rawOption && Array.isArray(rawOption.additionalCalls)
      ? rawOption.additionalCalls
      : undefined;

  if (!allow && !additionalCalls) {
    return {
      memberApiMap: LOOP_SENSITIVE_API_MAP,
      bareCallApiMap: EMPTY_API_MAP,
    };
  }

  const memberApiMap = new Map<string, LoopSensitiveApiSpec>(
    LOOP_SENSITIVE_API_MAP,
  );
  const bareCallApiMap = new Map<string, LoopSensitiveApiSpec>();

  if (additionalCalls) {
    for (const entry of additionalCalls) {
      if (typeof entry === 'string' && entry.length > 0) {
        const spec: LoopSensitiveApiSpec = {
          method: entry,
          suggestion: DEFAULT_ADDITIONAL_SUGGESTION,
        };
        memberApiMap.set(entry, spec);
        bareCallApiMap.set(entry, spec);
      } else if (
        entry &&
        typeof entry === 'object' &&
        'name' in entry &&
        typeof entry.name === 'string' &&
        entry.name.length > 0
      ) {
        const suggestion =
          'suggestion' in entry && typeof entry.suggestion === 'string'
            ? entry.suggestion
            : DEFAULT_ADDITIONAL_SUGGESTION;
        const spec: LoopSensitiveApiSpec = {
          method: entry.name,
          suggestion,
        };
        memberApiMap.set(entry.name, spec);
        bareCallApiMap.set(entry.name, spec);
      }
    }
  }

  if (allow) {
    for (const name of allow) {
      if (typeof name === 'string') {
        memberApiMap.delete(name);
        bareCallApiMap.delete(name);
      }
    }
  }

  return { memberApiMap, bareCallApiMap };
}

function matchDirectApiSpec(
  node: AstNode,
  maps: ResolvedApiMaps,
): { spec: LoopSensitiveApiSpec; receiver: AstNode | undefined } | null {
  const callee = unwrapExpr(node.callee as AstNode | undefined);
  if (callee?.type === 'MemberExpression' && !callee.computed) {
    const prop = callee.property as AstNode | undefined;
    if (prop?.type === 'Identifier' && typeof prop.name === 'string') {
      const spec = maps.memberApiMap.get(prop.name);
      if (spec) {
        return { spec, receiver: callee.object as AstNode | undefined };
      }
    }
  } else if (callee?.type === 'Identifier' && typeof callee.name === 'string') {
    const spec = maps.bareCallApiMap.get(callee.name);
    if (spec) {
      return { spec, receiver: undefined };
    }
  }
  return null;
}

interface HelperApiFinding {
  readonly spec: LoopSensitiveApiSpec;
  readonly usesParam: boolean;
}

function findHelperLoopSensitiveApi(
  helperName: string,
  topLevelFunctions: ReadonlyMap<string, AstNode>,
  maps: ResolvedApiMaps,
  context: RuleContext,
  depth: number,
  visited: Set<string>,
): HelperApiFinding | null {
  if (depth > MAX_HELPER_DEPTH || visited.has(helperName)) {
    return null;
  }
  const fnNode = topLevelFunctions.get(helperName);
  if (!fnNode) return null;

  const nextVisited = new Set(visited);
  nextVisited.add(helperName);

  const hasParams = Array.isArray(fnNode.params) && fnNode.params.length > 0;
  let directSpec: LoopSensitiveApiSpec | null = null;
  const nestedHelperNames: string[] = [];

  const visitHelperNode = (current: AstNode): boolean | undefined => {
    if (current !== fnNode && FUNCTION_NODE_TYPES.has(current.type)) {
      return false;
    }
    if (
      (current.type === 'PropertyDefinition' ||
        current.type === 'AccessorProperty') &&
      !current.static
    ) {
      if (current.computed) {
        walkAst(current.key as AstNode | undefined, visitHelperNode);
      }
      return false;
    }
    // Skip loops inside the helper itself so we do not double-report calls
    // already flagged directly inside the helper's own loop.
    if (LOOP_STATEMENT_TYPES.has(current.type)) {
      return false;
    }
    if (current.type === 'CallExpression') {
      const directMatch = matchDirectApiSpec(current, maps);
      if (directMatch && !directSpec) {
        directSpec = directMatch.spec;
        return false;
      }
      const callee = unwrapExpr(current.callee as AstNode | undefined);
      if (
        callee?.type === 'Identifier' &&
        typeof callee.name === 'string' &&
        topLevelFunctions.has(callee.name) &&
        !isShadowedByNonTopLevel(context, callee, callee.name)
      ) {
        nestedHelperNames.push(callee.name);
      }
    }
    return undefined;
  };

  walkFunctionExecutableParts(fnNode, visitHelperNode);

  if (directSpec) {
    return { spec: directSpec, usesParam: hasParams };
  }

  for (const nestedName of nestedHelperNames) {
    const nestedFinding = findHelperLoopSensitiveApi(
      nestedName,
      topLevelFunctions,
      maps,
      context,
      depth + 1,
      nextVisited,
    );
    if (nestedFinding) {
      return {
        spec: nestedFinding.spec,
        usesParam: hasParams || nestedFinding.usesParam,
      };
    }
  }

  return null;
}

export const noApiInLoop: RuleModule = {
  meta: {
    type: 'suggestion',
    docs: {
      description:
        'Disallow slow single-cell/single-row GAS API calls inside loops',
      recommended: true,
    },
    schema: [
      {
        type: 'object',
        properties: {
          allow: {
            type: 'array',
            items: { type: 'string' },
            uniqueItems: true,
          },
          additionalCalls: {
            type: 'array',
            items: {
              oneOf: [
                { type: 'string' },
                {
                  type: 'object',
                  properties: {
                    name: { type: 'string' },
                    suggestion: { type: 'string' },
                  },
                  required: ['name'],
                  additionalProperties: false,
                },
              ],
            },
          },
        },
        additionalProperties: false,
      },
    ],
    messages: {
      apiInLoop:
        "Avoid calling '{{method}}()' inside a loop (causes severe GAS quota/latency overhead). {{suggestion}}",
      indirectApiInLoop:
        "Avoid calling '{{helper}}()' inside a loop because it calls '{{method}}()' (causes severe GAS quota/latency overhead). {{suggestion}}",
    },
  },
  create(context) {
    const maps = resolveApiMaps(context);
    let topLevelFunctions: Map<string, AstNode> = new Map();
    const helperCache = new Map<string, HelperApiFinding | null>();

    const getHelperFinding = (name: string): HelperApiFinding | null => {
      if (helperCache.has(name)) {
        return helperCache.get(name) ?? null;
      }
      const finding = findHelperLoopSensitiveApi(
        name,
        topLevelFunctions,
        maps,
        context,
        1,
        new Set<string>(),
      );
      helperCache.set(name, finding);
      return finding;
    };

    return {
      Program(node) {
        topLevelFunctions = collectTopLevelFunctions(node);
        helperCache.clear();
      },
      CallExpression(node) {
        const directMatch = matchDirectApiSpec(node, maps);
        if (directMatch) {
          const loopCtx = getInnermostLoopContext(node);
          if (!loopCtx) return;

          const loopInfo = getCrossSheetLoopInfo(loopCtx, context);
          const isCrossSheet =
            directMatch.receiver !== undefined &&
            isDerivedFromCrossSheetLoop(
              directMatch.receiver,
              loopInfo,
              context,
            );
          const suggestion = isCrossSheet
            ? getCrossSheetLoopSuggestion(directMatch.spec.method)
            : directMatch.spec.suggestion;

          context.report({
            node,
            messageId: 'apiInLoop',
            data: {
              method: directMatch.spec.method,
              suggestion,
            },
          });
          return;
        }

        // Same-file top-level helper indirect call tracking
        const callee = unwrapExpr(node.callee as AstNode | undefined);
        if (
          callee?.type !== 'Identifier' ||
          typeof callee.name !== 'string' ||
          !topLevelFunctions.has(callee.name) ||
          isShadowedByNonTopLevel(context, callee, callee.name)
        ) {
          return;
        }

        const loopCtx = getInnermostLoopContext(node);
        if (!loopCtx) return;

        const helperFinding = getHelperFinding(callee.name);
        if (!helperFinding) return;

        const loopInfo = getCrossSheetLoopInfo(loopCtx, context);
        const args = Array.isArray(node.arguments)
          ? (node.arguments as AstNode[])
          : [];
        const hasCrossSheetArg =
          helperFinding.usesParam &&
          args.some((arg) =>
            isDerivedFromCrossSheetLoop(arg, loopInfo, context),
          );
        const suggestion = hasCrossSheetArg
          ? getCrossSheetLoopSuggestion(helperFinding.spec.method)
          : helperFinding.spec.suggestion;

        context.report({
          node,
          messageId: 'indirectApiInLoop',
          data: {
            helper: callee.name,
            method: helperFinding.spec.method,
            suggestion,
          },
        });
      },
    };
  },
};
