import {
  type AnyJsAstNode,
  ast,
  type Binding,
  defineRule,
  type JsCallExpression,
  nodeKinds,
  type SemanticModel,
} from '@biomejs/runtime/plugin';
import {
  ARRAY_ITERATION_METHOD_SET,
  getCrossSheetLoopSuggestion,
  LOOP_SENSITIVE_API_MAP,
  type LoopSensitiveApiSpec,
} from '../../spec.js';
import {
  type BiomeFunctionNode,
  collectTopLevelBiomeFunctions,
  isSameBiomeBinding,
  isShadowedByNonTopLevelBiome,
  unwrapBiomeExpr,
  walkBiomeAst,
  walkBiomeFunctionExecutableParts,
} from '../ast-helpers.js';
import { reportBiomeDiagnostic } from '../diagnostic.js';
import {
  getMemberPropertyName,
  skipParenthesizedParents,
  unwrapParenthesized,
} from '../helpers.js';

const MAX_HELPER_DEPTH = 3;
const MAX_BINDING_DEPTH = 4;

const LOOP_STATEMENT_KINDS = /* @__PURE__ */ nodeKinds(
  'JS_FOR_STATEMENT',
  'JS_FOR_IN_STATEMENT',
  'JS_FOR_OF_STATEMENT',
  'JS_WHILE_STATEMENT',
  'JS_DO_WHILE_STATEMENT',
);

const FUNCTION_KINDS = /* @__PURE__ */ nodeKinds(
  'JS_ARROW_FUNCTION_EXPRESSION',
  'JS_FUNCTION_EXPRESSION',
  'JS_FUNCTION_DECLARATION',
  'JS_FUNCTION_EXPORT_DEFAULT_DECLARATION',
);

const METHOD_OR_ACCESSOR_KINDS = /* @__PURE__ */ nodeKinds(
  'JS_METHOD_OBJECT_MEMBER',
  'JS_GETTER_OBJECT_MEMBER',
  'JS_SETTER_OBJECT_MEMBER',
  'JS_METHOD_CLASS_MEMBER',
  'JS_GETTER_CLASS_MEMBER',
  'JS_SETTER_CLASS_MEMBER',
  'JS_CONSTRUCTOR_CLASS_MEMBER',
);

const METHOD_NON_BODY_KINDS = /* @__PURE__ */ nodeKinds(
  'JS_COMPUTED_MEMBER_NAME',
  'JS_METHOD_MODIFIER_LIST',
  'JS_CONSTRUCTOR_MODIFIER_LIST',
);

const ARRAY_COLLECTION_PASSTHROUGH_METHODS = /* @__PURE__ */ new Set<string>([
  'filter',
  'slice',
  'concat',
  'reverse',
  'sort',
  'toReversed',
  'toSorted',
  'toSpliced',
]);

const ELEMENT_FIRST_PARAM_METHODS = /* @__PURE__ */ new Set<string>([
  'forEach',
  'map',
  'filter',
  'find',
  'findIndex',
  'some',
  'every',
  'flatMap',
]);

function getArrayIterationCall(
  fnNode: AnyJsAstNode,
): { callNode: JsCallExpression; method: string } | null {
  const argList = skipParenthesizedParents(fnNode);
  if (argList?.kind !== 'JS_CALL_ARGUMENT_LIST') return null;
  const callArgs = argList.parent;
  if (callArgs?.kind !== 'JS_CALL_ARGUMENTS') return null;
  const callExpr = callArgs.parent;
  if (callExpr?.kind !== 'JS_CALL_EXPRESSION') return null;
  const callee = unwrapParenthesized(callExpr.callee);
  if (callee?.kind !== 'JS_STATIC_MEMBER_EXPRESSION') return null;
  const member = callee.member;
  if (
    member?.kind === 'JS_NAME' &&
    member.valueToken !== undefined &&
    ARRAY_ITERATION_METHOD_SET.has(member.valueToken)
  ) {
    return { callNode: callExpr, method: member.valueToken };
  }
  return null;
}

interface InnermostLoopContext {
  readonly kind: 'statement' | 'callback';
  readonly loopNode: AnyJsAstNode;
  readonly callbackFn?: AnyJsAstNode;
  readonly callbackMethod?: string;
}

