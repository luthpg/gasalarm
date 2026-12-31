import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  ARRAY_ITERATION_METHODS,
  BIOME_INFO_RULE_NAMES,
  CLIENT_RULE_NAMES,
  CONTAINER_BOUND_APIS,
  GAS_RUN_BIGINT_TYPED_ARRAY_SET,
  GAS_RUN_BIGINT_TYPED_ARRAYS,
  GAS_RUN_BUILDER_METHODS,
  GAS_RUN_ILLEGAL_CONSTRUCTOR_SPECS,
  GAS_RUN_ILLEGAL_TYPED_ARRAYS,
  GAS_RUN_TYPED_ARRAY_FACTORY_METHODS,
  GAS_TRIGGER_NAMES,
  LOCK_ACQUIRE_METHODS,
  LOCK_RELEASE_METHOD,
  LOCK_SERVICE_GETTER_METHODS,
  LOCK_SERVICE_NAME,
  LOOP_SENSITIVE_APIS,
  NODE_BUILTINS,
  PLUGIN_NAME,
  PROTECTION_CHAINABLE_METHODS,
  PROTECTION_COLLIDING_SHARING_METHOD_SET,
  RECOMMENDED_RULE_NAMES,
  RULE_NAMES,
  SIMPLE_TRIGGER_NAMES,
  SIMPLE_TRIGGER_RESTRICTED_METHODS,
  SIMPLE_TRIGGER_RESTRICTED_SERVICES,
  SIMPLE_TRIGGER_RESTRICTED_UI_METHODS,
  SIMPLE_TRIGGER_SHARING_METHODS,
  SIMPLE_TRIGGER_UNRELIABLE_SESSION_METHODS,
  STANDALONE_EXTRA_RULE_NAMES,
  STRICT_ELEVATED_RULE_SEVERITIES,
  TOP_LEVEL_SENSITIVE_SERVICES,
  UNSUPPORTED_GLOBALS,
} from '../src/spec.js';

const outRulesDir = resolve('dist', 'biome', 'rules');
const outStrictRulesDir = resolve('dist', 'biome', 'rules', 'strict');
mkdirSync(outRulesDir, { recursive: true });
mkdirSync(outStrictRulesDir, { recursive: true });

function withRulePrefix(name: string, content: string): string {
  const prefix = `[${PLUGIN_NAME}/${name}] `;
  return content.replaceAll(
    new RegExp(`message = "(?!\\[${PLUGIN_NAME}/)`, 'g'),
    `message = "${prefix}`,
  );
}

function writeRule(name: string, content: string): void {
  writeFileSync(
    resolve(outRulesDir, `${name}.grit`),
    `${withRulePrefix(name, content).trim()}\n`,
    'utf8',
  );
}

function writeStrictRule(name: string, content: string): void {
  writeFileSync(
    resolve(outStrictRulesDir, `${name}.grit`),
    `${withRulePrefix(name, content).trim()}\n`,
    'utf8',
  );
}

// 1. no-unsupported-globals (exclude scopeSensitive globals such as location/history in GritQL fallback)
const gritUnsupportedGlobals = UNSUPPORTED_GLOBALS.filter(
  (g) => !g.scopeSensitive,
);
const callGlobals = gritUnsupportedGlobals.filter((g) =>
  g.usage.includes('call'),
);
const ctorGlobals = gritUnsupportedGlobals.filter((g) =>
  g.usage.includes('constructor'),
);
const memberGlobals = gritUnsupportedGlobals.filter((g) =>
  g.usage.includes('member'),
);

const unsupportedGlobalsGrit = `
language js(typescript);

or {
${callGlobals
  .map(
    (g) => `  \`${g.name}($args)\` as $node where {
    register_diagnostic(
      span = $node,
      message = "Global '${g.name}' is unavailable in Google Apps Script V8 runtime. ${g.alternative}",
      severity = "error"
    )
  }`,
  )
  .join(',\n')},
${ctorGlobals
  .map(
    (g) => `  \`new ${g.name}($args)\` as $node where {
    register_diagnostic(
      span = $node,
      message = "Global '${g.name}' is unavailable in Google Apps Script V8 runtime. ${g.alternative}",
      severity = "error"
    )
  }`,
  )
  .join(',\n')},
${memberGlobals
  .map(
    (g) => `  \`${g.name}.$prop\` as $node where {
    register_diagnostic(
      span = $node,
      message = "Global '${g.name}' is unavailable in Google Apps Script V8 runtime. ${g.alternative}",
      severity = "error"
    )
  }`,
  )
  .join(',\n')},
${gritUnsupportedGlobals
  .map(
    (g) => `  \`globalThis.${g.name}\` as $node where {
    not $node <: within \`typeof globalThis.${g.name}\`,
    register_diagnostic(
      span = $node,
      message = "Global 'globalThis.${g.name}' is unavailable in Google Apps Script V8 runtime. ${g.alternative}",
      severity = "error"
    )
  }`,
  )
  .join(',\n')}
}
`;
writeRule('no-unsupported-globals', unsupportedGlobalsGrit);

// 2. no-node-builtins
const builtinAlternation = NODE_BUILTINS.join('|');
const builtinRegex = `^.(?:node:.+|(?:${builtinAlternation})(?:/.*)?).$`;

const nodeBuiltinsGrit = `
language js(typescript);

