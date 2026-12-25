import { noApiInLoop } from './estree/rules/no-api-in-loop.js';
import { noAsyncTrigger } from './estree/rules/no-async-trigger.js';
import { noNodeBuiltins } from './estree/rules/no-node-builtins.js';
import { noPrivateFields } from './estree/rules/no-private-fields.js';
import { noStaticClassFields } from './estree/rules/no-static-class-fields.js';
import { noUnsupportedGlobals } from './estree/rules/no-unsupported-globals.js';
import type { RuleModule } from './estree/types.js';
import { PLUGIN_NAME } from './spec.js';

export type { AstNode, RuleContext, RuleModule } from './estree/types.js';
export * as spec from './spec.js';

export const rules: Record<string, RuleModule> = {
  'no-unsupported-globals': noUnsupportedGlobals,
  'no-node-builtins': noNodeBuiltins,
  'no-private-fields': noPrivateFields,
  'no-static-class-fields': noStaticClassFields,
  'no-async-trigger': noAsyncTrigger,
  'no-api-in-loop': noApiInLoop,
};

export const recommendedRules: Record<string, 'error' | 'warn'> = {
  [`${PLUGIN_NAME}/no-unsupported-globals`]: 'error',
  [`${PLUGIN_NAME}/no-node-builtins`]: 'error',
  [`${PLUGIN_NAME}/no-private-fields`]: 'error',
  [`${PLUGIN_NAME}/no-static-class-fields`]: 'error',
  [`${PLUGIN_NAME}/no-async-trigger`]: 'error',
  [`${PLUGIN_NAME}/no-api-in-loop`]: 'warn',
};

export const plugin = {
  meta: {
    name: PLUGIN_NAME,
  },
  rules,
  configs: {
    recommended: {
      rules: recommendedRules,
    },
  },
};

export default plugin;