function getInnermostLoopContext(
  node: AnyJsAstNode,
): InnermostLoopContext | null {
  let prev: AnyJsAstNode = node;
  for (const ancestor of node.ancestors()) {
    if (LOOP_STATEMENT_KINDS.has(ancestor)) {
      return { kind: 'statement', loopNode: ancestor };
    }
    if (FUNCTION_KINDS.has(ancestor)) {
      const iterCall = getArrayIterationCall(ancestor);
      if (iterCall) {
        return {
          kind: 'callback',
          loopNode: iterCall.callNode,
          callbackFn: ancestor,
          callbackMethod: iterCall.method,
        };
      }
      return null;
    }
    if (METHOD_OR_ACCESSOR_KINDS.has(ancestor)) {
      if (METHOD_NON_BODY_KINDS.has(prev)) {
        prev = ancestor;
        continue;
      }
      return null;
    }
    prev = ancestor;
  }
  return null;
}

function isGetSheetsCollectionExpr(
  expr: AnyJsAstNode | undefined,
  model: SemanticModel,
  depth = 0,
): boolean {
  if (!expr || depth > MAX_BINDING_DEPTH) return false;
  const unwrapped = unwrapBiomeExpr(expr);
  if (!unwrapped) return false;

  if (unwrapped.kind === 'JS_CALL_EXPRESSION') {
    const callee = unwrapBiomeExpr(unwrapped.callee);
    if (
      callee?.kind === 'JS_STATIC_MEMBER_EXPRESSION' ||
      callee?.kind === 'JS_COMPUTED_MEMBER_EXPRESSION'
    ) {
      const propName = getMemberPropertyName(callee);
      if (propName === 'getSheets') {
        return true;
      }
      if (
        propName !== null &&
        ARRAY_COLLECTION_PASSTHROUGH_METHODS.has(propName)
      ) {
        return isGetSheetsCollectionExpr(callee.object, model, depth + 1);
      }
    }
    return false;
  }

  if (unwrapped.kind === 'JS_IDENTIFIER_EXPRESSION' && unwrapped.name) {
    const binding = model.binding(unwrapped.name);
    if (!binding) return false;
    const syntax = binding.syntax();
    if (syntax.parent?.kind === 'JS_VARIABLE_DECLARATOR') {
      const init = syntax.parent.initializer?.expression;
      if (init && isGetSheetsCollectionExpr(init, model, depth + 1)) {
        return true;
      }
    }
  }
  return false;
}

interface CrossSheetLoopInfo {
  readonly isGetSheetsLoop: boolean;
  readonly elementBinding: Binding | undefined;
  readonly elementName: string | undefined;
}