or {
  \`import $clause from $src\` as $node where {
    $src <: r"${builtinRegex}",
    not $node <: r"^import\\s+type\\s*(?:\\*|\\{)[\\s\\S]*$",
    not $node <: r"^import\\s+type\\s+[A-Za-z_$][\\w$]*\\s+from\\b[\\s\\S]*$",
    not $node <: r"^import\\s+\\{\\s*type\\s+[^,}]+(?:\\s*,\\s*type\\s+[^,}]+)*\\s*,?\\s*\\}\\s+from\\b[\\s\\S]*$",
    register_diagnostic(
      span = $node,
      message = "Node.js built-in module is unavailable in Google Apps Script V8 runtime. Use GAS built-in services instead.",
      severity = "error"
    )
  },
  \`import $src\` as $node where {
    $src <: r"${builtinRegex}",
    register_diagnostic(
      span = $node,
      message = "Node.js built-in module is unavailable in Google Apps Script V8 runtime. Use GAS built-in services instead.",
      severity = "error"
    )
  },
  \`export { $specifiers } from $src\` as $node where {
    $src <: r"${builtinRegex}",
    not $node <: r"^export\\s+type\\b[\\s\\S]*$",
    not $node <: r"^export\\s+\\{\\s*type\\s+[^,}]+(?:\\s*,\\s*type\\s+[^,}]+)*\\s*,?\\s*\\}\\s+from\\b[\\s\\S]*$",
    register_diagnostic(
      span = $node,
      message = "Node.js built-in module is unavailable in Google Apps Script V8 runtime. Use GAS built-in services instead.",
      severity = "error"
    )
  },
  \`export * from $src\` as $node where {
    $src <: r"${builtinRegex}",
    not $node <: r"^export\\s+type\\b[\\s\\S]*$",
    register_diagnostic(
      span = $node,
      message = "Node.js built-in module is unavailable in Google Apps Script V8 runtime. Use GAS built-in services instead.",
      severity = "error"
    )
  },
  \`export * as $ns from $src\` as $node where {
    $src <: r"${builtinRegex}",
    not $node <: r"^export\\s+type\\b[\\s\\S]*$",
    register_diagnostic(
      span = $node,
      message = "Node.js built-in module is unavailable in Google Apps Script V8 runtime. Use GAS built-in services instead.",
      severity = "error"
    )
  },
  \`import($src)\` as $node where {
    $src <: r"${builtinRegex}",
    register_diagnostic(
      span = $node,
      message = "Node.js built-in module is unavailable in Google Apps Script V8 runtime. Use GAS built-in services instead.",
      severity = "error"
    )
  },
  \`require($src)\` as $node where {
    $src <: r"${builtinRegex}",
    register_diagnostic(
      span = $node,
      message = "Node.js built-in module is unavailable in Google Apps Script V8 runtime. Use GAS built-in services instead.",
      severity = "error"
    )
  }
}
`;
writeRule('no-node-builtins', nodeBuiltinsGrit);

// 3. no-private-fields
const privateFieldsGrit = `
language js(typescript);

or {
  JsPrivateClassMemberName() as $node,
  JsPrivateName() as $node
} where {
  register_diagnostic(
    span = $node,
    message = "Private class field causes a syntax/parse error in Google Apps Script V8 runtime. Use a closure, WeakMap, or TypeScript private modifier instead.",
    severity = "error"
  )
}
`;
writeRule('no-private-fields', privateFieldsGrit);

// 4. no-static-class-fields
const staticClassFieldsGrit = `
language js(typescript);

JsPropertyClassMember(modifiers = contains JsStaticModifier(), name = $name) as $node where {
  not $name <: JsPrivateClassMemberName(),
  not $node <: JsPropertyClassMember(modifiers = contains JsAccessorModifier()),
  register_diagnostic(
    span = $node,
    message = "Static class field declaration is unsupported in Google Apps Script V8 runtime. Assign static properties after the class definition instead.",
    severity = "error"
  )
}
`;
writeRule('no-static-class-fields', staticClassFieldsGrit);

// 5. no-async-trigger
const triggerOr = GAS_TRIGGER_NAMES.map((name) => `\`${name}\``).join(', ');
const asyncTriggerGrit = `
language js(typescript);

or {
  \`async function $name($params) { $body }\` as $node where {
    $name <: or { ${triggerOr} },
    register_diagnostic(
      span = $node,
      message = "GAS entrypoint must not be async. Google Apps Script invokes triggers and doGet/doPost synchronously and ignores returned Promises.",
      severity = "error"
    )
  },
  \`$name = async ($params) => $body\` as $node where {
    $name <: or { ${triggerOr} },
    register_diagnostic(
      span = $node,
      message = "GAS entrypoint must not be async. Google Apps Script invokes triggers and doGet/doPost synchronously and ignores returned Promises.",
      severity = "error"
    )
  },
  \`$name = async function($params) { $body }\` as $node where {
    $name <: or { ${triggerOr} },
    register_diagnostic(
      span = $node,
      message = "GAS entrypoint must not be async. Google Apps Script invokes triggers and doGet/doPost synchronously and ignores returned Promises.",
      severity = "error"
    )
  },
  \`$name = async function $fn($params) { $body }\` as $node where {
    $name <: or { ${triggerOr} },
    register_diagnostic(
      span = $node,
      message = "GAS entrypoint must not be async. Google Apps Script invokes triggers and doGet/doPost synchronously and ignores returned Promises.",
      severity = "error"
    )
  }
}
`;
writeRule('no-async-trigger', asyncTriggerGrit);

// 6. no-api-in-loop (default: "warn", strict: "error")
const loopMethodOr = LOOP_SENSITIVE_APIS.map(
  (item) => `\`${item.method}\``,
).join(', ');
const arrayLoopPatterns = ARRAY_ITERATION_METHODS.map(
  (method) => `    \`$arr.${method}($cb_args)\``,
).join(',\n');
function buildApiInLoopGrit(severity: 'warn' | 'error'): string {
  return `
language js(typescript);

pattern is_loop_function_boundary($target) {
  or {
    JsArrowFunctionExpression(),
    JsFunctionExpression(),
    JsFunctionDeclaration(),
    JsConstructorClassMember(),
    JsMethodObjectMember(name = $m_name) where { not $target <: within $m_name },
    JsGetterObjectMember(name = $m_name) where { not $target <: within $m_name },
    JsSetterObjectMember(name = $m_name) where { not $target <: within $m_name },
    JsMethodClassMember(name = $m_name) where { not $target <: within $m_name },
    JsGetterClassMember(name = $m_name) where { not $target <: within $m_name },
    JsSetterClassMember(name = $m_name) where { not $target <: within $m_name }
  }
}

pattern is_array_iter_call_with_cb($cb) {
  or {
${arrayLoopPatterns}
  } where {
    $cb_args <: some $arg where {
      or {
        $cb <: $arg,
        and {
          $arg <: JsParenthesizedExpression(),
          $cb <: within $arg until not JsParenthesizedExpression()
        }
      }
    }
  }
}

pattern is_array_iter_callback() {
  or {
    JsArrowFunctionExpression(),
    JsFunctionExpression()
  } as $cb where {
    $cb <: within is_array_iter_call_with_cb($cb) until or {
      is_loop_function_boundary($cb),
      JsCallExpression(),
      JsNewExpression(),
      JsStaticMemberExpression(),
      JsComputedMemberExpression(),
      JsConditionalExpression(),
      JsLogicalExpression(),
      JsSequenceExpression(),
      JsObjectExpression(),
      JsArrayExpression(),
      JsAssignmentExpression(),
      JsVariableDeclarator(),
      JsReturnStatement(),
      TsAsExpression(),
      TsSatisfiesExpression(),
      TsNonNullAssertionExpression(),
      TsTypeAssertionExpression()
    }
  }
}

\`$obj.$method($args)\` as $node where {
  $method <: or { ${loopMethodOr} },
  or {
    $node <: within or {
      JsForStatement(),
      JsForInStatement(),
      JsForOfStatement(),
      JsWhileStatement(),
      JsDoWhileStatement()
    } until is_loop_function_boundary($node),
    $node <: within is_array_iter_callback() until is_loop_function_boundary($node)
  },
  register_diagnostic(
    span = $node,
    message = "[gasalarm/no-api-in-loop] Avoid calling single-cell/single-row GAS APIs inside a loop. For same-sheet ranges, batch reads/writes with getValues()/setValues() outside the loop (for cross-sheet scans, consider getSheetById() caching or Sheets API batchGet/batchUpdate).",
    severity = "${severity}"
  )
}
`;
}
writeRule('no-api-in-loop', buildApiInLoopGrit('warn'));
writeStrictRule('no-api-in-loop', buildApiInLoopGrit('error'));

// Shared function boundary node list for GritQL top-level checks
// Uses JsFunctionBody / JsParameters / arrow body rather than full method member nodes
// so computed method/getter/setter names (`{ [expr]() {} }`) evaluate in the enclosing scope.
const functionBoundariesGrit = `or {
      JsFunctionBody(),
      JsParameters(),
      JsArrowFunctionExpression(body = $b) where {
        or { $node <: $b, $node <: within $b }
      }
    }`;

// Comment-tolerant whitespace separator for GritQL keyword token boundaries (linear-time, disjoint branches)
const gritWsOrComment = '(?:\\s|/\\*[\\s\\S]*?\\*/|//[^\\n]*\\n)+';

// Escape-safe RegExp 'v' flag matcher for string literals and untagged no-substitution templates
const regexpVFlagMatcher = `or {
      and {
        $flags <: JsStringLiteralExpression(),
        or {
          $flags <: r"^\\"(?:[^\\"\\\\]|\\\\[\\s\\S])*(?:v|\\\\x76|\\\\u0076|\\\\u\\{0*76\\}|\\\\166)(?:[^\\"\\\\]|\\\\[\\s\\S])*\\"$",
          $flags <: r"^'(?:[^'\\\\]|\\\\[\\s\\S])*(?:v|\\\\x76|\\\\u0076|\\\\u\\{0*76\\}|\\\\166)(?:[^'\\\\]|\\\\[\\s\\S])*'$"
        }
      },
      and {
        $flags <: JsTemplateExpression(tag = .),
        not $flags <: JsTemplateExpression(elements = contains JsTemplateElement()),
        $flags <: r"^\`(?:[^\`\\\\]|\\\\[\\s\\S])*(?:v|\\\\x76|\\\\u0076|\\\\u\\{0*76\\})(?:[^\`\\\\]|\\\\[\\s\\S])*\`$"
      }
    }`;

// 7. no-unsupported-syntax
const unsupportedSyntaxGrit = `
language js(typescript);

or {
  JsAwaitExpression() as $node where {
    not $node <: within ${functionBoundariesGrit},
    register_diagnostic(
      span = $node,
      message = "Top-level 'await' is unsupported in Google Apps Script V8 runtime. Run asynchronous logic synchronously or remove top-level await.",
      severity = "error"
    )
  },
  JsForOfStatement() as $node where {
    $node <: r"^for${gritWsOrComment}await\\b[\\s\\S]*$",
    not $node <: within ${functionBoundariesGrit},
    register_diagnostic(
      span = $node,
      message = "Top-level 'for await...of' is unsupported in Google Apps Script V8 runtime. Use synchronous iteration instead.",
      severity = "error"
    )
  },
  \`import($src)\` as $node where {
    not $src <: r"${builtinRegex}",
    register_diagnostic(
      span = $node,
      message = "Dynamic 'import()' is unsupported in Google Apps Script V8 runtime. GAS V8 has no module loader.",
      severity = "error"
    )
  },
  JsImportMetaExpression() as $node where {
    register_diagnostic(
      span = $node,
      message = "'import.meta' is unsupported in Google Apps Script V8 runtime. GAS V8 does not run as native ES modules.",
      severity = "error"
    )
  },
  JsStaticInitializationBlockClassMember() as $node where {
    register_diagnostic(
      span = $node,
      message = "Class static initialization block ('static { ... }') is unsupported in Google Apps Script V8 runtime. Initialize static state after the class declaration.",
      severity = "error"
    )
  },
  JsPropertyClassMember(modifiers = contains JsAccessorModifier()) as $node where {
    register_diagnostic(
      span = $node,
      message = "Auto-accessor class field ('accessor') is unsupported in Google Apps Script V8 runtime. Use explicit getter/setter methods instead.",
      severity = "error"
    )
  },
  JsVariableDeclaration() as $node where {
    $node <: r"^(?:await${gritWsOrComment})?using\\b[\\s\\S]*$",
    register_diagnostic(
      span = $node,
      message = "'using' / 'await using' explicit resource management is unsupported in Google Apps Script V8 runtime. Use try/finally instead.",
      severity = "error"
    )
  },
  JsForVariableDeclaration() as $node where {
    $node <: r"^(?:await${gritWsOrComment})?using\\b[\\s\\S]*$",
    register_diagnostic(
      span = $node,
      message = "'using' / 'await using' explicit resource management is unsupported in Google Apps Script V8 runtime. Use try/finally instead.",
      severity = "error"
    )
  },
  JsRegexLiteralExpression() as $node where {
    $node <: r"^/[\\s\\S]*/[a-zA-Z]*v[a-zA-Z]*$",
    register_diagnostic(
      span = $node,
      message = "RegExp 'v' (unicodeSets) flag is unsupported in Google Apps Script V8 runtime. Use the 'u' flag instead.",
      severity = "error"
    )
  },
  \`new RegExp($pat, $flags)\` as $node where {
    ${regexpVFlagMatcher},
    register_diagnostic(
      span = $node,
      message = "RegExp 'v' (unicodeSets) flag is unsupported in Google Apps Script V8 runtime. Use the 'u' flag instead.",
      severity = "error"
    )
  },
  \`RegExp($pat, $flags)\` as $node where {
    ${regexpVFlagMatcher},
    register_diagnostic(
      span = $node,
      message = "RegExp 'v' (unicodeSets) flag is unsupported in Google Apps Script V8 runtime. Use the 'u' flag instead.",
      severity = "error"
    )
  }
}
`;
writeRule('no-unsupported-syntax', unsupportedSyntaxGrit);

// 8. no-top-level-side-effects (default: "warn", strict: "error")
const topLevelSvcOr = TOP_LEVEL_SENSITIVE_SERVICES.map(
  (name) => `\`${name}\``,
).join(', ');
function buildTopLevelSideEffectsGrit(severity: 'warn' | 'error'): string {
  return `
language js(typescript);

\`$svc.$method($args)\` as $node where {
  $svc <: or { ${topLevelSvcOr} },
  not $node <: within or {
    JsFunctionBody(),
    JsParameters(),
    JsArrowFunctionExpression(body = $b) where {
      or { $node <: $b, $node <: within $b }
    },
    JsClassDeclaration(),
    JsClassExpression(),
    JsClassExportDefaultDeclaration()
  },
  register_diagnostic(
    span = $node,
    message = "Avoid calling GAS service at the top level. Top-level service calls run on every trigger invocation (including simple triggers under AuthMode.LIMITED) and add startup latency. Move the call inside a function.",
    severity = "${severity}"
  )
}
`;
}
writeRule('no-top-level-side-effects', buildTopLevelSideEffectsGrit('warn'));
writeStrictRule(
  'no-top-level-side-effects',
  buildTopLevelSideEffectsGrit('error'),
);

// 9. no-simple-trigger-restricted-api (direct calls inside simple triggers; indirect helper tracking is handled by Biome JS plugin)
const simpleTriggerOr = SIMPLE_TRIGGER_NAMES.map((name) => `\`${name}\``).join(
  ', ',
);
const withinSimpleTriggerGrit = `within or {
    \`function $tname($params) { $body }\` where { $tname <: or { ${simpleTriggerOr} } },
    \`$tname = ($params) => $body\` where { $tname <: or { ${simpleTriggerOr} } },
    \`$tname = $param => $body\` where { $tname <: or { ${simpleTriggerOr} } },
    \`$tname = function($params) { $body }\` where { $tname <: or { ${simpleTriggerOr} } },
    \`$tname = function $fnName($params) { $body }\` where { $tname <: or { ${simpleTriggerOr} } }
  }`;

const restrictedSvcOr = SIMPLE_TRIGGER_RESTRICTED_SERVICES.map(
  (name) => `\`${name}\``,
).join(', ');

const restrictedMethodGroups = new Map<string, string[]>();
for (const item of SIMPLE_TRIGGER_RESTRICTED_METHODS) {
  const methods = restrictedMethodGroups.get(item.service) ?? [];
  methods.push(item.method);
  restrictedMethodGroups.set(item.service, methods);
}
const restrictedMethodBranches = Array.from(restrictedMethodGroups.entries())
  .map(
    ([service, methods]) =>
      `    and { $obj <: \`${service}\`, $method <: or { ${methods.map((m) => `\`${m}\``).join(', ')} } }`,
  )
  .join(',\n');

const restrictedCallPatternBranches = Array.from(
  restrictedMethodGroups.entries(),
)
  .map(
    ([service, methods]) =>
      `    \`$svc.$m($a)\` where { and { $svc <: \`${service}\`, $m <: or { ${methods.map((m) => `\`${m}\``).join(', ')} } } }`,
  )
  .join(',\n');

const restrictedUiOr = SIMPLE_TRIGGER_RESTRICTED_UI_METHODS.map(
  (m) => `\`${m}\``,
).join(', ');

