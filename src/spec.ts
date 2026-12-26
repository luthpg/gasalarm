export type UnsupportedGlobalUsage = 'call' | 'constructor' | 'member';

export interface UnsupportedGlobalSpec {
  readonly name: string;
  readonly alternative: string;
  readonly usage: readonly UnsupportedGlobalUsage[];
}

export const UNSUPPORTED_GLOBALS: readonly UnsupportedGlobalSpec[] = [
  {
    name: 'fetch',
    alternative: 'Use UrlFetchApp.fetch(url, params) instead.',
    usage: ['call'],
  },
  {
    name: 'setTimeout',
    alternative:
      'GAS V8 has no macrotask event loop. Use Utilities.sleep(ms) or ScriptApp.newTrigger() instead.',
    usage: ['call'],
  },
  {
    name: 'setInterval',
    alternative:
      'GAS V8 has no macrotask event loop. Use time-driven triggers via ScriptApp.newTrigger() instead.',
    usage: ['call'],
  },
  {
    name: 'clearTimeout',
    alternative: 'GAS V8 does not provide timer APIs.',
    usage: ['call'],
  },
  {
    name: 'clearInterval',
    alternative: 'GAS V8 does not provide timer APIs.',
    usage: ['call'],
  },
  {
    name: 'setImmediate',
    alternative: 'GAS V8 does not provide Node.js timer APIs.',
    usage: ['call'],
  },
  {
    name: 'clearImmediate',
    alternative: 'GAS V8 does not provide Node.js timer APIs.',
    usage: ['call'],
  },
  {
    name: 'XMLHttpRequest',
    alternative: 'Use UrlFetchApp.fetch(url, params) instead.',
    usage: ['constructor'],
  },
  {
    name: 'WebSocket',
    alternative:
      'GAS V8 does not support persistent sockets. Use UrlFetchApp or webhooks instead.',
    usage: ['constructor'],
  },
  {
    name: 'EventSource',
    alternative: 'GAS V8 does not support Server-Sent Events.',
    usage: ['constructor'],
  },
  {
    name: 'AbortController',
    alternative:
      'UrlFetchApp.fetch() is synchronous and does not support AbortController.',
    usage: ['constructor'],
  },
  {
    name: 'queueMicrotask',
    alternative: 'Avoid relying on async scheduling in GAS V8.',
    usage: ['call'],
  },
  {
    name: 'process',
    alternative:
      'Node.js process global is unavailable in GAS V8. Use PropertiesService.getScriptProperties() for configuration.',
    usage: ['member'],
  },
  {
    name: 'Buffer',
    alternative:
      'Node.js Buffer is unavailable in GAS V8. Use Utilities.newBlob() or byte arrays instead.',
    usage: ['member', 'constructor'],
  },
  {
    name: 'ReadableStream',
    alternative: 'GAS V8 does not provide the Web Streams API.',
    usage: ['constructor'],
  },
  {
    name: 'WritableStream',
    alternative: 'GAS V8 does not provide the Web Streams API.',
    usage: ['constructor'],
  },
  {
    name: 'TextEncoder',
    alternative: 'Use Utilities.newBlob(text).getBytes() instead.',
    usage: ['constructor'],
  },
  {
    name: 'TextDecoder',
    alternative: 'Use Utilities.newBlob(bytes).getDataAsString() instead.',
    usage: ['constructor'],
  },
  {
    name: 'FormData',
    alternative:
      'Use a plain object payload with UrlFetchApp.fetch(url, { payload }) instead.',
    usage: ['constructor'],
  },
  {
    name: 'File',
    alternative: 'Use Utilities.newBlob() or DriveApp instead.',
    usage: ['constructor'],
  },
  {
    name: 'Blob',
    alternative: 'Use Utilities.newBlob() instead.',
    usage: ['constructor'],
  },
  {
    name: 'URL',
    alternative:
      'GAS V8 does not provide the WHATWG URL global. Parse URLs manually or with a small helper instead.',
    usage: ['constructor', 'member'],
  },
  {
    name: 'URLSearchParams',
    alternative:
      'GAS V8 does not provide URLSearchParams. Encode query strings manually instead.',
    usage: ['constructor'],
  },
  {
    name: 'DOMException',
    alternative: 'Use standard Error instead.',
    usage: ['constructor'],
  },
  {
    name: 'atob',
    alternative:
      'Use Utilities.base64Decode() and Utilities.newBlob().getDataAsString() instead.',
    usage: ['call'],
  },
  {
    name: 'btoa',
    alternative: 'Use Utilities.base64Encode() instead.',
    usage: ['call'],
  },
  {
    name: 'crypto',
    alternative:
      'Use Utilities.computeDigest(), Utilities.computeHmacSha256Signature(), or Utilities.getUuid() instead.',
    usage: ['member'],
  },
  {
    name: 'SubtleCrypto',
    alternative:
      'Use Utilities.computeDigest() or Utilities.computeHmacSha256Signature() instead.',
    usage: ['constructor', 'member'],
  },
  {
    name: 'window',
    alternative: 'GAS V8 server runtime has no browser window object.',
    usage: ['member'],
  },
  {
    name: 'navigator',
    alternative: 'GAS V8 server runtime has no browser navigator object.',
    usage: ['member'],
  },
  {
    name: 'performance',
    alternative: 'Use Date.now() instead.',
    usage: ['member'],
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
  'stream',
  'string_decoder',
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

export const ARRAY_ITERATION_METHODS: readonly string[] = [
  'forEach',
  'map',
  'reduce',
  'reduceRight',
  'filter',
  'flatMap',
  'some',
  'every',
  'find',
  'findIndex',
] as const;

export const ARRAY_ITERATION_METHOD_SET = new Set<string>(
  ARRAY_ITERATION_METHODS,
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
