export interface UnsupportedGlobalSpec {
  readonly name: string;
  readonly alternative: string;
}

export const UNSUPPORTED_GLOBALS: readonly UnsupportedGlobalSpec[] = [
  {
    name: 'fetch',
    alternative: 'Use UrlFetchApp.fetch(url, params) instead.',
  },
  {
    name: 'setTimeout',
    alternative:
      'GAS V8 has no macrotask event loop. Use Utilities.sleep(ms) or ScriptApp.newTrigger() instead.',
  },
  {
    name: 'setInterval',
    alternative:
      'GAS V8 has no macrotask event loop. Use time-driven triggers via ScriptApp.newTrigger() instead.',
  },
  {
    name: 'clearTimeout',
    alternative: 'GAS V8 does not provide timer APIs.',
  },
  {
    name: 'clearInterval',
    alternative: 'GAS V8 does not provide timer APIs.',
  },
  {
    name: 'setImmediate',
    alternative: 'GAS V8 does not provide Node.js timer APIs.',
  },
  {
    name: 'clearImmediate',
    alternative: 'GAS V8 does not provide Node.js timer APIs.',
  },
  {
    name: 'XMLHttpRequest',
    alternative: 'Use UrlFetchApp.fetch(url, params) instead.',
  },
  {
    name: 'WebSocket',
    alternative:
      'GAS V8 does not support persistent sockets. Use UrlFetchApp or webhooks instead.',
  },
  {
    name: 'EventSource',
    alternative: 'GAS V8 does not support Server-Sent Events.',
  },
  {
    name: 'AbortController',
    alternative:
      'UrlFetchApp.fetch() is synchronous and does not support AbortController.',
  },
  {
    name: 'queueMicrotask',
    alternative: 'Avoid relying on async scheduling in GAS V8.',
  },
  {
    name: 'process',
    alternative:
      'Node.js process global is unavailable in GAS V8. Use PropertiesService.getScriptProperties() for configuration.',
  },
  {
    name: 'Buffer',
    alternative:
      'Node.js Buffer is unavailable in GAS V8. Use Utilities.newBlob() or byte arrays instead.',
  },
] as const;

export const UNSUPPORTED_GLOBAL_MAP = new Map<string, UnsupportedGlobalSpec>(
  UNSUPPORTED_GLOBALS.map((item) => [item.name, item]),
);

export const NODE_BUILTINS: readonly string[] = [
  'assert',
  'async_hooks',
  'buffer',
  'child_process',
  'cluster',
  'console',
  'constants',
  'crypto',
  'dgram',
  'diagnostics_channel',
  'dns',
  'domain',
  'events',
  'fs',
  'http',
  'http2',
  'https',
  'inspector',
  'module',
  'net',
  'os',
  'path',
  'perf_hooks',
  'process',
  'punycode',
  'querystring',
  'readline',
  'repl',
  'sqlite',
  'stream',
  'string_decoder',
  'test',
  'timers',
  'tls',
  'trace_events',
  'tty',
  'url',
  'util',
  'v8',
  'vm',
  'wasi',
  'worker_threads',
  'zlib',
] as const;

export const NODE_BUILTIN_SET = new Set<string>(NODE_BUILTINS);

export const GAS_TRIGGER_NAMES: readonly string[] = [
  'doGet',
  'doPost',
  'onOpen',
  'onEdit',
  'onInstall',
  'onSelectionChange',
  'onFormSubmit',
] as const;

export const GAS_TRIGGER_SET = new Set<string>(GAS_TRIGGER_NAMES);

export interface LoopSensitiveApiSpec {
  readonly method: string;
  readonly suggestion: string;
}

export const LOOP_SENSITIVE_APIS: readonly LoopSensitiveApiSpec[] = [
  {
    method: 'getValue',
    suggestion: 'Batch reads with range.getValues() outside the loop.',
  },
  {
    method: 'setValue',
    suggestion: 'Batch writes with range.setValues() outside the loop.',
  },
  {
    method: 'getFormula',
    suggestion: 'Batch reads with range.getFormulas() outside the loop.',
  },
  {
    method: 'setFormula',
    suggestion: 'Batch writes with range.setFormulas() outside the loop.',
  },
  {
    method: 'getBackground',
    suggestion: 'Batch reads with range.getBackgrounds() outside the loop.',
  },
  {
    method: 'setBackground',
    suggestion: 'Batch writes with range.setBackgrounds() outside the loop.',
  },
  {
    method: 'getFontColor',
    suggestion: 'Batch reads with range.getFontColors() outside the loop.',
  },
  {
    method: 'setFontColor',
    suggestion: 'Batch writes with range.setFontColors() outside the loop.',
  },
  {
    method: 'getNumberFormat',
    suggestion: 'Batch reads with range.getNumberFormats() outside the loop.',
  },
  {
    method: 'setNumberFormat',
    suggestion: 'Batch writes with range.setNumberFormats() outside the loop.',
  },
  {
    method: 'appendRow',
    suggestion:
      'Collect rows in an array and write once with sheet.getRange(...).setValues(rows).',
  },
] as const;

export const LOOP_SENSITIVE_API_MAP = new Map<string, LoopSensitiveApiSpec>(
  LOOP_SENSITIVE_APIS.map((item) => [item.method, item]),
);

export const RULE_NAMES = [
  'no-unsupported-globals',
  'no-node-builtins',
  'no-private-fields',
  'no-static-class-fields',
  'no-async-trigger',
  'no-api-in-loop',
] as const;

export type GasalarmRuleName = (typeof RULE_NAMES)[number];

export const PLUGIN_NAME = 'gasalarm';