function getCrossSheetLoopInfo(
  loopCtx: InnermostLoopContext,
  model: SemanticModel,
): CrossSheetLoopInfo {
  if (loopCtx.kind === 'statement') {
    if (loopCtx.loopNode.kind === 'JS_FOR_OF_STATEMENT') {
      if (!isGetSheetsCollectionExpr(loopCtx.loopNode.expression, model)) {
        return {
          isGetSheetsLoop: false,
          elementBinding: undefined,
          elementName: undefined,
        };
      }
      const init = loopCtx.loopNode.initializer;
      if (init?.kind === 'JS_FOR_VARIABLE_DECLARATION') {
        const id = init.declarator?.id;
        if (id?.kind === 'JS_IDENTIFIER_BINDING' && id.nameToken) {
          return {
            isGetSheetsLoop: true,
            elementBinding: model.asBinding(id),
            elementName: id.nameToken,
          };
        }
      } else if (init?.kind === 'JS_IDENTIFIER_ASSIGNMENT' && init.nameToken) {
        return {
          isGetSheetsLoop: true,
          elementBinding: model.binding(init),
          elementName: init.nameToken,
        };
      }
      return {
        isGetSheetsLoop: true,
        elementBinding: undefined,
        elementName: undefined,
      };
    }
    return {
      isGetSheetsLoop: false,
      elementBinding: undefined,
      elementName: undefined,
    };
  }

  // Callback loop
  if (loopCtx.loopNode.kind !== 'JS_CALL_EXPRESSION') {
    return {
      isGetSheetsLoop: false,
      elementBinding: undefined,
      elementName: undefined,
    };
  }
  const callee = unwrapBiomeExpr(loopCtx.loopNode.callee);
  if (
    callee?.kind !== 'JS_STATIC_MEMBER_EXPRESSION' &&
    callee?.kind !== 'JS_COMPUTED_MEMBER_EXPRESSION'
  ) {
    return {
      isGetSheetsLoop: false,
      elementBinding: undefined,
      elementName: undefined,
    };
  }
  if (!isGetSheetsCollectionExpr(callee.object, model)) {
    return {
      isGetSheetsLoop: false,
      elementBinding: undefined,
      elementName: undefined,
    };
  }

  const method = loopCtx.callbackMethod ?? '';
  const paramIndex = ELEMENT_FIRST_PARAM_METHODS.has(method)
    ? 0
    : method === 'reduce' || method === 'reduceRight'
      ? 1
      : -1;
  if (paramIndex < 0 || !loopCtx.callbackFn) {
    return {
      isGetSheetsLoop: true,
      elementBinding: undefined,
      elementName: undefined,
    };
  }

  let paramBindingNode: AnyJsAstNode | undefined;
  if (loopCtx.callbackFn.kind === 'JS_ARROW_FUNCTION_EXPRESSION') {
    const params = loopCtx.callbackFn.parameters;
    if (params?.kind === 'JS_IDENTIFIER_BINDING' && paramIndex === 0) {
      paramBindingNode = params;
    } else if (params?.kind === 'JS_PARAMETERS') {
      const item = params.items[paramIndex];
      if (item?.kind === 'JS_FORMAL_PARAMETER') {
        paramBindingNode = item.binding;
      }
    }
  } else if (loopCtx.callbackFn.kind === 'JS_FUNCTION_EXPRESSION') {
    const params = loopCtx.callbackFn.parameters;
    const item = params?.items[paramIndex];
    if (item?.kind === 'JS_FORMAL_PARAMETER') {
      paramBindingNode = item.binding;
    }
  }

  if (
    paramBindingNode?.kind === 'JS_IDENTIFIER_BINDING' &&
    paramBindingNode.nameToken
  ) {
    return {
      isGetSheetsLoop: true,
      elementBinding: model.asBinding(paramBindingNode),
      elementName: paramBindingNode.nameToken,
    };
  }
  return {
    isGetSheetsLoop: true,
    elementBinding: undefined,
    elementName: undefined,
  };
}

function isConstantLiteralExpr(expr: AnyJsAstNode | undefined): boolean {
  const unwrapped = unwrapBiomeExpr(expr);
  if (!unwrapped) return false;
  if (
    unwrapped.kind === 'JS_NUMBER_LITERAL_EXPRESSION' ||
    unwrapped.kind === 'JS_STRING_LITERAL_EXPRESSION' ||
    unwrapped.kind === 'JS_BIGINT_LITERAL_EXPRESSION'
  ) {
    return true;
  }
  if (
    unwrapped.kind === 'JS_UNARY_EXPRESSION' &&
    (unwrapped.operatorToken === '-' || unwrapped.operatorToken === '+')
  ) {
    const arg = unwrapBiomeExpr(unwrapped.argument);
    return (
      arg?.kind === 'JS_NUMBER_LITERAL_EXPRESSION' ||
      arg?.kind === 'JS_BIGINT_LITERAL_EXPRESSION'
    );
  }
  return false;
}