const nonCollidingSharingMethods = SIMPLE_TRIGGER_SHARING_METHODS.filter(
  (m) => !PROTECTION_COLLIDING_SHARING_METHOD_SET.has(m),
);
const collidingSharingMethods = SIMPLE_TRIGGER_SHARING_METHODS.filter((m) =>
  PROTECTION_COLLIDING_SHARING_METHOD_SET.has(m),
);
const nonCollidingSharingOr = nonCollidingSharingMethods
  .map((m) => `\`${m}\``)
  .join(', ');
const collidingSharingOr = collidingSharingMethods
  .map((m) => `\`${m}\``)
  .join(', ');
const protectionChainableOr = PROTECTION_CHAINABLE_METHODS.map(
  (m) => `\`${m}\``,
).join(', ');

const simpleTriggerRestrictedApiGrit = `
language js(typescript);

pattern is_protection_receiver() {
  or {
    \`$r.protect($a)\`,
    \`$r.getProtections($a)\`,
    JsCallExpression(callee = JsStaticMemberExpression(object = is_protection_receiver(), member = or { ${protectionChainableOr} })),
    JsComputedMemberExpression(object = is_protection_receiver())
  }
}

pattern is_restricted_call() {
  or {
    \`$svc.$m($a)\` where { $svc <: or { ${restrictedSvcOr} } },
${restrictedCallPatternBranches},
    \`$r.$m($a)\` where { $m <: or { ${restrictedUiOr} } },
    \`$r.$m($a)\` where { $m <: or { ${nonCollidingSharingOr} } },
    \`$r.$m($a)\` where { and { $m <: or { ${collidingSharingOr} }, not $r <: is_protection_receiver() } }
  }
}

pattern has_restricted_in_receiver() {
  or {
    is_restricted_call(),
    JsCallExpression(callee = JsStaticMemberExpression(object = has_restricted_in_receiver())),
    JsCallExpression(callee = JsComputedMemberExpression(object = has_restricted_in_receiver())),
    JsStaticMemberExpression(object = has_restricted_in_receiver()),
    JsComputedMemberExpression(object = has_restricted_in_receiver())
  }
}

\`$obj.$method($args)\` as $node where {
  $node <: ${withinSimpleTriggerGrit},
  not $obj <: has_restricted_in_receiver(),
  or {
    $obj <: or { ${restrictedSvcOr} },
${restrictedMethodBranches},
    $method <: or { ${restrictedUiOr} },
    $method <: or { ${nonCollidingSharingOr} },
    and { $method <: or { ${collidingSharingOr} }, not $obj <: is_protection_receiver() }
  },
  register_diagnostic(
    span = $node,
    message = "This API cannot be used inside simple triggers (onOpen/onEdit/onSelectionChange run under AuthMode.LIMITED without full authorization). Use an installable trigger instead.",
    severity = "error"
  )
}
`;
writeRule('no-simple-trigger-restricted-api', simpleTriggerRestrictedApiGrit);

