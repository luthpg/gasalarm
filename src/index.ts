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
import { requireLockRelease } from './estree/rules/require-lock-release.js';
import type { RuleModule } from './estree/types.js';
import {
  CLIENT_RULE_NAMES,
  PLUGIN_NAME,
  STANDALONE_EXTRA_RULE_NAMES,
  STRICT_ELEVATED_RULE_SEVERITIES,
} from './spec.js';

export type {
  AstNode,
  RuleContext,
  RuleFix,
  RuleFixer,
  RuleModule,
  RuleSuggestion,
  SourceCodeLike,
} from './estree/types.js';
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
  'require-lock-release': requireLockRelease,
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
  [`${PLUGIN_NAME}/require-lock-release`]: 'warn',
};

export const strictRules: Record<string, 'error' | 'warn'> = {
  ...recommendedRules,
  ...Object.fromEntries(
    Object.entries(STRICT_ELEVATED_RULE_SEVERITIES).map(([name, level]) => [
      `${PLUGIN_NAME}/${name}`,
      level,
    ]),
  ),
};

export const standaloneRules: Record<string, 'error' | 'warn'> = {
  ...recommendedRules,
  ...Object.fromEntries(
    STANDALONE_EXTRA_RULE_NAMES.map((name) => [
      `${PLUGIN_NAME}/${name}`,
      'error' as const,
    ]),
  ),
};

export const standaloneStrictRules: Record<string, 'error' | 'warn'> = {
  ...strictRules,
  ...Object.fromEntries(
    STANDALONE_EXTRA_RULE_NAMES.map((name) => [
      `${PLUGIN_NAME}/${name}`,
      'error' as const,
    ]),
  ),
};

export const clientRules: Record<string, 'error' | 'warn'> = Object.fromEntries(
  CLIENT_RULE_NAMES.map((name) => [`${PLUGIN_NAME}/${name}`, 'error' as const]),
);

export const plugin = {
  meta: {
    name: PLUGIN_NAME,
  },
  rules,
  configs: {
    recommended: {
      rules: recommendedRules,
    },
    strict: {
      rules: strictRules,
    },
    standalone: {
      rules: standaloneRules,
    },
    standaloneStrict: {
      rules: standaloneStrictRules,
    },
    client: {
      rules: clientRules,
    },
  },
};

export default plugin;
