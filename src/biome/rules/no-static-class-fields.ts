import { ast, defineRule } from '@biomejs/runtime/plugin';
import { reportBiomeDiagnostic } from '../diagnostic.js';

export const noStaticClassFields = defineRule({
  query: ast('JS_PROPERTY_CLASS_MEMBER'),
  run(node) {
    const isStatic = node.modifiers.some(
      (modifier) => modifier.kind === 'JS_STATIC_MODIFIER',
    );
    if (!isStatic) return;
    if (
      node.modifiers.some(
        (modifier) => modifier.kind === 'JS_ACCESSOR_MODIFIER',
      )
    ) {
      return;
    }

    const memberName = node.name;
    if (memberName?.kind === 'JS_PRIVATE_CLASS_MEMBER_NAME') return;
    const name =
      memberName?.kind === 'JS_LITERAL_MEMBER_NAME' && memberName.value
        ? memberName.value
        : 'property';

    reportBiomeDiagnostic(
      'no-static-class-fields',
      node,
      'error',
      `Static class field '${name}' is unsupported in Google Apps Script V8 runtime. Assign static properties after the class definition (e.g., MyClass.${name} = ...).`,
    );
  },
});