// 10. no-simple-trigger-user-identity (default: "info", strict: "warn"; indirect helper tracking is handled by Biome JS plugin)
const unreliableSessionOr = SIMPLE_TRIGGER_UNRELIABLE_SESSION_METHODS.map(
  (m) => `\`${m}\``,
).join(', ');
const eventUserMsg =
  "Event '.user' inside simple triggers silently returns an empty email for external collaborators under AuthMode.LIMITED. Switching to an installable trigger alone does not guarantee identifying the acting user ('Session.getEffectiveUser()' returns the trigger creator's executing account); use Session.getTemporaryActiveUserKey() for anonymous correlation (it does not prove account identity), or use an application-verified identity from an explicit user-authorized flow when verified account identity is required.";
function buildSimpleTriggerUserIdentityGrit(severity: 'info' | 'warn'): string {
  return `
language js(typescript);

or {
  \`Session.$method($args)\` as $node where {
    $method <: or { ${unreliableSessionOr} },
    $node <: ${withinSimpleTriggerGrit},
    register_diagnostic(
      span = $node,
      message = "'Session.getActiveUser()' / 'Session.getEffectiveUser()' inside simple triggers silently returns an empty email for external collaborators under AuthMode.LIMITED. Switching to an installable trigger alone does not guarantee identifying the acting user ('Session.getEffectiveUser()' returns the trigger creator's executing account); use Session.getTemporaryActiveUserKey() for anonymous correlation (it does not prove account identity), or use an application-verified identity from an explicit user-authorized flow when verified account identity is required.",
      severity = "${severity}"
    )
  },
  JsFunctionDeclaration(id = $tname, parameters = JsParameters(items = contains JsFormalParameter(binding = $param)), body = $body) where {
    $tname <: or { ${simpleTriggerOr} },
    $body <: contains \`$param.user\` as $node where {
      register_diagnostic(
        span = $node,
        message = "${eventUserMsg}",
        severity = "${severity}"
      )
    }
  },
  JsVariableDeclarator(id = $tname, initializer = JsInitializerClause(expression = JsArrowFunctionExpression(parameters = JsParameters(items = contains JsFormalParameter(binding = $param)), body = $body))) where {
    $tname <: or { ${simpleTriggerOr} },
    $body <: contains \`$param.user\` as $node where {
      register_diagnostic(
        span = $node,
        message = "${eventUserMsg}",
        severity = "${severity}"
      )
    }
  },
  JsVariableDeclarator(id = $tname, initializer = JsInitializerClause(expression = JsArrowFunctionExpression(parameters = JsIdentifierBinding() as $param, body = $body))) where {
    $tname <: or { ${simpleTriggerOr} },
    $body <: contains \`$param.user\` as $node where {
      register_diagnostic(
        span = $node,
        message = "${eventUserMsg}",
        severity = "${severity}"
      )
    }
  },
  JsVariableDeclarator(id = $tname, initializer = JsInitializerClause(expression = JsFunctionExpression(parameters = JsParameters(items = contains JsFormalParameter(binding = $param)), body = $body))) where {
    $tname <: or { ${simpleTriggerOr} },
    $body <: contains \`$param.user\` as $node where {
      register_diagnostic(
        span = $node,
        message = "${eventUserMsg}",
        severity = "${severity}"
      )
    }
  }
}
`;
}
writeRule(
  'no-simple-trigger-user-identity',
  buildSimpleTriggerUserIdentityGrit('info'),
);
writeStrictRule(
  'no-simple-trigger-user-identity',
  buildSimpleTriggerUserIdentityGrit('warn'),
);

