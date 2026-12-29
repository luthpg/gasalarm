import { noApiInLoop } from './estree/rules/no-api-in-loop.js';
import { noAsyncTrigger } from './estree/rules/no-async-trigger.js';
import { noContainerBoundApi } from './estree/rules/no-container-bound-api.js';
import { noIllegalGasRunArgs } from './estree/rules/no-illegal-gas-run-args.js';
import { noNodeBuiltins } from './estree/rules/no-node-builtins.js';
import { noPrivateFields } from './estree/rules/no-private-fields.js';
import { noSimpleTriggerRestrictedApi } from './estree/rules/no-simple-trigger-restricted-api.js';
import { noSimpleTriggerUserIdentity } from './estree/rules/no-simple-trigger-user-identity.js';
import { noStaticClassFields } from './estree/rules/no-static-class-fields.js';
import { noTopLevelSideEffects } from './estree/rules/no-top-level-side-effects.js';
import { noUnsupportedGlobals } from './estree/rules/no-unsupported-globals.js';
import { noUnsupportedSyntax } from './estree/rules/no-unsupported-syntax.js';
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
  'no-unsupported-syntax': noUnsupportedSyntax,
  'no-top-level-side-effects': noTopLevelSideEffects,
  'no-simple-trigger-restricted-api': noSimpleTriggerRestrictedApi,
  'no-simple-trigger-user-identity': noSimpleTriggerUserIdentity,
  'no-container-bound-api': noContainerBoundApi,
  'no-illegal-gas-run-args': noIllegalGasRunArgs,
};

export const recommendedRules: Record<string, 'error' | 'warn'> = {
  [`${PLUGIN_NAME}/no-unsupported-globals`]: 'error',
  [`${PLUGIN_NAME}/no-node-builtins`]: 'error',
  [`${PLUGIN_NAME}/no-private-fields`]: 'error',
  [`${PLUGIN_NAME}/no-static-class-fields`]: 'error',
  [`${PLUGIN_NAME}/no-async-trigger`]: 'error',
  [`${PLUGIN_NAME}/no-api-in-loop`]: 'warn',
  [`${PLUGIN_NAME}/no-unsupported-syntax`]: 'error',
  [`${PLUGIN_NAME}/no-top-level-side-effects`]: 'warn',
  [`${PLUGIN_NAME}/no-simple-trigger-restricted-api`]: 'error',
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
