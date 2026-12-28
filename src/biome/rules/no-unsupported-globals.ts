import { ast, defineRule, registerDiagnostic } from '@biomejs/runtime/plugin';
import { UNSUPPORTED_GLOBAL_MAP } from '../../spec.js';
import {
  isDirectTypeofOperand,
  isValueShadowed,
  unwrapParenthesized,
} from '../helpers.js';

export const noUnsupportedGlobals = defineRule({
  query: ast(
    'JS_IDENTIFIER_EXPRESSION',
    'JS_SHORTHAND_PROPERTY_OBJECT_MEMBER',
    'JS_IDENTIFIER_ASSIGNMENT',
    'JS_STATIC_MEMBER_EXPRESSION',
    { semantic: true },
  ),
  run(node, context) {
    if (node.kind === 'JS_IDENTIFIER_EXPRESSION') {
      const ref = node.name;
      const name = ref?.valueToken;
      if (!ref || !name) return;

      const spec = UNSUPPORTED_GLOBAL_MAP.get(name);
      if (!spec) return;
      if (isDirectTypeofOperand(node)) return;
      if (isValueShadowed(context.model, ref)) return;

      registerDiagnostic(
        node,
        'error',
        `Global '${spec.name}' is unavailable in Google Apps Script V8 runtime. ${spec.alternative}`,
      );
      return;
    }

    if (node.kind === 'JS_SHORTHAND_PROPERTY_OBJECT_MEMBER') {
      const ref = node.name;
      const name = ref?.valueToken;
      if (!ref || !name) return;

      const spec = UNSUPPORTED_GLOBAL_MAP.get(name);
      if (!spec) return;
      if (isValueShadowed(context.model, ref)) return;

      registerDiagnostic(
        ref,
        'error',
        `Global '${spec.name}' is unavailable in Google Apps Script V8 runtime. ${spec.alternative}`,
      );
      return;
    }

    if (node.kind === 'JS_IDENTIFIER_ASSIGNMENT') {
      const name = node.nameToken;
      if (!name) return;

      const spec = UNSUPPORTED_GLOBAL_MAP.get(name);
      if (!spec) return;
      if (isValueShadowed(context.model, node)) return;

      registerDiagnostic(
        node,
        'error',
        `Global '${spec.name}' is unavailable in Google Apps Script V8 runtime. ${spec.alternative}`,
      );
      return;
    }

    if (node.kind === 'JS_STATIC_MEMBER_EXPRESSION') {
      if (isDirectTypeofOperand(node)) return;

      const obj = unwrapParenthesized(node.object);
      if (obj?.kind !== 'JS_IDENTIFIER_EXPRESSION') return;
      const objRef = obj.name;
      const objName = objRef?.valueToken;
      if (!objRef || (objName !== 'globalThis' && objName !== 'global')) return;

      const member = node.member;
      if (member?.kind !== 'JS_NAME') return;
      const propName = member.valueToken;
      if (!propName) return;

      const spec = UNSUPPORTED_GLOBAL_MAP.get(propName);
      if (!spec) return;
      if (isValueShadowed(context.model, objRef)) return;

      registerDiagnostic(
        node,
        'error',
        `Global '${objName}.${spec.name}' is unavailable in Google Apps Script V8 runtime. ${spec.alternative}`,
      );
    }
  },
});