function isDerivedFromCrossSheetLoop(
  expr: AnyJsAstNode | undefined,
  loopInfo: CrossSheetLoopInfo,
  model: SemanticModel,
  depth = 0,
): boolean {
  if (!expr || depth > MAX_BINDING_DEPTH) return false;
  const unwrapped = unwrapBiomeExpr(expr);
  if (!unwrapped) return false;

  if (unwrapped.kind === 'JS_COMPUTED_MEMBER_EXPRESSION') {
    if (
      !isConstantLiteralExpr(unwrapped.member) &&
      isGetSheetsCollectionExpr(unwrapped.object, model, depth + 1)
    ) {
      return true;
    }
    return isDerivedFromCrossSheetLoop(
      unwrapped.object,
      loopInfo,
      model,
      depth + 1,
    );
  }

  if (unwrapped.kind === 'JS_STATIC_MEMBER_EXPRESSION') {
    return isDerivedFromCrossSheetLoop(
      unwrapped.object,
      loopInfo,
      model,
      depth + 1,
    );
  }

  if (unwrapped.kind === 'JS_CALL_EXPRESSION') {
    const callee = unwrapBiomeExpr(unwrapped.callee);
    if (
      callee?.kind === 'JS_STATIC_MEMBER_EXPRESSION' ||
      callee?.kind === 'JS_COMPUTED_MEMBER_EXPRESSION'
    ) {
      const propName = getMemberPropertyName(callee);
      const firstArg = unwrapped.arguments?.args?.[0];
      if (
        (propName === 'pop' ||
          propName === 'shift' ||
          (propName === 'at' &&
            firstArg !== undefined &&
            !isConstantLiteralExpr(firstArg))) &&
        isGetSheetsCollectionExpr(callee.object, model, depth + 1)
      ) {
        return true;
      }
      return isDerivedFromCrossSheetLoop(
        callee.object,
        loopInfo,
        model,
        depth + 1,
      );
    }
    return false;
  }

  if (unwrapped.kind === 'JS_IDENTIFIER_EXPRESSION' && unwrapped.name) {
    const binding = model.binding(unwrapped.name);
    if (loopInfo.isGetSheetsLoop) {
      if (
        loopInfo.elementBinding &&
        isSameBiomeBinding(binding, loopInfo.elementBinding)
      ) {
        return true;
      }
      if (
        !loopInfo.elementBinding &&
        loopInfo.elementName !== undefined &&
        unwrapped.name.valueToken === loopInfo.elementName
      ) {
        return true;
      }
    }
    if (binding) {
      const syntax = binding.syntax();
      if (syntax.parent?.kind === 'JS_VARIABLE_DECLARATOR') {
        const init = syntax.parent.initializer?.expression;
        if (
          init &&
          isDerivedFromCrossSheetLoop(init, loopInfo, model, depth + 1)
        ) {
          return true;
        }
      }
    }
  }
  return false;
}

function matchDirectLoopApi(
  node: JsCallExpression,
): { spec: LoopSensitiveApiSpec; receiver: AnyJsAstNode | undefined } | null {
  const callee = unwrapBiomeExpr(node.callee);
  if (callee?.kind !== 'JS_STATIC_MEMBER_EXPRESSION') return null;
  const member = callee.member;
  if (member?.kind !== 'JS_NAME' || !member.valueToken) return null;
  const spec = LOOP_SENSITIVE_API_MAP.get(member.valueToken);
  if (!spec) return null;
  return { spec, receiver: callee.object };
}

function functionHasParameters(fnNode: BiomeFunctionNode): boolean {
  const params = fnNode.parameters;
  if (!params) return false;
  if (params.kind === 'JS_IDENTIFIER_BINDING') return true;
  if (params.kind === 'JS_PARAMETERS') {
    return params.items.length > 0;
  }
  return false;
}

interface HelperApiFinding {
  readonly spec: LoopSensitiveApiSpec;
  readonly usesParam: boolean;
}