// 11. no-container-bound-api
const containerBoundGroups = new Map<string, string[]>();
for (const item of CONTAINER_BOUND_APIS) {
  const methods = containerBoundGroups.get(item.service) ?? [];
  methods.push(item.method);
  containerBoundGroups.set(item.service, methods);
}
const containerBoundBranches = Array.from(containerBoundGroups.entries())
  .map(
    ([service, methods]) =>
      `    and { $svc <: \`${service}\`, $method <: or { ${methods.map((m) => `\`${m}\``).join(', ')} } }`,
  )
  .join(',\n');

const containerBoundApiGrit = `
language js(typescript);

\`$svc.$method($args)\` as $node where {
  or {
${containerBoundBranches}
  },
  register_diagnostic(
    span = $node,
    message = "Container-bound GAS API is unavailable in standalone scripts. Use explicit openById()/openByUrl() or script/user storage instead.",
    severity = "error"
  )
}
`;
writeRule('no-container-bound-api', containerBoundApiGrit);

// 12. no-illegal-gas-run-args (opt-in client-side rule)
function transparentWrappedGritPattern(
  name: string,
  baseBranches: readonly string[],
): string {
  const branches = [
    ...baseBranches,
    `JsParenthesizedExpression(expression = ${name}())`,
    `TsAsExpression(expression = ${name}())`,
    `TsSatisfiesExpression(expression = ${name}())`,
    `TsNonNullAssertionExpression(expression = ${name}())`,
    `TsTypeAssertionExpression(expression = ${name}())`,
  ];
  return `pattern ${name}() {\n  or {\n    ${branches.join(',\n    ')}\n  }\n}`;
}

const gasRunBuilderOr = GAS_RUN_BUILDER_METHODS.map((m) => `\`${m}\``).join(
  ', ',
);
function gritTokenOr(names: readonly string[]): string {
  const tokens = names.map((n) => `\`${n}\``);
  return tokens.length === 1
    ? (tokens[0] ?? '')
    : `or { ${tokens.join(', ')} }`;
}
const gasRunDateMatcher = gritTokenOr(
  GAS_RUN_ILLEGAL_CONSTRUCTOR_SPECS.filter((s) => s.kind === 'date').map(
    (s) => s.name,
  ),
);
const gasRunCollectionMatcher = gritTokenOr(
  GAS_RUN_ILLEGAL_CONSTRUCTOR_SPECS.filter((s) => s.kind === 'collection').map(
    (s) => s.name,
  ),
);
const gasRunRegExpMatcher = gritTokenOr(
  GAS_RUN_ILLEGAL_CONSTRUCTOR_SPECS.filter((s) => s.kind === 'regexp').map(
    (s) => s.name,
  ),
);
const gasRunNumericTypedArrays = GAS_RUN_ILLEGAL_TYPED_ARRAYS.filter(
  (name) => !GAS_RUN_BIGINT_TYPED_ARRAY_SET.has(name),
);
const gasRunNumericTypedArrayOr = gasRunNumericTypedArrays
  .map((n) => `\`${n}\``)
  .join(', ');
const gasRunBigIntTypedArrayOr = GAS_RUN_BIGINT_TYPED_ARRAYS.map(
  (n) => `\`${n}\``,
).join(', ');
const gasRunTypedArrayFactoryOr = GAS_RUN_TYPED_ARRAY_FACTORY_METHODS.map(
  (m) => `\`${m}\``,
).join(', ');

