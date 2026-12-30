import { ast, defineRule } from '@biomejs/runtime/plugin';
import { reportBiomeDiagnostic } from '../diagnostic.js';

export const noPrivateFields = defineRule({
  query: ast('JS_PRIVATE_CLASS_MEMBER_NAME', 'JS_PRIVATE_NAME'),
  run(node) {
    const rawName =
      node.kind === 'JS_PRIVATE_CLASS_MEMBER_NAME'
        ? node.idToken
        : node.valueToken;
    const name = rawName ? `#${rawName}` : '#private';

    reportBiomeDiagnostic(
      'no-private-fields',
      node,
      'error',
      `Private class field '${name}' causes a syntax/parse error in Google Apps Script V8 runtime. Use a closure, WeakMap, or TypeScript private modifier instead.`,
    );
  },
});