function findHelperLoopSensitiveApi(
  helperName: string,
  topLevelFunctions: ReadonlyMap<string, BiomeFunctionNode>,
  model: SemanticModel,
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

  const hasParams = functionHasParameters(fnNode);
  let directSpec: LoopSensitiveApiSpec | null = null;
  const nestedHelperNames: string[] = [];

  const visitHelperNode = (current: AnyJsAstNode): boolean | undefined => {
    if (current !== fnNode && FUNCTION_KINDS.has(current)) {
      return false;
    }
    if (METHOD_OR_ACCESSOR_KINDS.has(current)) {
      if (
        'name' in current &&
        current.name?.kind === 'JS_COMPUTED_MEMBER_NAME'
      ) {
        walkBiomeAst(current.name, visitHelperNode);
      }
      return false;
    }
    if (current.kind === 'JS_PROPERTY_CLASS_MEMBER') {
      let isStatic = false;
      for (const mod of current.modifiers) {
        if (mod.kind === 'JS_STATIC_MODIFIER') {
          isStatic = true;
          break;
        }
      }
      if (!isStatic) {
        if (current.name?.kind === 'JS_COMPUTED_MEMBER_NAME') {
          walkBiomeAst(current.name, visitHelperNode);
        }
        return false;
      }
    }
    // Skip loops inside the helper to avoid double-reporting calls already
    // flagged directly inside the helper's own loop.
    if (LOOP_STATEMENT_KINDS.has(current)) {
      return false;
    }
    if (current.kind === 'JS_CALL_EXPRESSION') {
      const directMatch = matchDirectLoopApi(current);
      if (directMatch && !directSpec) {
        directSpec = directMatch.spec;
        return false;
      }
      const callee = unwrapBiomeExpr(current.callee);
      if (callee?.kind === 'JS_IDENTIFIER_EXPRESSION' && callee.name) {
        const name = callee.name.valueToken;
        if (
          name &&
          topLevelFunctions.has(name) &&
          !isShadowedByNonTopLevelBiome(model, callee.name)
        ) {
          nestedHelperNames.push(name);
        }
      }
    }
    return undefined;
  };

  walkBiomeFunctionExecutableParts(fnNode, visitHelperNode);

  if (directSpec) {
    return { spec: directSpec, usesParam: hasParams };
  }

  for (const nestedName of nestedHelperNames) {
    const nestedFinding = findHelperLoopSensitiveApi(
      nestedName,
      topLevelFunctions,
      model,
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

export function createNoApiInLoopRule(severity: 'warning' | 'error') {
  return defineRule({
    query: ast('JS_MODULE', 'JS_SCRIPT', { semantic: true }),
    run(root, context) {
      const topLevelFunctions = collectTopLevelBiomeFunctions(root);
      const helperCache = new Map<string, HelperApiFinding | null>();

      const getHelperFinding = (name: string): HelperApiFinding | null => {
        if (helperCache.has(name)) {
          return helperCache.get(name) ?? null;
        }
        const finding = findHelperLoopSensitiveApi(
          name,
          topLevelFunctions,
          context.model,
          1,
          new Set<string>(),
        );
        helperCache.set(name, finding);
        return finding;
      };

      walkBiomeAst(root, (node) => {
        if (node.kind !== 'JS_CALL_EXPRESSION') return;

        const directMatch = matchDirectLoopApi(node);
        if (directMatch) {
          const loopCtx = getInnermostLoopContext(node);
          if (!loopCtx) return;

          const loopInfo = getCrossSheetLoopInfo(loopCtx, context.model);
          const isCrossSheet =
            directMatch.receiver !== undefined &&
            isDerivedFromCrossSheetLoop(
              directMatch.receiver,
              loopInfo,
              context.model,
            );
          const suggestion = isCrossSheet
            ? getCrossSheetLoopSuggestion(directMatch.spec.method)
            : directMatch.spec.suggestion;

          reportBiomeDiagnostic(
            'no-api-in-loop',
            node,
            severity,
            `Avoid calling '${directMatch.spec.method}()' inside a loop (causes severe GAS quota/latency overhead). ${suggestion}`,
          );
          return;
        }

        // Same-file top-level helper indirect call tracking
        const callee = unwrapBiomeExpr(node.callee);
        if (callee?.kind !== 'JS_IDENTIFIER_EXPRESSION' || !callee.name) {
          return;
        }
        const helperName = callee.name.valueToken;
        if (
          !helperName ||
          !topLevelFunctions.has(helperName) ||
          isShadowedByNonTopLevelBiome(context.model, callee.name)
        ) {
          return;
        }

        const loopCtx = getInnermostLoopContext(node);
        if (!loopCtx) return;

        const helperFinding = getHelperFinding(helperName);
        if (!helperFinding) return;

        const loopInfo = getCrossSheetLoopInfo(loopCtx, context.model);
        const args = node.arguments?.args ?? [];
        let hasCrossSheetArg = false;
        if (helperFinding.usesParam) {
          for (const arg of args) {
            if (isDerivedFromCrossSheetLoop(arg, loopInfo, context.model)) {
              hasCrossSheetArg = true;
              break;
            }
          }
        }
        const suggestion = hasCrossSheetArg
          ? getCrossSheetLoopSuggestion(helperFinding.spec.method)
          : helperFinding.spec.suggestion;

        reportBiomeDiagnostic(
          'no-api-in-loop',
          node,
          severity,
          `Avoid calling '${helperName}()' inside a loop because it calls '${helperFinding.spec.method}()' (causes severe GAS quota/latency overhead). ${suggestion}`,
        );
      });
    },
  });
}