const illegalGasRunArgsGrit = `
language js(typescript);

${transparentWrappedGritPattern('unwrap_window_or_global', [
  '`window`',
  '`globalThis`',
])}

${transparentWrappedGritPattern('unwrap_google_obj', [
  '`google`',
  'JsStaticMemberExpression(object = unwrap_window_or_global(), member = `google`)',
])}

${transparentWrappedGritPattern('unwrap_google_script', [
  'JsStaticMemberExpression(object = unwrap_google_obj(), member = `script`)',
])}

${transparentWrappedGritPattern('unwrap_gas_run_receiver', [
  'JsStaticMemberExpression(object = unwrap_google_script(), member = `run`)',
  'JsCallExpression(callee = is_gas_run_builder_callee())',
])}

${transparentWrappedGritPattern('is_gas_run_builder_callee', [
  `JsStaticMemberExpression(object = unwrap_gas_run_receiver(), member = or { ${gasRunBuilderOr} })`,
])}

${transparentWrappedGritPattern('is_terminal_gas_run_callee', [
  `JsStaticMemberExpression(object = unwrap_gas_run_receiver(), member = $m) where {\n      not $m <: or { ${gasRunBuilderOr} }\n    }`,
])}

pattern is_terminal_gas_run_call() {
  JsCallExpression(callee = is_terminal_gas_run_callee())
}

${transparentWrappedGritPattern('unwrap_date_callee', [
  gasRunDateMatcher,
  `JsStaticMemberExpression(object = unwrap_window_or_global(), member = ${gasRunDateMatcher})`,
])}

${transparentWrappedGritPattern('unwrap_collection_callee', [
  gasRunCollectionMatcher,
  `JsStaticMemberExpression(object = unwrap_window_or_global(), member = ${gasRunCollectionMatcher})`,
])}

${transparentWrappedGritPattern('unwrap_regexp_callee', [
  gasRunRegExpMatcher,
  `JsStaticMemberExpression(object = unwrap_window_or_global(), member = ${gasRunRegExpMatcher})`,
])}

${transparentWrappedGritPattern('unwrap_bigint_callee', [
  '`BigInt`',
  'JsStaticMemberExpression(object = unwrap_window_or_global(), member = `BigInt`)',
])}

${transparentWrappedGritPattern('unwrap_numeric_typed_array_ctor', [
  `or { ${gasRunNumericTypedArrayOr} }`,
  `JsStaticMemberExpression(object = unwrap_window_or_global(), member = or { ${gasRunNumericTypedArrayOr} })`,
])}

${transparentWrappedGritPattern('unwrap_bigint_typed_array_ctor', [
  `or { ${gasRunBigIntTypedArrayOr} }`,
  `JsStaticMemberExpression(object = unwrap_window_or_global(), member = or { ${gasRunBigIntTypedArrayOr} })`,
])}

${transparentWrappedGritPattern('unwrap_numeric_typed_array_factory_callee', [
  `JsStaticMemberExpression(object = unwrap_numeric_typed_array_ctor(), member = or { ${gasRunTypedArrayFactoryOr} })`,
])}

${transparentWrappedGritPattern('unwrap_bigint_typed_array_factory_callee', [
  `JsStaticMemberExpression(object = unwrap_bigint_typed_array_ctor(), member = or { ${gasRunTypedArrayFactoryOr} })`,
])}

${transparentWrappedGritPattern('unwrap_bigint_expr', [
  'JsBigintLiteralExpression()',
  'JsCallExpression(callee = unwrap_bigint_callee())',
  '`-$a` where { $a <: unwrap_bigint_expr() }',
  '`~$a` where { $a <: unwrap_bigint_expr() }',
])}

pattern gas_run_arg_barrier() {
  or {
    JsCallExpression(),
    JsNewExpression(),
    JsStaticMemberExpression(),
    JsComputedMemberExpression(),
    JsComputedMemberName(),
    JsFunctionExpression(),
    JsArrowFunctionExpression(),
    JsMethodObjectMember(),
    JsGetterObjectMember(),
    JsSetterObjectMember(),
    JsFunctionDeclaration(),
    JsTemplateExpression(),
    JsBinaryExpression(),
    JsUnaryExpression(),
    JsAssignmentExpression()
  }
}

pattern is_non_value_position($bad) {
  or {
    \`$t ? $c : $a\` where { or { $bad <: $t, $bad <: within $t } },
    \`$l && $r\` where { or { $bad <: $l, $bad <: within $l } },
    JsSequenceExpression(left = $l) where { or { $bad <: $l, $bad <: within $l } }
  }
}

pattern is_object_spread() {
  JsSpread() as $sp where {
    $sp <: within JsObjectExpression() until or { JsArrayExpression(), JsCallArguments() }
  }
}

or {
  JsNewExpression(callee = unwrap_date_callee()) as $bad where {
    $bad <: within is_terminal_gas_run_call() until gas_run_arg_barrier(),
    not $bad <: within is_non_value_position($bad) until is_terminal_gas_run_call(),
    not $bad <: within is_object_spread() until or { is_terminal_gas_run_call(), JsObjectExpression(), JsArrayExpression() },
    register_diagnostic(
      span = $bad,
      message = "Passing a 'Date' instance to 'google.script.run' throws a synchronous TypeError at runtime in GAS HtmlService. Convert it to an ISO string (e.g. 'date.toISOString()') or epoch timestamp (e.g. 'date.getTime()') before sending.",
      severity = "error"
    )
  },
  JsNewExpression(callee = unwrap_collection_callee()) as $bad where {
    $bad <: within is_terminal_gas_run_call() until gas_run_arg_barrier(),
    not $bad <: within is_non_value_position($bad) until is_terminal_gas_run_call(),
    not $bad <: within JsSpread() until or { is_terminal_gas_run_call(), JsObjectExpression(), JsArrayExpression() },
    register_diagnostic(
      span = $bad,
      message = "Passing a 'Map' or 'Set' instance to 'google.script.run' throws a synchronous TypeError at runtime in GAS HtmlService. Convert it to a plain object (e.g. 'Object.fromEntries(map)') or plain array (e.g. 'Array.from(set)' / '[...set]') before sending.",
      severity = "error"
    )
  },
  or {
    JsRegexLiteralExpression(),
    JsNewExpression(callee = unwrap_regexp_callee()),
    JsCallExpression(callee = unwrap_regexp_callee())
  } as $bad where {
    $bad <: within is_terminal_gas_run_call() until gas_run_arg_barrier(),
    not $bad <: within is_non_value_position($bad) until is_terminal_gas_run_call(),
    not $bad <: within is_object_spread() until or { is_terminal_gas_run_call(), JsObjectExpression(), JsArrayExpression() },
    register_diagnostic(
      span = $bad,
      message = "Passing a 'RegExp' instance to 'google.script.run' throws a synchronous TypeError at runtime in GAS HtmlService. Pass its pattern and flags as a plain object (e.g. '{ source: re.source, flags: re.flags }') or string before sending.",
      severity = "error"
    )
  },
  or {
    JsBigintLiteralExpression(),
    JsCallExpression(callee = unwrap_bigint_callee()),
    \`-$a\` where { $a <: unwrap_bigint_expr() },
    \`~$a\` where { $a <: unwrap_bigint_expr() }
  } as $bad where {
    $bad <: within is_terminal_gas_run_call() until gas_run_arg_barrier(),
    not $bad <: within is_non_value_position($bad) until is_terminal_gas_run_call(),
    not $bad <: within is_object_spread() until or { is_terminal_gas_run_call(), JsObjectExpression(), JsArrayExpression() },
    register_diagnostic(
      span = $bad,
      message = "Passing a 'BigInt' value to 'google.script.run' throws a synchronous Error ('Unknown type: bigint') at runtime in GAS HtmlService. Convert it to a string (e.g. 'String(value)') or safe number (e.g. 'Number(value)') before sending.",
      severity = "error"
    )
  },
  or {
    JsNewExpression(callee = unwrap_numeric_typed_array_ctor()),
    JsCallExpression(callee = unwrap_numeric_typed_array_factory_callee())
  } as $bad where {
    $bad <: within is_terminal_gas_run_call() until gas_run_arg_barrier(),
    not $bad <: within is_non_value_position($bad) until is_terminal_gas_run_call(),
    not $bad <: within JsSpread() until or { is_terminal_gas_run_call(), JsObjectExpression(), JsArrayExpression() },
    register_diagnostic(
      span = $bad,
      message = "Passing a TypedArray instance (e.g. 'Uint8Array') to 'google.script.run' throws a synchronous TypeError at runtime in GAS HtmlService. Convert it to a plain array (e.g. 'Array.from(arr)' for numeric arrays, or 'Array.from(arr, String)' for BigInt64Array/BigUint64Array) or Base64 string before sending.",
      severity = "error"
    )
  },
  or {
    JsNewExpression(callee = unwrap_bigint_typed_array_ctor()),
    JsCallExpression(callee = unwrap_bigint_typed_array_factory_callee())
  } as $bad where {
    $bad <: within is_terminal_gas_run_call() until gas_run_arg_barrier(),
    not $bad <: within is_non_value_position($bad) until is_terminal_gas_run_call(),
    register_diagnostic(
      span = $bad,
      message = "Passing a TypedArray instance (e.g. 'BigInt64Array') to 'google.script.run' throws a synchronous TypeError at runtime in GAS HtmlService. Convert it to a plain array (e.g. 'Array.from(arr)' for numeric arrays, or 'Array.from(arr, String)' for BigInt64Array/BigUint64Array) or Base64 string before sending.",
      severity = "error"
    )
  },
  or {
    JsFunctionExpression(),
    JsArrowFunctionExpression(),
    JsMethodObjectMember()
  } as $bad where {
    $bad <: within is_terminal_gas_run_call() until gas_run_arg_barrier(),
    not $bad <: within is_non_value_position($bad) until is_terminal_gas_run_call(),
    not $bad <: within is_object_spread() until or { is_terminal_gas_run_call(), JsObjectExpression(), JsArrayExpression() },
    register_diagnostic(
      span = $bad,
      message = "Passing a function or method to 'google.script.run' throws a synchronous TypeError at runtime in GAS HtmlService. Only plain JSON-compatible values (excluding Date, functions, and circular references) can be sent; use '.withSuccessHandler()' / '.withFailureHandler()' for callbacks.",
      severity = "error"
    )
  }
}
`;
writeRule('no-illegal-gas-run-args', illegalGasRunArgsGrit);

