import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  ARRAY_ITERATION_METHODS,
  GAS_TRIGGER_NAMES,
  LOOP_SENSITIVE_APIS,
  NODE_BUILTINS,
  RULE_NAMES,
  UNSUPPORTED_GLOBALS,
} from '../src/spec.js';

const outRulesDir = resolve('dist', 'biome', 'rules');
mkdirSync(outRulesDir, { recursive: true });

function writeRule(name: string, content: string): void {
  writeFileSync(
    resolve(outRulesDir, `${name}.grit`),
    `${content.trim()}\n`,
    'utf8',
  );
}

// 1. no-unsupported-globals
const callGlobals = UNSUPPORTED_GLOBALS.filter((g) => g.usage.includes('call'));
const ctorGlobals = UNSUPPORTED_GLOBALS.filter((g) =>
  g.usage.includes('constructor'),
);
const memberGlobals = UNSUPPORTED_GLOBALS.filter((g) =>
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
${UNSUPPORTED_GLOBALS.map(
  (g) => `  \`globalThis.${g.name}\` as $node where {
    not $node <: within \`typeof globalThis.${g.name}\`,
    register_diagnostic(
      span = $node,
      message = "Global 'globalThis.${g.name}' is unavailable in Google Apps Script V8 runtime. ${g.alternative}",
      severity = "error"
    )
  }`,
).join(',\n')}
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

JsPropertyClassMember(modifiers = contains JsStaticModifier()) as $node where {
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

// 6. no-api-in-loop
const loopMethodOr = LOOP_SENSITIVE_APIS.map(
  (item) => `\`${item.method}\``,
).join(', ');
const arrayLoopPatterns = ARRAY_ITERATION_METHODS.map(
  (method) => `    \`$arr.${method}($_)\``,
).join(',\n');
const apiInLoopGrit = `
language js(typescript);

\`$obj.$method($args)\` as $node where {
  $method <: or { ${loopMethodOr} },
  $node <: within or {
    \`for ($init; $cond; $upd) { $_ }\`,
    \`for ($left of $right) { $_ }\`,
    \`for ($left in $right) { $_ }\`,
    \`while ($cond) { $_ }\`,
    \`do { $_ } while ($cond)\`,
${arrayLoopPatterns}
  },
  register_diagnostic(
    span = $node,
    message = "Avoid calling single-cell/single-row GAS APIs inside a loop. Batch reads/writes with getValues()/setValues() outside the loop.",
    severity = "warn"
  )
}
`;
writeRule('no-api-in-loop', apiInLoopGrit);

// Biome preset config (supports `extends: ["@ciderjs/gasalarm/biome"]` or `@ciderjs/gasalarm/configs/recommended`)
const preset = {
  plugins: RULE_NAMES.map((name) => ({
    path: `./rules/${name}.grit`,
    resolutionKind: 'config',
  })),
};
writeFileSync(
  resolve('dist', 'biome', 'preset.json'),
  `${JSON.stringify(preset, null, 2)}\n`,
  'utf8',
);

// Biome 2.6+ package manifest (`biome-manifest.json`)
// Default rules and `recommended` preset use Biome JS plugins (`dist/biome/js/*.js`).
// GritQL plugins (`dist/biome/rules/*.grit`) remain exposed as `*-grit` fallback entries.
const manifest = {
  version: 1,
  plugins: {
    rules: [
      ...RULE_NAMES.map((name) => ({
        [name]: `./dist/biome/js/${name}.js`,
      })),
      ...RULE_NAMES.map((name) => ({
        [`${name}-grit`]: `./dist/biome/rules/${name}.grit`,
      })),
    ],
    presets: {
      recommended: [...RULE_NAMES],
      'recommended-grit': RULE_NAMES.map((name) => `${name}-grit`),
    },
  },
  configs: [
    {
      recommended: './dist/biome/preset.json',
    },
  ],
};
writeFileSync(
  resolve('biome-manifest.json'),
  `${JSON.stringify(manifest, null, 2)}\n`,
  'utf8',
);

console.log(
  `Generated ${RULE_NAMES.length} Biome GritQL plugins, preset.json, and dual JS/GritQL biome-manifest.json`,
);
