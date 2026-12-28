import { ast, defineRule, registerDiagnostic } from '@biomejs/runtime/plugin';

export const noStaticClassFields = defineRule({
  query: ast('JS_PROPERTY_CLASS_MEMBER'),
  run(node) {
    const isStatic = node.modifiers.some(
      (modifier) => modifier.kind === 'JS_STATIC_MODIFIER',
    );
    if (!isStatic) return;

    const memberName = node.name;
    const name =
      memberName?.kind === 'JS_LITERAL_MEMBER_NAME' && memberName.value
        ? memberName.value
        : 'property';

    registerDiagnostic(
      node,
      'error',
      `Static class field '${name}' is unsupported in Google Apps Script V8 runtime. Assign static properties after the class definition (e.g., MyClass.${name} = ...).`,
    );
  },
});