// 13. require-lock-release (default: "warn", strict: "error")
const lockGetterOr = LOCK_SERVICE_GETTER_METHODS.map(
  (method) => `\`${method}\``,
).join(', ');
const lockAcquireOr = LOCK_ACQUIRE_METHODS.map(
  (method) => `\`${method}\``,
).join(', ');
function buildRequireLockReleaseGrit(severity: 'warn' | 'error'): string {
  return `
language js(typescript);

pattern is_lock_fn_boundary() {
  or {
    JsArrowFunctionExpression(),
    JsFunctionExpression(),
    JsFunctionDeclaration(),
    JsFunctionExportDefaultDeclaration(),
    JsMethodObjectMember(),
    JsGetterObjectMember(),
    JsSetterObjectMember(),
    JsMethodClassMember(),
    JsGetterClassMember(),
    JsSetterClassMember(),
    JsConstructorClassMember()
  }
}

pattern is_lock_service_getter() {
  or {
    \`${LOCK_SERVICE_NAME}.$getter($g_args)\`,
    \`globalThis.${LOCK_SERVICE_NAME}.$getter($g_args)\`
  } where {
    $getter <: or { ${lockGetterOr} }
  }
}

pattern is_lock_binding_in($lock_id, $scope) {
  or {
    JsVariableDeclarator(
      id = $id,
      initializer = JsInitializerClause(expression = is_lock_service_getter())
    ) where { $id <: $lock_id },
    \`$lhs = $rhs\` where {
      $lhs <: $lock_id,
      $rhs <: is_lock_service_getter()
    }
  } as $bind where {
    $bind <: within $scope until is_lock_fn_boundary()
  }
}

pattern releases_lock_in_finally($lock_id, $scope) {
  JsTryFinallyStatement(finally_clause = $fc) as $tf where {
    $tf <: within $scope until is_lock_fn_boundary(),
    $fc <: contains or {
      \`$rel.${LOCK_RELEASE_METHOD}()\`,
      \`$rel?.${LOCK_RELEASE_METHOD}()\`
    } as $rel_call where {
      $rel <: $lock_id,
      $rel_call <: within $fc until is_lock_fn_boundary()
    }
  }
}

or {
  or {
    \`${LOCK_SERVICE_NAME}.$getter($g_args).$acquire($a_args)\`,
    \`globalThis.${LOCK_SERVICE_NAME}.$getter($g_args).$acquire($a_args)\`
  } as $node where {
    $getter <: or { ${lockGetterOr} },
    $acquire <: or { ${lockAcquireOr} },
    register_diagnostic(
      span = $node,
      message = "Avoid calling 'tryLock()'/'waitLock()' directly on '${LOCK_SERVICE_NAME}.get*Lock()' without storing the Lock reference. Assign it to a variable and release it in a 'try ... finally { lock.${LOCK_RELEASE_METHOD}(); }' block.",
      severity = "${severity}"
    )
  },
  \`$lock.$acquire($a_args)\` as $node where {
    $lock <: JsIdentifierExpression(),
    $acquire <: or { ${lockAcquireOr} },
    or {
      and {
        $node <: within JsFunctionBody() as $scope until JsFunctionBody(),
        $scope <: contains is_lock_binding_in($lock, $scope),
        not $scope <: contains \`return $ret\` as $ret_stmt where {
          $ret <: $lock,
          $ret_stmt <: within $scope until is_lock_fn_boundary()
        },
        not $scope <: contains releases_lock_in_finally($lock, $scope)
      },
      and {
        not $node <: within JsFunctionBody(),
        $node <: within or { JsModule(), JsScript() } as $scope,
        $scope <: contains is_lock_binding_in($lock, $scope),
        not $scope <: contains releases_lock_in_finally($lock, $scope)
      }
    },
    register_diagnostic(
      span = $node,
      message = "Lock acquired via 'tryLock()'/'waitLock()' must be released with '${LOCK_RELEASE_METHOD}()' in a 'try ... finally' block so exceptions do not leave the lock held.",
      severity = "${severity}"
    )
  }
}
`;
}
writeRule('require-lock-release', buildRequireLockReleaseGrit('warn'));
writeStrictRule('require-lock-release', buildRequireLockReleaseGrit('error'));

// Biome preset rule lists derived from src/spec.ts SSoT
const strictElevatedRuleNames = Object.keys(STRICT_ELEVATED_RULE_SEVERITIES);
const strictElevatedRuleSet = new Set<string>(strictElevatedRuleNames);

const biomeRecommendedRules = [
  ...RECOMMENDED_RULE_NAMES,
  ...BIOME_INFO_RULE_NAMES,
];
const biomeStrictRules = biomeRecommendedRules.map((name) =>
  strictElevatedRuleSet.has(name) ? `${name}-strict` : name,
);
const biomeStandaloneRules = [
  ...biomeRecommendedRules,
  ...STANDALONE_EXTRA_RULE_NAMES,
];
const biomeStandaloneStrictRules = [
  ...biomeStrictRules,
  ...STANDALONE_EXTRA_RULE_NAMES,
];
const biomeClientRules = [...CLIENT_RULE_NAMES];

function writePresetConfig(
  filename: string,
  rulePaths: readonly string[],
): void {
  const preset = {
    plugins: rulePaths.map((path) => ({
      path,
      resolutionKind: 'config',
    })),
  };
  writeFileSync(
    resolve('dist', 'biome', filename),
    `${JSON.stringify(preset, null, 2)}\n`,
    'utf8',
  );
}

// Biome preset configs (supports `extends: ["@ciderjs/gasalarm/biome"]` and `@ciderjs/gasalarm/configs/*`)
const biomeStrictGritPaths = biomeRecommendedRules.map((name) =>
  strictElevatedRuleSet.has(name)
    ? `./rules/strict/${name}.grit`
    : `./rules/${name}.grit`,
);
writePresetConfig(
  'preset.json',
  biomeRecommendedRules.map((name) => `./rules/${name}.grit`),
);
writePresetConfig('preset-strict.json', biomeStrictGritPaths);
writePresetConfig(
  'preset-standalone.json',
  biomeStandaloneRules.map((name) => `./rules/${name}.grit`),
);
writePresetConfig('preset-standalone-strict.json', [
  ...biomeStrictGritPaths,
  ...STANDALONE_EXTRA_RULE_NAMES.map((name) => `./rules/${name}.grit`),
]);
writePresetConfig(
  'preset-client.json',
  biomeClientRules.map((name) => `./rules/${name}.grit`),
);

// Biome 2.6+ package manifest (`biome-manifest.json`)
// Default rules and standard presets use Biome JS plugins (`dist/biome/js/*.js`).
// GritQL plugins (`dist/biome/rules/*.grit`) remain exposed as `*-grit` fallback entries.
const manifest = {
  version: 1,
  plugins: {
    rules: [
      ...RULE_NAMES.map((name) => ({
        [name]: `./dist/biome/js/${name}.js`,
      })),
      ...strictElevatedRuleNames.map((name) => ({
        [`${name}-strict`]: `./dist/biome/js/strict/${name}.js`,
      })),
      ...RULE_NAMES.map((name) => ({
        [`${name}-grit`]: `./dist/biome/rules/${name}.grit`,
      })),
      ...strictElevatedRuleNames.map((name) => ({
        [`${name}-strict-grit`]: `./dist/biome/rules/strict/${name}.grit`,
      })),
    ],
    presets: {
      recommended: [...biomeRecommendedRules],
      strict: [...biomeStrictRules],
      standalone: [...biomeStandaloneRules],
      'standalone-strict': [...biomeStandaloneStrictRules],
      client: [...biomeClientRules],
      'recommended-grit': biomeRecommendedRules.map((name) => `${name}-grit`),
      'strict-grit': biomeStrictRules.map((name) => `${name}-grit`),
      'standalone-grit': biomeStandaloneRules.map((name) => `${name}-grit`),
      'standalone-strict-grit': biomeStandaloneStrictRules.map(
        (name) => `${name}-grit`,
      ),
      'client-grit': biomeClientRules.map((name) => `${name}-grit`),
    },
  },
  configs: [
    { recommended: './dist/biome/preset.json' },
    { strict: './dist/biome/preset-strict.json' },
    { standalone: './dist/biome/preset-standalone.json' },
    { 'standalone-strict': './dist/biome/preset-standalone-strict.json' },
    { client: './dist/biome/preset-client.json' },
  ],
};
const manifestJson = `${JSON.stringify(manifest, null, 2).replace(
  /\[\n\s+("[^"\n]+")\n\s+\]/g,
  '[$1]',
)}\n`;
writeFileSync(resolve('biome-manifest.json'), manifestJson, 'utf8');

console.log(
  `Generated ${RULE_NAMES.length} Biome GritQL plugins (+ ${strictElevatedRuleNames.length} strict variants), 5 preset configs, and dual JS/GritQL biome-manifest.json`,
);
